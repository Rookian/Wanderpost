# Wanderpost: architecture

How Wanderpost is built, for developers. What the product does and why is in the
[PRD](PRD.md); how to use it is in the [user guide](GUIDE.md). Decisions and their reasons are
recorded as [ADRs](adr/README.md), and known weak spots are listed in the
[technical debt register](TECH-DEBT.md).

| | |
|---|---|
| **Scope** | The app as it is in this repository (server, page, publisher, map page) |
| **Audience** | Developers working on Wanderpost |
| **Diagrams** | [C4 model](https://c4model.com) levels 1–3 (context, containers, components), drawn as Mermaid flowcharts in C4 colours; plus flows. GitHub renders them. |

---

## 1. Goals and constraints

The architecture serves three things, in this order:

1. **Never lose or double-post anything.** Posts are irreversible and visible to friends and
   family. Every step writes its state to disk before the next one starts, and a post whose
   outcome is unknown is not sent again without asking (see
   [ADR-0006](adr/0006-self-contained-release-folders.md)). Files are written atomically
   and one change at a time; the tests cover the ways this went wrong before.
2. **The traveller's data stays theirs.** Media never leave the PC except the files posted to
   WhatsApp and, on request, one picture for the AI features. Everything about a journey lives
   next to its photos, in plain JSON files
   ([ADR-0003](adr/0003-json-files-in-the-journey-folder.md)).
3. **Simple to run and change.** One `Start.bat`, no build step, few dependencies
   ([ADR-0001](adr/0001-local-node-server-with-browser-ui.md),
   [ADR-0002](adr/0002-no-build-step-plain-browser-scripts.md)).

| Constraint | Consequence |
|---|---|
| WhatsApp has no API for Status | Publishing automates WhatsApp Web ([ADR-0004](adr/0004-publish-through-whatsapp-web-with-playwright.md)) |
| WhatsApp Web refuses Status videos above about 10 MB | Videos are made to 9.9 MB, split when quality would suffer ([ADR-0007](adr/0007-video-size-limit-and-quality-based-splitting.md)) |
| Windows PC of one user | Windows-specific pieces (folder dialog, Explorer, `Start.bat`); the server listens on 127.0.0.1 only |
| Often offline while travelling | Pick and Compose work offline; maps, place names and spelling are fetched on demand and cached |

---

## 2. System context (C4 level 1)

```mermaid
flowchart TB
  traveller["<b>Traveller</b><br/>[Person]<br/>Takes photos and videos on a trip<br/>and shares them as WhatsApp Status"]:::person
  audience["<b>Friends and family</b><br/>[Person]<br/>Watch the Status on their phones"]:::person
  wp["<b>Wanderpost</b><br/>[Software system]<br/>Local app on the traveller's PC:<br/>pick, compose and publish trip media;<br/>plus a static map page on GitHub Pages"]:::system
  wa["<b>WhatsApp Web / Status</b><br/>[External system]<br/>No public API for Status"]:::ext
  maps["<b>Google Maps Platform</b><br/>[External, optional key]<br/>Static maps, geocoding, places"]:::ext
  osm["<b>OpenStreetMap</b><br/>[External]<br/>Place names, nearby sights"]:::ext
  lt["<b>LanguageTool</b><br/>[External]<br/>German spelling check"]:::ext
  ai["<b>AI vision model</b><br/>[External, optional key]<br/>Claude, Gemini or OpenAI"]:::ext

  traveller -- "Picks, composes, publishes<br/>[browser on localhost]" --> wp
  wp -- "Posts files and texts<br/>[Chrome driven by Playwright]" --> wa
  audience -- "Watches Status" --> wa
  audience -- "Opens map links from captions<br/>[map page on GitHub Pages]" --> wp
  wp -- "Coordinates" --> maps
  wp -- "Coordinates" --> osm
  wp -- "Captions, text posts" --> lt
  wp -- "One picture,<br/>on request" --> ai

  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff
  classDef container fill:#438dd5,stroke:#3c7fc0,color:#fff
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef ext fill:#999999,stroke:#6b6b6b,color:#fff
  classDef store fill:#438dd5,stroke:#3c7fc0,color:#fff
```

What leaves the PC, and when:

| Data | Goes to | When |
|---|---|---|
| Release files and captions | WhatsApp | On Publish |
| Coordinates; a place name the user types | Google Maps Platform (Static Maps, Geocoding, Places) or OpenStreetMap (Nominatim, Overpass) | Day intros, map summaries, place names, nearby sights |
| Captions and text posts | LanguageTool | Automatically when Review & publish opens |
| One picture (max 1568 px) and its place name | The chosen AI provider | Only when the user asks to identify animals or for an automatic grade |
| Pins and a title, in the link | The map page (part of Wanderpost, hosted on GitHub Pages) | When someone opens the link; nothing is stored there |

---

## 3. Containers (C4 level 2)

```mermaid
flowchart TB
  traveller["<b>Traveller</b><br/>[Person]"]:::person

  subgraph pc["Traveller's Windows PC"]
    page["<b>Page</b><br/>[Container: HTML, CSS, plain JS]<br/>Releases, Pick, Compose,<br/>Review & publish"]:::container
    supervisor["<b>Supervisor</b><br/>[Container: Node.js process]<br/>node server.js: restarts the<br/>server on exit code 75"]:::container
    server["<b>Server</b><br/>[Container: Node.js process]<br/>server.js --child, lib/, publisher.js:<br/>JSON API, media, ffmpeg jobs, releases"]:::container
    chrome["<b>WhatsApp window</b><br/>[Container: Chrome, own profile]<br/>whatsapp-profile/"]:::container
    ffmpeg["<b>ffmpeg / ffprobe</b><br/>[External binaries]<br/>thumbnails, previews,<br/>status videos, measuring"]:::container
    journey[("<b>Journey folder</b><br/>[Files]<br/>media, _*.json, *.cuts.json,<br/>WhatsApp/Releases/")]:::store
    appdata[("<b>App data</b><br/>[Files]<br/>settings.json, places.json, maps/")]:::store
  end

  wa["<b>WhatsApp Web</b><br/>[External]"]:::ext
  services["<b>Maps, places, spelling, AI</b><br/>[External]"]:::ext
  subgraph gh["GitHub Pages"]
    mappage["<b>Map page</b><br/>[Container: static HTML, Leaflet]<br/>docs/map: pins from the link"]:::container
  end

  traveller -- "keyboard, mouse" --> page
  page -- "JSON API, media<br/>[HTTP 127.0.0.1:4870]" --> server
  supervisor -- "starts, restarts<br/>[child process]" --> server
  server -- "drives, via publisher.js<br/>[Playwright, DevTools protocol]" --> chrome
  chrome -- "posts [HTTPS]" --> wa
  server -- "reads media,<br/>writes marks and releases" --> journey
  server -- "settings, caches" --> appdata
  server -- "runs [child process]" --> ffmpeg
  server -- "on demand [HTTPS]" --> services
  page -. "builds links to" .-> mappage

  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff
  classDef container fill:#438dd5,stroke:#3c7fc0,color:#fff
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef ext fill:#999999,stroke:#6b6b6b,color:#fff
  classDef store fill:#438dd5,stroke:#3c7fc0,color:#fff
  style pc fill:none,stroke:#888,stroke-dasharray:5 5
  style gh fill:none,stroke:#888,stroke-dasharray:5 5
```

| Container | Code | Notes |
|---|---|---|
| Page | `public/` | No framework, no bundler; scripts share one global scope, loaded in a fixed order ([ADR-0002](adr/0002-no-build-step-plain-browser-scripts.md)) |
| Supervisor | `server.js` (without `--child`) | Starts the server and starts it again on exit code 75 ([ADR-0009](adr/0009-self-updating-server-with-supervisor.md)) |
| Server | `server.js --child`, `lib/`, `publisher.js` | One Node.js process; the building blocks in `lib/` and the publisher are modules inside it |
| WhatsApp window | Chrome with `whatsapp-profile/` | Started and driven by the publisher; one at a time |
| Map page | `docs/map/` | Static page on GitHub Pages; the pins are in the link ([ADR-0010](adr/0010-day-map-page-on-github-pages.md)) |
| Tools | `tools/shrink-part.js` | One-off maintenance script for old release parts |
| Start | `Start.bat` | Starts `node server.js`; the server opens the browser |

---

## 4. Components (C4 level 3)

### 4.1 Server (`server.js`)

`server.js` holds the state, the API routes and the jobs, organised in sections (marked
`// ---------- … ----------`); its building blocks are modules in `lib/`. The components
below are those sections and modules.

```mermaid
flowchart LR
  page["<b>Page</b><br/>[Container]"]:::container

  subgraph srv["server.js and lib/"]
    direction TB
    guard["<b>Guard</b><br/>own host, own page,<br/>JSON only (ADR-0012)"]:::component
    http["<b>HTTP and routes</b><br/>routes table, errors with<br/>an HTTP status in err.code"]:::component
    libs["<b>lib/</b><br/>dates, files (atomic, locks),<br/>video settings, platform, log"]:::component
    journeys["<b>Journeys and settings</b><br/>journeys, current folder,<br/>view state, keys"]:::component
    media["<b>Media scan and metadata</b><br/>EXIF, ffprobe, dates, GPS,<br/>folder watcher"]:::component
    marks["<b>Marks</b><br/>picks, hearts, turns, crops,<br/>grades, thumbnails, scenes"]:::component
    previews["<b>Thumbnails and previews</b><br/>ffmpeg queue, temp cache"]:::component
    places["<b>Places and maps</b><br/>names, nearby sights,<br/>day maps, cached"]:::component
    aisp["<b>AI and spelling</b><br/>vision models, LanguageTool"]:::component
    releases["<b>Releases</b><br/>part folders, status videos,<br/>release.json, sent marks"]:::component
    publish["<b>Publish job</b><br/>one at a time, polled"]:::component
    export["<b>Originals export</b><br/>sent scenes without re-encoding"]:::component
    update["<b>Self-update</b><br/>watches own files,<br/>restart with exit code 75"]:::component
    publisher["<b>Publisher</b><br/>publisher.js: runPublish loop<br/>+ WhatsApp driver"]:::component
  end

  journey[("<b>Journey folder</b>")]:::store
  appdata[("<b>App data</b>")]:::store
  ffmpeg["<b>ffmpeg / ffprobe</b>"]:::container
  chrome["<b>WhatsApp window</b><br/>[Container]"]:::container

  page -- "JSON over HTTP" --> guard
  guard --> http
  http --> journeys & media & marks & previews & places & aisp & releases & publish & export
  media -- reads --> journey
  marks -- "_*.json" --> journey
  releases -- "WhatsApp/Releases" --> journey
  export -- reads --> journey
  releases --> ffmpeg
  previews --> ffmpeg
  export --> ffmpeg
  publish --> publisher
  publisher -- Playwright --> chrome
  journeys -- settings.json --> appdata
  places -- "places.json, maps/" --> appdata

  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff
  classDef container fill:#438dd5,stroke:#3c7fc0,color:#fff
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef ext fill:#999999,stroke:#6b6b6b,color:#fff
  classDef store fill:#438dd5,stroke:#3c7fc0,color:#fff
  style srv fill:none,stroke:#888,stroke-dasharray:5 5
```

**Request handling.** Every API route is an entry in the `routes` object
(`'POST /api/favorite': async body => …`). The HTTP handler parses the JSON body, calls the
route and sends its result as JSON. A route signals a client error by throwing an `Error` with
`code` set to an HTTP status (400, 404, 409); anything else becomes a 500 with the message.
Media (`/media`, `/thumb`, `/preview`, `/release-file`, `/daymap`) and the page's static files
are served outside the table, with range support for video.

**Who may call.** Before any route, `guard()` checks that the request is for this server
(`Host`), comes from the app's own page (`X-Wanderpost` header, or its own `Origin` for
beacons; nothing marked cross-site) and, for POST, is a JSON object
([ADR-0012](adr/0012-protecting-the-local-api.md)).

