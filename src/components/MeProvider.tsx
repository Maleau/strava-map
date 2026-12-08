"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, type Me } from "@/lib/client";

type Ctx = { me: Me | null; refresh: () => Promise<void> };
const MeContext = createContext<Ctx>({ me: null, refresh: async () => {} });

export function MeProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("/api/me"));
    } catch {
      setMe({ athlete: null, demoAvailable: false, localAvailable: false, stravaAvailable: false });
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chargement initial
    refresh();
  }, [refresh]);
  return <MeContext.Provider value={{ me, refresh }}>{children}</MeContext.Provider>;
}

export const useMe = () => useContext(MeContext);
