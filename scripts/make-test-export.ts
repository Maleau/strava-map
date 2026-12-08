/** Génère une fausse archive Strava (.zip) sur de vraies voies déjà en base. Usage : tsx scripts/make-test-export.ts out.zip */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { db } from "../src/lib/db";
import { fit, gpx, tcx } from "../tests/fixtures";

type L = [number, number][];
let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const d = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 1.5);

(async () => {
  const sql = db();
  const rows = await sql<{ gj: string }[]>`select st_asgeojson(st_linemerge(st_collect(s.geom::geometry order by s.id))) gj
    from segments s join zones z on z.id = s.zone_id where z.slug in ('paris-10', 'buttes-chaumont', 'bois-de-vincennes') group by s.zone_id, osm_way_id`;
  const ways: L[] = rows.flatMap((r) => { const g = JSON.parse(r.gj); return g.type === "LineString" ? [g.coordinates] : g.coordinates; });
  const track = (n: number): L => {
    const pool = [...ways]; const t: L = [...pool.splice(Math.floor(rand() * pool.length), 1)[0]];
    for (let i = 1; i < n; i++) { const e = t[t.length - 1]; let bi = 0, bd = Infinity, rev = false;
      pool.forEach((w, j) => { const d0 = d(e, w[0]), d1 = d(e, w[w.length - 1]); if (Math.min(d0, d1) < bd) [bi, bd, rev] = [j, Math.min(d0, d1), d1 < d0]; });
      const w = pool.splice(bi, 1)[0]; t.push(...(rev ? [...w].reverse() : w)); }
    return t;
  };
  const zip = new ZipWriter(new BlobWriter("application/zip"));
  let csv = "Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Filename\n";
  for (let i = 0; i < 40; i++) {
    const id = 15_000_000_000 + i;
    const date = new Date(Date.UTC(2024, 0, 1) + rand() * (Date.UTC(2026, 10, 30) - Date.UTC(2024, 0, 1)));
    const t = track(14);
    const kind = i % 3;
    const type = kind === 1 ? "Ride" : "Run";
    const file = kind === 0 ? `activities/${id}.gpx` : kind === 1 ? `activities/${id}.fit.gz` : `activities/${id}.tcx.gz`;
    const data = kind === 0 ? new TextReader(gpx(t, date)) : kind === 1 ? new Uint8ArrayReader(gzipSync(fit(t, date, "cycling"))) : new Uint8ArrayReader(gzipSync(tcx(t, date, "Running")));
    await zip.add(`export_42/${file}`, data);
    const fmt = date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "UTC" });
    csv += `${id},"${fmt}","${type === "Run" ? "Course" : "Vélo"} n°${i + 1}",${type},"Sortie, avec ""guillemets""\net retour ligne",3600,10.0,${file}\n`;
  }
  csv += `15999999999,"Jan 3, 2025, 6:00:00 PM",Piscine,Swim,,1800,1.5,\n`;
  await zip.add("export_42/activities.csv", new TextReader(csv));
  await zip.add("export_42/media/IMG_0001.jpg", new Uint8ArrayReader(new Uint8Array(200_000)));
  writeFileSync(process.argv[2], new Uint8Array(await (await zip.close()).arrayBuffer()));
  console.log("ok", ways.length, "voies");
  await sql.end();
})();
