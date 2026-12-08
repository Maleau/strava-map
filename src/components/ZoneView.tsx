"use client";

import { Popup, type GeoJSONSource, type MapLayerMouseEvent } from "maplibre-gl";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, km, pct, rangeQuery, type Completion } from "@/lib/client";
import { ActivityList, PICK_ALL, pickQuery, type ActItem, type Pick } from "./ActivityList";
import { DateRangePicker, useDateRange } from "./DateRangePicker";
import { PanelToggle, usePanelCollapsed } from "./PanelToggle";
import { SportFilter } from "./SportFilter";
import { fitTo, panelPadding, useMapLabels, useMaplibre } from "./useMaplibre";

type Street = { name: string; totalM: number; doneM: number };
type ExcludedWay = { wayId: number; name: string | null; lengthM: number };
type Stats = {
  completion: Completion;
  sports: Record<string, number>;
  activities: ActItem[];
  doneIds: number[]; excludedIds: number[]; excludedWays: ExcludedWay[];
  streets: Street[];
};
type BuildInfo = { closedKm: number; closedAreas: string[]; mergedKm: number } | null;
type ZoneInfo = { id: number; name: string; kind: "catalog" | "custom"; status: string; error?: string | null };
type Segments = GeoJSON.FeatureCollection<GeoJSON.LineString, { n: string | null; w: number }>;
type Full = Stats & {
  zone: ZoneInfo;
  boundary?: GeoJSON.MultiPolygon;
  bbox?: [number, number, number, number];
  segments?: Segments;
  buildInfo?: BuildInfo;
};

const DONE = "#16a34a";
const TODO = "#ef4444";
const EXCLUDED = "#a3a3a3";

/** Sports choisis, synchronisés avec l'URL (?types=Run,Ride) ; vide = tous. */
function useSportTypes(): [string[], (t: string[]) => void] {
  const [types, setTypes] = useState<string[]>([]);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("types");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture de l'URL au montage
    if (t) setTypes(t.split(",").filter(Boolean));
  }, []);
  const update = (t: string[]) => {
    setTypes(t);
    const u = new URL(window.location.href);
    if (t.length) u.searchParams.set("types", t.join(","));
    else u.searchParams.delete("types");
    window.history.replaceState(null, "", u);
  };
  return [types, update];
}

