// House standard 38: the start screen, the history and the charts stay quick with five years of
// history. The athlete is made up here (a seeded generator, never a real log) and goes in through
// the same importer as a Garmin reply: summaries, days and nights, which is what these screens read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import { importGarmin } from '../js/ingest.js';

const pad = n => String(n).padStart(2, '0');
const local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function bigHistory(years = 5, now = new Date()) {
  let seed = 315;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const activities = [], daily = [], wellness = [];
  for (let back = years * 365; back >= 0; back--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back), day = local(d);
    daily.push({ day, steps: 6000 + Math.round(rnd() * 9000), stress_avg: 20 + Math.round(rnd() * 30) });
    wellness.push({ day, hrv_ms: 50 + Math.round(rnd() * 30), rhr: 44 + Math.round(rnd() * 8), sleep_hours: 6 + rnd() * 2.5, sleep_score: 60 + Math.round(rnd() * 35) });
    if (rnd() < 0.25) continue;   // a rest day
    const ride = rnd() < 0.15, km = ride ? 20 + rnd() * 40 : 5 + rnd() * (d.getDay() === 0 ? 20 : 8);
    const secs = Math.round(km * (ride ? 140 : 270 + rnd() * 60));
    activities.push({ garmin_id: 'big-' + back, name: ride ? 'Ride' : 'Run', type: ride ? 'cycling' : 'running',
      start: `${day}T07:${pad(Math.floor(rnd() * 60))}:00`, distance_m: Math.round(km * 1000), moving_s: secs, elapsed_s: secs + 60,
      avg_hr: 135 + Math.round(rnd() * 25), max_hr: 170 + Math.round(rnd() * 15), elev_gain_m: Math.round(rnd() * 200), calories: Math.round(km * 65), channels: null });
  }
  return { activities, daily, wellness };
}

test('five years of history: the start screen, the log and the charts stay quick', async () => {
  await store.loadState();
  const p = bigHistory(5);
  await importGarmin(store.state, p, store.putStream);
  store.save('edit');
  assert.ok(Object.keys(store.state.activities).length > 1200, 'five years went in');
  const slow = [];
  for (const name of ['today', 'activities', 'calendar', 'vitals', 'records', 'review', 'career']) {
    const mod = await import(`../js/pages/${name}.js`);
    const t0 = performance.now();
    const out = String(await mod.render({}));
    const ms = Math.round(performance.now() - t0);
    assert.ok(out.length > 100, name + ' rendered almost nothing');
    if (ms > 1000) slow.push(`${name} ${ms} ms`);
    console.log(`  ${name}: ${ms} ms, ${Math.round(out.length / 1024)} KB of markup`);
  }
  // Something useful within about a second, on a machine slower than a phone's browser is at this job.
  assert.deepEqual(slow, [], 'slow with five years of data');
  // The log shows a page at a time, never the whole history.
  const log = String(await (await import('../js/pages/activities.js')).render());
  assert.ok((log.match(/<tr>/g) || []).length <= 101, 'the activity log pages');
});
