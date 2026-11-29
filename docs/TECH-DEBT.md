# Wanderpost: technical debt register

Known weak spots in the code and the setup, with what they cost and what would fix them.
New findings get the next number; fixed ones move to [Resolved](#resolved) with the commit.

**Priority:** High = fix soon (risk to data, posts or security) · Medium = fix when working in
that area · Low = nice to have.
**Effort:** S = hours · M = a day or two · L = several days.

| ID | Area | Summary | Priority | Effort |
|---|---|---|---|---|
| [TD-01](#td-01-the-local-api-accepts-requests-from-any-web-page) | Security | The local API accepts requests from any web page | High | S |
| [TD-02](#td-02-very-large-files-and-one-global-scope-in-the-page) | Structure | Very large files and one global scope in the page | Medium | L |
| [TD-03](#td-03-front-end-logic-is-tested-only-through-the-ui) | Tests | Front-end logic is tested only through the UI | Medium | M |
| [TD-04](#td-04-video-times-depend-on-the-pcs-time-zone) | Correctness | Video times depend on the PC's time zone | Medium | M |
| [TD-05](#td-05-no-automated-check-against-the-real-whatsapp-web) | Tests | No automated check against the real WhatsApp Web | Medium | M |
| [TD-06](#td-06-errors-swallowed-without-a-trace) | Operability | Errors swallowed without a trace | Medium | S |
| [TD-07](#td-07-no-linting-formatting-or-type-checks) | Tooling | No linting, formatting or type checks | Medium | S |
| [TD-08](#td-08-settings-read-from-disk-on-every-call-migration-inside-a-getter) | Server | Settings read from disk on every call; migration inside a getter | Low | S |
| [TD-09](#td-09-windows-specific-code-spread-through-the-server) | Portability | Windows-specific code spread through the server | Low | S |
| [TD-10](#td-10-job-state-lives-in-memory-only) | Server | Job state lives in memory only | Low | M |
| [TD-11](#td-11-marks-accepted-for-files-that-dont-exist) | Validation | Marks accepted for files that don't exist | Low | S |
| [TD-12](#td-12-leftovers-of-the-old-name-mediapicker) | Naming | Leftovers of the old name "MediaPicker" | Low | S |
| [TD-13](#td-13-the-map-page-loads-leaflet-from-a-cdn-without-integrity-check) | Security | The map page loads Leaflet from a CDN without integrity check | Low | S |
| [TD-14](#td-14-small-code-smells) | Code | Small code smells | Low | S |

---

### TD-01. The local API accepts requests from any web page

**What.** The server listens on 127.0.0.1, but it does not check where a request comes from.
It parses every POST body as JSON whatever its content type, and it checks neither the `Host`
nor the `Origin` header. Any web page open in the same browser can therefore send a "simple"
cross-site request (for example `fetch('http://localhost:4870/api/publish/start', { method:
'POST', mode: 'no-cors', body: '{…}' })`), and a DNS-rebinding page could even read answers.

**Impact.** A malicious page could start publishing a release part that isn't sent yet, change
journeys, or replace the saved API keys. Unlikely, but posts are irreversible.

**Fix.** In the HTTP handler: accept only `Host` values `localhost:<port>` and
`127.0.0.1:<port>`; reject POSTs whose `Origin` is present and not the app's own; require
`Content-Type: application/json` for POSTs (the page already sends it). Add API tests for all
three.

### TD-02. Very large files and one global scope in the page

**What.** `public/posts.js` (about 3,500 lines), `server.js` (about 2,400) and `public/app.js`
(about 2,100) each hold many concerns. The page's scripts share one global scope and depend on
each other through globals and their load order ([ADR-0002](adr/0002-no-build-step-plain-browser-scripts.md)).

**Impact.** Hard to find things, easy to break something far away, hard to unit-test, and
risky to change with several people.

**Fix.** Step by step, behind the existing tests: move the page to ES modules
(`<script type="module">`, no bundler needed) and split `posts.js` into compose, releases,
review/publish and release-making; split `server.js` into `lib/` modules (settings, media,
marks, places, releases, publish, export) with `server.js` as the composition root.

### TD-03. Front-end logic is tested only through the UI

**What.** Rules such as which posts go into a release, automatic day intros and
"Fortsetzung", the days of a release, map pin thinning and the sent summary live inside
`posts.js` and can only be reached through the UI tests.

**Impact.** A failing UI test points to a flow, not to the rule; edge cases (many days,
legacy parts, empty days) are expensive to cover.

**Fix.** Extract these rules into pure, shared files like `textsplit.js` (for example
`public/release-rules.js`) and unit-test them; ideally as part of TD-02.

### TD-04. Video times depend on the PC's time zone

**What.** Cameras store a video's `creation_time` in UTC. `readVideoInfo` converts it with the
time zone of the PC (`stampFromDate(new Date(…))`). Photos keep the camera's local time
(EXIF), so photos and videos only line up when the PC is set to the trip's time zone.

**Impact.** With the PC still on German time during a trip in Indonesia, videos are shifted
by 6 to 7 hours and can land on the wrong day, in the wrong order and in the wrong release.

**Fix.** Use the time zone of the place: from the video's GPS (an offline time zone lookup),
or from the nearest photo in time (EXIF `OffsetTimeOriginal`), or a time zone per journey.
The API tests pin `TZ=Asia/Makassar` for now, which documents the current behaviour.

### TD-05. No automated check against the real WhatsApp Web

**What.** `publisher.js` finds WhatsApp Web's controls by their names. Tests simulate the
publisher; nothing checks the real page automatically.

**Impact.** A change on WhatsApp's side is noticed only when publishing stops.

**Fix.** A manual smoke check before a trip (`dryRun` with a limit, see
[PUBLISHING.md](PUBLISHING.md#testing-without-posting)) as a documented checklist; optionally a
small script that opens WhatsApp Web with the profile and checks that the expected controls
exist, without posting.

### TD-06. Errors swallowed without a trace

**What.** `server.js` has about 36 empty or comment-only `catch` blocks (for example
`saveSettings`: "not critical"). Most are deliberate fallbacks, but they log nothing.

**Impact.** When something goes wrong (a full disk, a locked file, a broken cache) there is
no hint in the console.

**Fix.** A tiny `logOnce(context, err)` helper used in these blocks; keep the fallbacks.

### TD-07. No linting, formatting or type checks

**What.** There is no ESLint, no formatter and no type checking. Style is consistent by
discipline.

**Impact.** Typos in rarely used paths (a misspelled global, an unused variable) are found
only at run time.

**Fix.** ESLint with the recommended rules and the browser globals of each script, run in CI;
later `// @ts-check` with JSDoc types in the shared files.

### TD-08. Settings read from disk on every call; migration inside a getter

**What.** `loadSettings()` reads and parses `settings.json` synchronously each time (15 call
sites, some per request). `loadJourneys()` also writes settings when it migrates the old
"last folder" format, so a read can cause a write.

**Impact.** Small cost per request; surprising side effects; concurrent writes can lose a
change.

**Fix.** Keep settings in memory, write through one function, and run the migration once at
start-up.

### TD-09. Windows-specific code spread through the server

**What.** The folder dialog (PowerShell), Explorer (`explorer.exe`), the `.exe` lookup of
ffmpeg and `Start.bat` are Windows-only and spread through `server.js`.

**Impact.** The app runs on Windows only; on other systems these features fail quietly.

**Fix.** One small `platform` module with `pickFolder`, `reveal`, `openBrowser`, `findTool`.

### TD-10. Job state lives in memory only

**What.** Video jobs, the publish job and the originals export are kept in memory. A restart
(crash or self-update) forgets why publishing stopped.

**Impact.** Small: what was sent is on disk (release manifests), and the restart waits for jobs
to finish. Only the "why did it stop" message is lost.

**Fix.** Write the last publish job's outcome next to the release (`publish.json`).

### TD-11. Marks accepted for files that don't exist

**What.** `/api/favorite`, `/api/love`, `/api/rotate` etc. check that the name is a plain media
file name, but not that the file exists (found while writing the API tests).

**Impact.** Stray entries in `_favorites.json` after a file was renamed or deleted; harmless
today.

**Fix.** Check existence in `fileInFolder` for write routes; clean up entries of missing files
on scan.

### TD-12. Leftovers of the old name "MediaPicker"

**What.** Release manifests carry `kind: 'media-picker-release'`, the temp folder is
`media-picker-previews`, and the page uses `media-picker-*` keys in `localStorage`; the local
folder is still `MediaPicker`.

**Impact.** Confusing for new readers. Renaming the manifest `kind` would break reading
existing releases.

**Fix.** Keep `kind` (it is a format id) but document it; rename the temp folder and the
`localStorage` keys with a one-time fallback to the old keys.

### TD-13. The map page loads Leaflet from a CDN without integrity check

**What.** `docs/map/index.html` loads Leaflet's CSS and JS from unpkg.com without
`integrity` attributes.

**Impact.** If the CDN served a changed file, it would run on the map page the audience opens.

**Fix.** Add `integrity` and `crossorigin` attributes (Subresource Integrity), or serve
Leaflet from the repository.

### TD-14. Small code smells

- `cleanCrop` rounds before clamping, so a crop at the edge can be `0.19999999999999996` wide.
- `localStorage.getItem('media-picker-split')` in `posts.js` is not wrapped in `try`, unlike
  the other storage calls.
- Several JSON shapes (`_posts.json`, `release.json`) are described only in comments; a JSON
  schema per file would make them checkable.

---

## Resolved

| ID | Summary | Resolved |
|---|---|---|
| — | No automated tests | Unit, API and UI tests, CI on GitHub Actions (2026-11-29) |
| — | User guide described old behaviour (parts of 30, "Create release", F to pick) | Guide rewritten (2026-11-29) |
| — | ffmpeg found only as `.exe`; tests could not run on Linux | `tool()` looks for the plain name off Windows (2026-11-29) |
