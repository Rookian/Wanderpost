# Architecture decision records

Short records of the decisions that shape Wanderpost: the context, what was decided, and
what follows from it. They are written after the fact for decisions made before
November 2026, and kept up to date from now on. Format: [template.md](template.md)
(a short form of [MADR](https://adr.github.io/madr/)).

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-local-node-server-with-browser-ui.md) | A local Node.js server with the UI in the browser | Accepted |
| [0002](0002-no-build-step-plain-browser-scripts.md) | No build step: plain browser scripts, few dependencies | Accepted |
| [0003](0003-json-files-in-the-journey-folder.md) | Journey data as JSON files in the journey folder, no database | Accepted |
| [0004](0004-publish-through-whatsapp-web-with-playwright.md) | Publish through WhatsApp Web, driven by Playwright | Accepted |
| [0005](0005-ffmpeg-for-all-video-work.md) | ffmpeg for all video work | Accepted |
| [0006](0006-self-contained-release-folders.md) | Self-contained release folders; sent state only in their manifests | Accepted |
| [0007](0007-video-size-limit-and-quality-based-splitting.md) | 9.9 MB per video, split by measured quality into pieces of at least 5 s | Accepted |
| [0008](0008-one-part-per-release-publish-up-to-a-day.md) | One part per release; publish the draft up to a chosen day | Accepted (supersedes parts of 30) |
| [0009](0009-self-updating-server-with-supervisor.md) | The server updates itself, watched by a small supervisor | Accepted |
| [0010](0010-day-map-page-on-github-pages.md) | Day-map links open an own static page with the pins in the link | Accepted |
| [0011](0011-testing-strategy.md) | Tests: node:test for unit and API, Playwright for the UI, WhatsApp simulated | Accepted |
| [0012](0012-protecting-the-local-api.md) | Protecting the local API: own host, own page, JSON only | Accepted |
| [0013](0013-video-times-in-the-time-zone-of-the-place.md) | Video times in the time zone of the place | Accepted |
| [0014](0014-a-release-is-a-draft-published-in-steps.md) | A release is a draft, published in lettered steps (13A, 13B, …) | Accepted |

New decision: copy the template, take the next number, add it to this table.
