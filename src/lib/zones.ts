import { CATALOG, catalogEntry, MANUAL_CLOSED_AREAS } from "./catalog";
import { db } from "./db";
import { HttpError } from "./errors";
import { bboxOf, fetchBoundary, fetchNetwork, splitAtIntersections, type GeoJsonPolygonal } from "./osm";
import { matchHits } from "./tracks";

/** Longueur max d'un tronçon (m) : granularité du % de complétion. */
export const SEGMENT_MAX_M = 25;
/** Surface max d'une zone personnalisée (km²) pour garder des requêtes OSM raisonnables. */
export const MAX_CUSTOM_AREA_KM2 = 40;
/** Rayon de détection de base (m), et maximum pour les rues larges (voies fusionnées). */
export const BASE_MATCH_M = 20;
export const MAX_MATCH_M = 40;
/** Distance latérale max (m) d'un trottoir / piste séparée, et entre deux chaussées d'un boulevard. */
const SIDEPATH_MAX_M = 18;
const DUAL_CARRIAGEWAY_MAX_M = 30;

export type BuildInfo = {
  closedKm: number;
  closedAreas: string[];
  mergedKm: number;
};

export type ZoneRow = {
  id: number;
  slug: string | null;
  name: string;
  kind: "catalog" | "custom";
  owner_athlete_id: number | null;
  osm_ref: string | null;
  status: "pending" | "building" | "ready" | "error";
  error: string | null;
  total_length_m: number | null;
};

export type DateRange = { from?: Date | null; to?: Date | null };
/** Filtre des passages : plage de dates et, optionnellement, sports (vide = tous). */
export type HitFilter = DateRange & {
  types?: string[];
  /** Choix d'activités : seulement celles-ci (`only`) ou toutes sauf celles-ci. */
  activities?: { only: boolean; ids: number[] } | null;
};

/** Crée (si besoin) la ligne d'une zone du catalogue et la renvoie. */
export async function ensureCatalogZone(slug: string): Promise<ZoneRow> {
  const entry = catalogEntry(slug);
  if (!entry) throw new HttpError(404, "Zone inconnue");
  const sql = db();
  await sql`insert into zones (slug, name, kind, osm_ref) values (${entry.slug}, ${entry.name}, 'catalog', ${entry.osmRef})
    on conflict (slug) do nothing`;
  const [z] = await sql<ZoneRow[]>`select * from zones where slug = ${slug}`;
  return z;
}

export async function createCustomZone(athleteId: number, name: string, polygon: GeoJsonPolygonal): Promise<ZoneRow> {
  const sql = db();
  const gj = JSON.stringify(polygon);
  const [{ area_km2, valid }] = await sql<{ area_km2: number; valid: boolean }[]>`
    select st_area(g::geography) / 1e6 as area_km2, st_isvalid(g) as valid
    from (select st_setsrid(st_geomfromgeojson(${gj}::text), 4326) g) x`;
  if (!valid) throw new HttpError(400, "Le polygone est invalide (il se croise lui-même ?)");
  if (area_km2 > MAX_CUSTOM_AREA_KM2)
    throw new HttpError(400, `Zone trop grande (${area_km2.toFixed(1)} km², max ${MAX_CUSTOM_AREA_KM2} km²)`);
  const [z] = await sql<ZoneRow[]>`
    insert into zones (name, kind, owner_athlete_id, geom)
    values (${name}, 'custom', ${athleteId}, st_multi(st_setsrid(st_geomfromgeojson(${gj}::text), 4326))::geography)
    returning *`;
  return z;
}

export async function getZoneForAthlete(id: number, athleteId: number): Promise<ZoneRow> {
  const [z] = await db()<ZoneRow[]>`select * from zones where id = ${id}`;
  if (!z || (z.kind === "custom" && z.owner_athlete_id !== athleteId)) throw new HttpError(404, "Zone introuvable");
  return z;
}

export async function deleteCustomZone(id: number, athleteId: number) {
  const res = await db()`delete from zones where id = ${id} and kind = 'custom' and owner_athlete_id = ${athleteId}`;
  if (res.count === 0) throw new HttpError(404, "Zone introuvable");
}

