import { db } from "@/lib/db";
import { handle, requireAthleteId } from "@/lib/session";
import { syncAthlete, syncStatus } from "@/lib/sync";

export const maxDuration = 300;

export const POST = handle(async (req: Request) => {
  const athleteId = await requireAthleteId();
  const full = new URL(req.url).searchParams.get("full") === "1";
  const [{ kind }] = await db()<{ kind: string }[]>`select kind from athletes where id = ${athleteId}`;
  const result =
    kind !== "strava"
      ? { imported: 0, detailed: 0, rateLimited: false }
      : await syncAthlete(athleteId, { full });
  return Response.json({ result, status: await syncStatus(athleteId) });
});
