"use client";

import { useEffect, useState } from "react";

export type Range = { from: string; to: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);

function presets(): { label: string; range: Range }[] {
  const now = new Date();
  const y = now.getFullYear();
  const ago = (days: number) => iso(new Date(now.getTime() - days * 86_400_000));
  return [
    { label: "Tout", range: { from: "", to: "" } },
    { label: "Cette année", range: { from: `${y}-01-01`, to: "" } },
    { label: `${y - 1}`, range: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` } },
    { label: "12 mois", range: { from: ago(365), to: "" } },
    { label: "30 jours", range: { from: ago(30), to: "" } },
  ];
}

/** Plage de dates synchronisée avec l'URL (?from=&to=), pour pouvoir la partager / recharger. */
export function useDateRange(): [Range, (r: Range) => void] {
  const [range, setRange] = useState<Range>({ from: "", to: "" });
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture de l'URL au montage
    setRange({ from: p.get("from") ?? "", to: p.get("to") ?? "" });
  }, []);
  const update = (r: Range) => {
    setRange(r);
    const u = new URL(window.location.href);
    for (const k of ["from", "to"] as const) {
      if (r[k]) u.searchParams.set(k, r[k]);
      else u.searchParams.delete(k);
    }
    window.history.replaceState(null, "", u);
  };
  return [range, update];
}

export function DateRangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const active = presets().find((p) => p.range.from === value.from && p.range.to === value.to)?.label;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Période</h3>
      <div className="flex flex-wrap gap-1">
        {presets().map((p) => (
          <button
            key={p.label}
            onClick={() => onChange(p.range)}
            className={`rounded-full px-2.5 py-1 text-xs transition ${
              active === p.label ? "bg-orange-500 text-white" : "bg-white/10 text-neutral-300 hover:bg-white/20"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-neutral-400">
          Du
          <input
            type="date"
            value={value.from}
            max={value.to || undefined}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
            className="w-full min-w-0 rounded-md bg-white/10 px-2 py-1 text-sm text-white [color-scheme:dark]"
          />
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-neutral-400">
          Au
          <input
            type="date"
            value={value.to}
            min={value.from || undefined}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
            className="w-full min-w-0 rounded-md bg-white/10 px-2 py-1 text-sm text-white [color-scheme:dark]"
          />
        </label>
      </div>
    </div>
  );
}
