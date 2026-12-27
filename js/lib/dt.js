// Dates, the one place they are decided. Python's naive datetimes become local-time
// JS Dates; Python `date` objects become 'YYYY-MM-DD' strings (sortable, comparable,
// JSON-safe). Tests run with TZ=UTC so local == UTC there.
import { dayKey, fromDay } from './running.js';
// The day keys GymTracker uses too. One original for both apps: CoworkSyncHub/running.js.
export { dayKey, fromDay, addDays, addDayKey, daysBetween, weekStart } from './running.js';

const DAY_MS = 86400000;

export const pad = n => String(n).padStart(2, '0');
// Python's (a - b).total_seconds() / 86400 for Dates: fractional days.
export const fracDays = (a, b) => (a - b) / DAY_MS;
// Python's date.weekday(): Monday 0 .. Sunday 6.
export const weekday = d => (fromDay(dayKey(d)).getDay() + 6) % 7;
// ISO string without zone, as Python's isoformat() writes naive datetimes.
export function isoLocal(d) {
  return dayKey(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
