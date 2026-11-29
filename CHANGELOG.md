# Changelog

User-visible changes, newest first. Wanderpost is used from the repository, so changes are
listed by date rather than by version number. The project started in October 2026 as
"MediaPicker"; the history before 1 November 2026 is in the first commit.

## 2026-11-29

### Added
- Automated tests: unit and API tests with `node:test`, UI tests with Playwright (in Google Chrome), all
  runnable with `npm test`; WhatsApp and outside services are simulated.
- GitHub Actions run the tests on every push (Linux: all; Windows: unit and API).
- Developer documentation: architecture with C4 diagrams, architecture decision records,
  technical debt register, contributing guide, this changelog.

### Changed
- Renamed from **Statusbook** to **Wanderpost**, with the slogan "Share your moments from the
  far side of the world". The repository is now `Rookian/Wanderpost`, and the day map page
  moved to `rookian.github.io/Wanderpost/map/`.
- The README demo is an animated WebP with real CC0 photos, sharper and in full colour.
- The user guide describes the app as it is today.
- The server takes `WANDERPOST_HOME` and `WANDERPOST_PORT`, finds ffmpeg on Linux too, and no
  longer stops at start when the browser can't be opened.
- Technical debt register filled from an independent review, including security and
  data-loss issues still to fix (TD-01, TD-15 to TD-20).

## 2026-11-27

### Added
- Map summaries for a week, any time frame or the whole release; spots can be left out of a
  map one by one.
- Product requirements document (`docs/PRD.md`).
- README demo animation.

### Fixed
- A map summary goes out as a picture, not as a text status.
- Text posts after a day intro or collage got the previous day's time.
- "1 videos" in the sent summary.

## 2026-11-23 – 2026-11-24

### Added
- Review & publish: publish the draft up to a chosen day; later days stay in the draft.
- Releases: how many photos and videos went out, posts per release, and which days of a
  draft were published as which release.

### Fixed
- Day intros load their map again when it failed while offline.

## 2026-11-17

### Added
- Publishing tries a failed post again, asks "Did post N arrive?" when it is unclear, says
  why it stopped, and continues with one click.
- Marking a whole release as sent or not sent asks first.

### Fixed
- No stray "null" next to the publish buttons.

## 2026-11-14 – 2026-11-16

### Added
- Review & publish in one window, one part per release.
- Videos split into shorter posts when they need more bits than 9.9 MB allow (pieces of at
  least 5 s); a spinner while videos are checked; spelling checked when the review opens.
- Export of sent video scenes in original quality, each scene once, with folder checks.
- Collages: two to four photos as one post, in 10 designed templates.
- Colour grading (underwater correction, sliders, AI suggestion), cropping with shape
  presets, identification of animals with an AI model.
- One full-screen viewer everywhere; scene speed per scene; release start marker and jumps.
- The app updates itself when its files change.

### Changed
- Status videos at 720p and at most 30 fps, with a slower, sharper encoder setting.
- Messages show above open windows; the browser no longer translates the app.

## 2026-11-11 – 2026-11-12

### Added
- Full-screen Pick view, turning files, nearby places.
- Slow motion for scenes, with sound.
- Favorites (♥) separate from picks: **P** picks for the release, **F** marks a favorite.

### Changed
- Header shows only Releases and Favorites; Pick and Compose are the steps of a release.

## 2026-11-01

### Added
- Whole videos as posts, own day map page for links with several pins, spelling check before
  publishing, text posts as WhatsApp text status (long texts split).
