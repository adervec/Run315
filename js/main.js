// Boot, the router and the shell. Pages are lazy modules in js/pages/: each exports
// `render(params)` returning html`` (sync or async) and optionally `mount(el, params)`
// for wiring events, maps and charts once the markup is in the document.
import { loadState, state, save, onChange, logError } from './store.js';
addEventListener('error', e => logError(e.error || e.message, 'window'));
addEventListener('unhandledrejection', e => logError(e.reason, 'promise'));
import { html, esc, avatar, t } from './ui.js';
import * as drive from './drive.js';
import * as cowork from './cowork.js';

// The nav, grouped by what you came to do. `tab` marks the five the phone's tab bar shows.
export const NAV = [
  { group: 'Train', items: [
    { route: '', page: 'today', label: 'Today', tab: 'Today' },
    { route: 'pod', page: 'pod', label: 'Plan of the day' },
    { route: 'activities', page: 'activities', label: 'Activities', tab: 'Log' },
    { route: 'calendar', page: 'calendar', label: 'Calendar' },
    { route: 'achievements', page: 'achievements', label: 'Achievements' },
    { route: 'sessions', page: 'sessions', label: 'Track & intervals' },
    { route: 'races', page: 'races', label: 'Races', tab: 'Races' },
    { route: 'strength', page: 'strength', label: 'Strength (GymTracker)' },
  ] },
  { group: 'Analyse', items: [
    { route: 'ask', page: 'ask', label: 'Ask & coach', tab: 'Ask' },
    { route: 'experiments', page: 'experiments', label: 'Experiments' },
    { route: 'vitals', page: 'vitals', label: 'Vitals' },
    { route: 'journal', page: 'journal', label: 'Journal' },
    { route: 'efficiency', page: 'efficiency', label: 'Efficiency' },
    { route: 'insights', page: 'insights', label: 'Insights' },
    { route: 'power', page: 'power', label: 'Power' },
    { route: 'response', page: 'response', label: 'Response model' },
    { route: 'sql', page: 'sql', label: 'SQL console' },
    { route: 'records', page: 'records', label: 'Records & collections' },
    { route: 'year', page: 'review', label: 'Year in review' },
    { route: 'durability', page: 'durability', label: 'Durability' },
    { route: 'climbing', page: 'climbing', label: 'Climbing' },
    { route: 'second-opinion', page: 'secondopinion', label: 'Second opinion' },
    { route: 'career', page: 'career', label: 'Career' },
    { route: 'segments', page: 'segments', label: 'Segments' },
  ] },
  { group: 'Explore', items: [
    { route: 'routes', page: 'routes', label: 'Route maker' },
    { route: 'repeats', page: 'repeats', label: 'My routes' },
    { route: 'cities', page: 'cities', label: 'Streets & trails' },
    { route: 'trails', page: 'trails', label: 'Trails' },
    { route: 'heatmap', page: 'heatmap', label: 'Heatmap' },
    { route: 'territory', page: 'territory', label: 'Territory' },
    { route: 'plan-route', page: 'plan-route', label: 'Plan a new-ground run' },
    { route: 'replay', page: 'replay', label: 'Replay' },
    { route: 'timelapse', page: 'timelapse', label: 'Time-lapse' },
  ] },
  { group: 'Kit & data', items: [
    { route: 'gear', page: 'gear', label: 'Gear' },
    { route: 'datareview', page: 'datareview', label: 'Data review' },
    { route: 'sources', page: 'sources', label: 'Sources & coverage' },
    { route: 'sync', page: 'sync', label: 'Sync & cowork' },
  ] },
];
// The labels are English keys, translated as the nav is drawn (house standard 20):
// i18n-keys: Train | Analyse | Explore | Kit & data | Today | Plan of the day | Activities | Calendar
// i18n-keys: Achievements | Track & intervals | Races | Strength (GymTracker) | Ask & coach | Experiments
// i18n-keys: Vitals | Journal | Efficiency | Insights | Power | Response model | SQL console
// i18n-keys: Records & collections | Year in review | Durability | Climbing | Second opinion | Career
// i18n-keys: Segments | Route maker | My routes | Streets & trails | Trails | Heatmap | Territory
// i18n-keys: Plan a new-ground run | Replay | Time-lapse | Gear | Data review | Sources & coverage
// i18n-keys: Sync & cowork | Log | Ask | More
// Detail routes that are not in the nav: prefix -> page.
const DETAIL = { activity: 'activity', race: 'race' };

