# Contributing to Wanderpost

How to set up, change, test and release Wanderpost. The design is described in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), decisions in [docs/adr/](docs/adr/README.md),
known weak spots in [docs/TECH-DEBT.md](docs/TECH-DEBT.md).

## Set up

You need Node.js 22 or newer, ffmpeg on the `PATH`, and Git.

```
git clone https://github.com/Rookian/Wanderpost
cd Wanderpost
npm install
npx playwright install chrome        # once, for the UI tests (skip if Google Chrome is installed)
```

`npm start` (or `Start.bat` on Windows) runs the app on http://localhost:4870/. To run it
without touching your real settings, point it at another folder and port:

```
WANDERPOST_HOME=/tmp/wp WANDERPOST_PORT=4900 node server.js --no-restart --no-browser
```

(In PowerShell: `$env:WANDERPOST_HOME='C:\temp\wp'; $env:WANDERPOST_PORT=4900; node server.js --no-restart --no-browser`.)

A development instance with its own `WANDERPOST_HOME` has its own settings, caches and
WhatsApp sign-in (`whatsapp-profile/` lives there too), so it never posts as your real
account unless you sign it in. The folder is created at start.

| Variable / flag | Effect |
|---|---|
| `WANDERPOST_HOME` | Folder for `settings.json`, `places.json` and `maps/` (default: the app folder) |
| `WANDERPOST_PORT` | First port to try (default 4870; the next 20 are tried if taken) |
| `--no-restart` | One process, no supervisor and no self-restart ([ADR-0009](docs/adr/0009-self-updating-server-with-supervisor.md)) |
| `--no-browser` | Don't open the browser at start |
| `<folder>` | Open this folder directly |

## Tests

```
npm test                 # all: lint, unit, API, UI
npm run lint             # ESLint
npm run test:unit        # node:test, pure functions (about 1 s)
npm run test:api         # node:test against real server processes (about 30 s)
npm run test:ui          # Playwright in Google Chrome (about 1 min)
npm run test:ui:report   # open the last UI test report
```

| Layer | Where | What it covers |
|---|---|---|
| Unit | `test/unit/` | Dates and time zones, positions, crops, video sizing and splitting, ffmpeg arguments, text splitting, colour grading, the page's rules (`rules.js`), the posting loop (retries, "uncertain", long texts) |
| API | `test/api/` | Journeys, media and marks, deleting files, who may call the server, path safety, saves that must not lose data, thumbnails, making a release, video reuse, publishing end to end with a fake WhatsApp, `tools/shrink-part.js` |
| UI | `test/ui/` | Start animation, journeys, pick view keys and counts, deleting files, the main flow from pick to publish, publishing up to a day, marking a release as sent, reordering (drag, several at once, out of time order, undo), unpicking, map summaries, collage photo size, shifting scenes, captions in full screen, loading thumbnails |

How the tests are built ([ADR-0011](docs/adr/0011-testing-strategy.md)):

- **`test/helpers/server.js`** starts a real server per test (file) with a temporary
  `WANDERPOST_HOME`, a free port, `TZ=Asia/Makassar` and a copy of **`test/fixtures/trip/`**
  (six CC0 photos with EXIF time and GPS over two days, one 6 s video). Nothing on your
  machine is touched. Options: `journey`, `settings`, `tz`, `whatsapp`, `createHome`.
- **WhatsApp** is replaced in that server by **`test/helpers/fake-publisher.js`**: the real
  posting loop with a fake driver. `startServer({ whatsapp: { fail: { '<file>': 'after' } } })`
  makes a post fail before Send, after Send, as a refused file or a closed window;
  `app.whatsapp.posted()` lists what "went out", `app.whatsapp.plan()` changes the behaviour
  while a test runs.
- **The Recycle Bin** is replaced by a folder (`WANDERPOST_FAKE_TRASH`, `app.trash`): deleted
  files land there. Outside systems like these are mocked; the tests are the same on every
  operating system, with no special cases for Windows or Linux.
- **`test/ui/fixtures.js`** gives each UI test an `app` (that server, with the journey "Test
  Trip") and a `page` with the day map (a fixed picture), place names and spelling (empty
  answers) simulated. The test fails if the page throws an error. Use
  `test.use({ skipSplash: false })` to see the start animation, and `seek(page, t)` to set a
  video's time without playing it.