**File safety.** Only plain file names inside the open journey folder are accepted
(`fileInFolder`; marks only for files that exist), release and part names must match
`RELEASE_RE` / `PART_RE`, and file names in a release must be `NN_name.ext` inside the part
folder (`partFileName`, `statusFile`), also when they come from a manifest. Static files are
served only from `public/`.

**Long work runs as jobs.** Rendering a video, exporting originals and publishing can take
minutes. The request starts a job and answers at once; the page polls the job
(`/api/posts/video-job`, `/api/publish/status`, `/api/originals`). A dropped connection can't
lose a finished result, and a repeated start of the same output joins the running job.

**Writing files** (`lib/files.js`). Files are written to a temporary file with its own name
and renamed (`writeFileAtomic`, `writeJsonAtomic`), with retries while Windows holds a file.
Every read-modify-write of a file runs under `withLock(file)`, one at a time, so parallel
requests can't overwrite each other. `settings.json` is kept in memory and never overwritten
when it can't be read; `_posts.json` keeps three backups.

### 4.2 Page (`public/`)

```mermaid
flowchart LR
  subgraph pg["index.html: scripts in load order, one global scope"]
    direction TB
    splash["<b>splash.js</b><br/>start animation"]:::component
    icons["<b>icons.js</b><br/>line icons"]:::component
    grade["<b>grade.js</b><br/>colour grade maths<br/>(shared with the server)"]:::component
    app["<b>app.js</b><br/>state, helpers, Pick view,<br/>viewer, timeline, crop, grade"]:::component
    textsplit["<b>textsplit.js</b><br/>long texts → statuses<br/>(shared with the publisher)"]:::component
    rules["<b>rules.js</b><br/>days, pins, counts,<br/>cutting a release (unit-tested)"]:::component
    collage["<b>collage.js</b><br/>collage templates, editor"]:::component
    posts["<b>posts.js</b><br/>Compose, Releases, Review & publish,<br/>day intros, map summaries, making releases"]:::component
    reorderjs["<b>reorder.js</b><br/>dragging posts into order,<br/>selecting several"]:::component
    journeysjs["<b>journeys.js</b><br/>journeys page, dialog"]:::component
    splash ~~~ icons ~~~ grade ~~~ app ~~~ textsplit ~~~ rules ~~~ collage ~~~ posts ~~~ reorderjs ~~~ journeysjs
  end
  server["<b>Server</b><br/>[Container]"]:::container

  app -- "api() → JSON" --> server
  posts -- "posts, releases, publish" --> server
  journeysjs -- journeys --> server
  posts -. "uses state, helpers" .-> app
  collage -. "is a kind of text post" .-> posts
  reorderjs -. "changes the order of" .-> posts
  posts -.-> textsplit
  posts -.-> rules
  app -.-> grade

  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff
  classDef container fill:#438dd5,stroke:#3c7fc0,color:#fff
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef ext fill:#999999,stroke:#6b6b6b,color:#fff
  classDef store fill:#438dd5,stroke:#3c7fc0,color:#fff
  style pg fill:none,stroke:#888,stroke-dasharray:5 5
```

