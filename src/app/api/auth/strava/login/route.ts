import { cookies } from "next/headers";
import { authorizeUrl } from "@/lib/strava";
import { handle } from "@/lib/session";

export const GET = handle(async () => {
  const state = crypto.randomUUID();
  (await cookies()).set("sm_oauth_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 });
  return Response.redirect(authorizeUrl(state), 302);
});
