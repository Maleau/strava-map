"use client";

import { useEffect, useState } from "react";

type Props = { demoAvailable: boolean; localAvailable: boolean; stravaAvailable: boolean };

export function Landing({ demoAvailable, localAvailable, stravaAvailable }: Props) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture de l'URL au montage
    setError(new URLSearchParams(window.location.search).get("error"));
  }, []);
  return (
    <main className="flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_top,#3b1a0a_0%,#0a0a0a_60%)] px-6">
      <div className="max-w-lg text-center">
        <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
          Toutes tes sorties, <span className="text-orange-500">sur une seule carte</span>
        </h1>
        <p className="mt-4 text-neutral-400">
          Vois ta heatmap sur la période de ton choix, puis choisis une zone (un bois, un arrondissement…) ou dessine la
          tienne pour savoir quel pourcentage de ses rues et chemins tu as déjà parcouru.
        </p>
        {error && <p className="mt-4 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <div className="mt-8 flex flex-col items-center gap-3">
          {localAvailable && (
            <a
              href="/api/auth/local"
              className="rounded-lg bg-orange-600 px-6 py-3 font-semibold text-white shadow-lg shadow-orange-900/40 hover:bg-orange-500"
            >
              Importer mon export Strava
            </a>
          )}
          {stravaAvailable && (
            <a
              href="/api/auth/strava/login"
              className={
                localAvailable
                  ? "rounded-lg border border-white/20 px-5 py-2.5 text-sm text-white hover:bg-white/10"
                  : "rounded-lg bg-orange-600 px-6 py-3 font-semibold text-white hover:bg-orange-500"
              }
            >
              Se connecter avec Strava
              {localAvailable && <span className="ml-1 text-neutral-400">(abonnement Strava requis)</span>}
            </a>
          )}
          {demoAvailable && (
            <a href="/api/auth/demo" className="text-sm text-neutral-400 underline-offset-4 hover:text-white hover:underline">
              Essayer avec des données de démo
            </a>
          )}
          {!localAvailable && !stravaAvailable && !demoAvailable && (
            <p className="text-sm text-neutral-500">Aucun mode de connexion configuré (voir le README).</p>
          )}
        </div>
        <p className="mt-10 text-xs text-neutral-600">Compatible avec Strava · Données cartographiques © OpenStreetMap</p>
      </div>
    </main>
  );
}