The scripts are classic scripts in one global scope: later files use functions and the
`state` object of earlier ones. There are no imports, so the load order in `index.html` is
part of the design. `grade.js` and `textsplit.js` are written to work both in the browser and
in Node (`module.exports` when present), so page, server and publisher compute the same
numbers.

The page is the place where posts are **composed**: it renders 1080×1920 pictures (day
intros, map summaries, collages, text posts, cropped or graded photos) on a canvas and sends
them to the server as JPEG data URLs. The server makes **videos** with ffmpeg.

### 4.3 Publisher (`publisher.js`, a component of the server)

Two layers:

- **`runPublish(driver, items, dir, hooks)`**, the posting loop: posts items one by one,
  retries before Send, marks failures after Send as `uncertain`, records each sent post
  (`onPosted`) and each sent part of a long text (`onPart` → `textsSent`). It knows WhatsApp
  only through a *driver* (`postOne`, `postTextOne`, `loginState`, …), so tests run it with a
  fake one.
- **The WhatsApp driver**: `open()` starts Chrome in English with the persistent profile
  `whatsapp-profile/`, `loginState()` reports `closed`, `loading`, `signin` or `ready`, and
  `postOne` / `postTextOne` operate WhatsApp Web. Controls are found by their accessible names
  (for example `Close status posting view`), not by screen positions. After Send the post
  counts as sent when "My status" said "Sending" and stopped, or changed from before the
  click; if neither is seen, after 15 s without "Sending" (a quick send between two looks).
  The server then writes `sentAt` into `release.json`. Before each post the server notes it
  in `last-publish.json`, so if the app dies in the middle, it asks afterwards whether that
  post arrived.

