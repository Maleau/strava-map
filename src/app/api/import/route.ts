import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { handle, HttpError, requireAthleteId } from "@/lib/session";
import { matchHits, setTrack } from "@/lib/tracks";

export const maxDuration = 120;

const coord = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const activity = z.object({
  stravaId: z.number().int().positive().nullable(),
  name: z.string().max(300).nullable(),
  sport: z.string().min(1).max(60),
  start: z.iso.datetime({ offset: true }),
  distanceM: z.number().nonnegative(),
  detail: z.array(coord).min(2).max(200_000),
  summary: z.string().max(2_000_000),
});
const body = z.object({ activities: z.array(activity).min(1).max(50) });

/** Id stable pour une activité sans id Strava (fichier isolé) : négatif, dérivé de l'athlète + début. */
function localActivityId(athleteId: number, start: string, firstCoord: [number, number]) {
  const h = createHash("sha256").update(`${athleteId}|${start}|${firstCoord.join(",")}`).digest();
  return -(h.readUIntBE(0, 6) + 1); // 48 bits : tient dans un entier JS sûr
}

/** Reçoit un lot d'activités lues côté navigateur (export Strava ou GPX/FIT/TCX). */
export const POST = handle(async (req: Request) => {
  const athleteId = await requireAthleteId();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, `Lot invalide : ${parsed.error.issues[0]?.message}`);
  const sql = db();
  const newIds: number[] = [];
  let duplicates = 0;
  for (const a of parsed.data.activities) {
    const id = a.stravaId ?? localActivityId(athleteId, a.start, a.detail[0]);
    const [row] = await sql<{ id: number }[]>`
      insert into activities (id, athlete_id, name, sport_type, start_date, distance_m, summary_polyline, streams_fetched, source)
      values (${id}, ${athleteId}, ${a.name}, ${a.sport}, ${a.start}, ${a.distanceM}, ${a.summary}, true,
              ${a.stravaId ? "export" : "file"})
      on conflict (id) do nothing
      returning id`;
    if (!row) {
      // déjà importée (ou déjà synchronisée via l'API) : si on n'avait que le tracé simplifié, on le remplace
      const [existing] = await sql<{ athlete_id: number; track_detailed: boolean }[]>`
        select athlete_id, track_detailed from activities where id = ${id}`;
      if (existing?.athlete_id === athleteId && !existing.track_detailed) {
        await sql`update activities set streams_fetched = true where id = ${id}`;
        await setTrack(sql, id, a.detail, true);
        newIds.push(id);
      } else duplicates++;
      continue;
    }
    await setTrack(sql, id, a.detail, true);
    newIds.push(id);
  }
  if (newIds.length) await matchHits({ athleteId, activityIds: newIds });
  return Response.json({ imported: newIds.length, duplicates });
});
