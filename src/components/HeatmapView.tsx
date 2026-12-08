"use client";

import polyline from "@mapbox/polyline";
import type { GeoJSONSource, MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, km, rangeQuery } from "@/lib/client";
import { ActivityList, isPicked, PICK_ALL, type Pick } from "./ActivityList";
import { DateRangePicker, useDateRange } from "./DateRangePicker";
import { useSync } from "./Header";
import { useMe } from "./MeProvider";
import { PanelToggle, usePanelCollapsed } from "./PanelToggle";
import { SportFilter } from "./SportFilter";
import { fitTo, panelPadding, useMapLabels, useMaplibre } from "./useMaplibre";

type Act = { id: number; n: string | null; t: string; d: string; m: number | null; p: string };

const decode = (p: string) => polyline.decode(p).map(([lat, lng]) => [lng, lat] as [number, number]);

const EMPTY = { type: "FeatureCollection" as const, features: [] };

type Mode = "heat" | "raw";
const MODE_KEY = "sm-heatmap-mode";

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
  const [collapsed, setCollapsed] = usePanelCollapsed("heatmap");
  const [labels, setLabels] = useMapLabels(map);
  // choix d'activités (cases de la liste) et activité mise en évidence sur la carte
  const [pick, setPick] = useState<Pick>(PICK_ALL);
  const [listOpen, setListOpen] = useState(false);
  const [focused, setFocused] = useState<number | null>(null);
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
    const c: Record<string, number> = {};
    for (const a of acts ?? []) c[a.t] = (c[a.t] ?? 0) + 1;
    return c;
  }, [acts]);
  // activités de la période et des sports choisis (la liste), puis celles cochées (la carte)
  const listed = useMemo(
    () => (acts ?? []).filter((a) => !types || types.length === 0 || types.includes(a.t)).reverse(),
    [acts, types],
  );
  const shown = useMemo(() => listed.filter((a) => isPicked(pick, a.id)), [listed, pick]);

  const geojson = useMemo(() => {
    if (!acts || types === null) return EMPTY;
    return {
      type: "FeatureCollection" as const,
      features: shown.map((a) => ({
        type: "Feature" as const,
        properties: { t: a.t, id: a.id },
        geometry: { type: "LineString" as const, coordinates: decode(a.p) },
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
      // activité choisie dans la liste
      map.addLayer({
        id: "heat-focus",
        type: "line",
        source: "heat",
        filter: ["==", ["get", "id"], -1],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2, 14, 4] },
      });
      // clic sur un tracé : on retrouve l'activité dans la liste
      map.on("click", "heat-line", (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (typeof id === "number") {
          setFocused(id);
          setListOpen(true);
          setCollapsed(false);
        }
      });
      map.on("mouseenter", "heat-line", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "heat-line", () => (map.getCanvas().style.cursor = ""));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setCollapsed n'est utilisé que dans le gestionnaire de clic
  }, [map, geojson, mode]);

  useEffect(() => {
    if (!map || !map.getLayer("heat-focus")) return;
    map.setFilter("heat-focus", ["==", ["get", "id"], focused ?? -1]);
  }, [map, focused, geojson]);

  const focus = (id: number | null) => {
    setFocused(id);
    const a = id == null ? null : acts?.find((x) => x.id === id);
    if (map && a) fitTo(map, decode(a.p), panelPadding(60));
  };

  const totalM = shown.reduce((s, a) => s + (a.m ?? 0), 0);

  return (
    <div className="relative flex-1">
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" />
      </div>
      <aside
        className={`absolute left-3 top-3 flex w-72 max-w-[calc(100%-1.5rem)] flex-col gap-4 rounded-xl border border-white/10 bg-neutral-950/85 p-4 text-sm text-white shadow-2xl backdrop-blur ${
          listOpen && !collapsed ? "bottom-3" : "max-h-[calc(100%-1.5rem)]"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">{mode === "heat" ? "Ma heatmap" : "Mes tracés"}</h2>
            <p className="text-xs text-neutral-400">
              {acts == null ? "Chargement…" : `${shown.length} activité${shown.length > 1 ? "s" : ""} · ${km(totalM)}`}
            </p>
          </div>
          <div className="flex items-center gap-1">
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
            <PanelToggle collapsed={collapsed} onChange={setCollapsed} />
          </div>
        </div>
        {!collapsed && (
          <>
            <label className="-mt-2 flex cursor-pointer items-center gap-1.5 text-xs text-neutral-300">
              <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} className="accent-orange-500" />
              Noms sur la carte (villes, rues…)
            </label>
            <DateRangePicker value={range} onChange={setRange} />
            {Object.keys(sportCounts).length > 1 && <SportFilter counts={sportCounts} value={types ?? []} onChange={setTypes} />}
            {listed.length > 0 && (
              <div className={`flex flex-col gap-2 border-t border-white/10 pt-3 ${listOpen ? "min-h-0 flex-1" : ""}`}>
                <button
                  onClick={() => setListOpen(!listOpen)}
                  aria-expanded={listOpen}
                  className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-neutral-400 hover:text-white"
                >
                  <span>
                    Activités{" "}
                    <span className="font-normal normal-case tracking-normal">
                      {shown.length === listed.length ? `(${listed.length})` : `(${shown.length} / ${listed.length})`}
                    </span>
                  </span>
                  <span aria-hidden>{listOpen ? "▾" : "▸"}</span>
                </button>
                {listOpen && <ActivityList items={listed} pick={pick} onChange={setPick} focused={focused} onFocus={focus} />}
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
          </>
        )}
        {error && <p className="text-xs text-red-300">{error}</p>}
      </aside>
    </div>
  );
}
