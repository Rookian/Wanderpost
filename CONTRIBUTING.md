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

Careful with a development instance:
- Create the `WANDERPOST_HOME` folder first; the server doesn't create it, and settings are
  silently not saved otherwise.
- `whatsapp-profile/` is still the one in the app folder: a development instance is signed in
  as your real WhatsApp account and **can post to your real Status**, and it can't run while
  the normal app has the WhatsApp window open
  ([TD-25](docs/TECH-DEBT.md#td-25-a-development-instance-shares-the-real-whatsapp-profile)).
  Use the `dryRun` option, or don't open the WhatsApp window.

| Variable / flag | Effect |
|---|---|
| `WANDERPOST_HOME` | Folder for `settings.json`, `places.json` and `maps/` (default: the app folder) |
| `WANDERPOST_PORT` | First port to try (default 4870; the next 20 are tried if taken) |
| `--no-restart` | One process, no supervisor and no self-restart ([ADR-0009](docs/adr/0009-self-updating-server-with-supervisor.md)) |
| `--no-browser` | Don't open the browser at start |
| `<folder>` | Open this folder directly |

## Tests

```
npm test                 # all: unit, API, UI
npm run test:unit        # node:test, pure functions (about 1 s)
npm run test:api         # node:test against a real server process (about 10 s)
npm run test:ui          # Playwright in Google Chrome (about 1 min)
npm run test:ui:report   # open the last UI test report
```

| Layer | Where | What it covers |
|---|---|---|
| Unit | `test/unit/` | Dates, positions, crops, video sizing and splitting, ffmpeg arguments, text splitting, colour grading, publisher helpers |
| API | `test/api/` | Journeys, media listing and marks, path safety, thumbnails, making a release (photos, a rendered video, captions, manifest), sent marks |
| UI | `test/ui/` | Start animation, journeys, pick view keys, the main flow from pick to publish, publishing up to a day, marking a release as sent |

How the tests are built ([ADR-0011](docs/adr/0011-testing-strategy.md)):

- **`test/helpers/server.js`** starts a real server per test (file) with a temporary
  `WANDERPOST_HOME`, a free port, `TZ=Asia/Makassar` and a copy of **`test/fixtures/trip/`**
  (six CC0 photos with EXIF time and GPS over two days, one 6 s video). Nothing on your
  machine is touched.
- **`test/ui/fixtures.js`** gives each UI test an `app` (that server, with the journey "Test
  Trip") and a `page` with the outside world simulated: WhatsApp (a fake publisher that marks
  posts as sent on the server; `page.whatsapp.posted` lists them), the day map (a fixed
  picture), place names and spelling (empty answers). The test fails if the page throws an
  error. Use `test.use({ skipSplash: false })` to see the start animation.
- Tests that need ffmpeg skip themselves when it is missing.
- The UI tests run in Google Chrome (`channel: 'chrome'`), because Playwright's Chromium can't
  play H.264 videos. A Chrome somewhere else: `CHROME_PATH=/path/to/chrome`.

Writing a test:

- Assert on what the user sees (`getByRole`, `getByText`) and on the files the app writes in
  the journey folder (`app.trip`), which are the real result.
- Wait with `expect.poll` or web-first assertions, not fixed sleeps (short sleeps are fine
  only for video playback).
- New fixture media must be free of rights (CC0) and small; credit them in
  [docs/DEMO-CREDITS.md](docs/DEMO-CREDITS.md).

The publisher is not tested against the real WhatsApp Web. Before a trip, or after changing
`publisher.js`, run a dry run as described in
[docs/PUBLISHING.md](docs/PUBLISHING.md#testing-without-posting).

## Continuous integration

[`.github/workflows/test.yml`](.github/workflows/test.yml) runs on every push and pull request:

- **Linux:** unit, API and UI tests; on failure the Playwright report and traces are kept as
  an artifact for 14 days.
- **Windows:** unit and API tests, because the app runs on Windows (paths, ffmpeg lookup).

## Code conventions

- **No build step.** The page is plain scripts in `public/`, loaded in the order of
  `index.html`, sharing one global scope ([ADR-0002](docs/adr/0002-no-build-step-plain-browser-scripts.md)).
  Code that the server or publisher also needs goes into a file that works in both (see
  `grade.js`, `textsplit.js`).
- **API routes** are entries of the `routes` table in `server.js`. Throw
  `Object.assign(new Error('Plain words for the user'), { code: 400 })` for client errors; the
  message is shown in the page.
- **Files from the page are untrusted:** use `fileInFolder`, `releaseDir` and `statusFile`.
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
