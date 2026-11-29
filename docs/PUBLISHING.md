# Publishing a release to WhatsApp Status

## With Review & publish

1. In **2 · Compose**, click **Review & publish** on the draft. Choose up to which day to
   publish, look through the checks and click **Publish N posts**. (A release that isn't
   fully sent shows **Publish** or **Continue publishing (n left)** on the Releases page.)
2. The files are made first. Posts changed after a release was made are updated in the
   release before anything is posted.
3. **First time only:** a separate Chrome window with WhatsApp Web opens. Sign in once:
   on the phone, WhatsApp → Linked devices → Link a device, then scan the QR code. The
   sign-in is kept in `whatsapp-profile\` next to the app.
4. Wanderpost posts the release in that window, in order, with captions. The window shows
   the progress; each post is ticked as sent as soon as WhatsApp has sent it.
5. **■ Stop after this post** pauses. A post that fails before it was sent is tried
   again by itself, up to three times. If publishing still stops, the app says why and
   offers **Continue** with the posts not ticked as sent.
6. If something goes wrong after Send (WhatsApp is still sending after 10 minutes, or the
   editor doesn't close), the app can't tell whether the post went out. It asks you to look
   at your phone: **It is there: continue** ticks the post, **It is not there: send it
   again** repeats it.

Known ways a post can still go out twice (a long text split into several statuses, a failure
while ticking a post) are listed in [TD-18](TECH-DEBT.md#td-18-ways-a-post-can-still-go-out-twice).

**WhatsApp Web must be in English:** the publisher finds the controls by their English names
([TD-21](TECH-DEBT.md#td-21-publishing-assumes-an-english-whatsapp-web)).

How it works: `publisher.js` controls that Chrome window with Playwright
(`playwright-core`, uses the installed Chrome). It finds WhatsApp Web's controls by
their names ("Status", "Add status", "Photos & videos", "Text", "Type a status", "Palette",
"Add a caption", "Send"), not
by screen positions, and closes WhatsApp notices that cover the page (welcome,
notifications) only with harmless buttons (OK, Got it, Not now, Close …) or Escape.

Automated posting counts as automated use under WhatsApp's terms. At this volume
(your own account, normal pace) problems are unlikely, but can't be ruled out.

## Limits to keep in mind

- **Videos ≤ 9.9 MB** (9,900,000 bytes). WhatsApp Web silently refuses Status videos
  over about 10 MB: the edit screen just doesn't open, and Publish stops with
  "WhatsApp did not accept …". New releases use 9.9 MB by default. Older parts with
  bigger videos: shrink them first, from the original scene, with a backup. The script
  still has the trip folder and the ffmpeg path of one PC written into it, and it ignores
  speed, turning, crop and colours; adapt it first
  ([TD-24](TECH-DEBT.md#td-24-toolsshrink-partjs-works-on-one-machine-only)):

  ```
  node tools/shrink-part.js "D:\Indonesia 2026\WhatsApp\Releases\2026-10-26 release 1\part 2 of 3" "%TEMP%\mp-backup-part2" 9.9
  ```

- **Text posts go out as WhatsApp text status**, not as their picture: the text on a
  colored background, as WhatsApp shows it (nothing is cut off). WhatsApp has its own
  set of backgrounds and Palette picks one at random, so the tool clicks Palette until
  the background is the one closest to the post's color. A text status takes about 700
  characters (not documented by WhatsApp; character counters agree); longer texts are
  split into several statuses of at most 650 characters, between paragraphs, else
  sentences, else words, numbered "(1/3)" … A text post's caption is added as its last
  paragraph. Day intros, map summaries and collages stay pictures. Each text is read back from the
  editor before sending; if anything is missing, nothing is sent and Publish stops.
- **Captions are single-line.** WhatsApp Web's caption field doesn't take line breaks
  (Enter sends). Multi-line captions are joined with a space; each caption is checked
  after typing, before sending.

## Testing without posting

The automated tests simulate WhatsApp (see [CONTRIBUTING.md](../CONTRIBUTING.md#tests)); they
never open WhatsApp Web. To check the publisher against the real page, for example before a
trip or after changing `publisher.js`:

1. Open Wanderpost and let the WhatsApp window sign in (`POST /api/publish/open`).
2. `POST /api/publish/inspect-text`: the text status editor's controls are found.
3. `POST /api/publish/try-text` with a short text: background and text are set, nothing is
   sent.
4. A dry run of a release that isn't sent yet, with `"dryRun": true, "limit": 3`: three posts
   go through every step up to Send.

The endpoints:

`POST /api/publish/start` with `"dryRun": true` (and optionally `"limit": 3`) goes
through every step except Send and ticks nothing.

`POST /api/publish/try-text` with `{ "text": "…", "bg": "#212121" }` goes through the
text statuses of that text (split, background, text) up to Send and closes the editor
each time; it never sends. `POST /api/publish/inspect-text` opens the text status editor,
reports its controls and closes it again (for when WhatsApp Web changes).