- Tests that need ffmpeg skip themselves when it is missing.
- The UI tests run in Google Chrome (`channel: 'chrome'`), because Playwright's Chromium can't
  play H.264 videos. A Chrome somewhere else: `CHROME_PATH=/path/to/chrome`.

**Every bug fix comes with a test that fails without the fix.** Write the test first, see
it fail for the reason of the bug, then fix the code and see it pass. If a bug truly can't be
tested automatically (e.g. it only shows in the real WhatsApp Web or only on Windows), say so
in the commit message and add it to [docs/TECH-DEBT.md](docs/TECH-DEBT.md) with what would
make it testable. New features come with tests as well.

Writing a test:

- Assert on what the user sees (`getByRole`, `getByText`) and on the files the app writes in
  the journey folder (`app.trip`), which are the real result.
- Wait with `expect.poll` or web-first assertions, not fixed sleeps. There are no retries:
  a flaky test fails.
- API calls from tests go through `app.api()`, which sends the `X-Wanderpost` header and JSON
  like the page does; a raw request without them is refused.
- New fixture media must be free of rights (CC0) and small; credit them in
  [docs/DEMO-CREDITS.md](docs/DEMO-CREDITS.md).

The publisher's WhatsApp driver is not tested against the real WhatsApp Web. Before a trip, or
after changing `publisher.js`, run a dry run as described in
[docs/PUBLISHING.md](docs/PUBLISHING.md#testing-without-posting).

## Continuous integration

[`.github/workflows/test.yml`](.github/workflows/test.yml) runs on every push and pull request:

- **Linux:** lint, unit, API and UI tests; on failure the Playwright report and traces are
  kept as an artifact for 14 days.
- **Windows:** unit and API tests, because the app runs on Windows (paths, ffmpeg lookup).

## Code conventions

- **No build step.** The page is plain scripts in `public/`, loaded in the order of
  `index.html`, sharing one global scope ([ADR-0002](docs/adr/0002-no-build-step-plain-browser-scripts.md)).
  Code that the server or publisher also needs, and rules worth unit-testing, go into a file
  that works in both (see `grade.js`, `textsplit.js`, `rules.js`). On the server, building
  blocks without state go into `lib/` (CommonJS modules).
- **Every API call from the page uses `api()`**, which sends the `X-Wanderpost` header; the
  server refuses API calls without it ([ADR-0012](docs/adr/0012-protecting-the-local-api.md)).
- **API routes** are entries of the `routes` table in `server.js`. Throw
  `Object.assign(new Error('Plain words for the user'), { code: 400 })` for client errors; the
  message is shown in the page.
- **Files from the page are untrusted:** use `fileInFolder`, `releaseDir`, `statusFile` and
  `partFileName`.
- **Change a file with `withLock(file, …)`** around its read-modify-write, and write it with
  `writeFileAtomic` / `writeJsonAtomic` (`lib/files.js`).
- **Problems the app works around** get a `logOnce(context, err)` line, not an empty `catch`.
- **Write JSON with `writeJsonAtomic`.** Never store a post's sent state anywhere but the
  release manifest ([ADR-0006](docs/adr/0006-self-contained-release-folders.md)).
- **Long work is a job** the page polls, not a long request.
- **Comments say why**, in plain English; the section headers in `server.js`
  (`// ---------- … ----------`) are the map of the file.
- **UI text is English**; content for the audience (dates, automatic texts) is German.
- Keep commits small and focused, with a subject line that says what changes for the user.

## Documentation

| Document | Update when |
|---|---|
| [README.md](README.md) | Features, setup or limits change |
| [docs/GUIDE.md](docs/GUIDE.md) | Anything the user sees changes |
| [docs/PRD.md](docs/PRD.md) | Requirements change (keep the IDs stable) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Containers, components, data files or flows change |
| [docs/adr/](docs/adr/README.md) | A decision is made that is hard to reverse |
| [docs/TECH-DEBT.md](docs/TECH-DEBT.md) | A shortcut is taken, or a debt is paid |
| [CHANGELOG.md](CHANGELOG.md) | Every user-visible change |

## Releasing a new version

Wanderpost is used from the repository; there are no packages.

1. All tests green locally and in CI.
2. Add the changes under a new date in [CHANGELOG.md](CHANGELOG.md).
3. Push to `main`. The running app picks up the change itself
   ([ADR-0009](docs/adr/0009-self-updating-server-with-supervisor.md)) after `git pull`.
4. If `docs/map/` changed, check https://rookian.github.io/Wanderpost/map/ after the Pages
   build.
