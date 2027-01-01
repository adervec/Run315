// The small UI kit every page uses: escape-first templating, formatting, a markdown
// renderer for agent replies, and the SVG plumbing the charts share. No framework --
// pages are functions that return HTML strings, and the router swaps them in.
import { fmtTime, fmtPace } from './lib/fitness.js';
import { renderChart } from './charts.js';
export { fmtTime, fmtPace };

// ---- languages (house standard 20): t() lives in js/i18n.js so the analysis modules can use it ----
import { t, fmt, showDate } from './i18n.js';
export { t };
import { state, save } from './store.js';
import { put, remove } from './merge.js';

// ---- templating: html`...` escapes every interpolation unless it is raw() or another html`` ----
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(String(s ?? ''));
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const part = v => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Raw(out);
}

// ---- formatting ----
export const km = (m, d = 1) => (m == null ? '--' : (m / 1000).toFixed(d));
export const pace = (s, m) => (s && m ? fmtPace(s, m) : '--');
export const signed = v => { const n = Math.round(v || 0); return (n > 0 ? '+' : n < 0 ? '−' : '+') + Math.abs(n); };
// '2026-08-18…' (a stored day, read as that local day) or a Date -> the reader's date: ISO
// 2026-08-18 by default (house standard 28). The second argument is kept for old callers.
export function day(v) {
  if (v instanceof Date) return showDate(v);
  const s = String(v);
  return showDate(new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)));
}
export const typeLabel = t => String(t || 'other').replace(/_/g, ' ');
export function ago(iso) {
  if (!iso) return t('never');
  if (fmt()) return (Date.now() - new Date(iso)) < 90000 ? t('just now') : fmt().relative(iso);
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 90) return 'just now';
  if (s < 5400) return Math.round(s / 60) + ' min ago';
  if (s < 129600) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}

// ---- markdown: escape-first, for agent and coach replies (headings, bullets, bold, code, tables) ----
// Fenced blocks first: ```chart {spec} ``` becomes a drawn chart (js/charts.js), any other
// fence a <pre>; the prose between them goes through mdText.
export function md(text) {
  const parts = String(text ?? '').split(/```(\w*)[ \t]*\n([\s\S]*?)```/);
  let out = '';
  for (let i = 0; i < parts.length; i += 3) {
    out += mdText(parts[i]).s;
    if (i + 2 >= parts.length) break;
    const lang = parts[i + 1], body = parts[i + 2];
    if (lang === 'chart') {
      try { out += renderChart(JSON.parse(body)); continue; } catch (e) { out += `<p class="chart-note">A chart that could not be drawn (${esc(e.message)}):</p>`; }
    }
    out += `<pre class="review">${esc(body)}</pre>`;
  }
  return raw('<div class="md">' + out + '</div>');
}
function mdText(text) {
  const out = []; let list = false, table = null;
  const inline = l => l.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  const flushTable = () => {
    if (!table) return;
    const rows = table.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r)).map(r => r.replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim())));
    out.push('<div class="table-scroll"><table><thead><tr>' + rows[0].map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>'
      + rows.slice(1).map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
    table = null;
  };
  for (const rawLine of esc(text).split('\n')) {
    const line = rawLine.trim(), bullet = /^[-*] /.test(line), isRow = line.startsWith('|');
    if (isRow) { (table = table || []).push(line); continue; } else flushTable();
    if (bullet && !list) { out.push('<ul>'); list = true; } else if (!bullet && list) { out.push('</ul>'); list = false; }
    if (!line) continue;
    const l = inline(line);
    if (line.startsWith('### ')) out.push(`<h4>${l.slice(4)}</h4>`);
    else if (line.startsWith('## ')) out.push(`<h3>${l.slice(3)}</h3>`);
    else if (line.startsWith('# ')) out.push(`<h3>${l.slice(2)}</h3>`);
    else if (bullet) out.push(`<li>${l.slice(2)}</li>`);
    else out.push(`<p>${l}</p>`);
  }
  flushTable();
  if (list) out.push('</ul>');
  return raw(out.join(''));
}

// ---- charts ----
// "x,y x,y" for a series of values, scaled into width x height; `top` shared across series.
export function polyline(vals, top, width = 680, height = 140, pad = 8) {
  if (!vals.length) return '';
  const step = width / Math.max(vals.length - 1, 1);
  return vals.map((v, i) => (i * step).toFixed(1) + ',' + (height - ((v || 0) / (top || 1)) * (height - pad)).toFixed(1)).join(' ');
}

// ---- page furniture ----
export function pageHead(title, sub, actions) {
  return html`<header class="page-head"><div><h1>${title}</h1>${sub ? html`<p class="sub">${sub}</p>` : ''}</div>
    ${actions ? html`<div class="actions">${actions}</div>` : ''}</header>`;
}
export function emptyState(title, body, actions) {
  return html`<section class="panel empty-state"><h2>${title}</h2><p>${body}</p>${actions || ''}</section>`;
}
let _toastTimer;
// action: { label, run } adds one button to the message (Undo).
export function toast(msg, ms = 3200, action) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false;
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { el.hidden = true; action.run(); };
    el.appendChild(b);
  }
  clearTimeout(_toastTimer); _toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
// House standard 35: undo, not "are you sure?". The change has already happened; Undo stays 8 seconds.
export const undoToast = (msg, undo) => toast(msg, 8000, { label: t('Undo'), run: undo });
// Delete one synced record at once. Undo puts it back as a newer edit, which beats the tombstone on every device.
// ponytail: no 30-day trash page; a tombstone here is only a time. Keep the deleted record beside it when one is wanted.
export function removeWithUndo(coll, id, msg, redraw = () => {}) {
  const rec = state[coll] && state[coll][id];
  if (!rec) return;
  remove(state, coll, id); save('edit');
  undoToast(msg, () => { put(state, coll, id, rec); save('edit'); redraw(); });
  redraw();
}
// The one question still asked (erasing everything, or a change that cannot be undone): a real dialog, never confirm().
export function sure(message, okLabel) {
  return new Promise(res => {
    const d = document.createElement('dialog'); d.className = 'sure';
    d.innerHTML = String(html`<p>${message}</p><div class="sure-row"><button class="btn btn-ghost" type="button" value="">${t('Cancel')}</button><button class="btn" type="button" value="yes">${okLabel}</button></div>`);
    d.querySelectorAll('button').forEach(b => { b.onclick = () => d.close(b.value); });
    d.onclose = () => { d.remove(); res(d.returnValue === 'yes'); };
    document.body.appendChild(d); d.showModal();
  });
}
// Inject a page's own CSS once.
const _css = new Set();
export function useCss(id, css) {
  if (_css.has(id) || !css || typeof document === 'undefined') return;
  _css.add(id);
  const s = document.createElement('style'); s.dataset.page = id; s.textContent = css; document.head.appendChild(s);
}
export const link = (route, text, cls = 'quiet-link') => html`<a class="${cls}" href="#/${route}">${text}</a>`;

// The connected Google account's picture (round, 24 px) -- nothing when there is none.
export const avatar = account => (account && account.picture
  ? html`<img class="avatar" src="${account.picture}" alt="" referrerpolicy="no-referrer" width="24" height="24">` : '');
