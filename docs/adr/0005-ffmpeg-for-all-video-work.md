# 0005. ffmpeg for all video work

- **Status:** Accepted
- **Date:** 2026-10 (recorded 2026-11-29)

## Context

Media come from phones, an action cam and a drone: H.264, HEVC, 4K, 60 fps, HDR, with and
without GPS. The app needs thumbnails, playable previews, metadata, cut and re-encoded status
videos, slow motion with sound, crop, rotation and colour grades.

## Decision

The server runs the `ffmpeg` and `ffprobe` binaries as child processes for all of it. They
are found on `PATH`, in the winget locations, or next to the app. Colour grades are applied
as a 3D LUT made from the same maths as the page (`grade.js`).

## Alternatives considered

- **Encoding in the browser (WebCodecs, ffmpeg.wasm):** slow for 4K and long clips, memory
  limits.
- **A Node binding (fluent-ffmpeg):** a wrapper around the same binary; adds a dependency
  without much gain.

## Consequences

- One powerful, well-known tool; the arguments are built by small pure functions
  (`statusVideoFilter`, `statusVideoArgs`) that are unit-tested.
- ffmpeg must be installed; without it, viewing works but releases can't be made.
- Encoding is CPU-heavy; long renders run as jobs the page polls.
