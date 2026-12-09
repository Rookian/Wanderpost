# 0011. Tests: node:test for unit and API, Playwright for the UI, WhatsApp simulated

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The app had no automated tests. Most risk is in the flows (pick → compose → release →
publish) and in file handling; much of the logic lives in large browser scripts with a shared
global scope ([ADR-0002](0002-no-build-step-plain-browser-scripts.md)). Real WhatsApp, Google
Maps and LanguageTool can't be used in tests.

## Decision

- **Unit tests** with Node's built-in `node:test` for pure functions of the server and the
  shared scripts.
- **API tests** with `node:test` against a real server process started per test file, with
  its own temporary settings folder (`WANDERPOST_HOME`), a free port (`WANDERPOST_PORT`) and a
  copy of a small fixture trip (CC0 photos with EXIF and GPS, a 6 s video).
- **WhatsApp** is replaced in the server by `test/helpers/fake-publisher.js`
  (`WANDERPOST_FAKE_PUBLISHER`): the real posting loop (`runPublish`) with a fake driver whose
  behaviour a test controls (fail before or after Send, close the window, refuse a file). So
  the server's whole publish path runs in API and UI tests. The loop itself is also
  unit-tested with an in-memory driver.
- **The Windows Recycle Bin** is replaced by a folder (`WANDERPOST_FAKE_TRASH`). Outside
  systems are mocked, so the same tests run unchanged on every operating system.
- **UI tests** with Playwright Test in Google Chrome (Chromium lacks H.264) against the same
  kind of server. Maps, place names and spelling are replaced in the browser (`page.route`)
  by a fixed picture and empty answers.
- **CI** on GitHub Actions: everything on Linux; unit and API tests also on Windows.

The server got hooks for this: environment variables (`WANDERPOST_HOME`, `WANDERPOST_PORT`,
`WANDERPOST_FAKE_PUBLISHER`), exported helpers, and an exchangeable driver for the
publisher. ESLint runs in CI before the tests.

## Alternatives considered

- **Jest or Vitest:** more features, but extra dependencies; `node:test` is enough.
- **Splitting the browser scripts into modules first** to unit-test them: valuable, but a big
  change; the UI tests protect the behaviour while it happens step by step (TD-02; the rules
  are in `public/rules.js` now).

## Consequences

- `npm test` runs everything locally in about a minute; CI checks every push.
- The real WhatsApp Web page is not covered; it is checked by hand with `dryRun`
  ([PUBLISHING.md](../PUBLISHING.md#testing-without-posting),
  [TD-05](../TECH-DEBT.md#td-05-no-automated-check-against-the-real-whatsapp-web)).
- Front-end logic is tested through the UI only, so failures point to a flow, not a function.
