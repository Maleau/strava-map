import { HttpError } from "./errors";

const USER_AGENT = "strava-map/0.1 (personal project)";
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
const OVERPASS_ROUNDS = 4;

export type BBox = { s: number; w: number; n: number; e: number };
export type GeoJsonPolygonal =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };

/** Contour d'un objet OSM (ex. "R18047835") via Nominatim. */
export async function fetchBoundary(osmRef: string): Promise<GeoJsonPolygonal> {
  const u = new URL("https://nominatim.openstreetmap.org/lookup");
  u.searchParams.set("osm_ids", osmRef);
  u.searchParams.set("format", "geojson");
  u.searchParams.set("polygon_geojson", "1");
  const res = await fetch(u, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new HttpError(502, `Nominatim: ${res.status}`);
  const fc = await res.json();
  const geom = fc.features?.[0]?.geometry;
  if (!geom || (geom.type !== "Polygon" && geom.type !== "MultiPolygon")) {
    throw new HttpError(502, `Pas de contour pour ${osmRef}`);
  }
  return geom;
}

/** Valeurs de highway jamais praticables (ou pas des voies). */
const EXCLUDED_HIGHWAYS =
  "motorway|motorway_link|trunk|trunk_link|construction|proposed|abandoned|disused|razed|raceway|platform|bus_stop|elevator|corridor|services|rest_area|escape|bus_guideway|busway|via_ferrata";

/** Requête de zones fermées au public (dont les voies intérieures sont exclues). */
const CLOSED_AREA_FILTERS = [
  '["tourism"="zoo"]',
  '["landuse"="cemetery"]',
  '["amenity"="grave_yard"]',
  '["landuse"="military"]',
  '["military"]',
  '["amenity"~"^(school|kindergarten|college|prison)$"]',
  '["leisure"~"^(sports_centre|stadium|golf_course|horse_riding)$"]',
  '["access"~"^(private|no|customers)$"][~"^(landuse|leisure|amenity|tourism)$"~"."]',
];

/**
 * Une seule requête Overpass : les voies (filtrage grossier, le fin est fait par
 * isAccessibleWay) + les zones fermées au public, avec leur géométrie.
 */
export function networkQuery(b: BBox, manualAreas: string[] = []) {
  const bbox = `(${b.s},${b.w},${b.n},${b.e})`;
  const areas = CLOSED_AREA_FILTERS.flatMap((f) => [`  way${f}${bbox};`, `  relation${f}${bbox};`]).join("\n");
  return `[out:json][timeout:180];
(
  way["highway"]["highway"!~"^(${EXCLUDED_HIGHWAYS})$"]["area"!="yes"]${bbox};
);
out body geom;
(
${areas}
${manualAreas.map((m) => `  ${m};`).join("\n")}
);
out body geom;`;
}

const NO = /^(no|private|customers|delivery|military|emergency|permit)$/;
const YES = /^(yes|designated|permissive|official|public|destination)$/;

/**
 * Voie praticable à pied ou à vélo ? (rues, chemins, sentiers, pistes ; pas les voies
 * privées / payantes, ni les trottoirs et passages piétons cartographiés à part, qui
 * doublonnent la rue).
 */
export function isAccessibleWay(tags: Record<string, string> = {}): boolean {
  const hw = tags.highway;
  if (!hw || new RegExp(`^(${EXCLUDED_HIGHWAYS})$`).test(hw)) return false;
  if (tags.area === "yes" || tags.indoor === "yes") return false;
  if (/^(yes|building_passage)$/.test(tags.tunnel ?? "")) return false;
  if (/^(sidewalk|crossing|traffic_island|access_aisle)$/.test(tags.footway ?? "")) return false;
  if (/^(sidewalk|crossing)$/.test(tags.cycleway ?? "")) return false;
  if (/^(parking_aisle|driveway|drive-through|emergency_access)$/.test(tags.service ?? "")) return false;
  const foot = tags.foot ?? "";
  const bicycle = tags.bicycle ?? "";
  if (/^(no|private|customers)$/.test(foot) && !YES.test(bicycle)) return false;
  // accès restreint, sauf si piétons ou vélos explicitement autorisés
  if (NO.test(tags.access ?? "") && !YES.test(foot) && !YES.test(bicycle)) return false;
  return true;
}

/** Zone fermée au public ? (sauf si elle est explicitement ouverte : access=yes…) */
export function isClosedArea(tags: Record<string, string> = {}): boolean {
  if (YES.test(tags.access ?? "")) return false;
  if (/^(private|no|customers)$/.test(tags.access ?? "") && (tags.landuse || tags.leisure || tags.amenity || tags.tourism))
    return true;
  return (
    tags.tourism === "zoo" ||
    tags.landuse === "cemetery" ||
    tags.amenity === "grave_yard" ||
    tags.landuse === "military" ||
    !!tags.military ||
    /^(school|kindergarten|college|prison)$/.test(tags.amenity ?? "") ||
    /^(sports_centre|stadium|golf_course|horse_riding)$/.test(tags.leisure ?? "")
  );
}

export type OverpassWay = {
  type: "way";
  id: number;
  nodes: number[];
  geometry: { lat: number; lon: number }[];
  tags?: Record<string, string>;
};
type OverpassRelation = {
  type: "relation";
  id: number;
  tags?: Record<string, string>;
  members: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[];
};

/** Zone fermée : son contour sous forme de lignes [lon, lat] (assemblées en polygones par PostGIS). */
export type ClosedArea = { id: string; name: string | null; lines: [number, number][][] };

export async function fetchNetwork(b: BBox, manualAreas: string[] = []) {
  const body = new URLSearchParams({ data: networkQuery(b, manualAreas) });
  const manualIds = new Set(manualAreas.map((m) => m.replace(/^(\w)\w*\((\d+)\)$/, "$1$2")));
  const errors: string[] = [];
  // Les serveurs publics sont souvent saturés : on fait le tour des miroirs, avec backoff.
  for (let round = 0; round < OVERPASS_ROUNDS; round++) {
    if (round > 0) await new Promise((r) => setTimeout(r, 5000 * 2 ** (round - 1)));
    for (const url of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
          body,
          signal: AbortSignal.timeout(240_000),
        });
        const text = await res.text();
        if (!res.ok || !text.startsWith("{")) throw new Error(`${new URL(url).host}: ${res.status}`);
        const json = JSON.parse(text);
        if (json.remark?.includes("error")) throw new Error(`${new URL(url).host}: ${json.remark}`);
        return splitNetwork(json.elements, manualIds);
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  }
  throw new HttpError(502, `Overpass indisponible, réessaie plus tard (${errors.slice(-3).join(" ; ")})`);
}

