// Running arithmetic shared by Run315 and GymTracker: training load, fitness and fatigue, weekly
// totals, and "is this run longer than your legs are used to".
//
// Formulas only: no text for the reader, no storage, no network, no page code.
// THE ONE ORIGINAL IS CoworkSyncHub/running.js. Change it there, and run its test
// (node --test running.test.mjs). Each app keeps a copy, replaced by the newest one in its CI
// before the app's own tests run, so a mistake here stops a release and never breaks a live app.
//
// An activity needs: type, start (Date), distance_m, moving_s, elapsed_s, avg_hr. Missing
// values may be null. Days are 'YYYY-MM-DD' keys in local time.

// --- days ---
const DAY_MS = 86400000;

const pad = n => String(n).padStart(2, '0');
// Date (or ISO string) -> 'YYYY-MM-DD' in local time.
export function dayKey(d) {
  if (typeof d === 'string') return d.length === 10 ? d : dayKey(new Date(d));
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
// 'YYYY-MM-DD' -> Date at local midnight.
export function fromDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
// Date + n days (keeps the wall-clock time across DST, like timedelta on naive datetimes).
export function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
// 'YYYY-MM-DD' + n days -> 'YYYY-MM-DD'.
export function addDayKey(s, n) { return dayKey(addDays(fromDay(s), n)); }
// Whole calendar days from a to b (b - a), on day keys or Dates.
export function daysBetween(a, b) {
  return Math.round((fromDay(dayKey(b)) - fromDay(dayKey(a))) / DAY_MS);
}
// Monday of the week containing d, as a day key.
export function weekStart(d) { const x = fromDay(dayKey(d)); return dayKey(addDays(x, -((x.getDay() + 6) % 7))); }

// --- load ---
export const RUN_TYPES = new Set(['running', 'trail_running', 'treadmill_running', 'track_running',
  'virtual_run', 'indoor_running']);
export const CARDIO_TYPES = new Set([...RUN_TYPES,
  'cycling', 'road_biking', 'indoor_cycling', 'mountain_biking', 'gravel_cycling',
  'virtual_ride', 'commuting', 'lap_swimming', 'open_water_swimming', 'walking',
  'hiking', 'rowing', 'indoor_rowing', 'elliptical', 'stair_climbing',
  'fitness_equipment', 'cardio', 'other',
]);

export const CTL_DAYS = 42, ATL_DAYS = 7;

// Linear-interpolated percentile. q in [0,1]. null for empty input.
export function percentile(values, q) {
  const vals = values.filter(v => v != null).sort((a, b) => a - b);
  if (!vals.length) return null;
  const k = (vals.length - 1) * q;
  const lo = Math.floor(k), hi = Math.ceil(k);
  if (lo === hi) return vals[lo];
  return vals[lo] + (vals[hi] - vals[lo]) * (k - lo);
}

// Self-calibrating threshold HR and per-sport threshold speed. -> [thr_hr, thr_spd]
//
// The 95th percentile of activity-average HR sits close to lactate threshold
// for anyone who does the occasional hard session -- no user input needed.
export function thresholds(activities) {
  // Sessions that bring their own load (GymTracker's strength work) stay out of threshold HR:
  // lifting heart rate says nothing about the top of a run.
  const thrHr = percentile(activities.filter(a => typeof a.load !== 'number').map(a => a.avg_hr), 0.95);
  const bySport = new Map();
  for (const a of activities) {
    const d = a.distance_m, t = a.moving_s;
    if (d && t && t > 0) {
      const k = a.type ?? null;
      if (!bySport.has(k)) bySport.set(k, []);
      bySport.get(k).push(d / t);
    }
  }
  const thrSpd = {};
  for (const [k, v] of bySport) thrSpd[k] = percentile(v, 0.95);
  return [thrHr, thrSpd];
}

// TSS-style load: hours * intensity^2 * 100.
export function activityLoad(activity, thrHr, thrSpd) {
  if (typeof activity.load === 'number') return activity.load;   // precomputed (strength sessions)
  if (typeof activity.power_tss === 'number') return activity.power_tss;   // rides with a power meter
  const secs = activity.moving_s || activity.elapsed_s || 0;
  const hours = secs / 3600.0;
  if (hours <= 0) return 0.0;

  const hr = activity.avg_hr, sport = activity.type;
  const dist = activity.distance_m, mov = activity.moving_s;
  const sk = sport ?? null;  // Python keys a missing type as None
  const spd = thrSpd && Object.hasOwn(thrSpd, sk) ? thrSpd[sk] : null;
  let intensity, spread = 1;
  // hr_load_factor: what the HR trace adds over its average (efficiency.hrLoadFactor) --
  // intervals score their hard minutes, not their average.
  if (hr && thrHr) { intensity = hr / thrHr; spread = activity.hr_load_factor || 1; }
  else if (dist && mov && spd) intensity = (dist / mov) / spd;
  // ponytail: no HR and no pace baseline -> assume a steady aerobic effort.
  else intensity = 0.75;
  intensity = Math.max(0.4, Math.min(1.15, intensity));
  return hours * intensity * intensity * 100.0 * spread;
}

// {dayKey: total load} over cardio activities.
export function dailyLoads(activities, thrHr, thrSpd) {
  const out = {};
  for (const a of activities) {
    if (!(CARDIO_TYPES.has(a.type) || typeof a.load === 'number') || !a.start) continue;
    const day = dayKey(a.start);
    out[day] = (out[day] ?? 0.0) + activityLoad(a, thrHr, thrSpd);
  }
  return out;
}

// [[day, load, ctl, atl, tsb]] -- CTL/ATL are exponential moving averages.
export function loadCurve(daily, endDate, days = 180) {
  const kc = 1.0 - Math.exp(-1.0 / CTL_DAYS);
  const ka = 1.0 - Math.exp(-1.0 / ATL_DAYS);
  let ctl = 0.0, atl = 0.0;
  const start = addDayKey(endDate, -days);
  const curve = [];
  // Warm the averages up over an equal-length run-in so day one is not zero.
  let day = addDayKey(start, -days);
  while (day <= endDate) {
    const load = daily[day] ?? 0.0;
    ctl += (load - ctl) * kc;
    atl += (load - atl) * ka;
    if (day >= start) curve.push([day, load, ctl, atl, ctl - atl]);
    day = addDayKey(day, 1);
  }
  return curve;
}

// --- weeks ---
// [[week_start_day, km, hours, load]] most recent last.
export function weeklyTotals(activities, now, weeks = 12) {
  const [thrHr, thrSpd] = thresholds(activities);
  const monday = weekStart(now);
  const first = addDayKey(monday, -7 * (weeks - 1));
  const buckets = {};
  for (const a of activities) {
    if (!(CARDIO_TYPES.has(a.type) || typeof a.load === 'number') || !a.start) continue;
    const wk = weekStart(a.start);
    if (!(first <= wk && wk <= monday)) continue;
    const [km, hrs, load] = buckets[wk] ?? [0.0, 0.0, 0.0];
    buckets[wk] = [
      km + (a.distance_m || 0) / 1000.0,
      hrs + (a.moving_s || a.elapsed_s || 0) / 3600.0,
      load + activityLoad(a, thrHr, thrSpd),
    ];
  }
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const wk = addDayKey(monday, -7 * i);
    out.push([wk, ...(buckets[wk] ?? [0.0, 0.0, 0.0])]);
  }
  return out;
}

