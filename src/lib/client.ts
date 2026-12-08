"use client";

export type Me =
  | { athlete: null; demoAvailable: boolean; localAvailable: boolean; stravaAvailable: boolean }
  | {
      athlete: {
        id: number;
        firstname: string | null;
        lastname: string | null;
        profile_url: string | null;
        kind: "strava" | "local" | "demo";
        isDemo: boolean;
      };
      sync: { total: number; with_gps: number; detailed: number; last_synced_at: string | null };
    };

export type Completion = { pct: number; doneM: number; totalM: number };

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data as T;
}

export function rangeQuery(r: { from: string; to: string }) {
  const q = new URLSearchParams();
  if (r.from) q.set("from", r.from);
  if (r.to) q.set("to", r.to);
  return q.toString();
}

export const km = (m: number) => `${(m / 1000).toLocaleString("fr-FR", { maximumFractionDigits: m < 10_000 ? 2 : 1 })} km`;
export const pct = (p: number) => `${p.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

export const SPORT_LABELS: Record<string, string> = {
  Run: "Course à pied",
  TrailRun: "Trail",
  Walk: "Marche",
  Hike: "Randonnée",
  Ride: "Vélo",
  GravelRide: "Gravel",
  MountainBikeRide: "VTT",
  EBikeRide: "Vélo électrique",
  VirtualRide: "Vélo virtuel",
  Swim: "Natation",
  InlineSkate: "Roller",
};
