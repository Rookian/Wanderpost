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
`publisher.js` or `public/grade.js` make the server exit with code 75 at a quiet moment (no
video job, no publishing, no identification), after `node --check` passed. The supervisor
then starts it again without opening a new browser tab.

## Consequences

- Changes are live without user action; a syntax error keeps the old version running. Other
  errors (a missing function, a half-finished `git pull`) are not caught by `node --check`:
  the server restarts into the broken code.
- A crash (any exit code other than 75) is not restarted; the supervisor exits too.
- Every restart closes the WhatsApp window (it is signed in again from the profile).
- Two processes; `--no-restart` runs a single process (used by the tests).
- In-memory state (job state, caches) is lost on restart. The restart waits for video jobs,
  publishing, identification and previews, but not for the originals export or thumbnails
  ([TD-10](../TECH-DEBT.md#td-10-the-self-restart-ignores-some-jobs-job-state-lives-in-memory)).
