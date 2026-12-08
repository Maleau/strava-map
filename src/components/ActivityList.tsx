"use client";

import { useMemo, useState } from "react";
import { km, SPORT_LABELS } from "@/lib/client";

export type ActItem = { id: number; n: string | null; t: string; d: string; m: number | null; zm?: number };

/** Choix d'activités : seulement `ids` (only) ou toutes sauf `ids`. */
export type Pick = { only: boolean; ids: Set<number> };
export const PICK_ALL: Pick = { only: false, ids: new Set() };
export const isPicked = (p: Pick, id: number) => (p.only ? p.ids.has(id) : !p.ids.has(id));

/**
 * Paramètre `acts=` pour l'API, limité aux activités de la liste courante et sous la forme la plus courte
 * ("" si toutes sont prises).
 */
export function pickQuery(p: Pick, listIds: number[]) {
  const picked = listIds.filter((id) => isPicked(p, id));
  const excluded = listIds.filter((id) => !isPicked(p, id));
  if (excluded.length === 0) return "";
  return picked.length <= excluded.length ? `acts=only:${picked.join(",")}` : `acts=except:${excluded.join(",")}`;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const fmtShort = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const fmtLong = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fmtNum = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Texte dans lequel on cherche : nom, sport et la date sous plusieurs formes (12/03/2025, 2025-03-12, mars 2025…). */
function haystack(a: ActItem) {
  const d = new Date(a.d);
  return norm(
    [a.n ?? "", SPORT_LABELS[a.t] ?? a.t, fmtLong.format(d), fmtNum.format(d), d.toISOString().slice(0, 10)].join(" "),
  );
}

/** Liste des activités prises en compte, avec recherche et cases à cocher. */
export function ActivityList({
  items,
  pick,
  onChange,
  focused,
  onFocus,
}: {
  items: ActItem[];
  pick: Pick;
  onChange: (p: Pick) => void;
  focused?: number | null;
  onFocus?: (id: number | null) => void;
}) {
  const [q, setQ] = useState("");
  const indexed = useMemo(() => items.map((a) => ({ a, h: haystack(a) })), [items]);
  const terms = norm(q).split(/\s+/).filter(Boolean);
  const visible = terms.length ? indexed.filter(({ h }) => terms.every((t) => h.includes(t))).map(({ a }) => a) : items;
  const pickedCount = items.filter((a) => isPicked(pick, a.id)).length;

  const setMany = (ids: number[], on: boolean) => {
    const next = new Set(pick.ids);
    // en mode `only`, cocher = ajouter ; en mode « sauf », cocher = retirer de la liste d'exclusion
    for (const id of ids) {
      if (on === pick.only) next.add(id);
      else next.delete(id);
    }
    onChange({ only: pick.only, ids: next });
  };
  const btn = "rounded px-1.5 py-0.5 text-neutral-300 hover:bg-white/10 hover:text-white";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nom ou date (12/03/2025, mars 2025…)"
        className="w-full rounded-md bg-white/10 px-2 py-1 text-sm text-white placeholder:text-neutral-500"
      />
      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs">
        <span className="mr-auto text-neutral-400">
          {pickedCount} / {items.length} prise{pickedCount > 1 ? "s" : ""} en compte
        </span>
        {terms.length ? (
          <>
            <button className={btn} onClick={() => setMany(visible.map((a) => a.id), true)}>
              Cocher ({visible.length})
            </button>
            <button className={btn} onClick={() => setMany(visible.map((a) => a.id), false)}>
              Décocher
            </button>
            <button className={btn} onClick={() => onChange({ only: true, ids: new Set(visible.map((a) => a.id)) })}>
              Seulement celles-ci
            </button>
          </>
        ) : (
          <>
            <button className={btn} onClick={() => onChange(PICK_ALL)}>
              Tout cocher
            </button>
            <button className={btn} onClick={() => onChange({ only: true, ids: new Set() })}>
              Tout décocher
            </button>
          </>
        )}
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
        {visible.map((a) => {
          const on = isPicked(pick, a.id);
          return (
            <li
              key={a.id}
              className={`flex items-start gap-2 rounded-md px-1.5 py-1 ${focused === a.id ? "bg-white/10" : "hover:bg-white/5"}`}
            >
              <input
                type="checkbox"
                checked={on}
                onChange={() => setMany([a.id], !on)}
                aria-label={`Prendre en compte ${a.n ?? "l'activité"}`}
                className="mt-0.5 accent-orange-500"
              />
              <button
                type="button"
                onClick={() => (onFocus ? onFocus(focused === a.id ? null : a.id) : setMany([a.id], !on))}
                title={onFocus ? "Voir sur la carte" : undefined}
                className={`min-w-0 flex-1 text-left ${on ? "" : "opacity-50"}`}
              >
                <span className="block truncate">{a.n || "Sans nom"}</span>
                <span className="block text-xs text-neutral-400">
                  {fmtShort.format(new Date(a.d))} · {SPORT_LABELS[a.t] ?? a.t}
                  {a.m != null && ` · ${km(a.m)}`}
                  {a.zm != null && (
                    <span title="Longueur des voies de la zone que cette sortie a parcourues"> · {km(a.zm)} de voies</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
        {visible.length === 0 && <li className="px-1.5 py-2 text-xs text-neutral-500">Aucune activité.</li>}
      </ul>
    </div>
  );
}
