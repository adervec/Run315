// Where data comes from and goes: Google Drive (phone <-> desktop), the cowork folder
// (Garmin and Strava in, analysis out), manual import/export, the demo, and settings.
import { state, save, putStream, hasStream, streamIds, eraseDevice } from '../store.js';
import { syncPayload } from '../merge.js';
import { dayKey } from '../lib/dt.js';
import * as drive from '../drive.js';
import * as cowork from '../cowork.js';
import * as D from '../derive.js';
import { importGarmin, importStrava } from '../ingest.js';
import { setKey, apiKey, MODEL } from '../ai.js';
import { archivePanel, mountArchive } from '../archive.js';
import { html, pageHead, ago, toast, sure, useCss, avatar, t } from '../ui.js';

export const title = 'Sync & cowork';
const CSS = `
.sync-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 20px; }
.sync-grid .panel { margin: 0; }
.row-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.runlog { font-family: var(--mono); font-size: 12px; max-height: 280px; overflow: auto; }
.cw-review { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; margin: 12px 0; }
.cw-review label { display: flex; gap: 8px; align-items: baseline; margin: 6px 0; }
.cw-review .dim, .runlog .dim { color: var(--muted); }
.cw-switches { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 14px; }
.runlog td { padding: 4px 8px; vertical-align: top; }
.bad { color: var(--behind); } .good { color: var(--ahead); }
.kv { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; font-size: 14px; margin: 0; }
.kv dt { color: var(--muted); }
`;

function drivePanel() {
  const c = state.local.cloud || {};
  return html`<section class="panel"><div class="panel-head"><p class="eyebrow">${drive.cloudLabel()}</p></div>
    <p class="panel-note" style="margin:0 0 12px">${t("Phone and desktop share one copy in Drive's private app folder: invisible in your Drive, readable only by this app.")}</p>
    ${c.enabled ? html`<dl class="kv"><dt>${t('Account')}</dt><dd>${avatar(drive.account())}${drive.account()?.name || t('connected')}</dd>
      <dt>${t('Last sync')}</dt><dd>${ago(c.lastSync)}</dd>
      ${c.lastError ? html`<dt>${t('Error')}</dt><dd class="bad">${c.lastError}</dd>` : ''}</dl>
      <div class="row-actions"><button class="btn" data-act="drive-sync">${t('Sync now')}</button><button class="btn btn-ghost" data-act="drive-off">${t('Disconnect')}</button></div>`
    : html`<div class="row-actions"><button class="btn" data-act="drive-on" ${drive.originAllowed() ? '' : 'disabled'}>${t('Connect Google Drive')}</button></div>
      ${drive.originAllowed() ? '' : html`<p class="panel-note">${t('Only on adervec.github.io or localhost.')}</p>`}`}
  </section>`;
}

function coworkPanel() {
  const runs = cowork.runs().slice(0, 30);
  return html`<section class="panel" style="grid-column:1/-1"><div class="panel-head"><p class="eyebrow">${t('AI cowork')}</p></div>
    <p style="margin-top:0">${t('The app writes what it is missing and what you asked into your own cloud folder. The AI runner on your computer fetches Garmin and Strava and answers your questions there, so this works the same on every device.')}</p>
    <div id="cowork-panel-host"></div>
    ${runs.length ? html`<div class="runlog"><table><tbody>${runs.map(r => html`<tr><td class="dim">${ago(r.at)}</td><td>${r.kind}${r.channel ? ' · ' + r.channel : ''}</td>
      <td class="${r.ok ? 'good' : 'bad'}">${r.ok ? t('ok') : t('failed')}</td><td>${r.note || ''}${r.undoKey ? (r.undone ? html` <span class="dim">${t('(undone)')}</span>` : html` <button class="btn-quiet" data-act="cw-undo" data-undo="${r.undoKey}">${t('Undo')}</button>`) : ''}</td></tr>`)}</tbody></table></div>` : ''}
  </section>`;
}

