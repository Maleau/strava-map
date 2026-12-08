import { RequireAuth } from "@/components/RequireAuth";
import { ZonesList } from "@/components/ZonesList";

export default function ZonesPage() {
  return (
    <RequireAuth>
      <ZonesList />
    </RequireAuth>
  );
}