const ICONS = {
  Today: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  Log: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  Races: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  Ask: '<path d="M4 5h16v11H9l-5 4z"/>',
  More: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

function parseHash() {
  const path = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('?')[0];
  const [head, ...rest] = path.split('/');
  if (DETAIL[head] && rest.length) return { page: DETAIL[head], route: head, params: { id: rest.join('/') } };
  for (const g of NAV) for (const it of g.items) if (it.route === head) return { page: it.page, route: it.route, params: {} };
  return { page: 'today', route: '', params: {} };
}

function syncDot() {
  const c = state.local.cloud || {};
  if (!c.enabled) return html`<span class="dot"></span>${t('Not syncing')}`;
  const who = avatar(drive.account());
  return c.lastError ? html`<span class="dot err"></span>${who}${t('Sync error')}` : html`<span class="dot ok"></span>${who}${t('Drive synced')}`;
}
function renderNav(current) {
  const nav = document.getElementById('nav');
  nav.innerHTML = String(html`
    <a class="brand" href="#/">Run<span>315</span></a>
    ${NAV.map(g => html`<div class="nav-group"><p>${t(g.group)}</p>
      ${g.items.map(it => html`<a href="#/${it.route}" ${it.route === current ? html`aria-current="page"` : ''}>${t(it.label)}</a>`)}</div>`)}
    <div class="nav-foot">${syncDot()}</div>`);
  const tabs = NAV.flatMap(g => g.items).filter(it => it.tab);
  document.getElementById('tabbar').innerHTML = tabs.map(it =>
    `<a href="#/${it.route}"${it.route === current ? ' aria-current="page"' : ''}>${icon(it.tab)}${esc(t(it.tab))}</a>`).join('')
    + `<button type="button" id="more">${icon('More')}${esc(t('More'))}</button>`;
  document.getElementById('more').onclick = () => nav.classList.toggle('open');
}

let _seq = 0, _cleanup = null;
// quiet: a re-render because data arrived (a sync, an import) keeps the reader's scroll position.
async function route(quiet = false) {
  const seq = ++_seq, { page, route: r, params } = parseHash();
  document.getElementById('nav').classList.remove('open');
  renderNav(DETAIL[r] ? (r === 'race' ? 'races' : 'activities') : r);
  const main = document.getElementById('page');
  // House standard 34: a page that takes longer than a blink shows the working bar (font.js) until it is drawn.
  let drawn;
  if (globalThis.appFont?.busy) appFont.busy(new Promise(r => { drawn = r; })).catch(() => {});
  try { await draw(seq, page, params, main, quiet); } finally { if (drawn) drawn(); }
}
async function draw(seq, page, params, main, quiet) {
  let mod;
  try { mod = await import(`./pages/${page}.js`); }
  catch (e) { main.innerHTML = `<section class="panel"><p>${esc(t('That page did not load: {error}', { error: e.message }))}</p></section>`; console.error(e); logError(e, 'load ' + page); return; }
  let out;
  try { out = await mod.render(params); }
  catch (e) { console.error(e); logError(e, 'render ' + page); out = html`<section class="panel"><p class="eyebrow">${t('Something broke')}</p><pre>${e.stack || e}</pre></section>`; }
  if (seq !== _seq) return;   // a newer navigation won
  // Whatever the previous page started (maps, timers, observers) stops before its markup goes.
  if (_cleanup) { try { _cleanup(); } catch (e) { console.error(e); } _cleanup = null; }
  main.innerHTML = String(out);
  document.title = (mod.title ? t(typeof mod.title === 'function' ? mod.title(params) : mod.title) + ' · ' : '') + 'Run315';
  if (mod.mount) { try { const c = await mod.mount(main, params); if (typeof c === 'function') _cleanup = c; } catch (e) { console.error(e); logError(e, 'mount ' + page); } }
  if (!quiet) window.scrollTo(0, 0);
}
export const rerender = () => route(true);

// House standard 43: the same keys in every app. Never while typing in a field.
// i18n-keys: Keyboard | Show this list | Search this page | Close, or go back | Open a section
const KEYS = [['?', 'Show this list'], ['/', 'Search this page'], ['Esc', 'Close, or go back'], ['1 – 5', 'Open a section']];
function showKeys() {
  if (document.querySelector('dialog.keys')) return;
  const d = document.createElement('dialog'); d.className = 'sure keys';
  d.innerHTML = String(html`<p class="eyebrow">${t('Keyboard')}</p><dl class="kv">${KEYS.map(([k, what]) => html`<dt><kbd>${k}</kbd></dt><dd>${t(what)}</dd>`)}</dl>
    <div class="sure-row"><button class="btn" type="button">${t('Close')}</button></div>`);
  d.querySelector('button').onclick = () => d.close();
  d.onclose = () => d.remove();
  document.body.appendChild(d); d.showModal();
}
function onKey(e) {
  const el = e.target, typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;   // an open dialog handles its own Esc
  if (e.key === 'Escape') {
    const nav = document.getElementById('nav');
    if (nav.classList.contains('open')) nav.classList.remove('open');
    else if (typing) el.blur();
    else if (parseHash().params.id) history.back();
    return;
  }
  if (typing) return;
  if (e.key === '?') { e.preventDefault(); showKeys(); }
  else if (e.key === '/') {
    const box = document.querySelector('#page input[type="search"], #page input[type="text"], #page textarea');
    if (box) { e.preventDefault(); box.focus(); }
  } else if (/^[1-5]$/.test(e.key)) {
    const tab = document.querySelectorAll('#tabbar a')[+e.key - 1] || (e.key === '5' && document.getElementById('more'));
    if (tab) tab.click();
  }
}

// House standard 24: the theme is font.js's (one list for every app). A choice made in Run315's old
// three-way switch moves over once, then the old setting goes.
function adoptHouseTheme() {
  const old = state.local.theme;
  if (old === undefined) return;
  if ((old === 'light' || old === 'dark') && globalThis.appFont?.setTheme && appFont.theme() === 'system') appFont.setTheme(old);
  delete state.local.theme; save('ui');
}

async function boot() {
  // The chosen language's words arrive with font.js; wait briefly so the first page is drawn in it.
  await Promise.race([globalThis.appFont?.ready, new Promise(r => setTimeout(r, 2500))]).catch(() => {});
  await loadState();
  // Records derived before the core/detail split carry their heavy detail in the synced state;
  // move it out once, before anything renders (the next sync uploads the slim copy).
  try {
    const { slimAll } = await import('./derive.js');
    if (await slimAll(state)) save('derive-migrate');
  } catch (e) { console.warn('slimming derived records failed', e); }
  adoptHouseTheme();
  // Re-render on data that came from elsewhere (Drive, the cowork inbox); a page's own edits re-render themselves.
  let pending = null;
  onChange(why => {
    if (['cloud-data', 'cloud-strength', 'cowork-import', 'demo', 'derive'].includes(why)) { clearTimeout(pending); pending = setTimeout(() => route(true), 150); }
    else if (why === 'cloud-meta') renderNav(parseHash().route);
  });
  addEventListener('hashchange', () => route());
  addEventListener('keydown', onKey);
  // the account picture (font.js): redraw the nav's copy when it arrives, and a tap on it opens the sync settings
  document.addEventListener('app-account-change', () => renderNav(parseHash().route));
  document.addEventListener('app-account-click', () => { location.hash = '#/sync'; });
  // charts and maps read the palette when they draw: redraw in the new theme
  document.addEventListener('app-theme-change', () => route(true));
  await route();
  // Records derived under an older version (before the HR-trace load, say) are re-derived
  // quietly once the app is up, one stream at a time, from streams already on this device.
  setTimeout(async () => {
    try {
      const D = await import('./derive.js'), { streamIds } = await import('./store.js');
      const stale = (await streamIds()).filter(id => state.activities[id] && (state.derived[id]?.v || 0) < D.DERIVE_VERSION);
      if (stale.length) { await D.deriveAll(state, stale); save('derive'); }
    } catch (e) { console.warn('re-deriving stale records failed', e); }
  }, 5000);
  drive.startAutoSync();
  cowork.startScheduler();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
boot();