function dataPanel() {
  const n = Object.keys(state.activities).length;
  return html`<section class="panel"><div class="panel-head"><p class="eyebrow">${t('Data')}</p></div>
    <dl class="kv"><dt>${t('Activities')}</dt><dd>${n}</dd><dt>${t('Analysed streams')}</dt><dd>${Object.keys(state.derived).length}</dd>
      <dt>${t('Days / nights')}</dt><dd>${Object.keys(state.daily).length} / ${Object.keys(state.wellness).length}</dd></dl>
    <div class="row-actions">
      <label class="btn btn-ghost">${t('Import reply JSON')}<input type="file" accept=".json,application/json" data-act="import" hidden></label>
      <button class="btn btn-ghost" data-act="export">${t('Download everything')}</button>
      <button class="btn btn-ghost" data-act="csv">${t('Activities CSV')}</button>
      <button class="btn btn-ghost" data-act="rederive">${t('Re-analyse streams')}</button>
    </div>
    <div class="row-actions">
      <button class="btn btn-ghost" data-act="demo">${t('Load demo athlete')}</button>
      <button class="btn-quiet" data-act="wipe">${t('Erase everything on this device')}</button>
    </div></section>`;
}

// The crash log store.js keeps: copy it into a bug report, or clear it.
function errorsPanel() {
  const list = state.local.errors || [];
  return html`<section class="panel"><div class="panel-head"><p class="eyebrow">${t('Diagnostics')}</p></div>
    ${list.length ? html`<dl class="kv">${list.slice(0, 8).map(e => html`<dt>${ago(e.at)}${e.n > 1 ? ` ×${e.n}` : ''}</dt><dd><b>${e.where}</b> ${e.route} · ${e.msg}</dd>`)}</dl>
      <div class="row-actions"><button class="btn" data-act="err-copy">${t.n('Copy {n} error', 'Copy {n} errors', list.length)}</button><button class="btn btn-ghost" data-act="err-clear">${t('Clear')}</button></div>`
    : html`<p class="panel-note" style="margin:0">${t('No errors recorded on this device.')}</p>`}
  </section>`;
}

function settingsPanel() {
  return html`<section class="panel"><div class="panel-head"><p class="eyebrow">${t('AI & appearance')}</p></div>
    <p class="panel-note" style="margin:0 0 8px">${t('Your own Anthropic key lets Ask and the coach answer instantly, without the folder. Kept on this device only; sent only to api.anthropic.com. Model: {model}.', { model: MODEL })}</p>
    <div class="row-actions"><input type="password" placeholder="sk-ant-…" data-key value="${apiKey() ? '••••••••' : ''}" style="flex:1"><button class="btn btn-ghost" data-act="key">${t('Save key')}</button></div>
    <div class="row-actions"><app-theme-picker></app-theme-picker></div>
    <div class="row-actions"><app-font-picker></app-font-picker></div></section>`;
}

export function render() {
  useCss('sync', CSS);
  return html`${pageHead(t('Sync & cowork'), t('Garmin and Strava in · analysis out · every device in step'))}
    <div class="sync-grid">${coworkPanel()}${archivePanel()}${drivePanel()}${dataPanel()}${settingsPanel()}${errorsPanel()}</div>`;
}

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// The demo goes through the same importer as real Garmin data.
export async function loadDemo() {
  const { demoGarminPayload, demoExtras } = await import('../demo.js');
  const r = await importGarmin(state, demoGarminPayload(), putStream);
  const x = demoExtras();
  for (const k of Object.keys(x)) Object.assign(state[k], x[k]);
  await D.deriveAll(state, r.streams);
  save('demo');
  return r;
}

async function importFile(file) {
  const env = cowork.parseEnvelope(await file.text());
  if (!env.ok) throw new Error(env.reason);
  const r = env.kind === 'garmin-output' ? await importGarmin(state, env.payload, putStream)
    : env.kind === 'strava-output' ? await importStrava(state, env.payload, putStream, hasStream) : null;
  if (!r) throw new Error(t('Not a garmin-output or strava-output file'));
  for (const id of r.streams) await drive.queueStream(id);
  await D.deriveAll(state, r.streams);
  save('cowork-import');
  return r;
}

