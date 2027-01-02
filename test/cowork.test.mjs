// The cowork round trip as the shared panel drives it (cowork.mount's config): requests out, a
// Garmin reply previewed, partly applied and undone, and the next request asks for less. No folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as cowork from '../js/cowork.js';
import { demoGarminPayload } from '../js/demo.js';

const reply = (kind, requestHash, payload) => ({ protocol: 'run315-cowork', protocolVersion: 1, kind, requestHash, payload });
const ctxOf = async (key, now) => (await cowork.requestFiles(key, now))[key + '/context.json'];

test('requests out, replies in, once', async c => {
  const NOW = new Date(2026, 9, 24, 20);
  c.mock.timers.enable({ apis: ['Date'], now: NOW });   // the demo runs below end that day; the digest only holds the last 42
  await store.loadState();
  const cfg = cowork.mountConfig(), ch = cfg.channels;

  assert.deepEqual(cfg.manifest.channels.map(c => c.name), ['garmin', 'strava', 'analysis', 'coach', 'pod', 'datareview', 'run-review']);
  assert.deepEqual(cfg.manifest.channels.filter(c => c.fetch).map(c => c.fetch), ['garmin', 'strava'], 'the runner fetches these; no model');
  const ctx = await ctxOf('garmin', NOW);
  assert.equal(ctx.payload.lastActivityStart, null);                      // empty device: ask for everything
  assert.equal(ctx.payload.asOf, '2026-10-24T18');
  const later = await ctxOf('garmin', new Date(2026, 9, 24, 23));
  assert.equal(later.payload.asOf, '2026-10-24T21', 'a new request every three hours, so the runner looks again');
  assert.equal(later.requestHash, ctx.requestHash, 'but the same question: a waiting reply stays valid');
  assert.match((await cfg.brief()).markdown, /No activities yet/);
  assert.deepEqual(await cowork.requestFiles('analysis', NOW), {}, 'nothing asked: no request, so no AI call');
  assert.match(cowork.instructions('garmin'), /never with a model/);
  assert.match(cowork.instructions('coach'), /no files and no tools/);
  assert.doesNotMatch(cowork.CHANNELS.map(c => cowork.instructions(c.key)).join(''), /app-export|data\/streams|inbox\//, 'no instruction points at a file the AI cannot open');

  // The runner's fetcher answers. Review: the reply is listed by part, and nothing has changed yet.
  const g = reply('garmin-output', ctx.requestHash, demoGarminPayload(new Date(2026, 9, 24, 9)));
  const rows = await ch.garmin.preview(g);
  assert.deepEqual(rows.map(r => r.id), ['activities', 'days', 'gear']);
  assert.match(rows[0].label, /^Activities: \d+ new, 0 updated$/);
  assert.equal(Object.keys(store.state.activities).length, 0);
  assert.throws(() => ch.coach.preview(g), /takes coach-output/, 'a reply of another kind is refused on a channel');
  assert.throws(() => ch.garmin.preview({ protocol: 'something-else', kind: 'garmin-output', payload: {} }), /protocol/);

  // Take the activities and days, leave the gear.
  const applied = await ch.garmin.apply(g, ['activities', 'days']);
  assert.ok(applied.undo && /activities/.test(applied.summary));
  assert.equal(Object.keys(store.state.gear).length, 0);
  assert.ok(Object.keys(store.state.activities).length > 300);
  assert.ok(Object.keys(store.state.derived).length > 200, 'streams analysed on import');
  assert.deepEqual(await ch.garmin.apply(g, []), { summary: 'nothing ticked' });

  // The next request starts from the newest activity and is a different question.
  const next = await ctxOf('garmin', NOW);
  assert.ok(next.payload.lastActivityStart && next.payload.needDetail.length === 0);
  assert.notEqual(next.requestHash, ctx.requestHash);

  // A question round-trips through the analysis channel; its request carries its own evidence and fits the runner.
  const id = cowork.ask('Is my decoupling improving?');
  const files = await cowork.requestFiles('analysis', NOW), actx = files['analysis/context.json'];
  assert.equal(actx.payload.requests[0].id, id);
  assert.ok(actx.payload.brief && actx.payload.recent.activities.length > 0 && Object.keys(actx.payload.recent.days).length > 0);
  assert.ok(actx.payload.recent.freshness.lastImport.garmin, 'the digest says when Garmin last landed');
  for (const k of ['analysis', 'coach', 'pod', 'run-review']) {
    const f = await cowork.requestFiles(k, NOW), size = Object.values(f).reduce((n, v) => n + (typeof v === 'string' ? v : JSON.stringify(v, null, 2)).length, 0);
    assert.ok(size > 0 && size < 1_000_000, `${k}: ${size} characters is inside the runner's 1.5 million`);
  }
  assert.deepEqual(await cowork.requestFiles('analysis', new Date(2026, 9, 24, 21)), files, 'the same data asks the same thing: nothing to answer twice');
  await ch.analysis.apply(reply('analysis-output', actx.requestHash, { answers: [{ id, answer: 'Yes: 12% to 9%.' }] }), null);   // review off: everything
  assert.equal(store.state.analysisRequests[id].status, 'answered');

  // The AI grades sessions beside the app's own numbers: request, reviewed reply, panel, undo.
  const { runReviewContext, runReviewPanel } = await import('../js/runreview.js');
  const rctx = await runReviewContext(store.state, NOW);
  assert.ok(rctx.sessions.length > 0 && rctx.sessions.length <= 5 && rctx.history.length === 12);
  const s0 = rctx.sessions[0];
  assert.ok(s0.app && 'load' in s0.app && 'aerobic_drift_pct' in s0.app && s0.sessionHash && !('stream' in s0));
  const rr = reply('run-review-output', null, { reviews: [{ sessionId: s0.sessionId, grade: 'B+', summary: 'Steady <b>aerobic</b> run.', strengths: ['Even splits'], fixes: ['Start slower'], next: ['Same again'] },
    { sessionId: 'nope', grade: 'A', summary: 'invented' }] });
  const rrows = await ch['run-review'].preview(rr);
  assert.equal(rrows.length, 2);
  assert.match(rrows[0].label, /: B\+$/);
  const rapplied = await ch['run-review'].apply(rr, rrows.map(r => r.id));
  assert.match(rapplied.summary, /1 session review, 1 skipped/);
  assert.equal(store.state.runReviews[s0.sessionId].grade, 'B+');
  const panel = String(runReviewPanel(store.state, s0.sessionId));
  assert.match(panel, /Graded B\+/); assert.match(panel, /&lt;b&gt;aerobic/); assert.doesNotMatch(panel, /changed since/);
  const again = await runReviewContext(store.state, NOW);
  assert.ok(!again.sessions.some(x => x.sessionId === s0.sessionId), 'a reviewed session is not asked for again');
  await ch['run-review'].undo(rapplied.undo);
  assert.equal(store.state.runReviews[s0.sessionId], undefined);

  // Undo the Garmin import: every record it added goes (tombstoned, so Drive drops them too), and its streams.
  const before = Object.keys(store.state.activities).length;
  const n = await ch.garmin.undo(applied.undo);
  assert.ok(n >= before);
  assert.equal(Object.keys(store.state.activities).length, 0);
  assert.equal(Object.keys(store.state.daily).length, 0);
  assert.equal((await store.streamIds()).length, 0);
  assert.ok(Object.keys(store.state.tombs.activities).length >= before);
  assert.ok(cowork.runs().some(r => r.undoKey === applied.undo && r.undone));
  await assert.rejects(ch.garmin.undo(applied.undo), /no longer be undone/);
});

test('review previews: Strava says new vs updated, and filtering keeps only the ticked parts', () => {
  const st = { activities: { g1: { id: 'g1', strava_id: '7' } }, analysisRequests: { q1: { q: 'Why?' } } };
  const rows = cowork.previewReply('strava-output', { activities: [{ id: 7, start_date_local: '2026-11-01T07:00:00' }, { id: 8, start_date_local: '2026-11-03T07:00:00' }], gear: [{ id: 'b1', name: 'Bike' }] }, st);
  assert.deepEqual(rows.map(r => [r.id, r.label]), [['activities', 'Activities: 1 new, 1 updated'], ['gear', 'Gear: 1']]);
  assert.equal(rows[0].detail.split(' · ')[0], '2026-11-01 → 2026-11-03');
  const f = cowork.filterPayload('strava-output', { activities: [1], gear: [2] }, new Set(['gear']));
  assert.deepEqual([f.activities, f.gear], [[], [2]]);
  const a = cowork.filterPayload('analysis-output', { answers: [{ id: 'q1' }, { id: 'q2' }] }, new Set(['q1']));
  assert.deepEqual(a.answers.map(x => x.id), ['q1']);
  assert.equal(cowork.filterPayload('coach-output', { review: 'x' }, new Set()), null);
  assert.equal(cowork.previewReply('analysis-output', { answers: [{ id: 'q1', answer: 'Because.' }] }, st)[0].label, 'Why?');
});

test('recent.json: six weeks whole, nothing older, heavy fields left out', () => {
  const now = new Date(2026, 10, 8, 9);
  const st = { activities: { a: { id: 'a', start: '2026-11-07T07:00:00', distance_m: 10000 }, old: { id: 'old', start: '2026-01-01T07:00:00' } },
    laps: { a: { laps: [{ n: 1 }] } }, derived: { a: { efforts: [1], tiles: ['x'], p0: [1, 2] } },
    daily: { '2026-11-07': { steps: 9000, stress_timeline: Array(200).fill(1) }, '2025-01-01': { steps: 1 } },
    wellness: { '2026-11-08': { hrv_ms: 60 } }, journal: { a: { rpe: 5 }, '2026-11-07': { tags: ['travel'] } },
    races: { r: { id: 'r', date: '2026-12-01' } },
    local: { coworkLocal: { runs: [{ channel: 'garmin', at: '2026-11-08T06:00:00Z', ok: true }, { channel: 'garmin', at: '2026-11-08T07:00:00Z', ok: true, undone: true }, { channel: 'strava', at: '2026-11-08T08:00:00Z', ok: false }] } } };
  const d = cowork.recentDigest(st, now);
  assert.deepEqual(d.activities.map(a => a.id), ['a']);
  assert.equal(d.activities[0].laps.length, 1);
  assert.equal(d.activities[0].journal.rpe, 5);
  assert.deepEqual(Object.keys(d.activities[0].derived), ['efforts']);
  assert.deepEqual(Object.keys(d.days), ['2026-11-08', '2026-11-07']);
  assert.equal(d.days['2026-11-07'].daily.steps, 9000);
  assert.equal(d.days['2026-11-07'].daily.stress_timeline, undefined);
  assert.deepEqual(d.days['2026-11-07'].journal.tags, ['travel']);
  assert.equal(d.freshness.lastDailyDay, '2026-11-07');
  assert.equal(d.freshness.lastImport.garmin, '2026-11-08T06:00:00Z');
  assert.equal(d.races.length, 1);
});