/** Sépare la réponse Overpass en voies praticables et zones fermées. */
export function splitNetwork(elements: (OverpassWay | OverpassRelation)[], manualIds = new Set<string>()) {
  const ways: OverpassWay[] = [];
  const areas: ClosedArea[] = [];
  const seen = new Set<string>();
  for (const e of elements) {
    const key = `${e.type[0]}${e.id}`;
    const closed = manualIds.has(key) || isClosedArea(e.tags);
    if (e.type === "way") {
      const isRing = e.nodes.length >= 4 && e.nodes[0] === e.nodes[e.nodes.length - 1];
      if (closed && isRing && !e.tags?.highway) {
        if (!seen.has(key)) areas.push({ id: key, name: e.tags?.name ?? null, lines: [e.geometry.map((p) => [p.lon, p.lat])] });
      } else if (e.tags?.highway && e.geometry?.length >= 2 && isAccessibleWay(e.tags)) {
        if (!seen.has(key)) ways.push(e);
      }
    } else if (e.type === "relation" && closed) {
      const lines = e.members
        .filter((m) => m.type === "way" && m.geometry && m.geometry.length >= 2)
        .map((m) => m.geometry!.map((p): [number, number] => [p.lon, p.lat]));
      if (lines.length && !seen.has(key)) areas.push({ id: key, name: e.tags?.name ?? null, lines });
    }
    seen.add(key);
  }
  return { ways, areas };
}

export type WayPart = { wayId: number; name: string | null; highway: string; coords: [number, number][] };

/**
 * Coupe chaque voie aux intersections (nœuds partagés avec une autre voie),
 * pour que les tronçons commencent/finissent aux carrefours. Coordonnées [lon, lat].
 */
export function splitAtIntersections(ways: OverpassWay[]): WayPart[] {
  const usage = new Map<number, number>();
  // chaque occurrence compte : un nœud vu 2 fois (2 voies, ou une boucle) est une intersection
  for (const w of ways) for (const n of w.nodes) usage.set(n, (usage.get(n) ?? 0) + 1);
  const parts: WayPart[] = [];
  for (const w of ways) {
    const name = w.tags?.name ?? null;
    const highway = w.tags?.highway ?? "unknown";
    let current: [number, number][] = [];
    w.geometry.forEach((p, i) => {
      current.push([p.lon, p.lat]);
      const isEnd = i === w.geometry.length - 1;
      const isJunction = !isEnd && i > 0 && (usage.get(w.nodes[i]) ?? 0) > 1;
      if ((isJunction || isEnd) && current.length >= 2) {
        parts.push({ wayId: w.id, name, highway, coords: current });
        current = [[p.lon, p.lat]];
      }
    });
  }
  return parts;
}

export function bboxOf(geom: GeoJsonPolygonal): BBox {
  const b: BBox = { s: 90, w: 180, n: -90, e: -180 };
  const rings = geom.type === "Polygon" ? geom.coordinates : geom.coordinates.flat();
  for (const ring of rings)
    for (const [lon, lat] of ring) {
      b.s = Math.min(b.s, lat);
      b.n = Math.max(b.n, lat);
      b.w = Math.min(b.w, lon);
      b.e = Math.max(b.e, lon);
    }
  return b;
}
