# Wanderpost: technical debt register

Known weak spots in the code and the setup, with what they cost and what would fix them.
Most entries come from an independent review on 2026-11-29; findings marked *verified* were
reproduced against a running server. New findings get the next number; fixed ones move to
[Resolved](#resolved) with the commit.

**Priority:** Critical = fix before the next publish (security, posting someone else's
content) · High = fix soon (data loss, double posts) · Medium = fix when working in that area ·
Low = nice to have. **Effort:** S = hours · M = a day or two · L = several days.

| ID | Area | Summary | Priority | Effort |
|---|---|---|---|---|
| [TD-01](#td-01-the-local-api-can-be-driven-by-any-web-page) | Security | The local API can be driven by any web page | Critical | S |
| [TD-15](#td-15-command-injection-through-the-folder-dialog) | Security | Command injection through the folder dialog | Critical | S |
| [TD-16](#td-16-release-manifests-can-point-at-any-file-on-the-pc) | Security | Release manifests can point at any file on the PC | Critical | S |
| [TD-08](#td-08-an-unreadable-settingsjson-is-replaced-by-an-empty-one) | Data loss | An unreadable `settings.json` is replaced by an empty one | High | S |
| [TD-17](#td-17-parallel-writes-lose-data) | Data loss | Parallel writes lose data | High | S |
| [TD-20](#td-20-an-empty-request-deletes-all-captions) | Data loss | An empty request deletes all captions | High | S |
| [TD-19](#td-19-request-bodies-are-decoded-chunk-by-chunk) | Data loss | Request bodies are decoded chunk by chunk (umlauts and emoji broken) | High | S |
| [TD-18](#td-18-ways-a-post-can-still-go-out-twice) | Posting | Ways a post can still go out twice | High | M |
| [TD-02](#td-02-very-large-files-and-one-global-scope-in-the-page) | Structure | Very large files and one global scope in the page | Medium | L |
| [TD-03](#td-03-front-end-logic-is-tested-only-through-the-ui) | Tests | Front-end logic is tested only through the UI | Medium | M |
| [TD-04](#td-04-video-times-depend-on-the-pcs-time-zone) | Correctness | Video times depend on the PC's time zone | Medium | M |
| [TD-05](#td-05-the-publish-path-is-not-tested) | Tests | The publish path is not tested | Medium | M |
| [TD-06](#td-06-errors-swallowed-without-a-trace) | Operability | Errors swallowed without a trace | Medium | S |
| [TD-07](#td-07-no-linting-formatting-or-type-checks) | Tooling | No linting, formatting or type checks | Medium | S |
| [TD-09](#td-09-windows-specific-code-crashes-elsewhere) | Portability | Windows-specific code; "reveal folder" crashes the server elsewhere | Medium | S |
| [TD-10](#td-10-the-self-restart-ignores-some-jobs-job-state-lives-in-memory) | Server | The self-restart ignores some jobs; job state lives in memory | Medium | M |
| [TD-21](#td-21-publishing-assumes-an-english-whatsapp-web) | Posting | Publishing assumes an English WhatsApp Web | Medium | S |
| [TD-22](#td-22-video-reuse-can-copy-a-clip-rendered-differently) | Correctness | Video reuse can copy a clip rendered differently | Medium | S |
| [TD-23](#td-23-a-partly-failed-release-breaks-the-order) | Correctness | A partly failed release breaks the order | Medium | S |
| [TD-24](#td-24-toolsshrink-partjs-works-on-one-machine-only) | Tooling | `tools/shrink-part.js` works on one machine only | Medium | S |
| [TD-25](#td-25-a-development-instance-shares-the-real-whatsapp-profile) | Dev setup | A development instance shares the real WhatsApp profile | Medium | S |
| [TD-11](#td-11-marks-accepted-for-files-that-dont-exist) | Validation | Marks accepted for files that don't exist | Low | S |
| [TD-12](#td-12-leftovers-of-the-old-name-mediapicker) | Naming | Leftovers of the old name "MediaPicker" | Low | S |
| [TD-13](#td-13-the-map-page-loads-leaflet-from-a-cdn-without-integrity-check) | Security | The map page loads Leaflet from a CDN without integrity check | Low | S |
| [TD-26](#td-26-caches-grow-and-are-rebuilt) | Performance | Caches grow forever, metadata is re-read on every restart | Low | S |
| [TD-27](#td-27-small-robustness-gaps) | Server | Small robustness gaps | Low | S |
| [TD-14](#td-14-small-code-smells) | Code | Small code smells | Low | S |

---

## Critical

### TD-01. The local API can be driven by any web page

**What.** The server listens on 127.0.0.1 but does not check where a request comes from. It
parses every POST body as JSON whatever its content type, and checks neither `Host` nor
`Origin`. Any web page in the same browser can send "simple" cross-site requests
(`fetch(…, { method: 'POST', mode: 'no-cors', body: '{…}' })`), and a DNS-rebinding page can
also read the answers: a request with `Host: evil.example` is answered (*verified*).

**Impact.** A malicious page could create a journey on any folder and read every photo through
`/media`, delete `_posts.json` (TD-20), start publishing, replace the saved API keys, and reach
TD-15 and TD-16.

**Fix.** In the HTTP handler: accept only `Host` `localhost:<port>` / `127.0.0.1:<port>`;
reject POSTs with a foreign `Origin`; require `Content-Type: application/json`; and send a
per-session token (given to the page in `index.html`) in a header on every API call. API tests
for each rule.

### TD-15. Command injection through the folder dialog

**What.** `pickFolder` (`server.js`, used by `/api/journeys/pick` and `/api/originals/pick`)
builds a PowerShell script with the start folder from the request inside single quotes. Only
the ASCII `'` is escaped, but PowerShell also treats the typographic quotes ‘ ’ ‚ ‛ as single
quotes, so a crafted path can end the string and run a command (found by reading the code;
not run on Windows).

**Impact.** Together with TD-01, any web page could run commands on the PC. Even without an
attacker, a folder like "Alex’s Bali" breaks the dialog.

**Fix.** Never build the path into the script: pass it in an environment variable
(`$env:WP_START`) or base64-encoded as a separate argument.

### TD-16. Release manifests can point at any file on the PC

**What.** `POST /api/releases/manifest` stores each item's `file` as given (it only uses the
base name to measure it). `publish/start` and `publisher.publish` later post
`path.join(dir, item.file)`. A manifest with `"file": "../../../../etc/passwd"` is saved as is
(*verified*).

**Impact.** With TD-01, a web page could publish any picture from the PC, or its own text, to
the user's WhatsApp Status.

**Fix.** Store `path.basename(file)` and require the `statusFile` pattern; in `publish/start`,
check again that every file is inside the part folder.

## High

### TD-08. An unreadable `settings.json` is replaced by an empty one

**What.** `loadSettings()` returns `{}` on any read or parse error; the next `saveSettings`
writes `{...{}, ...patch}` directly (not atomically), and `loadJourneys()` "migrates" by
writing an empty list. Settings are also read from disk on every call.

**Impact.** A file that is truncated, or locked for a moment (antivirus, sync), loses all
journeys, API keys, export folders and view state at the next start (*verified* by the
review).

**Fix.** Keep settings in memory; write atomically; on a parse error keep the file (and a
`.bak`), refuse to save and say so; migrate only when the file is missing.

### TD-17. Parallel writes lose data

**What.** The marks files (`_favorites.json`, …) and `release.json` are updated by
read-modify-write without a lock, and every writer uses the same temporary name
(`file + '.tmp'`). Six picks sent at once: five answered 500 and one was saved (*verified*).
On Windows, a rename also fails while antivirus or Google Drive holds the file.

**Impact.** Picks get lost when keys are pressed quickly; a manual "Mark as sent" during
publishing can lose a `sentAt`, which leads to a double post on Continue.

**Fix.** One async lock per file (a promise chain keyed by path), unique temporary names, and a
retry on `EPERM`/`EBUSY` for the rename.

### TD-18. Ways a post can still go out twice

**What.**
- A long text that becomes several statuses is marked sent only after all its parts; if part 2
  of 3 fails, Continue sends part 1 again.
- If writing `sentAt` fails after a successful Send, the stop reason is `error`, not
  `uncertain`, and Continue sends the post again.
- Two `publish/start` calls at nearly the same time both pass the "already running" check,
  because the job is set only after two awaits.
- "Sent" is detected when "My status" no longer says "Sending"; right after the click the old
  state may still be shown (plausible, not verified).

**Impact.** The documents promise that nothing is sent twice; these are the exceptions.

**Fix.** Record sent text parts in the manifest; treat any failure after Send as `uncertain`;
set the job before the first `await`; confirm "sent" by first seeing "Sending" or by the status
count going up.

### TD-19. Request bodies are decoded chunk by chunk

**What.** `readBody` appends Buffer chunks to a string, so a multi-byte character split
between two chunks is broken. A long caption with umlauts came back with 14 replacement
characters (*verified*). Bodies over 60 MB make the request hang instead of failing.

**Impact.** Broken umlauts and emoji in `_posts.json` and manifests once a body is larger than
one chunk (long texts, many posts).

**Fix.** Collect Buffers, `Buffer.concat`, decode once; answer 413 when too large.

### TD-20. An empty request deletes all captions

**What.** `POST /api/posts` without `folder` counts as the current folder, and `data` that is
not an object deletes `_posts.json` (*verified* with `{}`).

**Impact.** `_posts.json` holds all captions, text posts, day intros and collages, and there is
no backup.

**Fix.** Require `folder`; delete only on an explicit request; keep a few rotating backups.

## Medium

### TD-02. Very large files and one global scope in the page

**What.** `public/posts.js` (about 3,500 lines), `server.js` (about 2,400) and `public/app.js`
(about 2,100) each hold many concerns. The page's scripts share one global scope and depend on
each other through globals and their load order ([ADR-0002](adr/0002-no-build-step-plain-browser-scripts.md)).

**Impact.** Hard to find things, easy to break something far away, hard to unit-test.

**Fix.** Step by step, behind the tests: ES modules for the page (no bundler needed), split
`posts.js` into compose, releases, review/publish and release-making; split `server.js` into
`lib/` modules with `server.js` as the composition root.

### TD-03. Front-end logic is tested only through the UI

**What.** Which posts go into a release, automatic day intros and "Fortsetzung", the days of a
release, pin thinning and the sent summary live inside `posts.js`.

**Fix.** Extract them into pure shared files like `textsplit.js` and unit-test them.

### TD-04. Video times depend on the PC's time zone

**What.** Cameras store a video's `creation_time` in UTC; `readVideoInfo` converts it with the
PC's time zone, while photos keep the camera's local time (EXIF).

**Impact.** With the PC on German time during a trip in Indonesia, videos shift by 6 to 7 hours
and can land on the wrong day and in the wrong release.

**Fix.** Use the place's time zone (from GPS, from the nearest photo's EXIF offset, or one per
journey). The tests pin `TZ=Asia/Makassar`, which documents today's behaviour.

### TD-05. The publish path is not tested

**What.** The UI tests answer all `/api/publish/**` calls inside the browser. Never exercised:
the server's `publish/start` (item mapping, job state, stop reasons) and `publisher.publish`'s
retry and "uncertain" logic, which is the core of not posting twice. Nothing checks the real
WhatsApp Web either.

**Fix.** A fake publisher injected at the server (for example `WANDERPOST_FAKE_PUBLISHER`), and
unit tests of `publish()` with a stub page: retry before Send, error after Send, closed window,
refused file, a long text failing at part 2, `onPosted` throwing. The manual check against the
real page is in [PUBLISHING.md](PUBLISHING.md#testing-without-posting).

### TD-06. Errors swallowed without a trace

**What.** About 36 empty or comment-only `catch` blocks in `server.js`. Most are deliberate
fallbacks, but they log nothing.

**Fix.** A small `logOnce(context, err)` helper in these blocks; keep the fallbacks.

### TD-07. No linting, formatting or type checks

**Fix.** ESLint with the recommended rules and each script's browser globals, in CI; later
`// @ts-check` with JSDoc types in the shared files.

### TD-09. Windows-specific code crashes elsewhere

**What.** The folder dialog (PowerShell), Explorer, the `.exe` lookup and `Start.bat` are
Windows-only and spread through `server.js`. `POST /api/reveal` and `/api/originals/reveal`
spawn `explorer.exe` without an error handler, which crashes the server on other systems
(*verified*); only the browser start at launch is guarded.

**Fix.** One `platform` module (`pickFolder`, `reveal`, `openBrowser`, `findTool`) with error
handling, using `xdg-open` / `open` elsewhere.

### TD-10. The self-restart ignores some jobs; job state lives in memory

**What.** The restart waits for video jobs, publishing, identification and previews, but not
for the originals export or thumbnails: a change during an export kills ffmpeg and leaves a
partial file. Job state (why publishing stopped) is lost on restart. `node --check` catches
only syntax errors, a crashed server is not restarted, and every restart closes the WhatsApp
window.

**Fix.** Also wait for `originalsJob` and the thumbnail queue; write the last publish outcome
next to the release; restart after a crash with a back-off.

### TD-21. Publishing assumes an English WhatsApp Web

**What.** The publisher finds controls by English names ("Add status", "Photos & videos",
"My status", "Sending") and starts Chrome without a fixed language.

**Impact.** With Chrome or WhatsApp in German, the controls are not found, or "sent" is never
detected and the post ends as "uncertain" after 10 minutes.

**Fix.** Start Chrome with `locale: 'en-US'` and `--lang=en-US`; document it in PUBLISHING.md.

### TD-22. Video reuse can copy a clip rendered differently

**What.** A clip is reused when the source name, the whole second of the start and the length
(±0.3 s) match, and the current scene is not turned, graded or cropped. An earlier clip that
*was* turned, graded or cropped, or a scene moved by less than a second, is reused anyway.

**Fix.** Store the render parameters (source, start, end, speed, turn, crop, grade, limits) in
the manifest and reuse only on an exact match.

### TD-23. A partly failed release breaks the order

**What.** When some files fail to render, the release is still written without them; the
failed posts stay in the draft and go out in a later release, out of order.

**Fix.** Don't write the manifest while a file is missing, or retry the failed posts into the
same release.

### TD-24. `tools/shrink-part.js` works on one machine only

**What.** It hard-codes `D:/Indonesia 2026` and an ffmpeg path with a version number, and it
ignores speed, turn, crop, grade, 720p and 30 fps.

**Fix.** Use the manifest's `sourceFolder`, `tool()` and the server's `statusVideoArgs`, or
remove the script and its section in PUBLISHING.md.

### TD-25. A development instance shares the real WhatsApp profile

**What.** `WANDERPOST_HOME` moves settings and caches, but not `whatsapp-profile/`; a second
instance is signed in as the real account and fights over the Chrome profile lock. A
`WANDERPOST_HOME` folder that doesn't exist is not created, so settings are silently not saved.

**Fix.** Create the home folder at start; keep `whatsapp-profile/` under it. Until then,
CONTRIBUTING.md warns about it.

## Low

### TD-11. Marks accepted for files that don't exist

`/api/favorite`, `/api/love`, `/api/rotate` … check the name but not that the file exists.
**Fix:** check existence for write routes; drop entries of missing files on scan.

### TD-12. Leftovers of the old name "MediaPicker"

Manifests carry `kind: 'media-picker-release'`, the temp folder is `media-picker-previews`, the
page uses `media-picker-*` keys in `localStorage`, and the local folder is `MediaPicker`.
**Fix:** keep `kind` (a format id) but document it; rename the rest with a fallback to the old
keys.

### TD-13. The map page loads Leaflet from a CDN without integrity check

**Fix:** add `integrity` and `crossorigin` attributes, or serve Leaflet from the repository.

### TD-26. Caches grow and are rebuilt

The temp folder `media-picker-previews` (720p previews, thumbnails, LUTs) is never cleaned;
the metadata cache lives in memory, so every restart runs ffprobe on all videos again.
**Fix:** clean by age or size at start; keep the metadata cache on disk, keyed by size and
modification time.

### TD-27. Small robustness gaps

- A JSON body `null` gives a 500 (TypeError).
- `dryRun` with a non-numeric `limit` empties the list and then fails.
- `find-place` skips the one-request-per-second queue and the cache of Nominatim.
- `/api/posts/video-pieces` without an open folder gives a 500.
- Port fallback lets a second instance run on the same settings and journey files.
- `isCurrentFolder()` protects only when the caller passes a folder (see TD-20).

### TD-14. Small code smells

- `cleanCrop` rounds before clamping, so a crop at the edge can be `0.19999999999999996` wide.
- `localStorage` calls in `posts.js` (lines around 2341, 3283, 3447) are not wrapped in `try`,
  unlike the others.
- AI model ids are hard-coded and will go stale.
- `gradeId` is a 32-bit hash used as the LUT cache file name.
- JSON shapes (`_posts.json`, `release.json`) are described only in comments; a schema per file
  would make them checkable. The `_*.json` mark files carry no version.

---

## Resolved

| ID | Summary | Resolved |
|---|---|---|
| — | No automated tests | Unit, API and UI tests, CI on GitHub Actions (2026-11-29) |
| — | User guide described old behaviour (parts of 30, "Create release", F to pick) | Guide rewritten (2026-11-29) |
| — | ffmpeg found only as `.exe`; tests could not run on Linux | `tool()` looks for the plain name off Windows (2026-11-29) |