`publish(items, dir, onPosted, shouldStop, dryRun, onNote, onPart)` is `runPublish` with the
WhatsApp driver; in tests the server loads `test/helpers/fake-publisher.js` instead.

---

## 5. Runtime views

### 5.1 From pick to Status

```mermaid
sequenceDiagram
  autonumber
  actor T as Traveller
  participant P as Page
  participant S as Server
  participant F as Journey folder
  participant X as ffmpeg
  participant W as Publisher + WhatsApp Web

  T->>P: P / I / O in Pick
  P->>S: POST /api/favorite, /api/scenes
  S->>F: _favorites.json, video.cuts.json
  T->>P: captions, day intro, collage in Compose
  P->>S: POST /api/posts
  S->>F: _posts.json
  T->>P: Review & publish
  P->>S: POST /api/spellcheck, /api/posts/video-pieces
  T->>P: Publish N posts
  P->>S: POST /api/posts/prepare
  loop every post
    alt picture
      P->>P: render 1080×1920 on a canvas
      P->>S: POST /api/posts/image (JPEG data URL)
    else unchanged photo
      P->>S: POST /api/posts/copy
    else video scene
      P->>S: POST /api/posts/video → job id
      S->>X: encode H.264, ≤ 9.9 MB
      P->>S: GET /api/posts/video-job (poll)
    end
  end
  P->>S: POST /api/posts/captions, /api/releases/manifest
  S->>F: captions.txt, release.json
  P->>S: POST /api/publish/start
  loop every post not sent
    S->>W: post file + caption (or text status)
    W-->>S: WhatsApp confirmed
    S->>F: release.json: sentAt
    P->>S: GET /api/publish/status (poll)
  end
```

