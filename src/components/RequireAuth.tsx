"use client";

import { Landing } from "./Landing";
import { useMe } from "./MeProvider";

/** Affiche la page d'accueil tant que l'utilisateur n'est pas connecté. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  if (!me) return <div className="flex flex-1 items-center justify-center text-neutral-500">Chargement…</div>;
  if (!me.athlete) return <Landing demoAvailable={me.demoAvailable} localAvailable={me.localAvailable} stravaAvailable={me.stravaAvailable} />;
  return <>{children}</>;
}
