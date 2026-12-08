"use client";

import { SPORT_LABELS } from "@/lib/client";

/** Ordre des filtres : course à pied, vélo, puis le reste par ordre alphabétique. */
const SPORT_ORDER = ["Run", "Ride"];
export function sortSports(types: string[]) {
  return [...types].sort((a, b) => {
    const ia = SPORT_ORDER.indexOf(a);
    const ib = SPORT_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return (SPORT_LABELS[a] ?? a).localeCompare(SPORT_LABELS[b] ?? b, "fr");
  });
}

/**
 * Pastilles de choix des sports (« Tous » + un bouton par sport, avec son nombre d'activités).
 * `value` vide = tous les sports.
 */
export function SportFilter({
  counts,
  value,
  onChange,
}: {
  counts: Record<string, number>;
  value: string[];
  onChange: (types: string[]) => void;
}) {
  // un sport sélectionné mais absent de la période reste affiché (pour pouvoir le désélectionner)
  const sports = sortSports([...new Set([...Object.keys(counts), ...value])]);
  const toggle = (t: string) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]);
  return (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Sport</h3>
      <div className="flex flex-wrap gap-1">
        {[["__all", "Tous"] as const, ...sports.map((t) => [t, SPORT_LABELS[t] ?? t] as const)].map(([t, label]) => {
          const on = t === "__all" ? value.length === 0 : value.includes(t);
          return (
            <button
              key={t}
              onClick={() => (t === "__all" ? onChange([]) : toggle(t))}
              aria-pressed={on}
              className={`rounded-md border px-2 py-0.5 text-xs ${
                on
                  ? "border-orange-500 bg-orange-500/20 text-orange-200"
                  : "border-white/15 text-neutral-300 hover:border-white/40"
              }`}
            >
              {label}
              {t !== "__all" && <span className="ml-1 text-neutral-500">{counts[t] ?? 0}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
