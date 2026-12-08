import { HeatmapView } from "@/components/HeatmapView";
import { RequireAuth } from "@/components/RequireAuth";

export default function Home() {
  return (
    <RequireAuth>
      <HeatmapView />
    </RequireAuth>
  );
}
