// The reader of MonthField (fields.tsx), a plain module so a pure parser can import it without the whole component index.
/** The YYYY-MM of a MonthField from a reader of the form (`get` is FormData.get, a query lookup or an object read). Both empty gives "". A half-chosen or odd pair comes through as it is ("-06", "2026-") for the caller's own check to refuse. */
export function readMonth(name: string, get: (key: string) => unknown): string {
  const part = (k: string) => (typeof get(`${name}-${k}`) === "string" ? (get(`${name}-${k}`) as string).trim().slice(0, 12) : "");
  const m = part("month"), y = part("year");
  return m || y ? `${y}-${m}` : "";
}
