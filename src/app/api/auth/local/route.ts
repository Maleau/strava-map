import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { LOCAL_ATHLETE_ID, localEnabled } from "@/lib/local";
import { setSession } from "@/lib/session";

export async function GET(req: NextRequest) {
  await connection();
  if (!localEnabled()) return new Response("Not found", { status: 404 });
  await db()`
    insert into athletes (id, firstname, kind, backfill_done) values (${LOCAL_ATHLETE_ID}, 'Moi', 'local', true)
    on conflict (id) do nothing`;
  await setSession(LOCAL_ATHLETE_ID);
  return Response.redirect(new URL("/import", req.nextUrl.origin), 302);
}
