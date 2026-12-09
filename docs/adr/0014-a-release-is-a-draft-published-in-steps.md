# 0014. A release is a draft, published in lettered steps

- **Status:** Accepted
- **Date:** 2026-12-09
- **Refines:** [0008](0008-one-part-per-release-publish-up-to-a-day.md)

## Context

Since ADR-0008 a draft can be published up to a chosen day; the later days stay in the draft.
Each such publish made a folder of its own and got the next release number, and the rest of
the draft took the number after that. One draft published in three goes showed as Releases
13, 14 and 15 with nothing tying them together, "Release 14" appeared in several places, and
the numbers counted publish clicks rather than releases.

## Decision

A **release is one draft**, from its start until everything in it is published. Each publish
of a part of it is a **step**, lettered in order: **13A**, **13B**, and the rest still in the
draft is the next letter (**13C**). A release published in one go keeps its plain number.
Releases are numbered in the order they were started.

Which draft a step came from is kept in `_posts.json` as `releaseDraft` (release folder → the
draft's start time), written when the step's folder is made. Steps made before this was kept
are linked by time (made after the current draft was started) and written then. The release
folders and their manifests are unchanged ([ADR-0006](0006-self-contained-release-folders.md)):
only the names shown in the app change.

## Alternatives considered

- **No numbers, only dates:** "the release from Dec 1 – 6" is hard to talk about, and dates
  of steps overlap with the release's own range.
- **Letters only (A, B, C) per draft:** they repeat in every release.
- **The draft id in each manifest:** would mean writing into the folders of sent releases;
  `_posts.json` is the journey's working data anyway.

## Consequences

- Releases list: one line per release over its steps, with its days, how many of its posts
  went out (a step may be sent only in part) and what is still to publish.
- The draft card lists the steps made from it so far.
- Releases 1–12 published in steps before 2026-12-09 can't be linked any more and stay
  separate releases.
