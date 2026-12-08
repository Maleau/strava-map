import type { DateRange } from "./zones";

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (bornes incluses, dates locales du jour) */
export function parseRange(url: URL): DateRange {
  const parse = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);
  const from = parse(url.searchParams.get("from"));
  const toDay = parse(url.searchParams.get("to"));
  const to = toDay ? new Date(toDay.getTime() + 86_400_000) : null;
  return { from, to };
}
