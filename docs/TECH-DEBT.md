# Wanderpost: technical debt register

Known weak spots in the code and the setup, with what they cost and what would fix them.
The register was filled by an independent review on 2026-11-29; most findings were fixed the
same day (see [Resolved](#resolved)). New findings get the next number (TD-30 …).

**Priority:** Critical = fix before the next publish · High = fix soon (data loss, double
posts) · Medium = fix when working in that area · Low = nice to have.
**Effort:** S = hours · M = a day or two · L = several days.

## Open

| ID | Area | Summary | Priority | Effort |
|---|---|---|---|---|
| [TD-02](#td-02-large-files-and-one-global-scope-in-the-page) | Structure | Large files and one global scope in the page (partly done) | Medium | L |
| [TD-05](#td-05-no-automated-check-against-the-real-whatsapp-web) | Tests | No automated check against the real WhatsApp Web | Medium | M |
| [TD-07](#td-07-no-type-checks) | Tooling | No type checks | Low | M |
| [TD-14](#td-14-json-formats-described-only-in-comments) | Code | JSON formats described only in comments | Low | S |
| [TD-28](#td-28-few-ui-tests-for-error-paths) | Tests | Few UI tests for error paths | Low | M |

### TD-02. Large files and one global scope in the page

**Done.** The server's building blocks moved to `lib/` (dates, files, video settings,
platform, log), and the page's rules to `public/rules.js` (unit-tested).

**Still open.** `public/posts.js` (about 3,350 lines), `server.js` (about 2,600) and
`public/app.js` (about 2,100) still hold several concerns each, and the page's scripts share
one global scope ([ADR-0002](adr/0002-no-build-step-plain-browser-scripts.md)).

**Next steps.** Behind the tests: split `server.js` into route groups (journeys, media,
releases, publish, export) with `server.js` as the composition root; move the page to ES
modules (`<script type="module">`, no bundler needed) and split `posts.js` into compose,
releases, review & publish and release making.

### TD-05. No automated check against the real WhatsApp Web

**Done.** The posting loop is unit-tested with a fake driver, and the server's publish path
runs end to end in the API and UI tests with a fake WhatsApp
([ADR-0011](adr/0011-testing-strategy.md)).

**Still open.** Whether WhatsApp Web's page still has the controls the publisher looks for is
only checked by hand ([PUBLISHING.md](PUBLISHING.md#testing-without-posting)). A small script
that opens WhatsApp Web with the profile and checks the expected controls, without posting,
would warn before a trip.

### TD-07. No type checks

ESLint runs in CI. There is no type checking. **Fix:** `// @ts-check` with JSDoc types in
`lib/` and the shared page files (`rules.js`, `textsplit.js`, `grade.js`), checked by
`tsc --noEmit` in CI.

### TD-14. JSON formats described only in comments

The formats of `_posts.json`, `release.json` and the mark files are described in comments and
in [ARCHITECTURE.md](ARCHITECTURE.md#6-data). A JSON schema per file would make them
checkable, for example in the API tests.

### TD-28. Few UI tests for error paths

The UI tests cover the main flows. Error paths are tested at the API level (publishing that
stops or crashes, unreadable files, refused requests), but not in the page: the "Did post N
arrive?" question, a release whose file could not be made (it must stay in the draft), the
warnings about an unreadable `settings.json` or `_posts.json`.

---

## Resolved

All on 2026-11-29 and 2026-11-30. A second independent review of the fixes found more
(an update without the new package, unreadable files treated as empty, a crash in the middle
of a post, old grade ids, renders recorded too early); those are fixed too and covered by
tests (see the CHANGELOG).

| ID | Was | Fix |
|---|---|---|
| TD-01 | Any web page in the same browser could drive the local API (cross-site requests, DNS rebinding) | `guard()` in `server.js`: the `Host` must be the server itself; requests marked cross-site or with a foreign `Origin` are refused; API calls need the `X-Wanderpost` header (or the app's own `Origin`, for beacons); POST bodies must be JSON ([ADR-0012](adr/0012-protecting-the-local-api.md)) |
| TD-15 | Command injection through the PowerShell folder dialog | The start folder goes in an environment variable, never into the script |
| TD-16 | Release manifests could point at any file on the PC | `partFileName()`: only `NN_name.ext` inside the part folder, checked when saving and before publishing |
| TD-08 | An unreadable `settings.json` was replaced by an empty one | Settings in memory, written atomically; an unreadable file is kept (with a copy), nothing is saved, the page says so; a BOM is fine. The same for `_posts.json` and the mark files: a file that can't be read is never treated as empty |
| TD-17 | Parallel writes lost data (shared temporary name, no lock) | One read-modify-write at a time per file (`withLock`), unique temporary names, retries while Windows holds a file |
| TD-19 | Request bodies decoded chunk by chunk (umlauts and emoji broken), large ones hung | Decoded as a whole; 413 when too large; 400 for anything but a JSON object |
| TD-20 | An empty request deleted `_posts.json` | Saves need their folder and an object; removing is explicit; three backups (`_posts.json.bak1…3`) |
| TD-18 | Double posts: long texts, failures while ticking, two starts at once, a crash while posting, "sent" detected too early | Text parts recorded (`textsSent`), and such a text can't be edited any more; "It is there" for a long text records the part that was going out (`/api/publish/arrived`); failures after Send or while recording count as uncertain; the post going out is noted on disk, so after a crash the app asks; the publish job is claimed before the first `await`; "sent" needs "Sending" or a change after the click, else 15 s without "Sending" |
| TD-03 | Front-end rules tested only through the UI | `public/rules.js` with unit tests |
| TD-04 | Video times followed the PC's time zone | Time zone of the place from the video's GPS (offline, `tz-lookup`); the PC's zone only without GPS ([ADR-0013](adr/0013-video-times-in-the-time-zone-of-the-place.md)) |
| TD-06 | Errors swallowed without a trace | `logOnce` / `logUnlessMissing` in the fallbacks |
| TD-07 (part) | No linting | ESLint (recommended rules), in CI |
| TD-09 | "Reveal folder" crashed the server outside Windows | `lib/platform.js`: `reveal()` with error handling; the folder dialog says it needs Windows |
| TD-10 | The restart didn't wait for every job; why publishing stopped was lost | Waits for the originals export and thumbnails; the last interrupted publish is kept in `last-publish.json`; a crash is restarted with a growing pause |
| TD-11 | Marks for files that don't exist | 404 when setting a mark for a missing file; removing one still works |
| TD-12 | Leftovers of the old name | Temp folder `wanderpost-previews`, browser keys `wanderpost-*` (old ones still read); the manifests' `kind` stays as a format id |
| TD-13 | Leaflet loaded without integrity check | `integrity` and `crossorigin` on the map page |
| TD-14 (part) | Crop edges, 32-bit grade ids, unguarded browser storage, hard-coded AI models | Exact crop edges, 64-bit grade ids, one safe storage helper; the AI model can be set (`aiModel` in `settings.json`); mark files carry a `version` |
| TD-21 | Publishing assumed an English WhatsApp Web | The WhatsApp window opens in English (`locale`, `--lang`) |
| TD-22 | Video reuse could copy a clip rendered differently | Reused only on an exact match of how it was made (`_renders.json`); clips are rendered into a temporary file and listed only when finished |
| TD-23 | A partly failed release broke the order | No release is made unless every file was made; everything stays in the draft |
| TD-24 | `tools/shrink-part.js` worked on one machine only | Uses the manifest's journey folder and the server's renderer; tested |
| TD-25 | A development instance shared the real WhatsApp profile | `whatsapp-profile/` lives next to the settings (`WANDERPOST_HOME`), which is created at start |
| TD-26 | Caches grew forever; metadata re-read on every restart | The temp cache is cleaned (30 days, 5 GB); video metadata is kept on disk |
| TD-27 | Small robustness gaps | JSON `null` bodies, `dryRun` limits, `find-place` in the request queue, `video-pieces` without a folder, a second start opens the running app, stricter release file names (no control characters, no dot or space at the end) |
| TD-29 | Deleting a file had a Linux-only stand-in and a Windows-only test case | The Recycle Bin is mocked in the tests (`WANDERPOST_FAKE_TRASH`), like WhatsApp; the same test everywhere |
| — | An update with a new package broke the app (second review) | `tools/check-deps.js`: `Start.bat` and the self-update install what is missing first |
| — | New grade ids made graded posts in unsent releases look changed (second review) | Older ids still count as the same grade; crop keys compared with a tolerance |
| — | No automated tests | Unit, API and UI tests, CI on GitHub Actions |
| — | User guide described old behaviour | Guide rewritten |
| — | ffmpeg found only as `.exe` | `tool()` looks for the plain name off Windows |
