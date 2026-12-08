/**
 * Profil local (sans Strava) : un seul profil sur cette instance, pour un usage perso.
 * Activé par LOCAL_MODE=1. Avant de mettre le site en ligne, il faudra une vraie
 * authentification (sinon n'importe qui accède à ce profil).
 */
export const LOCAL_ATHLETE_ID = -2;

export function localEnabled() {
  return process.env.LOCAL_MODE === "1";
}
