import { db } from "./db";
import { HttpError } from "./errors";

const API = "https://www.strava.com/api/v3";
const OAUTH = "https://www.strava.com/oauth";
export const STRAVA_SCOPE = "read,activity:read_all";

export type StravaTokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch s
  athlete?: { id: number; firstname?: string; lastname?: string; profile?: string };
};

export type StravaActivity = {
  id: number;
  name: string;
  sport_type?: string;
  type: string;
  start_date: string;
  distance: number;
  map?: { summary_polyline?: string | null };
};

export class RateLimitError extends Error {
  constructor(public retryAfterSec: number) {
    super("Limite de requêtes Strava atteinte");
  }
}

function clientCreds() {
  const client_id = process.env.STRAVA_CLIENT_ID;
  const client_secret = process.env.STRAVA_CLIENT_SECRET;
  if (!client_id || !client_secret) throw new HttpError(500, "STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET manquants");
  return { client_id, client_secret };
}

export function authorizeUrl(state: string) {
  const { client_id } = clientCreds();
  const u = new URL(`${OAUTH}/authorize`);
  u.searchParams.set("client_id", client_id);
  u.searchParams.set("redirect_uri", `${process.env.APP_URL ?? "http://localhost:3000"}/api/auth/strava/callback`);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("approval_prompt", "auto");
  u.searchParams.set("scope", STRAVA_SCOPE);
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<StravaTokenResponse> {
  const res = await fetch(`${OAUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...clientCreds(), ...body }),
  });
  if (!res.ok) throw new HttpError(502, `Strava OAuth: ${res.status} ${await res.text()}`);
  return res.json();
}

export function exchangeCode(code: string) {
  return tokenRequest({ code, grant_type: "authorization_code" });
}

/** Renvoie un access token valide pour l'athlète (rafraîchi si besoin). */
export async function getAccessToken(athleteId: number): Promise<string> {
  const sql = db();
  const [a] = await sql<{ access_token: string; refresh_token: string; token_expires_at: Date }[]>`
    select access_token, refresh_token, token_expires_at from athletes where id = ${athleteId}`;
  if (!a) throw new HttpError(401, "Athlète inconnu");
  if (a.token_expires_at.getTime() - Date.now() > 5 * 60_000) return a.access_token;
  const t = await tokenRequest({ refresh_token: a.refresh_token, grant_type: "refresh_token" });
  await sql`update athletes set access_token = ${t.access_token}, refresh_token = ${t.refresh_token},
    token_expires_at = to_timestamp(${t.expires_at}) where id = ${athleteId}`;
  return t.access_token;
}

/** Calcule l'attente avant la prochaine fenêtre (15 min ou minuit UTC). */
function retryAfter(res: Response): number {
  const limit = (res.headers.get("x-readratelimit-limit") ?? res.headers.get("x-ratelimit-limit") ?? "").split(",").map(Number);
  const usage = (res.headers.get("x-readratelimit-usage") ?? res.headers.get("x-ratelimit-usage") ?? "").split(",").map(Number);
  const now = new Date();
  if (limit.length === 2 && usage[1] >= limit[1]) {
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    return Math.ceil((midnight - now.getTime()) / 1000);
  }
  const mins = now.getUTCMinutes();
  return (15 - (mins % 15)) * 60 - now.getUTCSeconds();
}

async function apiGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 429) throw new RateLimitError(retryAfter(res));
  if (res.status === 404) throw new HttpError(404, `Strava: ${path} introuvable`);
  if (!res.ok) throw new HttpError(502, `Strava ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

export function listActivities(token: string, page: number, after?: number) {
  const q = new URLSearchParams({ per_page: "200", page: String(page) });
  if (after) q.set("after", String(after));
  return apiGet<StravaActivity[]>(token, `/athlete/activities?${q}`);
}

/** Tracé GPS complet [lat, lng][] d'une activité, ou null si absent. */
export async function getLatLngStream(token: string, activityId: number): Promise<[number, number][] | null> {
  try {
    const s = await apiGet<{ latlng?: { data: [number, number][] } }>(
      token,
      `/activities/${activityId}/streams?keys=latlng&key_by_type=true`,
    );
    return s.latlng?.data ?? null;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}
