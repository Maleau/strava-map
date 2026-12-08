import { Suspense } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { ZoneView } from "@/components/ZoneView";

export default function ZonePage() {
  return (
    <RequireAuth>
      <Suspense>
        <ZoneView />
      </Suspense>
    </RequireAuth>
  );
}
