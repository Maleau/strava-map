"use client";

import { LngLatBounds, Map as MlMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

export const STYLES = {
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
};

// Le bundler ne sait pas résoudre le worker de MapLibre : on le sert depuis /public
// (copié par le script npm "copy-maplibre-worker").
if (typeof window !== "undefined") setWorkerUrl("/maplibre-gl-worker.mjs");

const PARIS: [number, number] = [2.35, 48.85];

/** Crée une carte MapLibre dans le conteneur ; `map` est défini une fois le style chargé. */
export function useMaplibre(style: keyof typeof STYLES, opts?: { center?: [number, number]; zoom?: number }) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  useEffect(() => {
    if (!container.current) return;
    const m = new MlMap({
      container: container.current,
      style: STYLES[style],
      center: opts?.center ?? PARIS,
      zoom: opts?.zoom ?? 11,
      attributionControl: { compact: true },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    // "style.load" suffit pour ajouter des couches, sans attendre toutes les tuiles
    m.once("style.load", () => setMap(m));
    return () => {
      setMap(null);
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carte créée une seule fois
  }, [style]);
  return { container, map };
}

/** Ajuste la vue sur un ensemble de coordonnées [lon, lat]. */
/** Marges qui laissent de la place au panneau latéral (320 px à gauche) sur grand écran. */
export function panelPadding(extra = 40) {
  const wide = typeof window !== "undefined" && window.innerWidth > 700;
  return { top: extra, bottom: extra, right: extra, left: wide ? 340 + extra : extra };
}

export function fitTo(map: MlMap, coords: Iterable<[number, number]>, padding = panelPadding()) {
  const b = new LngLatBounds();
  let any = false;
  for (const c of coords) {
    b.extend(c);
    any = true;
  }
  if (any) map.fitBounds(b, { padding, maxZoom: 15, duration: 0 });
}

const LABELS_KEY = "sm-map-labels";

/**
 * Affichage des textes du fond de carte (villes, rues, lieux…), préférence commune à toutes les cartes.
 * Ce sont les couches `symbol` du style CARTO (nos couches à nous sont des lignes).
 */
export function useMapLabels(map: MlMap | null): [boolean, (v: boolean) => void] {
  const [show, setShow] = useState(true);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- préférence locale lue au montage
      if (localStorage.getItem(LABELS_KEY) === "0") setShow(false);
    } catch {}
  }, []);
  useEffect(() => {
    if (!map) return;
    for (const l of map.getStyle().layers) {
      if (l.type === "symbol") map.setLayoutProperty(l.id, "visibility", show ? "visible" : "none");
    }
  }, [map, show]);
  const update = (v: boolean) => {
    setShow(v);
    try {
      localStorage.setItem(LABELS_KEY, v ? "1" : "0");
    } catch {}
  };
  return [show, update];
}
