import { RequireAuth } from "@/components/RequireAuth";
import { ZoneDraw } from "@/components/ZoneDraw";

export default function NewZonePage() {
  return (
    <RequireAuth>
      <ZoneDraw />
    </RequireAuth>
  );
}
