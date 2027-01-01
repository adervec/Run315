// Cloud sync, in the reader's private app folder, through font.js's appFont.cloud (house
// standards 1 and 30): no vendor code here, and no device ever writes over a cloud copy it has
// not read.
//
// Two kinds of file:
//   run315-state.json      the synced state (merge.js): read, merged record by record, written
//   stream-<id>.json       one per activity, written once by the device that imported
//   detail-<id>.json       it (the desktop), fetched on demand by the others (the phone)
import { state, save, mergeIn, payload, idbGet, idbSet, getStream, putStream, getDetailRec, putDetailRec, isDataChange } from './store.js';
import { fingerprint } from './merge.js';

const STATE_FILE = 'run315-state.json';
const MAX_BYTES = 400e6;   // a decade of days and derived results; font.js's default stops at 50 MB
const cloud = () => (globalThis.appFont && globalThis.appFont.cloud) || null;

// Sign-in only works from origins registered with the vendor; say so rather than fail in a popup.
export function originAllowed() {
  if (typeof location === 'undefined') return false;
  const h = location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || location.origin === 'https://adervec.github.io';
}
const meta = () => (state.local.cloud = state.local.cloud || {});
export const driveOn = () => !!meta().enabled && !!cloud();
export const cloudLabel = () => (cloud() ? cloud().label() : 'Google Drive');
export const account = () => (driveOn() && globalThis.appFont.getAccount && globalThis.appFont.getAccount()) || null;

// A background sync never opens the vendor's window: an expired sign-in stops it with RECONNECT
// until the next click on Sync now.
export const RECONNECT = 'Sign-in expired: press Sync now to reconnect.';
async function signIn(interactive) {
  try { await cloud().signIn({ silent: !interactive }); }
  catch (e) { throw interactive ? e : new Error(RECONNECT); }
}
async function readJson(name) {
  const text = await cloud().read(name);
  if (!text) return null;
  try { return globalThis.appFont.parseJSON(text, MAX_BYTES); } catch { return null; }
}

// Another app's file in the shared folder, read-only. GymTracker's gymtracker-state.json is the
// one Run315 reads; it never writes there.
export async function readAppFile(name) { return driveOn() ? readJson(name) : null; }

let _busy = false;
function stamp(patch) { Object.assign(meta(), patch); save('cloud-meta'); }

// Pull, merge, push. One function, because a push is never safe without the pull before it.
// ponytail: not appFont.cloud.syncDoc, which hashes the whole document several times a sync: this
// state runs to tens of MB, so the cheap fingerprint and the cloud file's version decide instead.
// Same rules: read whenever the cloud or this device changed since they last agreed, merge, write
// only if different, and look once more just before writing. Move to syncDoc if it learns to be cheap.
export async function sync(interactive = false) {
  if (!driveOn() || _busy) return false;
  _busy = true;
  try {
    const C = cloud(), m = meta();
    await C.whenFree();   // house standard 34: never in the middle of an import or a recording
    await signIn(interactive);
    let changed = false;
    for (let tries = 0; ; tries++) {
      const st = await C.stat(STATE_FILE);
      let theirs = st ? m.seenPrint : null;
      if (st && (st.version !== m.seenVersion || fingerprint(payload()) !== m.seenPrint)) {
        const remote = await readJson(STATE_FILE);
        if (C.held()) { await C.whenFree(); continue; }   // something started meanwhile: apply nothing, start over
        if (remote && mergeIn(remote)) changed = true;
        theirs = fingerprint(remote);
      }
      const out = payload(), mine = fingerprint(out);
      if (st && mine === theirs) { stamp({ seenVersion: st.version, seenPrint: mine }); break; }
      // This device holds something the cloud copy does not. Did another device write meanwhile?
      const now = await C.stat(STATE_FILE);
      if ((now && now.version) !== (st && st.version) && tries < 3) continue;
      await C.write(STATE_FILE, JSON.stringify(out));
      stamp({ seenVersion: ((await C.stat(STATE_FILE)) || {}).version, seenPrint: mine });
      break;
    }
    await pushQueued('streamQueue', 'stream', getStream);
    await pushQueued('detailQueue', 'detail', getDetailRec);
    stamp({ lastSync: new Date().toISOString(), lastError: null });
    if (changed) save('cloud-data');   // only then does anything need to re-render
    return true;
  } catch (e) {
    stamp({ lastError: e.message || String(e) });
    return false;
  } finally { _busy = false; }
}

// Streams and details this device made and has not uploaded yet, a few per sync. Each is what
// the watch recorded, or worked out from it: the same on every device, so there is nothing to merge.
async function queue(key, id) {
  const q = new Set((await idbGet('kv', key)) || []); q.add(id); await idbSet('kv', key, [...q]);
}
export const queueStream = id => queue('streamQueue', id);
export const queueDetail = id => queue('detailQueue', id);
async function pushQueued(key, prefix, get, limit = 25) {
  const q = (await idbGet('kv', key)) || [];
  const left = [...q];
  for (const id of q.slice(0, limit)) {
    const rec = await get(id);
    if (rec) await cloud().write(`${prefix}-${id}.json`, JSON.stringify(rec));
    left.splice(left.indexOf(id), 1);
    await idbSet('kv', key, left);
  }
  return left.length;
}
// The heavy derived detail for one activity: local first, then the cloud (and keep it).
export async function fetchDetailRec(id) {
  const local = await getDetailRec(id);
  if (local || !driveOn()) return local || null;
  try {
    const rec = await readJson(`detail-${id}.json`);
    if (rec) { await putDetailRec(id, rec); return rec; }
  } catch (e) { console.warn('detail fetch failed', id, e); }
  return null;
}
// The stream for one activity: local first, then the cloud (and keep it).
export async function fetchStream(id) {
  const local = await getStream(id);
  if (local || !driveOn()) return local || null;
  try {
    const rec = await readJson(`stream-${id}.json`);
    if (rec && rec.channels) { await putStream(id, rec); return rec; }
  } catch (e) { console.warn('stream fetch failed', id, e); }
  return null;
}

export async function connect() {
  if (!originAllowed() || !cloud()) throw new Error('Cloud sync only works on adervec.github.io (or localhost).');
  await cloud().signIn();   // font.js shows the account's picture once signed in
  stamp({ enabled: true, lastError: null });
  return sync(true);
}
export function disconnect() { if (cloud()) cloud().signOut(); stamp({ enabled: false }); }

// Push soon after an edit; pull on focus, when the network returns, and every few minutes.
let _timer = null;
export function startAutoSync(everyMin = 5) {
  let debounce = null;
  const soon = () => { clearTimeout(debounce); debounce = setTimeout(() => sync(), 2000); };
  // Only data changes sync: a device-local save (lastSeen, the cowork log, the theme) never does,
  // nor does a sync's own report of what it merged.
  import('./store.js').then(s => s.onChange(why => { if (driveOn() && isDataChange(why) && !String(why).startsWith('cloud')) soon(); }));
  addEventListener('focus', () => sync());
  addEventListener('online', () => sync());
  clearInterval(_timer);
  _timer = setInterval(() => { if (document.visibilityState === 'visible') sync(); }, everyMin * 60000);
  sync();
}
