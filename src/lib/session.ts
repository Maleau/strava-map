import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { HttpError } from "./errors";

export { HttpError };

const COOKIE = "sm_session";
const MAX_AGE = 60 * 60 * 24 * 60; // 60 jours

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET manquant ou trop court");
  return new TextEncoder().encode(s);
}

export async function setSession(athleteId: number) {
  const token = await new SignJWT({ sub: String(athleteId) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

/** Id Strava de l'athlète connecté, ou null. */
export async function getAthleteId(): Promise<number | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const id = Number(payload.sub);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}


export async function requireAthleteId(): Promise<number> {
  const id = await getAthleteId();
  if (id == null) throw new HttpError(401, "Non connecté");
  return id;
}

/** Enveloppe un handler pour transformer les erreurs en réponses JSON. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      unstable_rethrow(e); // laisse passer les signaux internes de Next (prerender, redirect…)
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: e instanceof Error ? e.message : "Erreur interne" }, { status: 500 });
    }
  };
}