### 5.2 When publishing stops

```mermaid
stateDiagram-v2
  [*] --> Posting
  Posting --> Posting: post confirmed → sentAt written
  Posting --> Retrying: failed before Send
  Retrying --> Posting: retry ok (max 3, last after reload)
  Retrying --> Stopped: still failing → why = error
  Posting --> Uncertain: any error after Send (no confirmation in 10 min, editor did not close)
  Uncertain --> Stopped: why = uncertain → "Did post N arrive?"
  Posting --> Stopped: window closed → why = closed
  Posting --> Stopped: file refused → why = refused
  Posting --> Done: all sent
  Posting --> Stopped: Stop after this post
  Stopped --> Posting: Continue (only posts without sentAt)
  Done --> [*]
```

The rule behind it: a post is marked sent only after WhatsApp confirmed it, and a post whose
fate is unknown is not sent again without asking the traveller. A failure while writing
`sentAt` counts as unknown too; a long text continues after its parts already out; two
starts at once can't both run.

---

## 6. Data

All journey data is in the journey folder; app-wide data is in the app folder (or in
`WANDERPOST_HOME`, which the tests use).

| File | Content | Written by |
|---|---|---|
| `_favorites.json` | Photos picked for releases: `{ favorites: [name] }` | `POST /api/favorite` |
| `_loved.json` | Hearts (favorites view) | `POST /api/love` |
| `_rotations.json`, `_crops.json`, `_grades.json`, `_thumbs.json` | Per-file turn, crop (fractions), colour grade, video thumbnail time | matching routes |
| `<video>.cuts.json` | Scenes of a video: start, end, speed | `POST /api/scenes` |
| `_species.json` | Animal names found by the AI model | `POST /api/identify` |
| `_posts.json` | Captions, text posts, day intros, map summaries, collages, order, draft (format in the header of `public/posts.js`) | `POST /api/posts` |
| `_posts.json.bak1` … `.bak3` | The last three versions of `_posts.json` (at most one new one per 10 minutes) | `POST /api/posts` |
| `_exported.json` | Scenes already exported in original quality | originals export |
| `WhatsApp/Releases/<date> release <n>/release.json` | Overview of the release | server |
| `…/part 1 of 1/release.json` | Manifest: every file with key, caption, type, size, duration, `sentAt`; `textsSent` for a long text partly out | `POST /api/releases/manifest`, sent marks, publishing |
| `WhatsApp/Releases/_renders.json` | How each status video was made (scene, speed, turn, crop, colours, limits), for exact reuse | video rendering |
| `…/part 1 of 1/captions.txt` | Captions to read (UTF-8 with BOM, CRLF) | `POST /api/posts/captions` |
| `settings.json` (app) | Journeys, last journey, view state, API keys, `mapPageUrl`, `releaseLimits`, `aiModel`, export folders | server |
| `last-publish.json` (app) | The post going out right now, and why the last publishing stopped; read after a restart or crash | publish job |
| `places.json`, `maps/` (app) | Caches of place names and map images | server |
| `whatsapp-profile/` (app) | Chrome profile with the WhatsApp Web sign-in | Chrome |
| `wanderpost-previews/` (temp) | Thumbnails, previews, LUTs, `meta-cache.json` (video metadata); cleaned after 30 days or above 5 GB | server |

