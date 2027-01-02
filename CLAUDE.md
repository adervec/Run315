# Run315

Notes for the coding agent that works on this repo.

## House standards (shared across every app by this maker)

@../CoworkSyncHub/HOUSE-STANDARDS.md

GymTracker315 is the flagship fitness app. Run315 is its companion for cardio: it analyses runs and rides and defers to GymTracker for strength, logging and anything the two could both do (link there, read its data, never grow a rival feature here).

For this app:
- Check the standards: `node ../CoworkSyncHub/standards.mjs run315 -v`. Keep it all `ok` before pushing.
- Sync test: `node ../CoworkSyncHub/sync-check.mjs Run315 --dir .` (uses `sync-recipe.mjs`; run it after touching `js/drive.js` or `js/merge.js`)
- Cowork: `js/cowork.js` on the shared cloud panel (`cowork.mount`). The garmin and strava channels are `fetch` channels, answered by the runner's own exporters in `../CoworkSyncHub/fetchers/`; the AI channels carry their own evidence, because the runner's AI has no files.
- Test: `npm run lint && npm test` (tests pin TZ=UTC via test/tz.mjs; pin a zone explicitly to test local days)
- Deploy: push to main: pages.yml tests, publishes, live-checks and tags
- Work on `main`, push your own work when it passes, and add user-visible changes to `whatsnew.json`.
