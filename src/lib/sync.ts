import { db } from "./db";
import { getAccessToken, getLatLngStream, listActivities, RateLimitError } from "./strava";
import { decodePolyline, matchHits, setTrack } from "./tracks";

export type SyncResult = {
  imported: number;
  detailed: number;
  rateLimited: boolean;
  retryAfterSec?: number;
};

/**
 * 1. Importe les nouvelles activités (liste paginée, tracé simplifié).
 * 2. Récupère le tracé GPS complet d'au plus `detailBudget` activités
 *    (1 requête chacune : Strava limite à ~100 req / 15 min et ~1000 / jour).
 */
export async function syncAthlete(athleteId: number, { detailBudget = 60, full = false } = {}): Promise<SyncResult> {
  const sql = db();
  const token = await getAccessToken(athleteId);
  const result: SyncResult = { imported: 0, detailed: 0, rateLimited: false };

  try {
    // Tant que l'historique complet n'a pas été importé une fois, on repagine tout
    // (une interruption par rate-limit ne doit pas laisser de trous).
    const [{ last, backfill_done }] = await sql<{ last: Date | null; backfill_done: boolean }[]>`
      select (select max(start_date) from activities where athlete_id = ${athleteId}) last, backfill_done
      from athletes where id = ${athleteId}`;
    const after = !full && backfill_done && last ? Math.floor(last.getTime() / 1000) : undefined;
    for (let page = 1; ; page++) {
      const acts = await listActivities(token, page, after);
      const newIds: number[] = [];
      for (const a of acts) {
        const [row] = await sql<{ id: number; inserted: boolean }[]>`
          insert into activities (id, athlete_id, name, sport_type, start_date, distance_m, summary_polyline)
          values (${a.id}, ${athleteId}, ${a.name}, ${a.sport_type ?? a.type}, ${a.start_date}, ${a.distance}, ${a.map?.summary_polyline ?? null})
          on conflict (id) do update set name = excluded.name, sport_type = excluded.sport_type
          returning id, (xmax = 0) as inserted`;
        if (row.inserted) {
          await setTrack(sql, a.id, decodePolyline(a.map?.summary_polyline), false);
          newIds.push(a.id);
        }
      }
      result.imported += newIds.length;
      if (newIds.length) await matchHits({ athleteId, activityIds: newIds });
      if (acts.length < 200) break;
    }
    await sql`update athletes set last_synced_at = now(), backfill_done = true where id = ${athleteId}`;

    const pending = await sql<{ id: number }[]>`
      select id from activities
      where athlete_id = ${athleteId} and not streams_fetched and summary_polyline is not null and summary_polyline <> ''
      order by start_date desc limit ${detailBudget}`;
    for (const { id } of pending) {
      const stream = await getLatLngStream(token, id);
      if (stream && stream.length >= 2) {
        await setTrack(sql, id, stream.map(([lat, lng]) => [lng, lat]), true);
        await matchHits({ athleteId, activityIds: [id] });
      }
      await sql`update activities set streams_fetched = true where id = ${id}`;
      result.detailed++;
    }
  } catch (e) {
    if (!(e instanceof RateLimitError)) throw e;
    result.rateLimited = true;
    result.retryAfterSec = e.retryAfterSec;
  }
  return result;
}

export async function syncStatus(athleteId: number) {
  const [s] = await db()<{ total: number; with_gps: number; detailed: number; last_synced_at: Date | null }[]>`
    select count(*)::int total,
      count(*) filter (where track is not null)::int with_gps,
      count(*) filter (where streams_fetched or summary_polyline is null or summary_polyline = '')::int detailed,
      (select last_synced_at from athletes where id = ${athleteId}) last_synced_at
    from activities where athlete_id = ${athleteId}`;
  return s;
}
