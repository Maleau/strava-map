"use client";

import polyline from "@mapbox/polyline";
import type { GeoJSONSource } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, km, rangeQuery, SPORT_LABELS } from "@/lib/client";
import { DateRangePicker, useDateRange } from "./DateRangePicker";
import { useSync } from "./Header";
import { useMe } from "./MeProvider";
import { fitTo, useMaplibre } from "./useMaplibre";

type Act = { id: number; t: string; d: string; m: number | null; p: string };

const EMPTY = { type: "FeatureCollection" as const, features: [] };

type Mode = "heat" | "raw";
const MODE_KEY = "sm-heatmap-mode";

/** Ordre des filtres : course à pied, vélo, puis le reste par ordre alphabétique. */
const SPORT_ORDER = ["Run", "Ride"];
function sortSports(types: string[]) {
  return [...types].sort((a, b) => {
    const ia = SPORT_ORDER.indexOf(a);
    const ib = SPORT_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return (SPORT_LABELS[a] ?? a).localeCompare(SPORT_LABELS[b] ?? b, "fr");
  });
}

const PAINT: Record<Mode, { glow: boolean; color: string; opacity: number; width: [number, number] }> = {
  heat: { glow: true, color: "#ffb37a", opacity: 0.35, width: [0.8, 2.2] },
  raw: { glow: false, color: "#ff6a1a", opacity: 0.95, width: [1, 2.5] },
};