A post's state is never stored twice: whether it is in a release and whether it was sent
follows from the release manifests ([ADR-0006](adr/0006-self-contained-release-folders.md)).

---

## 7. Cross-cutting concepts

| Concept | How |
|---|---|
| **Dates** | Local `YYYY-MM-DDTHH:MM:SS` strings everywhere, so they sort as text and group by day. Order: EXIF / Apple creation date, then video `creation_time` (UTC, shown in the time zone of the video's GPS position, else the PC's; [ADR-0013](adr/0013-video-times-in-the-time-zone-of-the-place.md)), then the file name, then the file date (marked ≈). |
| **Caching** | Thumbnails, previews and video metadata in the temp folder (cleaned at start), place names in `places.json`, maps in `maps/`. All can be deleted. |
| **Logging** | Fallbacks that keep the app going write one line per kind of problem to the console (`lib/log.js`). |
| **Self-update** | The page reloads when `public/` changes; the server restarts (exit code 75, supervisor) when `server.js`, `publisher.js`, `lib/*.js`, `public/grade.js` or `public/textsplit.js` change, but not while any job runs, or if a changed file has a syntax error. A crash is restarted with a growing pause ([ADR-0009](adr/0009-self-updating-server-with-supervisor.md)). |
| **Errors** | Routes throw errors with an HTTP status; the page shows the message in plain words. Errors that block a task stay until read. |
| **Security** | The server listens on 127.0.0.1 and answers only its own page (`guard`, [ADR-0012](adr/0012-protecting-the-local-api.md)); file names from the page and from manifests can't leave the journey folder; the folder dialog gets its path in an environment variable, never inside the script. API keys stay in `settings.json` (git-ignored) and are never sent back to the page. |
| **Language** | UI in English; content for the audience (dates on intros, automatic texts, spelling) in German. |
| **Testing** | ESLint, unit, API and UI tests; WhatsApp is a fake driver behind the real publish path, outside services are simulated ([ADR-0011](adr/0011-testing-strategy.md), [CONTRIBUTING.md](../CONTRIBUTING.md#tests)). |

---

## 8. Deployment

```mermaid
flowchart LR
  subgraph PC["Windows PC"]
    bat["Start.bat"] --> sup["node server.js<br/>(supervisor)"]
    sup --> child["node server.js --child<br/>(server on 127.0.0.1:4870)"]
    child --> browser["Default browser<br/>(the page)"]
    child --> chrome["Chrome with whatsapp-profile/<br/>(publisher)"]
    child --> ff["ffmpeg / ffprobe<br/>(PATH or winget)"]
  end
  gh["GitHub Pages<br/>rookian.github.io/Wanderpost/map/"]
  chrome --> wa["web.whatsapp.com"]
```

There is no installer: Node.js and ffmpeg are installed with winget, the repository is
cloned, `npm install` adds Playwright. If port 4870 is taken the server tries the next 20
ports.

---

## 9. Quality and risks

| Risk | Mitigation |
|---|---|
| WhatsApp Web changes its page | Controls found by accessible names; failures stop publishing with a clear reason; nothing is sent twice. Manual checks with `dryRun`. |
| WhatsApp terms of service | Own account only, normal pace, one post after the other. |
| Large files (`posts.js`, `server.js`, `app.js`) | Building blocks and rules moved to `lib/` and `public/rules.js`; the rest step by step behind the tests ([TD-02](TECH-DEBT.md#td-02-large-files-and-one-global-scope-in-the-page)). |
| Lost or duplicated posts | Sent state (and sent parts of long texts) written after each confirmed post; every unclear outcome needs the traveller's answer; files written atomically, one change at a time. |
| Other web pages driving the app | `guard()` ([ADR-0012](adr/0012-protecting-the-local-api.md)), with API tests. |

The full list of known weak spots, with priorities, is in [TECH-DEBT.md](TECH-DEBT.md).
