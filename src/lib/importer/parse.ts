/**
 * Lecture des fichiers d'activité (GPX, TCX, FIT, éventuellement .gz) et du
 * activities.csv de l'export Strava. Code pur, utilisable dans le navigateur et en test.
 */
import { Decoder, Stream } from "@garmin/fitsdk";

export type LngLat = [number, number];
export type ParsedTrack = { coords: LngLat[]; start: Date | null; sport: string | null; name: string | null };

const num = (s: string | undefined | null) => (s == null ? NaN : Number(s));
const validCoord = (lng: number, lat: number) =>
  Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

function decodeXmlEntities(s: string) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function firstTag(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, "i"));
  return m ? decodeXmlEntities(m[1]) : null;
}

export function parseGpx(xml: string): ParsedTrack {
  const coords: LngLat[] = [];
  let start: Date | null = null;
  // trkpt (traces) ou rtept (itinéraires) ; ordre des attributs libre
  for (const m of xml.matchAll(/<(?:\w+:)?(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?\1>)/gi)) {
    const attrs = m[2];
    const lat = num(attrs.match(/\blat\s*=\s*["']([^"']+)["']/i)?.[1]);
    const lng = num(attrs.match(/\blon\s*=\s*["']([^"']+)["']/i)?.[1]);
    if (!validCoord(lng, lat)) continue;
    coords.push([lng, lat]);
    if (!start && m[4]) {
      const t = firstTag(m[4], "time");
      if (t && !Number.isNaN(Date.parse(t))) start = new Date(t);
    }
  }
  if (!start) {
    const t = firstTag(xml.match(/<(?:\w+:)?metadata\b[\s\S]*?<\/(?:\w+:)?metadata>/i)?.[0] ?? "", "time");
    if (t && !Number.isNaN(Date.parse(t))) start = new Date(t);
  }
  const trk = xml.match(/<(?:\w+:)?trk\b[\s\S]*?<(?:\w+:)?trkseg/i)?.[0] ?? "";
  return { coords, start, sport: firstTag(trk, "type"), name: firstTag(trk, "name") };
}

export function parseTcx(xml: string): ParsedTrack {
  const coords: LngLat[] = [];
  let start: Date | null = null;
  for (const m of xml.matchAll(/<(?:\w+:)?Trackpoint\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/gi)) {
    const lat = num(firstTag(m[1], "LatitudeDegrees"));
    const lng = num(firstTag(m[1], "LongitudeDegrees"));
    if (!start) {
      const t = firstTag(m[1], "Time");
      if (t && !Number.isNaN(Date.parse(t))) start = new Date(t);
    }
    if (validCoord(lng, lat)) coords.push([lng, lat]);
  }
  const sport = xml.match(/<(?:\w+:)?Activity\b[^>]*\bSport\s*=\s*["']([^"']+)["']/i)?.[1] ?? null;
  return { coords, start, sport, name: null };
}

const SEMI = 180 / 2 ** 31;

export function parseFit(bytes: Uint8Array): ParsedTrack {
  const stream = Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(stream)) throw new Error("Fichier FIT invalide");
  const { messages } = new Decoder(stream).read({ convertTypesToStrings: true, convertDateTimesToDates: true });
  const coords: LngLat[] = [];
  let start: Date | null = null;
  for (const r of messages.recordMesgs ?? []) {
    if (!start && r.timestamp instanceof Date) start = r.timestamp;
    if (r.positionLat == null || r.positionLong == null) continue;
    const lat = r.positionLat * SEMI;
    const lng = r.positionLong * SEMI;
    if (validCoord(lng, lat)) coords.push([lng, lat]);
  }
  const session = messages.sessionMesgs?.[0];
  if (session?.startTime instanceof Date) start = session.startTime;
  const sport = (session?.sport as string | undefined) ?? (messages.sportMesgs?.[0]?.sport as string | undefined) ?? null;
  return { coords, start, sport, name: null };
}

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("gzip");
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export const ACTIVITY_FILE_RE = /\.(gpx|tcx|fit)(\.gz)?$/i;

/** Lit un fichier d'activité d'après son extension. */
export async function parseActivityFile(filename: string, data: Uint8Array): Promise<ParsedTrack> {
  const m = filename.toLowerCase().match(ACTIVITY_FILE_RE);
  if (!m) throw new Error(`Format non pris en charge : ${filename}`);
  const bytes = m[2] ? await gunzip(data) : data;
  if (m[1] === "fit") return parseFit(bytes);
  // certains exports Strava ont des espaces/BOM avant la déclaration XML
  const text = new TextDecoder().decode(bytes).replace(/^[\s﻿]+/, "");
  return m[1] === "gpx" ? parseGpx(text) : parseTcx(text);
}

