# 0008. One part per release; publish the draft up to a chosen day

- **Status:** Accepted (supersedes the earlier "parts of 30 files")
- **Date:** 2026-11-14, extended 2026-11-23

## Context

Releases were first split into parts of 30 files (an old WhatsApp limit for files sent at
once). Publishing posts one by one made that limit irrelevant, and parts confused the
overview. The traveller also wants to publish the first days of a draft and keep later
days for the next release.

## Decision

A new release has exactly one part (`part 1 of 1`). Review & publish asks up to which day to
publish (default: the first two days of the draft). The posts of those days become the
release; later days stay in the draft. A release that starts in the middle of a day begins
with that day's intro again ("Fortsetzung").

## Consequences

- Simpler overview: one release, one list of posts.
- Older releases with several parts stay readable and publishable part by part, with a
  warning before a later part goes out first.
- The days of a release are taken from its files as sent, not from the current order in
  Compose.
