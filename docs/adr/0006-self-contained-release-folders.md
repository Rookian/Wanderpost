# 0006. Self-contained release folders; sent state only in their manifests

- **Status:** Accepted
- **Date:** 2026-10 (recorded 2026-11-29)

## Context

A post on WhatsApp can't be taken back, and posting the same thing twice is embarrassing.
Publishing can be interrupted at any point (closed window, lost connection, crash).

## Decision

Making a release writes a folder `WhatsApp/Releases/<date> release <n>/part 1 of 1/` with the
finished files, numbered in posting order, a `captions.txt` and a `release.json` manifest that
lists every file with its key, caption, type, size and `sentAt`. Whether a post is in a release
and whether it was sent is read from these manifests only; nothing else stores it. `sentAt`
is written right after WhatsApp confirmed the post.

## Alternatives considered

- **Keeping the sent state in `_posts.json`:** a second place that can disagree with the
  release files.
- **Posting directly from the originals:** no record of what exactly went out, and every
  retry would re-render.

## Consequences

- An interrupted run continues with the posts that have no `sentAt`.
- The release folder documents exactly what was posted, in which order, with which caption.
- A post that was released but not yet sent can still be changed; the file is updated before
  publishing. Sent posts are locked (409).
