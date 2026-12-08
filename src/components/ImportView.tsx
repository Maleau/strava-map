"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/client";
import type { ImportActivity, ImportProgress } from "@/lib/importer/archive";
import { useMe } from "./MeProvider";

type State =
  | { phase: "idle" }
  | { phase: "running"; progress: ImportProgress; imported: number; duplicates: number }
  | { phase: "done"; progress: ImportProgress; imported: number; duplicates: number }
  | { phase: "error"; message: string };

export function ImportView() {
  const { refresh } = useMe();
  const [state, setState] = useState<State>({ phase: "idle" });
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async (files: File[]) => {
    if (!files.length) return;
    let imported = 0;
    let duplicates = 0;
    let progress: ImportProgress = { done: 0, total: 0, skippedNoGps: 0, errors: [] };
    setState({ phase: "running", progress, imported, duplicates });
    try {
      // chargé à la demande : lecteurs zip/FIT uniquement sur cette page
      const { readActivities } = await import("@/lib/importer/archive");
      progress = await readActivities(
        files,
        async (batch: ImportActivity[]) => {
          const r = await api<{ imported: number; duplicates: number }>("/api/import", {
            method: "POST",
            body: JSON.stringify({ activities: batch }),
          });
          imported += r.imported;
          duplicates += r.duplicates;
        },
        (p) => {
          progress = p;
          setState({ phase: "running", progress: p, imported, duplicates });
        },
      );
      setState({ phase: "done", progress, imported, duplicates });
      await refresh();
      window.dispatchEvent(new Event("activities-updated"));
    } catch (e) {
      setState({ phase: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const running = state.phase === "running";

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-8 px-4 py-10">
        <div>
          <h1 className="text-2xl font-bold">Importer mes activités</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Dépose ton export Strava (.zip) ou des fichiers GPX, FIT ou TCX. Les fichiers sont lus dans ton navigateur et seuls
            les tracés sont envoyés : les photos de l&apos;export ne sont pas transférées. Les activités déjà importées sont
            ignorées, tu peux donc réimporter un export plus récent sans risque.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!running) run([...e.dataTransfer.files]);
          }}
          onClick={() => !running && input.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-14 text-center transition ${
            dragOver ? "border-orange-500 bg-orange-500/10" : "border-white/15 hover:border-white/30 hover:bg-white/[0.03]"
          } ${running ? "pointer-events-none opacity-60" : ""}`}
        >
          <span className="text-3xl">⇪</span>
          <span className="font-medium">Glisse ton fichier ici ou clique pour choisir</span>
          <span className="text-xs text-neutral-500">.zip (export Strava), .gpx, .fit, .tcx (y compris .gz)</span>
          <input
            ref={input}
            type="file"
            multiple
            accept=".zip,.gpx,.fit,.tcx,.gz"
            className="hidden"
            onChange={(e) => {
              run([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </div>

        {(state.phase === "running" || state.phase === "done") && (
          <section className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-5 text-sm">
            <div className="flex justify-between">
              <span>{state.phase === "running" ? (state.progress.total ? "Import en cours…" : "Ouverture de l'archive…") : "Import terminé"}</span>
              <span className="tabular-nums text-neutral-400">
                {state.progress.done} / {state.progress.total} fichiers
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-orange-500 transition-all"
                style={{ width: `${state.progress.total ? (100 * state.progress.done) / state.progress.total : 0}%` }}
              />
            </div>
            <ul className="space-y-1 text-neutral-300">
              <li>✅ {state.imported} activité(s) importée(s)</li>
              {state.duplicates > 0 && <li>↩︎ {state.duplicates} déjà présente(s), ignorée(s)</li>}
              {state.progress.skippedNoGps > 0 && <li>⊘ {state.progress.skippedNoGps} sans tracé GPS (home-trainer, piscine…)</li>}
              {state.progress.errors.length > 0 && (
                <li className="text-red-300">
                  ⚠︎ {state.progress.errors.length} fichier(s) illisible(s)
                  <details className="mt-1 text-xs text-red-300/80">
                    <summary className="cursor-pointer">Détails</summary>
                    <ul className="mt-1 max-h-40 overflow-y-auto">
                      {state.progress.errors.slice(0, 100).map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </details>
                </li>
              )}
            </ul>
            {state.phase === "done" && (
              <div className="flex gap-3 pt-2">
                <Link href="/" className="rounded-md bg-orange-600 px-4 py-2 font-semibold hover:bg-orange-500">
                  Voir ma heatmap
                </Link>
                <Link href="/zones" className="rounded-md bg-white/10 px-4 py-2 hover:bg-white/20">
                  Mes zones
                </Link>
              </div>
            )}
          </section>
        )}
        {state.phase === "error" && <p className="rounded-md bg-red-500/10 p-3 text-sm text-red-300">{state.message}</p>}

        <section className="space-y-2 text-sm text-neutral-400">
          <h2 className="font-semibold text-neutral-200">Comment récupérer mon export Strava ?</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Sur strava.com : <b>Paramètres</b> → <b>Mon compte</b> → <b>Télécharger ou supprimer votre compte</b> →{" "}
              <b>Demander votre archive</b>.
            </li>
            <li>Strava t&apos;envoie un e-mail avec un lien de téléchargement (de quelques minutes à quelques heures).</li>
            <li>Dépose le fichier .zip ci-dessus, sans le décompresser.</li>
          </ol>
          <p>
            Pour ajouter une sortie récente sans refaire l&apos;export : sur la page de l&apos;activité Strava, menu{" "}
            <b>⋯</b> → <b>Exporter GPX</b>, puis dépose le fichier ici.
          </p>
        </section>
      </div>
    </main>
  );
}
