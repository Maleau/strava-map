import { db } from "@/lib/db";
import { demoEnabled } from "@/lib/demo";
import { localEnabled } from "@/lib/local";
import { getAthleteId, handle } from "@/lib/session";
import { syncStatus } from "@/lib/sync";

export const GET = handle(async () => {
  const id = await getAthleteId();
  const [athlete] = id == null ? [] : await db()<{ id: number; firstname: string | null; lastname: string | null; profile_url: string | null; kind: "strava" | "local" | "demo" }[]>`
    select id, firstname, lastname, profile_url, kind from athletes where id = ${id}`;
  if (!athlete)
    return Response.json({
      athlete: null,
      demoAvailable: demoEnabled(),
      localAvailable: localEnabled(),
      stravaAvailable: !!process.env.STRAVA_CLIENT_ID,
    });
  return Response.json({
    athlete: { ...athlete, isDemo: athlete.kind === "demo" },
    sync: await syncStatus(athlete.id),
  });
});
