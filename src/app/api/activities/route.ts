import { db } from "@/lib/db";
import { parseRange } from "@/lib/range";
import { handle, requireAthleteId } from "@/lib/session";

/** Activités (polyline encodée simplifiée) pour la heatmap. */
export const GET = handle(async (req: Request) => {
  const athleteId = await requireAthleteId();
  const url = new URL(req.url);
  const { from, to } = parseRange(url);
  const types = url.searchParams.get("types")?.split(",").filter(Boolean) ?? [];
  const sql = db();
  const rows = await sql<{ id: number; n: string | null; t: string; d: Date; m: number | null; p: string }[]>`
    select id, name n, sport_type t, start_date d, distance_m m, summary_polyline p from activities
    where athlete_id = ${athleteId} and summary_polyline is not null and summary_polyline <> ''
      ${from ? sql`and start_date >= ${from}` : sql``}
      ${to ? sql`and start_date < ${to}` : sql``}
      ${types.length ? sql`and sport_type = any(${types})` : sql``}
    order by start_date`;
  const [{ all_types }] = await sql<{ all_types: string[] | null }[]>`
    select array_agg(distinct sport_type order by sport_type) all_types from activities where athlete_id = ${athleteId}`;
  return Response.json({ activities: rows, types: all_types ?? [] });
});
