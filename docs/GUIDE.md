# Wanderpost: user guide

How to turn the photos and videos of a trip into WhatsApp Status posts with Wanderpost:
start a release, pick photos and video scenes, compose the posts, then review and publish.
What the app is for is in the [README](../README.md); details of publishing are in
[PUBLISHING.md](PUBLISHING.md).

- [Start](#start)
- [Journeys](#journeys)
- [Inside a journey](#inside-a-journey)
- [1 · Pick](#1--pick)
- [2 · Compose](#2--compose)
- [3 · Review & publish](#3--review--publish)
- [Releases](#releases)
- [Export sent scenes in original quality](#export-sent-scenes-in-original-quality)
- [Optional keys: Google Maps and AI](#optional-keys-google-maps-and-ai)
- [Dates and places](#dates-and-places)
- [Where things are saved](#where-things-are-saved)
- [Good to know](#good-to-know)

## Start

Double-click **Start.bat**. Your browser opens Wanderpost in the journey you had open last;
the start animation plays once per browser session. Close the black window to stop the app.

Wanderpost needs Node.js, ffmpeg and Google Chrome (or Edge) on Windows:

```
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
```

The app updates itself: when its files change, the page reloads and the server restarts at a
quiet moment. You don't have to restart anything.

## Journeys

A **journey** is one trip: a name and one folder with all its photos and videos. Copy
everything of the trip directly into that folder; subfolders are not read. Picks, scenes,
captions and releases are kept in that folder too, so a journey is self-contained.

- **← Journeys** (top left) lists all journeys, most recently opened first, with their days,
  posts, releases and how many files were sent. Click one to open it.
- **＋ New journey:** give it a name, choose the folder (**Choose…**, or paste the path) and
  create it. A folder can belong to one journey only.
- **⚙** next to the journey name: rename it, or choose its folder again if it moved (another
  drive letter, for example). **Remove from list** only takes it off the list; the folder and
  everything in it stay.
- A journey whose folder is missing (the USB drive isn't plugged in) is marked and can't be
  opened until the folder is back.
- The folder is watched: photos and videos you copy into it appear within a few seconds.

## Inside a journey

The header has two places, and a release in the making has two steps:

| Where | What it's for |
|---|---|
| **Releases** | The start page: the release being made (the **draft**) on top, then every release, newest first. |
| **Favorites** | Your ♥ files, independent of releases. P chooses files to copy into a folder or send to a WhatsApp chat (see below). |
| **1 · Pick** | All files of the journey, grouped by day: pick photos and mark video scenes for the draft. |
| **2 · Compose** | The draft's posts: captions, text posts, day intros, map summaries, collages, order. |

How a release comes together:

1. **Releases → ＋ New release** starts the draft (for example "Release 7"). There is one
   draft at a time.
2. **1 · Pick:** **P** picks a photo or a whole video, **I / O** mark a scene in a video.
   Every pick and every scene is a post of the draft.
3. **2 · Compose:** write captions, add day intros, text posts, map summaries and collages,
   put the posts in order.
4. **Review & publish:** choose up to which day to publish, check, and publish. The files are
   made and posted to your WhatsApp Status one by one. Later days stay in the draft.

**Delete draft** (on the draft in Releases) unpicks everything of the draft: its picks,
scenes and text posts. Your photos and videos are never changed.

### Favorites elsewhere: a folder, or a WhatsApp chat

In **Favorites**, **P** (or **☐ Choose** over the picture) chooses the file shown, also in
full screen; chosen files get an orange tick, and the bar above counts them (**clear**
unchooses all). Then:

- **Copy to a folder …** opens the folder dialog; the chosen files are copied there as
  they are (full quality) and the folder opens in Explorer, e.g. to send them on Discord.
  The originals stay where they are; files that are there already are skipped.
- **Send to a chat …** sends them to a contact or group on WhatsApp. Type a name and press
  **Find**: WhatsApp's search shows the chats it finds, and you click the right one (a click
  on a file in the window leaves it out). Nothing goes out before you confirm the exact chat
  name. Photos and videos go as normal media (WhatsApp makes them smaller); videos over
  64 MB go as files, since WhatsApp only takes them that way. An optional message goes with
  the first files.

## 1 · Pick

Every file is a tile with a thumbnail, oldest first, grouped by day. Days that are already
released are hidden; a marker shows where the new release starts. A tile shows where the
file stands: picked (yellow frame, **★** or **N scenes**), in **Release N** (dimmed), sent
(**✓**), **Left out** (picked but removed in Compose) or ♥ favorite.

A file that is in a release can't be picked again and its scenes can't change, so nothing is
posted twice. Without a draft nothing can be picked; the bar offers **＋ New release**.

A day's header counts its files and what is picked: e.g. "14 files · 3 picked → 5 posts" (a
video with two scenes is one file and two posts). The day bars of the full screen strip say
the same, and the bar on top counts the whole release ("12 posts from 9 files").

**🗑** (or **Del**) deletes the file shown, after a question: it leaves the journey folder for
the Windows Recycle Bin, where it can be restored; its scenes and its posts in the draft go
with it. Files of a release and photos in a collage can't be deleted.

Click a tile to see the file on the right; **Enter** or a double-click opens full screen,
with zoom (mouse wheel or two fingers) and a strip of all files.
In full screen, a picked photo shows its **WhatsApp caption** at the bottom, ready to type;
for a video, the caption of the scene the playhead is in (between scenes there is none). It is
the same caption as in Compose; a double-click on a post in Compose opens it the same way,
and a video post then plays its scene in a loop with its caption shown all the time.

| Key | Action |
|---|---|
| ↑ / ↓, ← / → | Previous / next file (also PgUp / PgDn) |
| Home / End | First / last file |
| Enter | Full screen on / off |
| 0 | Reset the zoom |
| P | Pick a photo or a whole video for the draft |
| F | ♥ favorite |
| P (in Favorites) | Choose the file to copy into a folder or send to a chat |
| Del | Delete the file (to the Recycle Bin, after a question) |
| Space | Play / pause a video |
| , / . | Video back / forward 2 s (with Shift: 10 s) |
| I / O | Scene start / scene end |
| S / Shift+S | Slower / faster: 1×, ¾, ½, ¼ (slow motion, sound included) |
| M | Sound on / off |
| R / Shift+R | Turn right / left |
| K | Crop (with shape presets) |
| G | Colours: underwater correction, brightness, contrast, saturation, warmth, tint |
| T / Shift+T | Use this video frame as the thumbnail / back to the default |
| A | Identify animals (needs an AI key) |
| B / L | Jump to the release start / the last picked file |
| C | Collapse the current day and go to the next |
| Esc | Cancel a started scene; again: leave full screen |

Scenes show on the video's timeline with their length; drag a scene's ends to adjust it, or
the scene itself to shift it along the video (its length stays; not past its neighbours).
Turning, cropping and colours never change your original files: they are applied when the
release files are made. A video the browser can't play gets a small preview copy; releases
are still made from the original.

## 2 · Compose

Compose shows the draft's posts in phone format (9:16), sorted by time and grouped by day.
Click a post to edit it on the right.

- **Captions:** photos and videos carry no text on the picture; the caption goes with the
  post on WhatsApp. **Win + .** opens the emoji panel.
- **Text posts:** **＋ Text after** under a post, or the bars at the beginning and the end.
  Text posts go out as WhatsApp's own text status, on the background colour closest to
  yours. Long texts (over about 650 characters) become several numbered statuses.
- **Day intro:** **＋ Day intro** on a day's header adds a post with the date (in German) and a
  map with a pin for each spot of that day. **Add the day's place names** puts names like
  `Ubud · Tegallalang` under the date. The caption gets a link to the day's places: one pin
  opens Google Maps, several open the [day map page](map/README.md). For a day without
  locations, type a place or leave the location out. Spots can be left out of the map one by
  one.
- **🌍 Journey summary** (in the release's bar, next to Release start): a post at the start
  of the release, also with nothing picked yet, showing the whole journey on one map: its main places, numbered in the order
  you were there and joined by a line (nearby spots, day trips and stopovers count to the
  place around them). On the right the places are listed with their days; untick one to
  leave it off, or change its name. **✍ Write the caption from the route** writes e.g.
  "2 Monate durch Indonesien, Malaysia und Thailand: Bali → Lombok → Labuan Bajo → …",
  to change or replace with your own text.
  Each place's name is written next to its pin: its island (from OpenStreetMap), else its
  town or region. **🗺 Edit the map** (or a click on the preview's map) opens the map big:
  click a pin or its name to rename it or take it off; click anywhere else to add a place
  there; or find one by name above the map. Places taken off are listed below it to bring back.
  Drag the map to move it, zoom with the mouse wheel or ＋/−; the post shows the map just like
  that. ⤢ shows every place again.
- **🗺 Day intros for all days:** a day intro in front of every day of the release that has
  none yet, in one go (days whose intro is in an earlier release continue without a new one).
- **🗺 Map summary:** opens the release: it goes in front of the release's first post and
  shows a map of all its spots, with a text that names the time frame until you write your
  own. On the right you can switch to a week or a time frame of your choice, and untick spots
  to leave them off the map. Many spots are merged so the map stays readable.
- **▦ Collage:** two to four photos as one post, in one of 10 designs (polaroids, postcard,
  film strip, diagonal cut, slanted bands, tilted tiles, pin wall, honeycomb …) and a paper
  colour. Click a photo in the preview to change its size with the slider (from the whole
  photo to 3×; **Whole photo** / **Fill frame**, or the mouse wheel, or double-click), and
  drag it to move it in its frame. Photos in a
  collage are no posts of their own; **Split up** brings them back with their captions.
- **Order:** drag a post to its new place. While you drag, all cards shrink so the whole
  release fits on the screen, the others make room where it will land, and the list scrolls
  when you get near its top or bottom edge. Dropped on a day's header, the post goes to the
  start of that day; **Esc** while dragging puts it back. To move several posts at once,
  select them with **Ctrl-click** (or **Shift-click** for a range) and drag one of them;
  **Esc** clears the selection. **Shift + ← / →** moves the post shown by one place.
  So that nothing moves by accident, a card only lifts after you hold the mouse button a
  moment (it grows a little) or move clearly; a quick click only selects. Every move can be
  undone: **Undo** in the message, or **Ctrl+Z**. New
  picks slot in by time.
- **☆ Unpick** (or **P** / **U**, as P picks in Pick): the photo or scene leaves the release altogether, as if it had never
  been picked (a scene's start and end are forgotten, after a question). **✕ Remove post**
  (**Del**) instead keeps it as "Left out", so it can be restored.
- **Out of time order:** posts can be grouped by topic instead of time (e.g. all hotel
  pictures together). Posts you move away from their day get a section **Out of time
  order** without a date, right where you put them; only their numbers count. When you
  publish only some days, they go with the day before them.
- **Remove:** **Del** leaves a post out of the release; its pick stays (the tile says
  **Left out**). **Show removed** brings removed posts back into view.
- **Location and places:** posts show where they were taken. Drone videos without GPS borrow
  the location of the nearest photo in time (marked ≈). Place names and nearby sights come
  from OpenStreetMap, or from Google with your key.

Everything is saved as you type.

## 3 · Review & publish

**Review & publish** on the draft opens one window:

- **Publish up to:** the first two days of the draft are chosen by default; pick another day
  or **all days**. Later days stay in the draft for the next release.
  The release is then published in **steps**, lettered: e.g. **13A** (the first days),
  **13B** (the next day), and the rest still in the draft is **13C**. The draft's card lists
  the steps so far with their days, posts and when they were sent (or how many of them, if a
  step went out only in part); a click on one shows it below. In the list of releases one line
  sums up the release over its steps. A release published in one go keeps its plain number,
  and the next new draft gets the next number.
- **The posts in order,** as thumbnails, with their number.
- **Checks** with a **Show** link to the post: posts without caption, videos that will be
  split, day intros added automatically (a release that starts in the middle of a day begins
  with that day's intro again, marked "Fortsetzung").
- **Spelling:** captions and texts are checked in German (LanguageTool) as soon as the
  window opens. Click a suggestion to fix a post, or ignore it.
- **Videos:** each scene is measured (a spinner shows while it runs). A scene that would look
  blocky within WhatsApp Web's 9.9 MB is split into equal posts of at least 5 s. You can turn
  this off.

**Publish N posts** first makes the files, then posts them, in order, in a separate Chrome
window with WhatsApp Web. The first time, sign in there with the QR code; the window stays
signed in. Each post is ticked as sent as soon as WhatsApp confirms it. **Stop after this
post** stops at any time.

If something goes wrong, Wanderpost says what happened and how to go on:

- A post that fails before it is sent is tried again by itself (up to three times).
- If something goes wrong after a post was sent (WhatsApp doesn't confirm it within 10 minutes,
  or the editor doesn't close), Wanderpost asks **Did post N arrive?**: **It is there:
  continue** or **It is not there: send it again**. It doesn't send such a post again on its
  own. A long text that became several statuses continues with the part after the last one
  that went out.
- If publishing stopped (window closed, file refused, not signed in), the reason is shown,
  and **Continue publishing (n left)** goes on with the posts that are not sent yet.

## Releases

**Releases** shows the draft on top, then every release, newest first, with its days, its
posts and when it was sent. On top, a total says how many photos and videos went out (photos
in collages count, a split video counts once) and in how many releases.

- A draft published in part says which days went out as which release and which days are
  still to publish.
- **Double-click** a post of a release to see the released file itself.
- **✓ Mark as sent / Mark as not sent** on a single post: if you posted it yourself, or want
  it to go out again with the next publish.
- **✓ Mark all as sent / Mark all as not sent** on a whole release asks first; nothing is
  posted by it.
- A post in a release that isn't sent yet can still be changed; it is marked **✎ Changed**
  and its file is updated before publishing. Sent posts can't be changed.
- Older releases with several parts stay readable and can be published part by part; you
  are warned before a later part goes out first.

Each release is a folder in your journey:

```
WhatsApp\Releases\2026-11-27 release 11\
  release.json            overview of the release
  part 1 of 1\
    01_….jpg, 02_….mp4 …  the files, numbered in posting order
    release.json          every file: caption, type, size, length, when it was sent
    captions.txt          the captions, readable
```

## Show the journey

**▶ Show the journey** (in Releases) shows every post you sent, full screen and one after
the other, like WhatsApp Status: to show the journey to friends again. **Show** on a release
starts there. Photos and text posts stay 5–6 seconds, videos play to their end (with sound,
**M** mutes). Click the right side or press → for the next post, the left side or ← for the
one before; hold the mouse or press Space to pause; ↑ ↓ jump to the release before or after;
Esc ends the show. The bars at the top are the posts of the release you're in.
Heavy videos (phone videos sent in their original format, e.g. 60 frames per second at
1080×1920) play from a lighter copy (720p, 30 frames per second), made once on your
computer and kept with the previews; the next videos' copies are made ahead. What went
to WhatsApp stays as it is.

## Export sent scenes in original quality

WhatsApp gets small, compressed clips. **Export sent scenes** (on the Releases page) cuts every
video scene that was sent from its original, without re-encoding, into a folder of your
choice, for example a Google Drive folder synced by Google Drive for desktop. Each scene is
exported once; the next run continues with new ones (**Export again** repeats all). The
folder is checked first, and you are warned if the space may not be enough.

## Optional keys: Google Maps and AI

- **Google Maps** (for day maps, map summaries and better place names): create an API key in
  the Google Cloud Console with the **Maps Static API** and **Geocoding API** turned on, and
  paste it in the window that opens from a post's location section (nearby sights also use the
  **Places API (New)**). The key is kept only in
  `settings.json` next to the app and never shown again.
- **AI** (to identify animals and to suggest colours): a key for Claude, Gemini or OpenAI,
  entered in the AI window. Only the one picture you ask about is sent, downscaled, with its
  place name.

## Dates and places

Files are sorted by their capture time: EXIF for photos, the creation date for videos, else a
date in the file name (for example `IMG-20260712-WA0001.jpg`), else the file's date (marked
≈). Cameras store video times in UTC: Wanderpost shows them in the time zone of the place
where the video was filmed (from its GPS, without going online). Videos without GPS (many
action cams and drones) are shown in your PC's time zone, so for those set the PC to the
trip's time zone while travelling.

## Where things are saved

| What | Where |
|---|---|
| Picks, ♥, turns, crops, colours, thumbnails, animal names | `_favorites.json`, `_loved.json`, `_rotations.json`, `_crops.json`, `_grades.json`, `_thumbs.json`, `_species.json` in the journey folder |
| Video scenes | Next to each video, for example `beach.mp4.cuts.json` |
| Posts, captions, order, text posts, intros, summaries, collages | `_posts.json` in the journey folder |
| Releases | `WhatsApp\Releases\` in the journey folder |
| Journeys, keys, view state | `settings.json` next to the app |
| WhatsApp sign-in | `whatsapp-profile\` next to the app |
| Caches (can be deleted) | `places.json`, `maps\` next to the app; thumbnails in your temp folder |

Your original photos and videos are never changed.

## Good to know

- Only the journey's folder itself is read, not its subfolders.
- HEIC photos are not shown (browsers can't display them).
- Video quality is bounded by WhatsApp Web's limit of about 10 MB per Status video; WhatsApp
  compresses again after upload.
- Publishing depends on WhatsApp Web's page (opened in English); if WhatsApp changes it,
  publishing may stop with a message until Wanderpost is adapted.
- If `settings.json` can't be read (damaged, for example), Wanderpost says so and saves
  nothing until it is fixed, so your journeys and keys aren't overwritten. A copy of the file
  is kept next to it.
- `_posts.json` (captions, text posts, intros, collages) keeps its last three versions as
  `_posts.json.bak1` to `.bak3` in the journey folder.
- Starting Wanderpost a second time opens the one that is already running.
