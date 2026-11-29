# 0007. 9.9 MB per video, split by measured quality into pieces of at least 5 s

- **Status:** Accepted
- **Date:** 2026-11-14

## Context

WhatsApp Status allows 90 s per video, but WhatsApp Web refuses Status videos above about
10 MB (tested: 8.6 MB accepted, 12.8 MB refused). A 60 s reef clip squeezed into 9.9 MB looks
blocky. WhatsApp Status has no HD.

## Decision

Status videos are H.264/AAC MP4, at most 720 px on the short side and 30 fps, with a bitrate
that keeps them under 9.9 MB (9,900,000 bytes). Before publishing, each scene is measured:
two short samples are encoded at constant quality to see how many bits it needs. If the size
limit leaves too few, the scene is split into equal pieces, but only while every piece stays
at least 5 s long (`videoPieces`). The traveller can turn splitting off.

## Alternatives considered

- **Always one post per scene:** simpler, but busy scenes look bad.
- **Fixed split length (e.g. 30 s):** splits calm scenes for nothing.
- **Sending videos as documents (2 GB):** they would not appear as Status.

## Consequences

- Calm scenes stay one post; demanding ones become a few sharp posts.
- Measuring costs a few seconds per scene when the review opens (a spinner shows it).
- The limits live in `DEFAULT_LIMITS` and can be overridden with `releaseLimits` in
  `settings.json`.