// --- a run longer than usual ---
// How far past your recent longest run a session has to go before it is worth
// mentioning, and where the evidence puts the elevated-risk band.
export const SPIKE_REFERENCE_DAYS = 30;
export const SPIKE_NOTE = 0.10;
export const SPIKE_HIGH = 0.30;

// Was the most recent run longer than recent training supports?
//
// -> [ratio, distance_m, longest_recent_m] or null.
//
// `runs` is [[day, distance_m]] in any order. `ratio` is the session distance
// over the longest run of the preceding `referenceDays`, so 1.0 means "as long
// as anything you have done lately" and 1.4 means half again as far.
//
// This replaces the acute:chronic workload ratio, which Run315 used to show
// and which does not survive scrutiny. Impellizzeri et al. (Sports Medicine
// 2021, "Time to Dismiss ACWR and Its Underlying Theory") recomputed published
// ACWR results with the chronic load replaced by *random numbers* and
// reproduced the effect; the ratio predicted injury barely better than chance
// (c-statistic 0.574, against 0.544 for acute load alone) and only in-sample.
// The numerator and denominator also share data, so part of the correlation is
// definitional (Lolli et al., BJSM 2019).
//
// What replaced it is narrower and better evidenced. Frandsen et al., BJSM 2025
// followed 5,205 Garmin-tracked runners over 588,071 sessions and 1,820
// injuries, and compared three ways of expressing a spike. The single-session
// one won: distance relative to the longest run of the past 30 days. Against a
// rise of 10% or less, a rise of 10-30% carried a hazard rate ratio of 1.64
// (95% CI 1.31-2.05) and a rise of 30-100% one of 1.52 (1.16-2.00).
//
// Note the second number is *lower* than the first, so this is not a clean
// dose-response and an app should not word it as one.
export function sessionSpike(runs, referenceDays = SPIKE_REFERENCE_DAYS) {
  const dated = runs
    .filter(([d, m]) => d && m && m > 0)
    .map(([d, m]) => [dayKey(d), m])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (!dated.length) return null;
  const [day, distance] = dated[dated.length - 1];
  const window = [];
  for (const [d, m] of dated.slice(0, -1)) {
    const age = daysBetween(d, day);
    if (0 <= age && age <= referenceDays) window.push(m);
  }
  if (!window.length) return null;

  const longest = Math.max(...window);
  const ratio = distance / longest;
  return [ratio, distance, longest];
}