export function mount(el) {
  const redraw = () => { el.innerHTML = String(render()); mount(el); };
  const busy = async (btn, fn, ok) => {
    btn.disabled = true;
    try { const r = await (globalThis.appFont?.busy ? appFont.busy(fn()) : fn()); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); }
    catch (e) { toast('⚠ ' + (e.message || e)); console.error(e); }
    finally { redraw(); }
  };
  // The one cowork panel lives for the whole visit (js/cowork.js); this page shows it and hands it back.
  const host = el.querySelector('#cowork-panel-host');
  let hidePanel = cowork.showPanel(host);
  const onReady = () => { if (host.isConnected) hidePanel = cowork.showPanel(host); };
  document.addEventListener('run315-cowork-ready', onReady, { once: true });
  el.querySelectorAll('[data-act]').forEach(b => {
    const act = b.dataset.act;
    if (act === 'import') { b.onchange = () => b.files[0] && busy(b, () => importFile(b.files[0]), r => t('Imported {activities} activities, {streams} streams', { activities: r.activities, streams: r.streams.length })); return; }
    b.onclick = () => ({
      'drive-on': () => busy(b, drive.connect, t('Google Drive connected')),
      'drive-sync': () => busy(b, () => drive.sync(true), t('Synced')),
      'drive-off': () => { drive.disconnect(); redraw(); },
      'err-copy': () => busy(b, () => navigator.clipboard.writeText(JSON.stringify({ ua: navigator.userAgent, errors: state.local.errors }, null, 2)), t('Copied')),
      'err-clear': () => { state.local.errors = []; save('local'); redraw(); },
      'cw-undo': () => busy(b, () => cowork.undoRun(b.dataset.undo), n => t.n('Undone: {n} record put back', 'Undone: {n} records put back', n)),
      export: () => download('run315-' + dayKey(new Date()) + '.json', JSON.stringify(syncPayload(state))),
      csv: () => {
        const rows = [['start', 'name', 'type', 'distance_m', 'moving_s', 'elapsed_s', 'avg_hr', 'max_hr', 'elev_gain_m', 'calories', 'garmin_id', 'strava_id']];
        for (const a of D.activities(state)) rows.push([a.start.toISOString(), a.name, a.type, a.distance_m, a.moving_s, a.elapsed_s, a.avg_hr, a.max_hr, a.elev_gain_m, a.calories, a.garmin_id, a.strava_id]);
        download('run315-activities.csv', rows.map(r => r.map(v => v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(',')).join('\n'), 'text/csv');
      },
      rederive: () => busy(b, async () => { const n = await D.deriveAll(state, await streamIds()); save('derive'); return n; }, n => t.n('Re-analysed {n} stream', 'Re-analysed {n} streams', n)),
      demo: () => busy(b, loadDemo, r => t('Demo athlete loaded: {n} activities', { n: r.activities })),
      wipe: async () => {
        if (!(await sure(t('Erase every activity, race, stream and setting Run315 keeps on this device, and disconnect Google Drive?') + '\n\n'
          + t('The copy in your Google Drive is not touched: reconnect Drive to get it back. Other apps on this site are not affected. This cannot be undone.'), t('Erase')))) return;
        drive.disconnect();
        busy(b, async () => { await eraseDevice(); location.reload(); }, t('Erased'));
      },
      key: () => { const v = el.querySelector('[data-key]').value; if (!v.startsWith('•')) { setKey(v); toast(v ? t('Key saved on this device') : t('Key removed')); } },
    }[act] || (() => {}))();
  });
  // Garmin's own export, read in the browser one file at a time; each batch goes through the
  // same importer as a cowork reply, then is analysed and dropped. Leaving the page cancels it.
  const stopArchive = mountArchive(el, { onBatch: async p => {
    const r = await importGarmin(state, p, putStream);
    for (const id of r.streams) await drive.queueStream(id);
    await D.deriveAll(state, r.streams);
    save('garmin-archive');
  }, onDone: s => toast(t('Imported {activities} activities, {traces} traces', { activities: s.summaries, traces: s.withChannels })) });
  return () => { document.removeEventListener('run315-cowork-ready', onReady); hidePanel(); if (typeof stopArchive === 'function') stopArchive(); };
}
