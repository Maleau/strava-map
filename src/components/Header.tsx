"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { useMe } from "./MeProvider";

type SyncResponse = {
  result: { imported: number; detailed: number; rateLimited: boolean; retryAfterSec?: number };
};

export function useSync() {
  const { refresh } = useMe();
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sync = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      const { result } = await api<SyncResponse>("/api/sync", { method: "POST" });
      const parts = [`${result.imported} nouvelle(s) activité(s)`];
      if (result.detailed) parts.push(`${result.detailed} tracé(s) précis`);
      if (result.rateLimited)
        parts.push(`limite Strava atteinte, réessaie dans ${Math.ceil((result.retryAfterSec ?? 900) / 60)} min`);
      setMessage(parts.join(" · "));
      await refresh();
      window.dispatchEvent(new Event("activities-updated"));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Erreur de synchronisation");
    } finally {
      setSyncing(false);
    }
  };
  return { sync, syncing, message };
}

export function Header() {
  const { me, refresh } = useMe();
  const path = usePathname();
  const router = useRouter();
  const { sync, syncing, message } = useSync();
  const athlete = me?.athlete;
  const pending = me && me.athlete ? me.sync.with_gps - me.sync.detailed : 0;

  const nav = [
    { href: "/", label: "Heatmap" },
    { href: "/zones", label: "Zones" },
    ...(athlete?.isDemo ? [] : [{ href: "/import", label: "Importer" }]),
  ];

  return (
    <header className="z-10 flex h-14 shrink-0 items-center gap-4 border-b border-white/10 bg-neutral-950 px-4 text-sm">
      <Link href="/" className="flex items-center gap-2 font-semibold text-white">
        {/* même dessin que le favicon (src/app/icon.svg), sans le fond */}
        <svg viewBox="6 10 50 44" className="h-6 w-6" aria-hidden>
          <path d="M12 48 C 20 48, 20 30, 30 30 S 38 18, 50 16" fill="none" stroke="#f97316" strokeWidth="10" strokeLinecap="round" opacity="0.25" />
          <path d="M12 48 C 20 48, 20 30, 30 30 S 38 18, 50 16" fill="none" stroke="#fb923c" strokeWidth="5" strokeLinecap="round" />
          <circle cx="12" cy="48" r="5" fill="#fff" />
          <circle cx="50" cy="16" r="5" fill="#f97316" />
        </svg>
        Strava Map
      </Link>
      {athlete && (
        <nav className="flex gap-1">
          {nav.map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`rounded-md px-3 py-1.5 ${active ? "bg-white/10 text-white" : "text-neutral-400 hover:text-white"}`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="ml-auto flex items-center gap-3">
        {message && <span className="hidden text-xs text-neutral-400 md:inline">{message}</span>}
        {athlete?.kind === "strava" && (
          <button
            onClick={sync}
            disabled={syncing}
            title={pending > 0 ? `${pending} tracé(s) GPS précis restant(s) à récupérer` : undefined}
            className="rounded-md bg-white/10 px-3 py-1.5 text-white hover:bg-white/20 disabled:opacity-50"
          >
            {syncing ? "Synchronisation…" : pending > 0 ? `Synchroniser (${pending} en attente)` : "Synchroniser"}
          </button>
        )}
        {athlete && (
          <>
            <span className="hidden text-neutral-300 sm:inline">
              {athlete.firstname ?? "Athlète"}
              {athlete.isDemo && <span className="ml-1 rounded bg-orange-500/20 px-1.5 text-xs text-orange-300">démo</span>}
            </span>
            <button
              onClick={async () => {
                await api("/api/auth/logout", { method: "POST" });
                await refresh();
                router.push("/");
              }}
              className="text-neutral-500 hover:text-white"
            >
              Déconnexion
            </button>
          </>
        )}
      </div>
    </header>
  );
}
