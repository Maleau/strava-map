"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, km, pct, type Completion } from "@/lib/client";

type Status = "pending" | "building" | "ready" | "error";
type Zones = {
  catalog: { slug: string; name: string; group: string; id: number | null; status: Status; completion: Completion | null }[];
  custom: { id: number; name: string; status: Status; completion: Completion | null }[];
};

function ZoneCard({ href, name, completion }: { href: string; name: string; completion: Completion | null }) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-orange-500/60 hover:bg-white/[0.06]"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium text-white">{name}</span>
        <span className={`shrink-0 text-lg font-semibold tabular-nums ${completion ? "text-orange-400" : "text-neutral-600"}`}>
          {completion ? pct(completion.pct) : "—"}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-orange-500" style={{ width: `${completion?.pct ?? 0}%` }} />
      </div>
      <span className="text-xs text-neutral-500">
        {completion ? `${km(completion.doneM)} sur ${km(completion.totalM)}` : "Pas encore calculée : ouvre-la pour lancer l'analyse"}
      </span>
    </Link>
  );
}

export function ZonesList() {
  const [zones, setZones] = useState<Zones | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Zones>("/api/zones").then(setZones, (e) => setError(e.message));
  }, []);

  const groups = zones ? Map.groupBy(zones.catalog, (z) => z.group) : new Map();

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-10 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Zones</h1>
            <p className="text-sm text-neutral-400">
              Choisis une zone pour voir quel pourcentage de ses rues et chemins tu as déjà parcouru.
            </p>
          </div>
          <Link href="/zones/new" className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold hover:bg-orange-500">
            + Créer ma zone
          </Link>
        </div>
        {error && <p className="text-red-300">{error}</p>}
        {!zones && !error && <p className="text-neutral-500">Chargement…</p>}
        {zones && zones.custom.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">Mes zones</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {zones.custom.map((z) => (
                <ZoneCard key={z.id} href={`/zones/${z.id}`} name={z.name} completion={z.completion} />
              ))}
            </div>
          </section>
        )}
        {[...groups.entries()].map(([group, items]) => (
          <section key={group} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">{group}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(items as Zones["catalog"]).map((z) => (
                <ZoneCard key={z.slug} href={`/zones/${z.slug}`} name={z.name} completion={z.completion} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
