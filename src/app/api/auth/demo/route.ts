import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { DEMO_ATHLETE_ID, demoEnabled } from "@/lib/demo";
import { setSession } from "@/lib/session";

export async function GET(req: NextRequest) {
  await connection(); // toujours évaluée à la requête
  if (!demoEnabled()) return new Response("Not found", { status: 404 });
  await db()`
    insert into athletes (id, firstname, lastname, access_token, refresh_token, token_expires_at, backfill_done)
    values (${DEMO_ATHLETE_ID}, 'Démo', null, 'demo', 'demo', now() + interval '100 years', true)
    on conflict (id) do nothing`;
  await setSession(DEMO_ATHLETE_ID);
  return Response.redirect(new URL("/", req.nextUrl.origin), 302);
}
