"use client";

import polyline from "@mapbox/polyline";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { useMaplibre } from "./useMaplibre";

const MAX_KM2 = 40;

/** Surface approximative (km²) d'un polygone [lon, lat] — suffisant à l'échelle d'une ville. */
function areaKm2(pts: [number, number][]) {
  if (pts.length < 3) return 0;
  const lat0 = (pts.reduce((s, p) => s + p[1], 0) / pts.length) * (Math.PI / 180);
  const xy = pts.map(([lon, lat]) => [lon * 111.32 * Math.cos(lat0), lat * 110.54]);
  let a = 0;
  for (let i = 0; i < xy.length; i++) {
    const [x1, y1] = xy[i];
    const [x2, y2] = xy[(i + 1) % xy.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export function ZoneDraw() {
  const router = useRouter();
  const { container, map } = useMaplibre("light", { zoom: 12 });
  const [points, setPoints] = useState<[number, number][]>([]);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fond : mes tracés, pour m'aider à dessiner (sous le polygone)
  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    api<{ activities: { p: string }[] }>("/api/activities").then(({ activities }) => {
      if (cancelled || map.getSource("tracks")) return;
      map.addSource("tracks", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: activities.map((a) => ({
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: polyline.decode(a.p).map(([la, ln]) => [ln, la]) },
          })),
        },
      });
      map.addLayer(
        { id: "tracks", type: "line", source: "tracks", paint: { "line-color": "#f97316", "line-width": 1.2, "line-opacity": 0.35 } },
        map.getLayer("draw-fill") ? "draw-fill" : undefined,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [map]);

  // Couches de dessin + clics
  useEffect(() => {
    if (!map) return;
    map.doubleClickZoom.disable();
    if (!map.getSource("draw")) {
      map.addSource("draw", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "draw-fill", type: "fill", source: "draw", filter: ["==", "$type", "Polygon"], paint: { "fill-color": "#f97316", "fill-opacity": 0.15 } });
      map.addLayer({ id: "draw-line", type: "line", source: "draw", paint: { "line-color": "#ea580c", "line-width": 2.5 } });
      map.addLayer({
        id: "draw-pts",
        type: "circle",
        source: "draw",
        filter: ["==", "$type", "Point"],
        paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#ea580c", "circle-stroke-width": 2 },
      });
    }
    const onClick = (e: MapMouseEvent) => setPoints((p) => [...p, [e.lngLat.lng, e.lngLat.lat]]);
    map.on("click", onClick);
    map.getCanvas().style.cursor = "crosshair";
    return () => {
      map.off("click", onClick);
    };
  }, [map]);

  useEffect(() => {
    const src = map?.getSource("draw") as GeoJSONSource | undefined;
    if (!src) return;
    const features: GeoJSON.Feature[] = points.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: c } }));
    if (points.length >= 3)
      features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...points, points[0]]] } });
    else if (points.length === 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } });
    src.setData({ type: "FeatureCollection", features });
  }, [map, points]);

  const area = areaKm2(points);
  const canSave = points.length >= 3 && name.trim() && area <= MAX_KM2 && !saving;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { id } = await api<{ id: number }>("/api/zones", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), polygon: { type: "Polygon", coordinates: [[...points, points[0]]] } }),
      });
      router.push(`/zones/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
      setSaving(false);
    }
  };

  return (
    <div className="relative flex-1">
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" />
      </div>
      <aside className="absolute left-3 top-3 w-80 space-y-4 rounded-xl border border-white/10 bg-neutral-950/90 p-4 text-sm text-white shadow-2xl backdrop-blur">
        <div>
          <h1 className="text-lg font-semibold">Créer ma zone</h1>
          <p className="mt-1 text-xs text-neutral-400">
            Clique sur la carte pour placer les coins de ta zone (au moins 3). Tes tracés sont affichés en orange pour t&apos;aider.
          </p>
        </div>
        <div className="flex items-center justify-between text-xs text-neutral-300">
          <span>
            {points.length} point{points.length > 1 ? "s" : ""}
            {points.length >= 3 && (
              <span className={area > MAX_KM2 ? "text-red-400" : ""}> · {area.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} km²</span>
            )}
          </span>
          <span className="flex gap-3">
            <button onClick={() => setPoints((p) => p.slice(0, -1))} disabled={!points.length} className="hover:text-white disabled:opacity-40">
              Annuler le point
            </button>
            <button onClick={() => setPoints([])} disabled={!points.length} className="hover:text-white disabled:opacity-40">
              Effacer
            </button>
          </span>
        </div>
        {area > MAX_KM2 && <p className="text-xs text-red-300">Zone trop grande (max {MAX_KM2} km²).</p>}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nom de la zone (ex. Mon quartier)"
          maxLength={80}
          className="w-full rounded-md bg-white/10 px-3 py-2 text-white placeholder:text-neutral-500"
        />
        {error && <p className="text-xs text-red-300">{error}</p>}
        <button
          onClick={save}
          disabled={!canSave}
          className="w-full rounded-lg bg-orange-600 py-2 font-semibold hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? "Création…" : "Créer la zone"}
        </button>
      </aside>
    </div>
  );
}
