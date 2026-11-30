# 0013. Video times in the time zone of the place

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

Photos carry the camera's local time (EXIF). Most video cameras and phones store a video's
`creation_time` in UTC. Wanderpost showed it in the PC's time zone, so videos only lined up
with photos when the PC was set to the trip's time zone: with the PC still on German time in
Indonesia, videos moved by 6 to 7 hours and could land on the wrong day and in the wrong
release (TD-04).

## Decision

A video's UTC time is shown in the time zone of the place where it was filmed, found from its
GPS position with an offline lookup table (`tz-lookup`, CC0, about 150 KB, no network). Videos
without GPS fall back to the PC's time zone as before. iPhone videos keep their own local time
(`com.apple.quicktime.creationdate`).

## Alternatives considered

- **A time zone per journey:** simple, but one more setting to get right, and wrong for trips
  across time zones.
- **The offset of the nearest photo (EXIF `OffsetTimeOriginal`):** not every camera writes it.
- **An online time zone service:** needs a connection and sends positions.

## Consequences

- Phone videos (which have GPS) line up with photos wherever the PC's clock is set.
- Action cams and drones often have no GPS in their metadata; for them the PC's time zone
  still counts, as the guide says.
- One more dependency (small, data only). After an update, `Start.bat` and the self-update
  install it (`tools/check-deps.js`).
- When this came in, the cached metadata was dropped (cache version 2): videos with GPS
  filmed while the PC was on another time zone move to their right time and, possibly, day,
  also in a draft (their day intros follow). Releases already made keep their files.
