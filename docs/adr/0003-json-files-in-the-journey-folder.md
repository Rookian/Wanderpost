# 0003. Journey data as JSON files in the journey folder, no database

- **Status:** Accepted
- **Date:** 2026-10 (recorded 2026-11-29)

## Context

Picks, scenes, captions and releases belong to one trip. The traveller copies, moves and
backs up trip folders (USB drives, Google Drive) and may open a journey on another PC.

## Decision

Everything about a journey is stored in its folder, next to the media, as small JSON files
(`_favorites.json`, `_posts.json`, `<video>.cuts.json`, …) and release folders under
`WhatsApp/Releases/`. App-wide data (the journeys list, keys, caches) is in the app folder.
Files are written atomically (temporary file, then rename), one read-modify-write at a time
per file (`lib/files.js`), and `_posts.json` keeps three backups.

## Alternatives considered

- **SQLite in the app folder:** queries and transactions, but the data would be separated
  from the media and lost when only the trip folder is moved or backed up.
- **One big JSON file per journey:** fewer files, but every small change rewrites
  everything and concurrent writes collide.

## Consequences

- A journey is portable and self-contained; the files are readable without the app.
- No migration tooling: the files carry a `version` and the code reads older shapes.
- No transactions across files: a step writes its file before the next one starts, and the
  release manifests are the single source for "sent" ([ADR-0006](0006-self-contained-release-folders.md)).
  Within one process, writes to the same file are queued; two app instances on the same
  folder are prevented by the start (a second start opens the running app).
- An unreadable `settings.json` is never overwritten: the app keeps working without saving and
  says so.
- The folder must not be shared by two journeys (enforced: 409).
