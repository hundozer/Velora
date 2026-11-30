// Explicit CET offsets: Prague is UTC+1 throughout this window.
// Midnight at the start of 7 January, not the end of that day.
export const WINTER_START = Date.parse("2026-11-30T00:00:00+01:00");
export const WINTER_TRANSITION = Date.parse("2026-12-27T00:00:00+01:00");
export const WINTER_END = Date.parse("2027-01-07T00:00:00+01:00");
export function winterPhase(now = Date.now()) {
  if (!Number.isFinite(now) || now < WINTER_START || now >= WINTER_END) return null;
  return now < WINTER_TRANSITION ? "holiday" : "winter";
}
