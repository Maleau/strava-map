import { ImportView } from "@/components/ImportView";
import { RequireAuth } from "@/components/RequireAuth";

export default function ImportPage() {
  return (
    <RequireAuth>
      <ImportView />
    </RequireAuth>
  );
}
