import type { DateRange, HitFilter } from "./zones";

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (bornes incluses, dates locales du jour) */
export function parseRange(url: URL): DateRange {
  const parse = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);
  const from = parse(url.searchParams.get("from"));
  const toDay = parse(url.searchParams.get("to"));
  const to = toDay ? new Date(toDay.getTime() + 86_400_000) : null;
  return { from, to };
}

/** Plage de dates + ?types=Run,Ride (sports, vide = tous) + ?acts= (activités). */
export function parseHitFilter(url: URL): HitFilter {
  const types = url.searchParams.get("types")?.split(",").filter((t) => /^\w{1,40}$/.test(t)) ?? [];
  // ?acts=only:1,2,3 ou ?acts=except:4,5 (choix d'activités)
  const m = /^(only|except):([\d,]*)$/.exec(url.searchParams.get("acts") ?? "");
  const activities = m ? { only: m[1] === "only", ids: m[2].split(",").filter(Boolean).map(Number).slice(0, 5000) } : null;
  return { ...parseRange(url), types, activities };
}
