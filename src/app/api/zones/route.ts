import { z } from "zod";
import { parseRange } from "@/lib/range";
import { handle, HttpError, requireAthleteId } from "@/lib/session";
import { createCustomZone, listZones } from "@/lib/zones";

export const GET = handle(async (req: Request) => {
  const athleteId = await requireAthleteId();
  return Response.json(await listZones(athleteId, parseRange(new URL(req.url))));
});

const ring = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(4);
const body = z.object({
  name: z.string().trim().min(1).max(80),
  polygon: z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(1) }),
});

export const POST = handle(async (req: Request) => {
  const athleteId = await requireAthleteId();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Nom ou polygone invalide");
  const zone = await createCustomZone(athleteId, parsed.data.name, parsed.data.polygon);
  return Response.json({ id: zone.id }, { status: 201 });
});
