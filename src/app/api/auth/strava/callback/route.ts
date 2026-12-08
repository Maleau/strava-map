import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exchangeCode } from "@/lib/strava";
import { setSession } from "@/lib/session";

function back(req: NextRequest, error?: string) {
  const u = new URL("/", req.nextUrl.origin);
  if (error) u.searchParams.set("error", error);
  return Response.redirect(u, 302);
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const jar = await cookies();
  const expected = jar.get("sm_oauth_state")?.value;
  jar.delete("sm_oauth_state");
  if (p.get("error")) return back(req, "Connexion Strava annulée");
  if (!expected || p.get("state") !== expected) return back(req, "État OAuth invalide, réessaie");
  const scope = p.get("scope") ?? "";
  if (!scope.includes("activity:read_all") && !scope.includes("activity:read"))
    return back(req, "Autorise l'accès à tes activités pour voir ta carte");
  const code = p.get("code");
  if (!code) return back(req, "Code OAuth manquant");
  try {
    const t = await exchangeCode(code);
    const a = t.athlete;
    if (!a) return back(req, "Réponse Strava inattendue");
    await db()`
      insert into athletes (id, firstname, lastname, profile_url, access_token, refresh_token, token_expires_at)
      values (${a.id}, ${a.firstname ?? null}, ${a.lastname ?? null}, ${a.profile ?? null},
              ${t.access_token}, ${t.refresh_token}, to_timestamp(${t.expires_at}))
      on conflict (id) do update set firstname = excluded.firstname, lastname = excluded.lastname,
        profile_url = excluded.profile_url, access_token = excluded.access_token,
        refresh_token = excluded.refresh_token, token_expires_at = excluded.token_expires_at`;
    await setSession(a.id);
    return back(req);
  } catch (e) {
    console.error(e);
    return back(req, "Échec de la connexion Strava");
  }
}
