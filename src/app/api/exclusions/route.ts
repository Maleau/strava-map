import { z } from "zod";
import { handle, HttpError, requireAthleteId } from "@/lib/session";
import { setWayExcluded } from "@/lib/zones";

const body = z.object({
  wayId: z.number().int(),
  excluded: z.boolean(),
  name: z.string().max(200).nullable().optional(),
});

/** Marquer une voie comme inaccessible (privée, fermée…) ou la rétablir. */
export const POST = handle(async (req: Request) => {
  const athleteId = await requireAthleteId();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Requête invalide");
  await setWayExcluded(athleteId, parsed.data.wayId, parsed.data.excluded, parsed.data.name ?? null);
  return Response.json({ ok: true });
});
