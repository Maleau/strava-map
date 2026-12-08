import polyline from "@mapbox/polyline";
import type postgres from "postgres";
import { db } from "./db";

/**
 * Distance max (m) entre le tracé GPS et un point du tronçon pour le considérer parcouru :
 * propre à chaque tronçon (segments.match_m, 20 m, jusqu'à 40 m pour les rues larges).
 * Ici, le maximum possible, qui sert au pré-filtre spatial.
 */
export const MATCH_DISTANCE_M = 40;
/** Part minimale du tronçon que le tracé doit "longer" (vs. simplement le croiser). */
export const MIN_ALONG_RATIO = 0.5;

/** Polyline encodée Strava -> coordonnées [lon, lat]. */
export function decodePolyline(encoded: string | null | undefined): [number, number][] {
  if (!encoded) return [];
  return polyline.decode(encoded).map(([lat, lng]) => [lng, lat]);
}

/**
 * Enregistre le tracé d'une activité (simplifié ~1 m), le découpe en morceaux pour
 * l'index spatial, puis recalcule ses passages sur les zones déjà analysées.
 */
export async function setTrack(
  sql: postgres.Sql,
  activityId: number,
  coords: [number, number][],
  detailed: boolean,
) {
  const geojson = coords.length >= 2 ? JSON.stringify({ type: "LineString", coordinates: coords }) : null;
  await sql.begin(async (tx) => {
    const [row] = await tx<{ athlete_id: number }[]>`
      update activities set
        track = case when ${geojson}::text is null then null else (
          select case when st_npoints(g) >= 2 and st_length(g::geography) > 0 then g::geography end
          from (select st_removerepeatedpoints(st_simplify(st_setsrid(st_geomfromgeojson(${geojson}::text), 4326), 0.00001)) g) x
        ) end,
        track_detailed = ${detailed}
      where id = ${activityId}
      returning athlete_id`;
    if (!row) return;
    await tx`delete from track_pieces where activity_id = ${activityId}`;
    await tx`delete from segment_hits where activity_id = ${activityId}`;
    await tx`
      insert into track_pieces (activity_id, athlete_id, start_date, geom)
      select a.id, a.athlete_id, a.start_date, p.geom::geography
      from activities a, lateral (select (st_dump(st_subdivide(a.track::geometry, 32))).geom) p
      where a.id = ${activityId} and a.track is not null and st_geometrytype(p.geom) = 'ST_LineString'`;
  });
}

/**
 * Calcule les passages (segment_hits). Un tronçon est parcouru par une activité si
 * son début, son milieu et sa fin sont tous à moins de segments.match_m du tracé
 * (évite les rues parallèles voisines) et si le tracé avance réellement le long du
 * tronçon (évite les rues perpendiculaires simplement traversées).
 */
export async function matchHits(opts: { athleteId: number; zoneId?: number; activityIds?: number[] }) {
  const sql = db();
  const d = MATCH_DISTANCE_M;
  const zoneFilter = opts.zoneId != null ? sql`and s.zone_id = ${opts.zoneId}` : sql`and s.zone_id in (select zone_id from zone_matches where athlete_id = ${opts.athleteId})`;
  const actFilter = opts.activityIds ? sql`and p.activity_id = any(${opts.activityIds}::bigint[])` : sql``;
  const res = await sql`
    insert into segment_hits (segment_id, activity_id, athlete_id, activity_date)
    with candidates as (
      select s.id segment_id, p.activity_id, p.athlete_id, min(p.start_date) activity_date
      from segments s
      join track_pieces p on p.athlete_id = ${opts.athleteId} and st_dwithin(s.geom, p.geom, ${d})
      where true ${zoneFilter} ${actFilter}
      group by s.id, p.activity_id, p.athlete_id
      having bool_or(st_dwithin(st_startpoint(s.geom::geometry)::geography, p.geom, s.match_m))
         and bool_or(st_dwithin(st_lineinterpolatepoint(s.geom::geometry, 0.5)::geography, p.geom, s.match_m))
         and bool_or(st_dwithin(st_endpoint(s.geom::geometry)::geography, p.geom, s.match_m))
    )
    select c.segment_id, c.activity_id, c.athlete_id, c.activity_date
    from candidates c
    join segments s on s.id = c.segment_id
    join activities a on a.id = c.activity_id
    -- le tracé doit avancer le long du tronçon : les points du tracé les plus proches du
    -- début et de la fin du tronçon doivent être distants d'au moins la moitié de sa longueur
    -- (sinon c'est une rue simplement traversée)
    where st_distance(
      st_closestpoint(a.track::geometry, st_startpoint(s.geom::geometry))::geography,
      st_closestpoint(a.track::geometry, st_endpoint(s.geom::geometry))::geography
    ) >= ${MIN_ALONG_RATIO} * s.length_m
    on conflict do nothing`;
  return res.count;
}
