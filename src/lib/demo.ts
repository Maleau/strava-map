/** Athlète fictif pour tester sans compte Strava (DEMO_MODE=1, hors production). */
export const DEMO_ATHLETE_ID = -1;

export function demoEnabled() {
  return process.env.DEMO_MODE === "1" && process.env.NODE_ENV !== "production";
}
