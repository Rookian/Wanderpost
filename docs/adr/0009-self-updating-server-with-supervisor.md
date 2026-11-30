# 0009. The server updates itself, watched by a small supervisor

- **Status:** Accepted
- **Date:** 2026-11-14

## Context

The app is changed while it is in use (often by an AI assistant working on the code). The
traveller should not have to restart anything, but a restart must never interrupt a running
release or publish.

## Decision

`node server.js` starts a supervisor that runs the real server as a child (`--child`). The
server watches its own files: page files make the open page reload; `server.js`,
`publisher.js`, `lib/*.js`, `public/grade.js` or `public/textsplit.js` make the server exit
with code 75 at a quiet moment (no video job, publishing, identification, preview, thumbnail
or originals export), after `node --check` passed. The supervisor then starts it again
without opening a new browser tab.

## Consequences

- Changes are live without user action; a syntax error keeps the old version running. A new
  package the code needs is installed first (`tools/check-deps.js`, then `npm install`); if
  that fails, the old version keeps running. Other errors (a missing function, a
  half-finished `git pull`) are not caught: the server restarts into the broken code, and the
  supervisor's crash restarts give up after a few tries.
- A crash is restarted after a pause that grows (1, 2, 4 … 60 s); if it keeps crashing right
  after the start, the supervisor gives up and says so.
- Every restart closes the WhatsApp window (it is signed in again from the profile).
- Two processes; `--no-restart` runs a single process (used by the tests).
- In-memory job state is lost on restart, but the restart waits for jobs, and why the last
  publishing stopped is kept on disk (`last-publish.json`).
