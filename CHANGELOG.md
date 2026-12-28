# Changelog

User-visible changes, newest first. Wanderpost is used from the repository, so changes are
listed by date rather than by version number. The project started in October 2026 as
"MediaPicker"; the history before 1 November 2026 is in the first commit.

## 2026-12-28

### Fixed
- Show the journey: while it runs, the page behind it no longer loads thumbnails and photos,
  which kept videos waiting.
- Show the journey: skipping posts cancels their downloads, and skipping quickly loads only the
  post it stops at. A photo's time starts when it can be seen. Thumbnails the page no longer
  wants are not made.
- Show the journey: after a pause, the videos that followed never started ("Loading the video …"
  stayed). Going to another post now plays it, and a pause is shown as "Paused".
- Show the journey: videos without a sound track (from the drone) stalled again and again on a TV;
  they now play with a silent one, the pictures unchanged. "Loading the video …" no longer flickers.

## 2026-12-21

### Added
- ▶ Show the journey (Releases): every sent post full screen, one after the other, like
  WhatsApp Status, to show the journey to friends; Show on a release starts there.

### Fixed
- Show the journey: videos are loaded whole before they play (the next two ahead) and play
  as they were sent; how each played goes into show-playback.log.

## 2026-12-17

### Added
- Journey summary map: every place's name next to its pin (island, town or region, from
  OpenStreetMap), and its places edited right on the map (🗺 Edit the map): rename or take
  off by clicking a pin, add by clicking where it is or by its name. No more list of places.
- Journey map: drag to move, zoom with the wheel or ＋/−; the post shows that view (⤢: all places).
- Journey map: the route and its numbered pins are drawn by Wanderpost over a plain map, so they
  follow zooming and moving at once; zoom in to pull pins lying on each other apart.
- **🌍 Journey summary** in the release's bar (Pick), a post at the start of the release: the main places of the whole journey numbered on one
  map and joined in their order, with names you can change and a caption written from the
  route.

## 2026-12-14

### Fixed (later)
- A day intro (or any text post) added right after a text post whose photo had been
  unpicked or put into a collage landed at the very start once posts had been rearranged.
  New text posts now go exactly after the post they were added after.

### Added
- Compose: the draft's heading with its buttons (Collage, Map summary, Day intros,
  Review & publish) stays on top while scrolling.
- In Compose, **P** unpicks the post shown too (like U), as it picks in Pick.
- **🗺 Day intros for all days** in Compose: one click adds a day intro in front of every day
  that has none yet.

### Fixed
- The page reloaded "for a new version" now and then without one: Windows reports page
  files as changed when a virus scanner or indexer only reads them. It now reloads only when
  a file really changed.
- After a reload for a new version, Wanderpost comes back where you were: the same view and
  file, in full screen if you were (the browser's full screen returns with the first click
  or key), a video at the same time.
- A question in full screen (e.g. "Delete …?") no longer ends full screen.
- Unexpected stops of the server are also written to `wanderpost.log`.

## 2026-12-10

### Added
- **Favorites elsewhere:** in Favorites, **P** chooses files. **Copy to a folder …** copies
  them into a folder chosen in the folder dialog; **Send to a chat …** sends them to a
  WhatsApp contact or group, found by name and confirmed (media; videos over 64 MB as files),
  with an optional message.

### Fixed
- Full screen from Compose: a video post's caption box disappeared once the video played
  past its scene; now the post stays, its caption too, and its scene plays in a loop.

## 2026-12-09

### Fixed
- Review & publish: the day choice counted the posts before videos were split for
  sharpness (e.g. "48 posts" while 50 were published); it now counts like the button.
- Tests: the Recycle Bin is mocked like WhatsApp, so the delete test is the same on every system.

### Changed
- **A release is one draft, published in lettered steps** (ADR-0014): what showed as
  Releases 13, 14 and 15 is now Release 13 with steps 13A, 13B and 13C (the draft). The draft's
  card lists the steps (days, posts, when or how much was sent); the list of releases has one
  line per release over its steps. The draft is titled with its release ("Release 13"); the
  publish window names the step ("Release 13, step C").
- CONTRIBUTING: every bug fix comes with a test that fails without the fix.
- A test for the thumbnails' loading shimmer.

## 2026-12-06

### Added
- **Delete files** in Pick (🗑 or **Del**, after a question): to the Windows Recycle Bin,
  with the video's scenes and the file's posts in the draft. Files of a release and photos
  in a collage are kept.
- **No more accidental moves:** posts (and scenes on the timeline) only move after the mouse
  button was held a moment or the mouse clearly moved; every move in Compose can be undone
  (**Undo** in the message, **Ctrl+Z**).
- **Captions in full screen:** for a picked photo, the scene at a video's playhead, and
  text posts opened from Compose.
- A cut scene can be dragged along the video's timeline to shift it, its length kept.
- **☆ Unpick** (**U**) in Compose: a photo or scene leaves the release altogether.
- A day's header in Pick and its bar in full screen say how many posts its picked files
  make; the bar on top counts the files of the whole release.

## 2026-12-01

### Changed
- **🗺 Map summary** now opens the release: it goes in front of the first post and shows
  the whole release until you choose a week or other time frame.
- Thumbnails that are still being made show a soft shimmer instead of a black box.
- **Reordering in Compose:** while dragging, cards shrink so the release fits on the screen,
  the others make room where the post will land, and the list scrolls near its edges. A
  day's header takes a post to the start of that day. Several posts selected with
  Ctrl-click or Shift-click move together.
- Posts moved out of time order (e.g. grouped by topic) stay exactly where they were
  dropped, in a section **Out of time order** without a date, instead of opening a day of
  their own somewhere else.
- **Collages:** a photo can be made smaller than its frame, down to the whole photo, with a
  size slider and the buttons **Whole photo** / **Fill frame** (also double-click).

## 2026-11-29 (later)

### Security
- Other web pages open in the browser can no longer use the app: it answers only its own
  page and only for its own address.
- The folder dialog can't be tricked into running commands through a folder name.
- A release can only contain files from its own folder.

### Fixed
- Picks made quickly one after the other were partly lost; parallel changes are now saved
  one after the other.
- Long captions with umlauts or emoji could come back with broken characters.
- A wrong request could delete all captions; `_posts.json` now also keeps three backups.
- A damaged `settings.json` was replaced by an empty one (journeys and keys lost); now it is
  kept, and the app says so.
- Ways a post could go out twice: a long text split into several statuses, a failure while
  ticking a post, two starts at once, "sent" detected too early.
- Video times followed the PC's time zone; now the time zone of the place (from GPS).
- A video clip was sometimes reused although it had been made differently.
- A release with a failed file posted later days first; now nothing becomes a release until
  every file is made.
- "Reveal folder" could stop the app outside Windows; the restart could cut an export short.
- If `_posts.json` or a marks file can't be read (busy or damaged), the app now says so and
  saves nothing over it, instead of starting from an empty list.
- If the app stops while a post is going out, it asks afterwards whether that post arrived.
- A long text with parts already out can't be edited any more (the rest would not match).

### Changed
- This version needs one new package (`tz-lookup`). `Start.bat` and the self-update install
  it by themselves; if that fails, run `npm install` in the app folder once.
- WhatsApp Web opens in English, which the publisher needs.
- A crash restarts the app after a short pause; a second start opens the running app.
- `tools/shrink-part.js` renders exactly like the app and works on any PC.
- The map page loads Leaflet with an integrity check.
- Developer side: building blocks in `lib/`, the page's rules in `public/rules.js`, ESLint
  in CI, publishing tested end to end with a fake WhatsApp (about 110 tests).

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