/**
 * Construit le réseau de tronçons d'une zone : contour (Nominatim) + voies (Overpass),
 * découpe aux intersections puis en tronçons de ≤ 25 m, limités au contour.
 * Renvoie false si une autre requête construit déjà la zone.
 */
export async function buildZone(zoneId: number): Promise<boolean> {
  const sql = db();
  const [claimed] = await sql<ZoneRow[]>`
    update zones set status = 'building', error = null, build_started_at = now()
    where id = ${zoneId} and (status in ('pending', 'error')
      or (status = 'building' and build_started_at < now() - interval '10 minutes'))
    returning *`;
  if (!claimed) return false;
  try {
    let boundary: GeoJsonPolygonal;
    const [existing] = await sql<{ gj: string | null }[]>`select st_asgeojson(geom) gj from zones where id = ${zoneId}`;
    if (existing.gj) {
      boundary = JSON.parse(existing.gj);
    } else {
      if (!claimed.osm_ref) throw new Error("Zone sans contour");
      boundary = await fetchBoundary(claimed.osm_ref);
      await sql`update zones set geom = st_multi(st_makevalid(st_setsrid(st_geomfromgeojson(${JSON.stringify(boundary)}::text), 4326)))::geography
        where id = ${zoneId}`;
    }
    const { ways, areas } = await fetchNetwork(bboxOf(boundary), MANUAL_CLOSED_AREAS.map((a) => a.osm));
    const parts = splitAtIntersections(ways).map((p) => ({
      w: p.wayId,
      n: p.name,
      h: p.highway,
      g: { type: "LineString", coordinates: p.coords },
    }));
    const closed = areas.map((a) => ({
      id: a.id,
      name: a.name ?? MANUAL_CLOSED_AREAS.find((m) => m.osm.replace(/^(\w)\w*\((\d+)\)$/, "$1$2") === a.id)?.name ?? null,
      lines: a.lines.map((coordinates) => ({ type: "LineString", coordinates })),
    }));
    await sql.begin(async (tx) => {
      await tx`delete from segments where zone_id = ${zoneId}`;
      await tx`
        with parts as (
          select (e->>'w')::bigint way_id, e->>'n' as name, e->>'h' as highway,
                 st_setsrid(st_geomfromgeojson(e->'g'), 4326) g
          from jsonb_array_elements(${tx.json(parts)}) e
        ),
        zone as (select st_makevalid(geom::geometry) zg from zones where id = ${zoneId}),
        clipped as (
          select way_id, name, highway, (st_dump(st_intersection(p.g, zone.zg))).geom g
          from parts p, zone where st_intersects(p.g, zone.zg)
        ),
        lines as (
          select *, greatest(1, ceil(st_length(g::geography) / ${SEGMENT_MAX_M}))::int n
          from clipped where st_geometrytype(g) = 'ST_LineString' and st_length(g::geography) > 2
        )
        insert into segments (zone_id, osm_way_id, name, highway, geom, length_m, match_m)
        select ${zoneId}, way_id, name, highway, sub::geography, st_length(sub::geography), ${BASE_MATCH_M}
        from lines, generate_series(0, n - 1) i,
             lateral (select st_linesubstring(g, i::float8 / n, (i + 1)::float8 / n) sub) x`;

      // 1. Espaces fermés au public (zoo, cimetières, écoles, centres sportifs, zones privées…) :
      //    on retire les tronçons dont le milieu est à l'intérieur (contour réduit de 4 m pour
      //    garder les rues qui les longent).
      //    Table temporaire indexée : une ville entière compte des milliers d'espaces fermés.
      await tx`create temp table closed_tmp (name text, g geometry) on commit drop`;
      await tx`
        insert into closed_tmp
        select name, st_buffer(g::geography, -4)::geometry from (
          select a->>'name' as name,
                 st_buildarea(st_collect(st_setsrid(st_geomfromgeojson(l), 4326))) g
          from jsonb_array_elements(${tx.json(closed)}) a, jsonb_array_elements(a->'lines') l
          group by a->>'id', a->>'name'
        ) x where g is not null and not st_isempty(g)`;
      await tx`delete from closed_tmp where g is null or st_isempty(g)`;
      await tx`create index on closed_tmp using gist (g)`;
      await tx`analyze closed_tmp`;
      const closedRows = await tx<{ name: string | null; km: number }[]>`
        with removed as (
          delete from segments s using closed_tmp a
          where s.zone_id = ${zoneId}
            and st_covers(a.g, st_lineinterpolatepoint(s.geom::geometry, 0.5))
          returning s.id, s.length_m, a.name
        )
        select name, sum(length_m) / 1000 as km from (select distinct on (id) * from removed) r
        group by name order by km desc`;

      // 2. Voies doublons : trottoir / piste / contre-allée qui longe une rue (rang inférieur, ≤ 18 m),
      //    ou 2e chaussée d'un boulevard (même nom, ≤ 30 m). Le début, le milieu et la fin du tronçon
      //    doivent être « à côté » (et pas dans le prolongement) d'une voie parallèle.
      //    Copie projetée (EPSG:3857, f = cos(lat) pour revenir en mètres) avec son propre index :
      //    l'auto-jointure reste rapide même sur une ville entière.
      await tx`
        create temp table seg_tmp on commit drop as
        select id, osm_way_id, name, sm_rank(highway) r, st_transform(geom::geometry, 3857) g,
               cos(radians(st_y(st_startpoint(geom::geometry)))) f
        from segments where zone_id = ${zoneId}`;
      await tx`create index on seg_tmp using gist (g)`;
      await tx`analyze seg_tmp`;
      const [merged] = await tx<{ km: number | null }[]>`
        with pairs as (
          select s.id sid, k.id kid, st_distance(s.g, k.g) * s.f d,
                 (case when k.r > s.r then ${SIDEPATH_MAX_M} else ${DUAL_CARRIAGEWAY_MAX_M} end)::float8 lim,
                 s.g sg, k.g kg, s.f
          from seg_tmp s
          join seg_tmp k on st_dwithin(s.g, k.g, ${DUAL_CARRIAGEWAY_MAX_M}::float8 / s.f) and k.id <> s.id
          where k.r > s.r
             or (s.r = 3 and k.r = 3 and s.name is not null
                 and k.name = s.name and k.osm_way_id <> s.osm_way_id and k.id < s.id)
        ),
        dup as (
          select sid from pairs
          where sm_parallel(sg, kg) > 0.85
          group by sid
          having bool_or(sm_beside(st_startpoint(sg), kg, f, lim))
             and bool_or(sm_beside(st_lineinterpolatepoint(sg, 0.5), kg, f, lim))
             and bool_or(sm_beside(st_endpoint(sg), kg, f, lim))
        ),
        widen as (
          select p.kid, max(p.d) d from pairs p join dup on dup.sid = p.sid
          where p.kid not in (select sid from dup) and sm_parallel(p.sg, p.kg) > 0.85
          group by p.kid
        ),
        upd as (
          update segments s set match_m = least(${MAX_MATCH_M}, ${BASE_MATCH_M} + w.d)
          from widen w where s.id = w.kid
        ),
        del as (
          delete from segments s using dup where s.id = dup.sid returning s.length_m
        )
        select sum(length_m) / 1000 as km from del`;

      const info: BuildInfo = {
        closedKm: closedRows.reduce((t, r) => t + r.km, 0),
        closedAreas: closedRows.filter((r) => r.name).map((r) => r.name!).slice(0, 20),
        mergedKm: merged?.km ?? 0,
      };
      await tx`delete from zone_matches where zone_id = ${zoneId}`;
      await tx`update zones set status = 'ready', build_info = ${tx.json(info)},
        total_length_m = (select coalesce(sum(length_m), 0) from segments where zone_id = ${zoneId})
        where id = ${zoneId}`;
    });
    return true;
  } catch (e) {
    await sql`update zones set status = 'error', error = ${e instanceof Error ? e.message : String(e)} where id = ${zoneId}`;
    throw e;
  }
}

