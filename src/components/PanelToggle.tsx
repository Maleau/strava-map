"use client";

import { useEffect, useState } from "react";

/** État replié / déplié d'un panneau flottant, mémorisé dans le navigateur. */
export function usePanelCollapsed(key: string): [boolean, (v: boolean) => void] {
  const storageKey = `sm-panel-${key}`;
  const [collapsed, setState] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- préférence locale lue au montage
      if (localStorage.getItem(storageKey) === "1") setState(true);
    } catch {}
  }, [storageKey]);
  const set = (v: boolean) => {
    setState(v);
    try {
      localStorage.setItem(storageKey, v ? "1" : "0");
    } catch {}
  };
  return [collapsed, set];
}

/** Bouton pour réduire / agrandir un panneau. */
export function PanelToggle({ collapsed, onChange }: { collapsed: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!collapsed)}
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Agrandir le panneau" : "Réduire le panneau"}
      title={collapsed ? "Agrandir" : "Réduire"}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-white/10 hover:text-white"
    >
      <svg viewBox="0 0 16 16" className={`h-4 w-4 transition-transform ${collapsed ? "rotate-180" : ""}`} aria-hidden>
        <path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