/* ---------- Types de sport ---------- */

const SPORTS: Record<string, string> = {
  run: "Run", running: "Run", "course à pied": "Run", course: "Run", "9": "Run",
  trailrun: "TrailRun", trail_running: "TrailRun", "trail run": "TrailRun", trail: "TrailRun",
  ride: "Ride", cycling: "Ride", biking: "Ride", "vélo": "Ride", velo: "Ride", road_biking: "Ride", "1": "Ride",
  mountainbikeride: "MountainBikeRide", mountain_biking: "MountainBikeRide", vtt: "MountainBikeRide",
  gravelride: "GravelRide", gravel_cycling: "GravelRide", gravel: "GravelRide",
  ebikeride: "EBikeRide", e_biking: "EBikeRide", "vélo électrique": "EBikeRide",
  walk: "Walk", walking: "Walk", marche: "Walk", "10": "Walk",
  hike: "Hike", hiking: "Hike", "randonnée": "Hike", randonnee: "Hike",
  swim: "Swim", swimming: "Swim", natation: "Swim",
  inlineskate: "InlineSkate", inline_skating: "InlineSkate", roller: "InlineSkate",
};

export function normalizeSport(raw: string | null | undefined): string {
  if (!raw) return "Workout";
  const k = raw.trim().toLowerCase();
  return SPORTS[k] ?? SPORTS[k.replace(/\s+/g, "")] ?? raw.trim();
}

/* ---------- activities.csv ---------- */

/** Parseur CSV (RFC 4180) : guillemets, virgules et retours à la ligne dans les champs. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f !== ""));
}

export type CsvActivity = { id: number; name: string | null; type: string | null; date: Date | null; filename: string | null };

/** activities.csv de l'export Strava -> activités indexées par chemin de fichier (et par id). */
export function parseStravaCsv(text: string): CsvActivity[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const find = (...names: string[]) => header.findIndex((h) => names.includes(h.trim().toLowerCase()));
  // en-têtes anglais (format habituel) avec repli sur la position des colonnes
  const iId = find("activity id", "id de l'activité") >= 0 ? find("activity id", "id de l'activité") : 0;
  const iDate = find("activity date", "date de l'activité") >= 0 ? find("activity date", "date de l'activité") : 1;
  const iName = find("activity name", "nom de l'activité") >= 0 ? find("activity name", "nom de l'activité") : 2;
  const iType = find("activity type", "type d'activité") >= 0 ? find("activity type", "type d'activité") : 3;
  const iFile = find("filename", "nom du fichier");
  return rows
    .map((r) => {
      const id = Number(r[iId]);
      const d = Date.parse(r[iDate] ?? "");
      return {
        id,
        name: r[iName]?.trim() || null,
        type: r[iType]?.trim() || null,
        date: Number.isNaN(d) ? null : new Date(d),
        filename: iFile >= 0 ? r[iFile]?.trim() || null : null,
      };
    })
    .filter((a) => Number.isSafeInteger(a.id) && a.id > 0);
}

/* ---------- Simplification ---------- */

/** Douglas-Peucker en mètres (projection équirectangulaire locale). */
export function simplify(coords: LngLat[], toleranceM: number): LngLat[] {
  if (coords.length <= 2) return coords;
  const lat0 = (coords[0][1] * Math.PI) / 180;
  const kx = 111_320 * Math.cos(lat0);
  const ky = 110_540;
  const xy = coords.map(([lng, lat]) => [lng * kx, lat * ky]);
  const keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack: [number, number][] = [[0, coords.length - 1]];
  const tol2 = toleranceM * toleranceM;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px;
      const ey = ay + t * dy - py;
      const d = ex * ex + ey * ey;
      if (d > maxD) [maxD, idx] = [d, i];
    }
    if (maxD > tol2) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return coords.filter((_, i) => keep[i]);
}

/** Longueur d'un tracé en mètres (haversine). */
export function lengthM(coords: LngLat[]): number {
  let d = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lng1, lat1] = coords[i - 1];
    const [lng2, lat2] = coords[i];
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const dφ = φ2 - φ1;
    const dλ = ((lng2 - lng1) * Math.PI) / 180;
    const h = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
    d += 2 * 6_371_000 * Math.asin(Math.sqrt(h));
  }
  return d;
}