/** Calcule les passages de l'athlète sur la zone si ce n'est pas déjà fait. */
export async function ensureMatched(zoneId: number, athleteId: number) {
  const sql = db();
  const [m] = await sql`select 1 from zone_matches where zone_id = ${zoneId} and athlete_id = ${athleteId}`;
  if (m) return;
  await matchHits({ athleteId, zoneId });
  await sql`insert into zone_matches (zone_id, athlete_id) values (${zoneId}, ${athleteId}) on conflict do nothing`;
}

function rangeSql(r: HitFilter) {
  const sql = db();
  return sql`${r.from ? sql`and h.activity_date >= ${r.from}` : sql``} ${r.to ? sql`and h.activity_date < ${r.to}` : sql``}
    ${r.types?.length ? sql`and exists (select 1 from activities a where a.id = h.activity_id and a.sport_type = any(${r.types}))` : sql``}
    ${r.activities ? (r.activities.only ? sql`and h.activity_id = any(${r.activities.ids})` : sql`and h.activity_id <> all(${r.activities.ids})`) : sql``}`;
}

export type Completion = { doneM: number; totalM: number; pct: number };

/** Complétion d'une zone + ids des tronçons parcourus + rues, sur la plage de dates et les sports choisis. */
export async function zoneCompletion(zoneId: number, athleteId: number, range: HitFilter) {
  const sql = db();
  // sports ayant au moins un passage dans la zone sur la période (sans filtre de sport), avec leur nombre d'activités
  const [sportRows, actRows, rows] = await Promise.all([
    sql<{ t: string; n: number }[]>`
    select a.sport_type t, count(distinct a.id)::int n
    from segment_hits h join segments s on s.id = h.segment_id join activities a on a.id = h.activity_id
    where s.zone_id = ${zoneId} and h.athlete_id = ${athleteId} ${rangeSql({ from: range.from, to: range.to })}
    group by 1`,
    // activités passées dans la zone (dates + sports, sans le choix d'activités), avec la distance parcourue dans la zone
    sql<{ id: number; n: string | null; t: string; d: Date; m: number | null; zm: number }[]>`
    select a.id, a.name n, a.sport_type t, a.start_date d, a.distance_m m, sum(s.length_m)::float8 zm
    from segment_hits h join segments s on s.id = h.segment_id join activities a on a.id = h.activity_id
    where s.zone_id = ${zoneId} and h.athlete_id = ${athleteId} ${rangeSql({ ...range, activities: null })}
    group by a.id
    order by a.start_date desc`,
    sql<{ id: number; name: string | null; length_m: number; osm_way_id: number; done: boolean; excluded: boolean }[]>`
    select s.id, s.name, s.length_m, s.osm_way_id,
      exists (select 1 from segment_hits h where h.segment_id = s.id and h.athlete_id = ${athleteId} ${rangeSql(range)}) as done,
      exists (select 1 from way_exclusions x where x.athlete_id = ${athleteId} and x.osm_way_id = s.osm_way_id) as excluded
    from segments s where s.zone_id = ${zoneId}`,
  ]);
  let doneM = 0;
  let totalM = 0;
  const doneIds: number[] = [];
  const excludedIds: number[] = [];
  const excludedWays = new Map<number, { wayId: number; name: string | null; lengthM: number }>();
  const streets = new Map<string, { name: string; totalM: number; doneM: number }>();
  for (const r of rows) {
    // voie marquée inaccessible : hors du calcul
    if (r.excluded) {
      excludedIds.push(r.id);
      const w = excludedWays.get(r.osm_way_id) ?? { wayId: r.osm_way_id, name: r.name, lengthM: 0 };
      w.lengthM += r.length_m;
      excludedWays.set(r.osm_way_id, w);
      continue;
    }
    totalM += r.length_m;
    if (r.done) {
      doneM += r.length_m;
      doneIds.push(r.id);
    }
    if (r.name) {
      const s = streets.get(r.name) ?? { name: r.name, totalM: 0, doneM: 0 };
      s.totalM += r.length_m;
      if (r.done) s.doneM += r.length_m;
      streets.set(r.name, s);
    }
  }
  return {
    completion: { doneM, totalM, pct: totalM ? (100 * doneM) / totalM : 0 } satisfies Completion,
    sports: Object.fromEntries(sportRows.map((r) => [r.t, r.n])) as Record<string, number>,
    activities: actRows,
    doneIds,
    excludedIds,
    excludedWays: [...excludedWays.values()],
    streets: [...streets.values()].sort((a, b) => b.totalM - b.doneM - (a.totalM - a.doneM)),
  };
}

