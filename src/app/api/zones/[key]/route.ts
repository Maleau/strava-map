import { after, type NextRequest } from "next/server";
import { parseHitFilter } from "@/lib/range";
import { handle, requireAthleteId } from "@/lib/session";
import {
  buildZone,
  deleteCustomZone,
  ensureCatalogZone,
  ensureMatched,
  getZoneForAthlete,
  zoneCompletion,
  zoneGeometry,
} from "@/lib/zones";

export const maxDuration = 300;

async function resolve(key: string, athleteId: number) {
  return /^\d+$/.test(key) ? getZoneForAthlete(Number(key), athleteId) : ensureCatalogZone(key);
}

/**
 * Détail d'une zone. Construit le réseau OSM au premier accès (peut prendre ~30 s).
 * ?fields=stats pour ne renvoyer que la complétion (changement de dates / sports) ; ?types=Run,Ride pour filtrer par sport ; ?acts=only:… / except:… pour choisir des activités.
 */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/zones/[key]">) => {
  const athleteId = await requireAthleteId();
  const zone = await resolve((await ctx.params).key, athleteId);
  if (zone.status !== "ready") {
    const retry = req.nextUrl.searchParams.get("retry") === "1";
    // Construction en tâche de fond ; le client relance la requête jusqu'à "ready".
    // (buildZone ne fait rien si une autre requête construit déjà la zone)
    if (zone.status === "pending" || (zone.status === "error" && retry) || zone.status === "building")
      after(() => buildZone(zone.id).catch((e) => console.error("buildZone", zone.id, e)));
    const status = zone.status === "error" && !retry ? "error" : "building";
    return Response.json({ zone: { id: zone.id, name: zone.name, kind: zone.kind, status, error: status === "error" ? zone.error : null } });
  }
  await ensureMatched(zone.id, athleteId);
  const statsOnly = req.nextUrl.searchParams.get("fields") === "stats";
  const [stats, geometry] = await Promise.all([
    zoneCompletion(zone.id, athleteId, parseHitFilter(req.nextUrl)),
    statsOnly ? null : zoneGeometry(zone.id),
  ]);
  return Response.json({
    zone: { id: zone.id, slug: zone.slug, name: zone.name, kind: zone.kind, status: zone.status },
    ...stats,
    ...(geometry ?? {}),
  });
});

export const DELETE = handle(async (_req: NextRequest, ctx: RouteContext<"/api/zones/[key]">) => {
  const athleteId = await requireAthleteId();
  const { key } = await ctx.params;
  await deleteCustomZone(Number(key), athleteId);
  return Response.json({ ok: true });
});