export function ZoneView() {
  const { key } = useParams<{ key: string }>();
  const router = useRouter();
  const { container, map } = useMaplibre("light");
  const [range, setRange] = useDateRange();
  const [types, setTypes] = useSportTypes();
  const [collapsed, setCollapsed] = usePanelCollapsed("zone");
  const [zone, setZone] = useState<ZoneInfo | null>(null);
  const [geo, setGeo] = useState<{ boundary: GeoJSON.MultiPolygon; bbox: [number, number, number, number]; segments: Segments } | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  // filtre (dates + sports) pour lequel `stats` a été calculé ("" = toutes dates, tous sports)
  const [statsKey, setStatsKey] = useState<string | null>(null);
  const [todoOnly, setTodoOnly] = useState(false);
  const [labels, setLabels] = useMapLabels(map);
  // onglet du bas du panneau, et choix d'activités (cases de la liste)
  const [tab, setTab] = useState<"streets" | "activities">("streets");
  const [pick, setPick] = useState<Pick>(PICK_ALL);
  const [showAllStreets, setShowAllStreets] = useState(false);

  const [attempt, setAttempt] = useState(0);
  const [buildInfo, setBuildInfo] = useState<BuildInfo>(null);
  const [selected, setSelected] = useState<{ wayId: number; name: string | null } | null>(null);
  const [statsVersion, setStatsVersion] = useState(0);
  const [saving, setSaving] = useState(false);

  // Chargement initial (construit la zone si besoin, avec relance tant qu'elle se construit)
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let retry = attempt > 0;
    const load = async () => {
      try {
        // sans dates : la complétion pour la plage choisie est chargée juste après (effet suivant)
        const r = await api<Full>(`/api/zones/${key}${retry ? "?retry=1" : ""}`);
        retry = false;
        if (cancelled) return;
        setZone(r.zone);
        if (r.zone.status === "ready" && r.segments && r.boundary && r.bbox) {
          setGeo({ boundary: r.boundary, bbox: r.bbox, segments: r.segments });
          setBuildInfo(r.buildInfo ?? null);
          setStats({ completion: r.completion, sports: r.sports, activities: r.activities, doneIds: r.doneIds, excludedIds: r.excludedIds, excludedWays: r.excludedWays, streets: r.streets });
          setStatsKey("");
        } else if (r.zone.status === "building" || r.zone.status === "pending") {
          timer = setTimeout(load, 4000);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Erreur");
      }
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, attempt]);

  // Plage de dates / sports : on ne recharge que les stats (la géométrie ne change pas)
  // (la liste d'activités ne dépend pas du choix d'activités : pas de boucle de rechargement)
  const actIds = useMemo(() => (stats?.activities ?? []).map((a) => a.id), [stats]);
  const query = [rangeQuery(range), types.length ? `types=${encodeURIComponent(types.join(","))}` : "", pickQuery(pick, actIds)]
    .filter(Boolean)
    .join("&");
  useEffect(() => {
    if (!geo) return;
    let cancelled = false;
    const q = query;
    api<Stats>(`/api/zones/${key}?fields=stats&${q}`)
      .then((s) => {
        if (cancelled) return;
        setStats(s);
        setStatsKey(q);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [query, key, geo, statsVersion]);

  // Couches de la carte
  useEffect(() => {
    if (!map || !geo) return;
    if (!map.getSource("segs")) {
      map.addSource("boundary", { type: "geojson", data: geo.boundary });
      map.addLayer({ id: "boundary-fill", type: "fill", source: "boundary", paint: { "fill-color": "#f97316", "fill-opacity": 0.04 } });
      map.addLayer({
        id: "boundary-line",
        type: "line",
        source: "boundary",
        paint: { "line-color": "#f97316", "line-width": 2, "line-dasharray": [2, 2] },
      });
      map.addSource("segs", { type: "geojson", data: geo.segments });
      map.addLayer({
        id: "segs",
        type: "line",
        source: "segs",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "excluded"], false],
            EXCLUDED,
            ["boolean", ["feature-state", "done"], false],
            DONE,
            TODO,
          ],
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.5, 16, 5],
          "line-opacity": [
            "case",
            ["boolean", ["feature-state", "excluded"], false],
            0.6,
            ["boolean", ["feature-state", "done"], false],
            0.9,
            0.75,
          ],
        },
      });
      // voie sélectionnée (clic), dessinée en dessous en surbrillance
      map.addLayer(
        {
          id: "segs-selected",
          type: "line",
          source: "segs",
          filter: ["==", ["get", "w"], -1],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#2563eb", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 6, 16, 12], "line-opacity": 0.5 },
        },
        "segs",
      );
      map.on("click", "segs", (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (f) setSelected({ wayId: f.properties.w, name: f.properties.n ?? null });
      });
      const popup = new Popup({ closeButton: false, closeOnClick: false, className: "text-neutral-900" });
      map.on("mousemove", "segs", (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        map.getCanvas().style.cursor = "pointer";
        const st = f ? map.getFeatureState({ source: "segs", id: f.id! }) : {};
        const label = st.excluded ? "⊘ marquée inaccessible" : st.done ? "✅ parcouru" : "❌ pas encore";
        const name = String(f?.properties?.n ?? "Sans nom").replace(/[<>&"]/g, "");
        popup.setLngLat(e.lngLat).setHTML(`<b>${name}</b><br/>${label}<br/><small>clic : options</small>`).addTo(map);
      });
      map.on("mouseleave", "segs", () => {
        map.getCanvas().style.cursor = "";
        popup.remove();
      });
      const [w, s, e, n] = geo.bbox;
      map.fitBounds([w, s, e, n], { padding: panelPadding(), duration: 0 });
    } else {
      (map.getSource("segs") as GeoJSONSource).setData(geo.segments);
    }
  }, [map, geo]);

  useEffect(() => {
    if (!map || !geo || !stats || !map.getSource("segs")) return;
    map.removeFeatureState({ source: "segs" });
    for (const id of stats.doneIds) map.setFeatureState({ source: "segs", id }, { done: true });
    for (const id of stats.excludedIds) map.setFeatureState({ source: "segs", id }, { excluded: true });
  }, [map, geo, stats]);

  useEffect(() => {
    if (!map || !map.getLayer("segs-selected")) return;
    map.setFilter("segs-selected", ["==", ["get", "w"], selected?.wayId ?? -1]);
  }, [map, selected, geo]);

  const excludedWays = stats?.excludedWays ?? [];
  const isExcluded = (wayId: number) => excludedWays.some((w) => w.wayId === wayId);
  const setExcluded = async (wayId: number, name: string | null, excluded: boolean) => {
    setSaving(true);
    try {
      await api("/api/exclusions", { method: "POST", body: JSON.stringify({ wayId, name, excluded }) });
      setStatsVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!map || !map.getLayer("segs")) return;
    map.setPaintProperty("segs", "line-opacity", [
      "case",
      ["boolean", ["feature-state", "excluded"], false],
      todoOnly ? 0.15 : 0.6,
      ["boolean", ["feature-state", "done"], false],
      todoOnly ? 0.12 : 0.9,
      0.75,
    ]);
  }, [map, todoOnly, geo]);

  const streets = useMemo(() => {
    const incomplete = (stats?.streets ?? []).filter((s) => s.totalM - s.doneM > 5);
    return showAllStreets ? incomplete : incomplete.slice(0, 15);
  }, [stats, showAllStreets]);

  const focusStreet = (name: string) => {
    if (!map || !geo) return;
    fitTo(
      map,
      geo.segments.features.filter((f) => f.properties.n === name).flatMap((f) => f.geometry.coordinates as [number, number][]),
      panelPadding(100),
    );
  };

  const c = stats?.completion;
  const loadingStats = statsKey !== query;
  const building = zone && zone.status !== "ready" && zone.status !== "error";

  return (
    <div className="relative flex-1">
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" />
      </div>
      <aside
        className={`absolute left-3 top-3 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-4 overflow-hidden rounded-xl border border-white/10 bg-neutral-950/90 p-4 text-sm text-white shadow-2xl backdrop-blur ${
          collapsed ? "max-h-[calc(100%-1.5rem)]" : "bottom-3"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href="/zones" className="text-xs text-neutral-400 hover:text-white">
              ← Toutes les zones
            </Link>
            <h1 className="mt-1 text-lg font-semibold leading-tight">{zone?.name ?? "…"}</h1>
          </div>
          <div className="flex items-center gap-2">
            {collapsed && c && (
              <span className={`text-lg font-bold tabular-nums text-orange-400 ${loadingStats ? "opacity-50" : ""}`}>{pct(c.pct)}</span>
            )}
            <PanelToggle collapsed={collapsed} onChange={setCollapsed} />
          </div>
        </div>

        {error && <p className="rounded-md bg-red-500/10 p-2 text-xs text-red-300">{error}</p>}
        {zone?.status === "error" && (
          <div className="space-y-2 rounded-md bg-red-500/10 p-2 text-xs text-red-300">
            <p>Impossible de récupérer les rues de la zone : {zone.error}</p>
            <button
              onClick={() => {
                setZone({ ...zone, status: "building" });
                setAttempt((a) => a + 1);
              }}
              className="rounded bg-white/10 px-2 py-1 text-white hover:bg-white/20"
            >
              Réessayer
            </button>
          </div>
        )}
        {(building || (!zone && !error)) && (
          <div className="flex items-center gap-3 text-neutral-300">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
            {zone ? "Récupération des rues et chemins (OpenStreetMap)… ça peut prendre une minute." : "Chargement…"}
          </div>
        )}

        {c && !collapsed && (
          <>
            <div className={loadingStats ? "opacity-50 transition" : "transition"}>
              <div className="flex items-baseline justify-between">
                <span className="text-4xl font-bold tabular-nums text-orange-400">{pct(c.pct)}</span>
                <span className="text-xs text-neutral-400">complété</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${c.pct}%` }} />
              </div>
              <p className="mt-2 text-xs text-neutral-400">
                {km(c.doneM)} parcourus sur {km(c.totalM)} · reste {km(c.totalM - c.doneM)}
              </p>
            </div>
            <DateRangePicker value={range} onChange={setRange} />
            {(Object.keys(stats?.sports ?? {}).length > 1 || types.length > 0) && (
              <SportFilter counts={stats?.sports ?? {}} value={types} onChange={setTypes} />
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <div className="flex gap-3 whitespace-nowrap">
                <span className="flex items-center gap-1">
                  <span className="h-1 w-4 rounded" style={{ background: DONE }} /> parcouru
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-1 w-4 rounded" style={{ background: TODO }} /> à faire
                </span>
                {excludedWays.length > 0 && (
                  <span className="flex items-center gap-1">
                    <span className="h-1 w-4 rounded" style={{ background: EXCLUDED }} /> exclu
                  </span>
                )}
              </div>
              <label className="flex cursor-pointer items-center gap-1 text-neutral-300">
                <input type="checkbox" checked={todoOnly} onChange={(e) => setTodoOnly(e.target.checked)} className="accent-orange-500" />
                À faire seulement
              </label>
              <label className="flex cursor-pointer items-center gap-1 text-neutral-300">
                <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} className="accent-orange-500" />
                Noms sur la carte
              </label>
            </div>
            {selected && (
              <div className="space-y-2 rounded-lg border border-blue-500/40 bg-blue-500/10 p-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-white">{selected.name ?? "Voie sans nom"}</span>
                  <button onClick={() => setSelected(null)} className="text-neutral-400 hover:text-white" aria-label="Fermer">
                    ✕
                  </button>
                </div>
                {isExcluded(selected.wayId) ? (
                  <button
                    disabled={saving}
                    onClick={() => setExcluded(selected.wayId, selected.name, false)}
                    className="rounded bg-white/10 px-2 py-1 text-white hover:bg-white/20 disabled:opacity-50"
                  >
                    Rétablir cette voie
                  </button>
                ) : (
                  <>
                    <p className="text-neutral-300">Voie privée, fermée ou impraticable ? Retire-la du calcul (dans toutes tes zones).</p>
                    <button
                      disabled={saving}
                      onClick={() => setExcluded(selected.wayId, selected.name, true)}
                      className="rounded bg-white/10 px-2 py-1 text-white hover:bg-white/20 disabled:opacity-50"
                    >
                      Marquer comme inaccessible
                    </button>
                  </>
                )}
              </div>
            )}
            {(buildInfo || excludedWays.length > 0) && (
              <details className="text-xs text-neutral-400">
                <summary className="cursor-pointer hover:text-neutral-200">Voies non comptées</summary>
                <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                  {buildInfo && buildInfo.closedKm > 0.05 && (
                    <p>
                      {km(buildInfo.closedKm * 1000)} dans des espaces fermés au public
                      {buildInfo.closedAreas.length > 0 && ` : ${buildInfo.closedAreas.join(", ")}`}.
                    </p>
                  )}
                  {buildInfo && buildInfo.mergedKm > 0.05 && (
                    <p>
                      {km(buildInfo.mergedKm * 1000)} de trottoirs, pistes et chaussées parallèles fusionnés avec leur rue (passer
                      sur l&apos;un compte pour la rue).
                    </p>
                  )}
                  {excludedWays.length > 0 && (
                    <div>
                      <p className="mb-1">Marquées inaccessibles par toi :</p>
                      <ul className="space-y-1">
                        {excludedWays.map((w) => (
                          <li key={w.wayId} className="flex justify-between gap-2">
                            <span className="truncate">
                              {w.name ?? "Sans nom"} · {km(w.lengthM)}
                            </span>
                            <button
                              disabled={saving}
                              onClick={() => setExcluded(w.wayId, w.name, false)}
                              className="shrink-0 text-orange-400 hover:underline"
                            >
                              rétablir
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </details>
            )}
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="mb-2 flex gap-3 border-b border-white/10 text-xs font-semibold uppercase tracking-wide" role="tablist">
                {(
                  [
                    ["streets", "Rues à compléter"],
                    ["activities", `Activités (${stats?.activities.length ?? 0})`],
                  ] as const
                ).map(([t, label]) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={`-mb-px border-b-2 pb-1.5 ${tab === t ? "border-orange-500 text-white" : "border-transparent text-neutral-400 hover:text-white"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === "activities" && stats && <ActivityList items={stats.activities} pick={pick} onChange={setPick} />}
              <ul className={`min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 ${tab === "streets" ? "" : "hidden"}`}>
                {streets.map((s) => (
                  <li key={s.name}>
                    <button
                      onClick={() => focusStreet(s.name)}
                      className="flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left hover:bg-white/5"
                    >
                      <span className="flex justify-between gap-2">
                        <span className="truncate">{s.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-neutral-400">reste {km(s.totalM - s.doneM)}</span>
                      </span>
                      <span className="h-1 overflow-hidden rounded-full bg-white/10">
                        <span className="block h-full bg-green-600" style={{ width: `${(100 * s.doneM) / s.totalM}%` }} />
                      </span>
                    </button>
                  </li>
                ))}
                {!showAllStreets && (stats?.streets.filter((s) => s.totalM - s.doneM > 5).length ?? 0) > 15 && (
                  <li>
                    <button onClick={() => setShowAllStreets(true)} className="px-2 py-1 text-xs text-orange-400 hover:underline">
                      Voir toutes les rues
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </>
        )}

        {zone?.kind === "custom" && !collapsed && (
          <button
            onClick={async () => {
              if (!confirm(`Supprimer la zone « ${zone.name} » ?`)) return;
              await api(`/api/zones/${zone.id}`, { method: "DELETE" });
              router.push("/zones");
            }}
            className="self-start text-xs text-neutral-500 hover:text-red-400"
          >
            Supprimer cette zone
          </button>
        )}
      </aside>
    </div>
  );
}
