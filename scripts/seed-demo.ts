/**
 * Données de démo : un athlète fictif (DEMO_ATHLETE_ID) avec des activités qui
 * suivent de vraies voies OSM du bois de Vincennes et du 10e arrondissement.
 * Usage : npm run db:seed-demo   (puis /api/auth/demo avec DEMO_MODE=1)
 */
import polyline from "@mapbox/polyline";
import { db } from "../src/lib/db";
import { DEMO_ATHLETE_ID } from "../src/lib/demo";
import { setTrack } from "../src/lib/tracks";
import { buildZone, ensureCatalogZone } from "../src/lib/zones";

// PRNG déterministe pour des démos reproductibles
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);

type Way = { id: number; coords: [number, number][] };

async function waysOf(zoneId: number): Promise<Way[]> {
  const rows = await db()<{ id: number; gj: string }[]>`
    select osm_way_id id, st_asgeojson(st_linemerge(st_collect(geom::geometry order by id))) gj
    from segments where zone_id = ${zoneId} group by osm_way_id`;
  return rows.flatMap((r) => {
    const g = JSON.parse(r.gj);
    const lines: [number, number][][] = g.type === "LineString" ? [g.coordinates] : g.coordinates;
    return lines.map((coords) => ({ id: r.id, coords }));
  });
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 1.5);

/** Enchaîne des voies proches les unes des autres en un tracé plausible. */
function makeTrack(ways: Way[], count: number): [number, number][] {
  const pool = [...ways];
  let cur = pool.splice(Math.floor(rand() * pool.length), 1)[0];
  const track: [number, number][] = [...cur.coords];
  for (let i = 1; i < count && pool.length; i++) {
    const end = track[track.length - 1];
    let best = 0;
    let bestD = Infinity;
    let reverse = false;
    pool.forEach((w, j) => {
      const d0 = dist(end, w.coords[0]);
      const d1 = dist(end, w.coords[w.coords.length - 1]);
      if (Math.min(d0, d1) < bestD) [best, bestD, reverse] = [j, Math.min(d0, d1), d1 < d0];
    });
    cur = pool.splice(best, 1)[0];
    track.push(...(reverse ? [...cur.coords].reverse() : cur.coords));
  }
  return track;
}

async function main() {
  const sql = db();
  await sql`
    insert into athletes (id, firstname, access_token, refresh_token, token_expires_at, backfill_done)
    values (${DEMO_ATHLETE_ID}, 'Démo', 'demo', 'demo', now() + interval '100 years', true)
    on conflict (id) do nothing`;
  await sql`delete from activities where athlete_id = ${DEMO_ATHLETE_ID}`;
  await sql`delete from zone_matches where athlete_id = ${DEMO_ATHLETE_ID}`;

  const plan = [
    { slug: "bois-de-vincennes", activities: 45, waysPer: 18, type: "Run" },
    { slug: "paris-10", activities: 25, waysPer: 22, type: "Ride" },
  ];
  let actId = 9_000_000_000;
  for (const p of plan) {
    let zone = await ensureCatalogZone(p.slug);
    if (zone.status !== "ready") {
      console.log(`Construction du réseau ${zone.name}…`);
      await sql`update zones set status = 'pending' where id = ${zone.id} and status <> 'ready'`;
      await buildZone(zone.id);
      zone = await ensureCatalogZone(p.slug);
    }
    const ways = await waysOf(zone.id);
    console.log(`${zone.name}: ${ways.length} voies, ${(zone.total_length_m! / 1000).toFixed(1)} km`);
    for (let i = 0; i < p.activities; i++) {
      const track = makeTrack(ways, p.waysPer);
      // réparties de janvier 2024 à novembre 2026
      const date = new Date(Date.UTC(2024, 0, 1) + rand() * (Date.UTC(2026, 10, 30) - Date.UTC(2024, 0, 1)));
      const id = actId++;
      await sql`
        insert into activities (id, athlete_id, name, sport_type, start_date, distance_m, summary_polyline, streams_fetched)
        values (${id}, ${DEMO_ATHLETE_ID}, ${`${p.type === "Run" ? "Course" : "Vélo"} démo ${i + 1}`}, ${p.type}, ${date},
                0, ${polyline.encode(track.map(([lng, lat]) => [lat, lng]))}, true)`;
      await setTrack(sql, id, track, true);
    }
  }
  await sql`update activities a set distance_m = st_length(a.track) where athlete_id = ${DEMO_ATHLETE_ID}`;
  console.log("Démo prête : connecte-toi via /api/auth/demo (DEMO_MODE=1).");
  await sql.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
