import { gzipSync } from "node:zlib";
import { BlobReader, BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";
import { readActivities, type ImportActivity } from "@/lib/importer/archive";
import {
  lengthM,
  normalizeSport,
  parseActivityFile,
  parseCsv,
  parseGpx,
  parseStravaCsv,
  parseTcx,
  simplify,
  type LngLat,
} from "@/lib/importer/parse";
import { fit, gpx, tcx } from "./fixtures";

// ligne droite de 1 km vers l'est à Paris, un point tous les 10 m
const line: LngLat[] = Array.from({ length: 101 }, (_, i) => [2.35 + (i * 10) / 73_300, 48.87]);
const start = new Date("2025-06-01T07:30:00Z");

describe("parseurs", () => {
  it("GPX : points, date de départ, type, nom", () => {
    const t = parseGpx(gpx(line, start, { name: "Footing &amp; soleil", type: "running" }));
    expect(t.coords).toHaveLength(101);
    expect(t.coords[0]).toEqual(line[0]);
    expect(t.start).toEqual(start);
    expect(t.sport).toBe("running");
    expect(t.name).toBe("Footing & soleil");
  });

  it("GPX : attributs dans n'importe quel ordre, points sans heure", () => {
    const t = parseGpx(`<gpx><trk><trkseg><trkpt lat="48.1" lon="2.1"/><trkpt lat='48.2' lon='2.2'></trkpt></trkseg></trk></gpx>`);
    expect(t.coords).toEqual([[2.1, 48.1], [2.2, 48.2]]);
    expect(t.start).toBeNull();
  });

  it("TCX : ignore les points sans position", () => {
    const t = parseTcx(tcx(line, start));
    expect(t.coords).toHaveLength(101);
    expect(t.start).toEqual(start);
    expect(t.sport).toBe("Biking");
  });

  it("FIT : décode les positions (semi-cercles) et le sport", () => {
    const t = parseActivityFileSync(fit(line, start));
    return t.then((r) => {
      expect(r.coords).toHaveLength(101);
      expect(r.coords[50][0]).toBeCloseTo(line[50][0], 6);
      expect(r.coords[50][1]).toBeCloseTo(line[50][1], 6);
      expect(r.start).toEqual(start);
      expect(r.sport).toBe("running");
    });
  });

  it("décompresse les .gz", async () => {
    const t = await parseActivityFile("123.gpx.gz", gzipSync(gpx(line, start)));
    expect(t.coords).toHaveLength(101);
    const f = await parseActivityFile("456.fit.gz", gzipSync(fit(line, start)));
    expect(f.coords).toHaveLength(101);
  });

  it("normalise les types de sport (anglais, français, FIT)", () => {
    expect(normalizeSport("running")).toBe("Run");
    expect(normalizeSport("Course à pied")).toBe("Run");
    expect(normalizeSport("Vélo")).toBe("Ride");
    expect(normalizeSport("Ride")).toBe("Ride");
    expect(normalizeSport("Kitesurf")).toBe("Kitesurf");
    expect(normalizeSport(null)).toBe("Workout");
  });
});

const parseActivityFileSync = (bytes: Uint8Array) => parseActivityFile("x.fit", bytes);

describe("activities.csv", () => {
  it("gère guillemets, virgules et retours à la ligne", () => {
    expect(parseCsv('a,b\n"x, y","l1\nl2 ""q"""\n')).toEqual([["a", "b"], ["x, y", 'l1\nl2 "q"']]);
  });

  it("extrait id, nom, type, date et fichier", () => {
    const csv = `Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Relative Effort,Commute,Activity Private Note,Activity Gear,Filename
12345,"Jun 1, 2025, 7:30:00 AM","Footing, matin",Run,"Belle
sortie",3600,10.0,,,false,,,activities/12345.gpx
678,"Jun 2, 2025, 6:00:00 PM",Home trainer,Ride,,3600,0,,,false,,,`;
    const rows = parseStravaCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: 12345, name: "Footing, matin", type: "Run", filename: "activities/12345.gpx" });
    expect(rows[0].date?.getUTCDate()).toBe(1);
    expect(rows[1].filename).toBeNull();
  });
});