/** Géométries de la zone (contour + tronçons), à charger une seule fois côté client. */
export async function zoneGeometry(zoneId: number) {
  const sql = db();
  const [z] = await sql<{ boundary: string; bbox: string; build_info: BuildInfo | null }[]>`
    select st_asgeojson(geom, 6) boundary, st_asgeojson(st_envelope(geom::geometry), 6) bbox, build_info from zones where id = ${zoneId}`;
  const [{ fc }] = await sql<{ fc: unknown }[]>`
    select json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(json_build_object(
      'type', 'Feature', 'id', s.id, 'properties', json_build_object('n', s.name, 'w', s.osm_way_id),
      'geometry', st_asgeojson(s.geom, 5)::json)), '[]'::json)) fc
    from segments s where s.zone_id = ${zoneId}`;
  const env = JSON.parse(z.bbox).coordinates[0] as [number, number][];
  const lons = env.map((c) => c[0]);
  const lats = env.map((c) => c[1]);
  return {
    boundary: JSON.parse(z.boundary),
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] as [number, number, number, number],
    segments: fc,
    buildInfo: z.build_info,
  };
}

/** Catalogue + zones perso, avec la complétion (toutes dates) quand elle est connue. */
export async function listZones(athleteId: number, range: DateRange = {}) {
  const sql = db();
  const rows = await sql<(ZoneRow & { done_m: number | null; excluded_m: number; matched: boolean })[]>`
    select z.*, zm.zone_id is not null as matched,
      (select sum(s.length_m) from segments s
        where s.zone_id = z.id
          and not exists (select 1 from way_exclusions x where x.athlete_id = ${athleteId} and x.osm_way_id = s.osm_way_id)
          and exists (select 1 from segment_hits h where h.segment_id = s.id and h.athlete_id = ${athleteId} ${rangeSql(range)})
      ) as done_m,
      (select coalesce(sum(s.length_m), 0) from segments s
        where s.zone_id = z.id
          and exists (select 1 from way_exclusions x where x.athlete_id = ${athleteId} and x.osm_way_id = s.osm_way_id)
      ) as excluded_m
    from zones z
    left join zone_matches zm on zm.zone_id = z.id and zm.athlete_id = ${athleteId}
    where z.kind = 'catalog' or z.owner_athlete_id = ${athleteId}`;
  const bySlug = new Map(rows.filter((r) => r.slug).map((r) => [r.slug!, r]));
  const summary = (r: (typeof rows)[number] | undefined) =>
    r && r.status === "ready" && r.matched && r.total_length_m && r.total_length_m > r.excluded_m
      ? {
          pct: (100 * (r.done_m ?? 0)) / (r.total_length_m - r.excluded_m),
          totalM: r.total_length_m - r.excluded_m,
          doneM: r.done_m ?? 0,
        }
      : null;
  return {
    catalog: CATALOG.map((c) => {
      const r = bySlug.get(c.slug);
      return { slug: c.slug, name: c.name, group: c.group, id: r?.id ?? null, status: r?.status ?? "pending", completion: summary(r) };
    }),
    custom: rows
      .filter((r) => r.kind === "custom")
      .map((r) => ({ id: r.id, name: r.name, status: r.status, completion: summary(r) })),
  };
}

/** Marque une voie OSM comme inaccessible (ou la rétablit) pour l'athlète, dans toutes les zones. */
export async function setWayExcluded(athleteId: number, wayId: number, excluded: boolean, name: string | null) {
  const sql = db();
  if (excluded)
    await sql`insert into way_exclusions (athlete_id, osm_way_id, name) values (${athleteId}, ${wayId}, ${name})
      on conflict do nothing`;
  else await sql`delete from way_exclusions where athlete_id = ${athleteId} and osm_way_id = ${wayId}`;
}