export function HeatmapView() {
  const { me } = useMe();
  const { container, map } = useMaplibre("dark");
  const [range, setRange] = useDateRange();
  // null = pas encore initialisé (course à pied sélectionnée par défaut) ; [] = tous les sports
  const [types, setTypes] = useState<string[] | null>(null);
  const [mode, setModeState] = useState<Mode>("heat");
  const [acts, setActs] = useState<Act[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const fitted = useRef(false);
  const { sync, syncing, message } = useSync();

  // Première connexion : import automatique
  const autoSynced = useRef(false);
  useEffect(() => {
    if (me && me.athlete && me.athlete.kind === "strava" && me.sync.total === 0 && !autoSynced.current) {
      autoSynced.current = true;
      sync();
    }
  }, [me, sync]);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- préférence locale lue au montage
      if (localStorage.getItem(MODE_KEY) === "raw") setModeState("raw");
    } catch {}
  }, []);
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
  };

  useEffect(() => {
    const onUpdate = () => setVersion((v) => v + 1);
    window.addEventListener("activities-updated", onUpdate);
    return () => window.removeEventListener("activities-updated", onUpdate);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // tous les sports sont chargés ; le filtre par sport se fait ici (instantané)
    api<{ activities: Act[]; types: string[] }>(`/api/activities?${rangeQuery(range)}`)
      .then((r) => {
        if (cancelled) return;
        setActs(r.activities);
        setTypes((cur) => cur ?? (r.types.includes("Run") ? ["Run"] : []));
        setError(null);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [range, version]);

  // sports présents sur la période, avec leur nombre d'activités
  const sportCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const a of acts ?? []) c.set(a.t, (c.get(a.t) ?? 0) + 1);
    return c;
  }, [acts]);
  const sports = useMemo(() => sortSports([...sportCounts.keys()]), [sportCounts]);
  const shown = useMemo(
    () => (acts ?? []).filter((a) => !types || types.length === 0 || types.includes(a.t)),
    [acts, types],
  );

  const geojson = useMemo(() => {
    if (!acts || types === null) return EMPTY;
    return {
      type: "FeatureCollection" as const,
      features: shown.map((a) => ({
        type: "Feature" as const,
        properties: { t: a.t },
        geometry: { type: "LineString" as const, coordinates: polyline.decode(a.p).map(([lat, lng]) => [lng, lat]) },
      })),
    };
  }, [acts, shown, types]);

  useEffect(() => {
    if (!map) return;
    const src = map.getSource("heat") as GeoJSONSource | undefined;
    if (src) src.setData(geojson);
    else {
      map.addSource("heat", { type: "geojson", data: geojson });
      map.addLayer({
        id: "heat-glow",
        type: "line",
        source: "heat",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ff6a1a",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 14, 10],
          "line-blur": ["interpolate", ["linear"], ["zoom"], 8, 2, 14, 8],
          "line-opacity": 0.12,
        },
      });
      map.addLayer({
        id: "heat-line",
        type: "line",
        source: "heat",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffb37a",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 14, 2.2],
          "line-opacity": 0.35,
        },
      });
    }
    const p = PAINT[mode];
    map.setLayoutProperty("heat-glow", "visibility", p.glow ? "visible" : "none");
    map.setPaintProperty("heat-line", "line-color", p.color);
    map.setPaintProperty("heat-line", "line-opacity", p.opacity);
    map.setPaintProperty("heat-line", "line-width", ["interpolate", ["linear"], ["zoom"], 8, p.width[0], 14, p.width[1]]);
    if (!fitted.current && geojson.features.length) {
      fitted.current = true;
      fitTo(map, geojson.features.flatMap((f) => f.geometry.coordinates as [number, number][]));
    }
  }, [map, geojson, mode]);

  const totalM = shown.reduce((s, a) => s + (a.m ?? 0), 0);
  const toggle = (t: string) => {
    const cur = types ?? [];
    setTypes(cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]);
  };

  return (
    <div className="relative flex-1">
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" />
      </div>
      <aside className="absolute left-3 top-3 w-72 space-y-4 rounded-xl border border-white/10 bg-neutral-950/85 p-4 text-sm text-white shadow-2xl backdrop-blur">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">{mode === "heat" ? "Ma heatmap" : "Mes tracés"}</h2>
            <p className="text-xs text-neutral-400">
              {acts == null ? "Chargement…" : `${shown.length} activité${shown.length > 1 ? "s" : ""} · ${km(totalM)}`}
            </p>
          </div>
          <div className="flex rounded-md bg-white/10 p-0.5 text-xs" role="radiogroup" aria-label="Affichage">
            {(
              [
                ["heat", "Heatmap"],
                ["raw", "Tracés"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                title={m === "heat" ? "Plus un endroit est fréquenté, plus il est lumineux" : "Chaque tracé, sans effet de densité"}
                className={`rounded px-2 py-1 ${mode === m ? "bg-orange-500 text-white" : "text-neutral-300 hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <DateRangePicker value={range} onChange={setRange} />
        {sports.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {[["__all", "Tous"] as const, ...sports.map((t) => [t, SPORT_LABELS[t] ?? t] as const)].map(([t, label]) => {
              const on = t === "__all" ? (types ?? []).length === 0 : (types ?? []).includes(t);
              return (
                <button
                  key={t}
                  onClick={() => (t === "__all" ? setTypes([]) : toggle(t))}
                  className={`rounded-md border px-2 py-0.5 text-xs ${
                    on ? "border-orange-500 bg-orange-500/20 text-orange-200" : "border-white/15 text-neutral-300 hover:border-white/40"
                  }`}
                >
                  {label}
                  {t !== "__all" && <span className="ml-1 text-neutral-500">{sportCounts.get(t)}</span>}
                </button>
              );
            })}
          </div>
        )}
        {(syncing || message) && me?.athlete && me.sync.total === 0 && (
          <p className="text-xs text-neutral-400">{syncing ? "Import de tes activités Strava…" : message}</p>
        )}
        {acts?.length === 0 && !range.from && !range.to && me?.athlete?.kind !== "strava" && (
          <a href="/import" className="block rounded-md bg-orange-600 px-3 py-2 text-center text-xs font-semibold hover:bg-orange-500">
            Importer mes activités
          </a>
        )}
        {error && <p className="text-xs text-red-300">{error}</p>}
      </aside>
    </div>
  );
}
