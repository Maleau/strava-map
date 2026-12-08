/**
 * Lecture côté navigateur d'un export Strava (.zip) ou de fichiers GPX/TCX/FIT isolés.
 * Seuls activities.csv et les fichiers de activities/ sont décompressés (pas les photos).
 */
import polyline from "@mapbox/polyline";
import { BlobReader, configure, Uint8ArrayWriter, ZipReader, type Entry } from "@zip.js/zip.js";
import {
  ACTIVITY_FILE_RE,
  lengthM,
  normalizeSport,
  parseActivityFile,
  parseStravaCsv,
  simplify,
  type CsvActivity,
  type LngLat,
} from "./parse";

configure({ useWebWorkers: false });

/** Tolérances de simplification (m) : tracé pour le calcul de complétion / pour la heatmap. */
const DETAIL_TOLERANCE_M = 2;
const SUMMARY_TOLERANCE_M = 8;

export type ImportActivity = {
  stravaId: number | null;
  name: string | null;
  sport: string;
  start: string; // ISO
  distanceM: number;
  detail: LngLat[];
  summary: string; // polyline encodée
};

export type ImportProgress = { done: number; total: number; skippedNoGps: number; errors: string[] };

const round = (c: LngLat): LngLat => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6];

async function toActivity(
  filename: string,
  data: Uint8Array,
  csv: CsvActivity | undefined,
): Promise<ImportActivity | null> {
  const t = await parseActivityFile(filename, data);
  if (t.coords.length < 2) return null;
  const start = t.start ?? csv?.date;
  if (!start) throw new Error(`${filename} : date introuvable`);
  const detail = simplify(t.coords, DETAIL_TOLERANCE_M).map(round);
  const summary = simplify(t.coords, SUMMARY_TOLERANCE_M);
  return {
    stravaId: csv?.id ?? null,
    name: csv?.name ?? t.name,
    sport: normalizeSport(csv?.type ?? t.sport),
    start: start.toISOString(),
    distanceM: Math.round(lengthM(t.coords)),
    detail,
    summary: polyline.encode(summary.map(([lng, lat]) => [lat, lng])),
  };
}

type Source = { name: string; read: () => Promise<Uint8Array> };

async function sourcesFromFiles(files: File[]): Promise<{ sources: Source[]; csv: Map<string, CsvActivity> }> {
  const sources: Source[] = [];
  const csv = new Map<string, CsvActivity>();
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const reader = new ZipReader(new BlobReader(file));
      const entries = (await reader.getEntries()).filter((e): e is Entry & { directory: false } => !e.directory);
      const csvEntry = entries.find((e) => /(^|\/)activities\.csv$/i.test(e.filename));
      if (csvEntry) {
        const text = new TextDecoder().decode(await csvEntry.getData(new Uint8ArrayWriter()));
        for (const a of parseStravaCsv(text)) if (a.filename) csv.set(a.filename.toLowerCase(), a);
      }
      for (const e of entries) {
        if (!ACTIVITY_FILE_RE.test(e.filename) || /(^|\/)__MACOSX\//.test(e.filename)) continue;
        // chemin relatif à la racine de l'export (le zip peut contenir un dossier parent)
        const rel = e.filename.slice(Math.max(0, e.filename.toLowerCase().lastIndexOf("activities/")));
        sources.push({ name: rel, read: () => e.getData(new Uint8ArrayWriter()) });
      }
    } else if (ACTIVITY_FILE_RE.test(file.name)) {
      sources.push({ name: file.name, read: async () => new Uint8Array(await file.arrayBuffer()) });
    }
  }
  return { sources, csv };
}

/**
 * Lit les fichiers et appelle `onBatch` par lots d'activités prêtes à envoyer.
 * `onProgress` est appelé après chaque fichier.
 */
export async function readActivities(
  files: File[],
  onBatch: (batch: ImportActivity[]) => Promise<void>,
  onProgress: (p: ImportProgress) => void,
  batchSize = 20,
) {
  const { sources, csv } = await sourcesFromFiles(files);
  const progress: ImportProgress = { done: 0, total: sources.length, skippedNoGps: 0, errors: [] };
  onProgress({ ...progress });
  let batch: ImportActivity[] = [];
  for (const s of sources) {
    try {
      const a = await toActivity(s.name, await s.read(), csv.get(s.name.toLowerCase()));
      if (a) batch.push(a);
      else progress.skippedNoGps++;
    } catch (e) {
      progress.errors.push(e instanceof Error ? `${s.name} : ${e.message}` : String(e));
    }
    progress.done++;
    if (batch.length >= batchSize) {
      await onBatch(batch);
      batch = [];
    }
    onProgress({ ...progress, errors: [...progress.errors] });
  }
  if (batch.length) await onBatch(batch);
  return progress;
}
