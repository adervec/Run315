// How the hub's two-device sync test (../CoworkSyncHub/sync-check.mjs, house standard 30) signs
// in to Run315 and makes an edit the app syncs. Playwright pages; made-up data only.
export async function signIn(page) {
  await page.waitForFunction(() => document.querySelector('#nav a'));   // the app has booted
  await page.evaluate(async () => { await (await import('./js/drive.js')).connect(); });
}
export async function edit(page, tag) {
  await page.evaluate(async tag => {
    const S = await import('./js/store.js'), M = await import('./js/merge.js');
    M.put(S.state, 'journal', tag + '-2027-01-01', { kind: 'day', note: 'sync test ' + tag, tags: [] });
    S.save('edit');
  }, tag);
  await page.waitForTimeout(3000);   // the app pushes 2 s after a change
}
export async function has(page, tag) {
  return page.evaluate(async tag => Object.keys((await import('./js/store.js')).state.journal).some(k => k.startsWith(tag + '-')), tag);
}