describe("simplification", () => {
  it("réduit une ligne droite à ses extrémités sans changer sa longueur", () => {
    const s = simplify(line, 2);
    expect(s).toHaveLength(2);
    expect(lengthM(s)).toBeCloseTo(lengthM(line), 0);
    expect(lengthM(line)).toBeGreaterThan(990);
    expect(lengthM(line)).toBeLessThan(1010);
  });

  it("garde un virage", () => {
    const corner: LngLat[] = [...line.slice(0, 51), ...Array.from({ length: 50 }, (_, i): LngLat => [line[50][0], 48.87 + ((i + 1) * 10) / 111_000])];
    expect(simplify(corner, 2)).toHaveLength(3);
  });
});

describe("archive Strava (.zip)", () => {
  async function makeExport() {
    const zip = new ZipWriter(new BlobWriter("application/zip"));
    await zip.add(
      "export_123/activities.csv",
      new TextReader(`Activity ID,Activity Date,Activity Name,Activity Type,Filename
111,"Jun 1, 2025, 7:30:00 AM",Footing,Run,activities/111.gpx
222,"Jun 2, 2025, 7:30:00 AM",Vélotaf,Ride,activities/222.fit.gz
333,"Jun 3, 2025, 7:30:00 AM",Rando,Hike,activities/333.tcx.gz
444,"Jun 4, 2025, 7:30:00 AM",Piscine,Swim,
555,"Jun 5, 2025, 7:30:00 AM",Tapis,Run,activities/555.gpx
`),
    );
    await zip.add("export_123/activities/111.gpx", new TextReader(gpx(line, start)));
    await zip.add("export_123/activities/222.fit.gz", new Uint8ArrayReader(gzipSync(fit(line, new Date("2025-06-02T07:30:00Z"), "cycling"))));
    await zip.add("export_123/activities/333.tcx.gz", new Uint8ArrayReader(gzipSync(tcx(line, new Date("2025-06-03T07:30:00Z"), "Other"))));
    // activité sans GPS (tapis) : fichier présent mais aucun point
    await zip.add("export_123/activities/555.gpx", new TextReader(`<gpx><trk><trkseg></trkseg></trk></gpx>`));
    await zip.add("export_123/activities/999.gpx", new TextReader("pas du xml"));
    await zip.add("export_123/media/photo.jpg", new Uint8ArrayReader(new Uint8Array(1000)));
    return new File([await zip.close()], "export_123.zip", { type: "application/zip" });
  }

  it("lit les activités, associe le CSV et ignore les médias", async () => {
    const batches: ImportActivity[][] = [];
    const progress = await readActivities([await makeExport()], async (b) => void batches.push(b), () => {}, 2);
    const all = batches.flat();
    expect(progress.total).toBe(5); // 111, 222, 333, 555, 999 (pas la photo)
    expect(all.map((a) => a.stravaId).sort()).toEqual([111, 222, 333]);
    const byId = Object.fromEntries(all.map((a) => [a.stravaId, a]));
    expect(byId[111]).toMatchObject({ name: "Footing", sport: "Run", start: start.toISOString() });
    expect(byId[222]).toMatchObject({ name: "Vélotaf", sport: "Ride", start: "2025-06-02T07:30:00.000Z" });
    expect(byId[333].sport).toBe("Hike"); // le type du CSV prime sur celui du fichier
    expect(byId[111].distanceM).toBeGreaterThan(990);
    expect(byId[111].detail).toHaveLength(2); // ligne droite simplifiée
    expect(progress.skippedNoGps).toBe(2); // 555 (tapis) et 999 (illisible, 0 point)
    expect(progress.errors).toHaveLength(0); // "pas du xml" : 0 point -> sans GPS, pas une erreur
    expect(batches.every((b) => b.length <= 2)).toBe(true);
  });

  it("accepte des fichiers GPX isolés (sans id Strava)", async () => {
    const file = new File([gpx(line, start, { type: "cycling" })], "sortie.gpx");
    const out: ImportActivity[] = [];
    await readActivities([file], async (b) => void out.push(...b), () => {});
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ stravaId: null, sport: "Ride", name: "Sortie" });
  });

  it("ouvre un zip via BlobReader (sanity check)", async () => {
    const { ZipReader } = await import("@zip.js/zip.js");
    const entries = await new ZipReader(new BlobReader(await makeExport())).getEntries();
    expect(entries.length).toBe(7);
  });
});
