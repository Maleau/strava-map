/**
 * Test d'intégration du matching tronçons <-> tracés, sur la base Postgres/PostGIS
 * (DATABASE_URL). Utilise un athlète et une zone de test, nettoyés à la fin.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setTrack } from "@/lib/tracks";
import { ensureMatched, zoneCompletion } from "@/lib/zones";

const ATHLETE = -999;
const hasDb = !!process.env.DATABASE_URL;

// ~1 m en degrés autour de Paris
const M_LAT = 1 / 111_320;
const M_LON = 1 / (111_320 * Math.cos((48.85 * Math.PI) / 180));
const pt = (xm: number, ym: number): [number, number] => [2.35 + xm * M_LON, 48.85 + ym * M_LAT];

describe.runIf(hasDb)("matching", () => {
  let zoneId: number;
  const sql = hasDb ? db() : (null as never);

  async function addActivity(id: number, date: string, coords: [number, number][]) {
    await sql`insert into activities (id, athlete_id, sport_type, start_date) values (${id}, ${ATHLETE}, 'Run', ${date})`;
    await setTrack(sql, id, coords, true);
  }

  beforeAll(async () => {
    await sql`delete from zones where name = '__test__'`;
    await sql`delete from athletes where id = ${ATHLETE}`;
    await sql`insert into athletes (id, access_token, refresh_token, token_expires_at) values (${ATHLETE}, 'x', 'x', now())`;
    // 3 rues de 200 m : "Est-Ouest" (y=0), "Parallèle" (y=35 m), "Nord-Sud" (x=100, perpendiculaire)
    const [z] = await sql<{ id: number }[]>`
      insert into zones (name, kind, owner_athlete_id, status) values ('__test__', 'custom', ${ATHLETE}, 'ready') returning id`;
    zoneId = z.id;
    const streets: [string, [number, number][]][] = [
      ["Est-Ouest", [pt(0, 0), pt(200, 0)]],
      ["Parallèle", [pt(0, 35), pt(200, 35)]],
      ["Nord-Sud", [pt(100, -100), pt(100, 100)]],
    ];
    for (const [name, line] of streets) {
      const gj = JSON.stringify({ type: "LineString", coordinates: line });
      await sql`
        insert into segments (zone_id, name, geom, length_m)
        select ${zoneId}, ${name}, s::geography, st_length(s::geography)
        from (select st_setsrid(st_geomfromgeojson(${gj}::text), 4326) g) x,
             generate_series(0, 7) i, lateral (select st_linesubstring(g, i / 8.0, (i + 1) / 8.0) s) y`;
    }
    // Activité 1 (2025) : longe la rue Est-Ouest à 8 m (bruit GPS) d'un bout à l'autre
    await addActivity(-1001, "2025-03-01", [pt(-5, 8), pt(205, 8)]);
    // Activité 2 (2026) : traverse la rue Est-Ouest en suivant la Nord-Sud sur sa moitié nord
    await addActivity(-1002, "2026-03-01", [pt(100, -10), pt(100, 100)]);
    await ensureMatched(zoneId, ATHLETE);
  });

  afterAll(async () => {
    if (!hasDb) return;
    await sql`delete from zones where id = ${zoneId}`;
    await sql`delete from athletes where id = ${ATHLETE}`;
  });

  const byName = async (range = {}) => {
    const { streets, completion } = await zoneCompletion(zoneId, ATHLETE, range);
    return { pct: completion.pct, s: Object.fromEntries(streets.map((s) => [s.name, s.doneM / s.totalM])) };
  };

  it("compte une rue longée avec un écart GPS de quelques mètres", async () => {
    expect((await byName()).s["Est-Ouest"]).toBeCloseTo(1, 1);
  });

  it("ne compte pas une rue parallèle à 35 m", async () => {
    expect((await byName()).s["Parallèle"]).toBe(0);
  });

  it("compte seulement la partie parcourue d'une rue, pas les tronçons juste croisés", async () => {
    const ns = (await byName()).s["Nord-Sud"];
    // moitié nord parcourue (4/8 tronçons) ; la moitié sud (dont le tronçon touchant le croisement) non
    expect(ns).toBeGreaterThan(0.4);
    expect(ns).toBeLessThan(0.6);
  });

  it("filtre par plage de dates", async () => {
    const only2025 = await byName({ from: new Date("2025-01-01"), to: new Date("2026-01-01") });
    expect(only2025.s["Est-Ouest"]).toBeCloseTo(1, 1);
    expect(only2025.s["Nord-Sud"]).toBe(0);
    const all = await byName();
    expect(all.pct).toBeGreaterThan(only2025.pct);
  });
});
