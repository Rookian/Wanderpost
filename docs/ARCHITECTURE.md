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
   [ADR-0006](adr/0006-self-contained-release-folders.md)). This is the goal; the known gaps
   are [TD-08, TD-17 to TD-20](TECH-DEBT.md).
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
    server["<b>Server</b><br/>[Container: Node.js process]<br/>server.js --child: JSON API, media,<br/>ffmpeg jobs, releases, publisher.js"]:::container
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
| Server | `server.js --child`, `publisher.js` | One Node.js process; the publisher is a module inside it |
| WhatsApp window | Chrome with `whatsapp-profile/` | Started and driven by the publisher; one at a time |
| Map page | `docs/map/` | Static page on GitHub Pages; the pins are in the link ([ADR-0010](adr/0010-day-map-page-on-github-pages.md)) |
| Tools | `tools/shrink-part.js` | One-off maintenance script for old release parts |
| Start | `Start.bat` | Starts `node server.js`; the server opens the browser |

---

## 4. Components (C4 level 3)

### 4.1 Server (`server.js`)

`server.js` is one file, organised in sections (marked `// ---------- … ----------`). The
components below are those sections, not separate modules.

```mermaid
flowchart LR
  page["<b>Page</b><br/>[Container]"]:::container

  subgraph srv["server.js"]
    direction TB
    http["<b>HTTP and routes</b><br/>routes table, errors with<br/>an HTTP status in err.code"]:::component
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
    publisher["<b>Publisher</b><br/>publisher.js: posts items<br/>one by one, reports sent"]:::component
  end

  journey[("<b>Journey folder</b>")]:::store
  appdata[("<b>App data</b>")]:::store
  ffmpeg["<b>ffmpeg / ffprobe</b>"]:::container
  chrome["<b>WhatsApp window</b><br/>[Container]"]:::container

  page -- "JSON over HTTP" --> http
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

**File safety.** Only plain file names inside the open journey folder are accepted
(`fileInFolder`), release and part names must match `RELEASE_RE` / `PART_RE`, and output names
are checked (`statusFile`). Static files are served only from `public/`.

**Long work runs as jobs.** Rendering a video, exporting originals and publishing can take
minutes. The request starts a job and answers at once; the page polls the job
(`/api/posts/video-job`, `/api/publish/status`, `/api/originals`). A dropped connection can't
lose a finished result, and a repeated start of the same output joins the running job.

**Journey JSON is written atomically.** Marks, `_posts.json` and release manifests go through
`writeJsonAtomic` (temporary file, then rename), so a crash doesn't leave half a file. Not yet:
`settings.json`, `places.json`, `captions.txt` and rendered files are written directly, and
there is no lock against parallel writes to the same file
([TD-08](TECH-DEBT.md#td-08-an-unreadable-settingsjson-is-replaced-by-an-empty-one),
[TD-17](TECH-DEBT.md#td-17-parallel-writes-lose-data)).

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
    collage["<b>collage.js</b><br/>collage templates, editor"]:::component
    posts["<b>posts.js</b><br/>Compose, Releases, Review & publish,<br/>day intros, map summaries, making releases"]:::component
    journeysjs["<b>journeys.js</b><br/>journeys page, dialog"]:::component
    splash ~~~ icons ~~~ grade ~~~ app ~~~ textsplit ~~~ collage ~~~ posts ~~~ journeysjs
  end
  server["<b>Server</b><br/>[Container]"]:::container

  app -- "api() → JSON" --> server
  posts -- "posts, releases, publish" --> server
  journeysjs -- journeys --> server
  posts -. "uses state, helpers" .-> app
  collage -. "is a kind of text post" .-> posts
  posts -.-> textsplit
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

A thin layer over Playwright: `open()` starts Chrome with the persistent profile
`whatsapp-profile/`, `loginState()` reports `closed`, `loading`, `signin` or `ready`, and
`publish(items, dir, onPosted, shouldStop, dryRun, onNote)` posts items one by one
(`onNote` reports retries and slow sends). Controls are found by their
accessible names (for example `Close status posting view`), not by screen positions. After
Send it waits for WhatsApp's own confirmation before reporting the item as posted; the server
then writes `sentAt` into `release.json`.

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
fate is unknown is not sent again without asking the traveller. Known exceptions (a long text
split into several statuses, a failure while writing `sentAt`, two starts at once) are
[TD-18](TECH-DEBT.md#td-18-ways-a-post-can-still-go-out-twice).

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
| `_exported.json` | Scenes already exported in original quality | originals export |
| `WhatsApp/Releases/<date> release <n>/release.json` | Overview of the release | server |
| `…/part 1 of 1/release.json` | Manifest: every file with key, caption, type, size, duration, `sentAt` | `POST /api/releases/manifest`, sent marks |
| `…/part 1 of 1/captions.txt` | Captions to read (UTF-8 with BOM, CRLF) | `POST /api/posts/captions` |
| `settings.json` (app) | Journeys, last journey, view state, API keys, `mapPageUrl`, `releaseLimits`, export folders | server |
| `places.json`, `maps/` (app) | Caches of place names and map images | server |
| `whatsapp-profile/` (app) | Chrome profile with the WhatsApp Web sign-in | Chrome |

A post's state is never stored twice: whether it is in a release and whether it was sent
follows from the release manifests ([ADR-0006](adr/0006-self-contained-release-folders.md)).

---

## 7. Cross-cutting concepts

| Concept | How |
|---|---|
| **Dates** | Local `YYYY-MM-DDTHH:MM:SS` strings everywhere, so they sort as text and group by day. Order: EXIF / Apple creation date, then video `creation_time` (UTC, shown in the PC's time zone), then the file name, then the file date (marked ≈). |
| **Caching** | Thumbnails and previews in the temp folder, place names in `places.json`, maps in `maps/`, video measurements in memory. All can be deleted. |
| **Self-update** | The page reloads when `public/` changes; the server restarts (exit code 75, supervisor) when `server.js`, `publisher.js` or `public/grade.js` change, but not while a video job, publishing, identification or a preview runs, or if the new file has a syntax error. It doesn't wait for the originals export ([TD-10](TECH-DEBT.md#td-10-the-self-restart-ignores-some-jobs-job-state-lives-in-memory)). |
| **Errors** | Routes throw errors with an HTTP status; the page shows the message in plain words. Errors that block a task stay until read. |
| **Security** | The server listens on 127.0.0.1 only and checks file names from the page (`fileInFolder`, `releaseDir`, `statusFile`). API keys stay in `settings.json` (git-ignored) and are never sent back to the page. Open: any web page can call the API, the folder dialog can be injected into, and manifest file names are not checked ([TD-01, TD-15, TD-16](TECH-DEBT.md#critical)). |
| **Language** | UI in English; content for the audience (dates on intros, automatic texts, spelling) in German. |
| **Testing** | Unit, API and UI tests; WhatsApp and outside services are simulated ([ADR-0011](adr/0011-testing-strategy.md), [CONTRIBUTING.md](../CONTRIBUTING.md#tests)). |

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
| Large single files (`posts.js`, `server.js`, `app.js`) | Tests around the behaviour first; splitting is tracked as debt ([TD-02](TECH-DEBT.md)). |
| Lost or duplicated posts | Sent state written after each confirmed post; uncertain posts need the traveller's answer. Gaps: [TD-17, TD-18](TECH-DEBT.md#high). |
| The local API is open to other web pages | Fix planned: [TD-01](TECH-DEBT.md#td-01-the-local-api-can-be-driven-by-any-web-page) (Critical). |

The full list of known weak spots, with priorities, is in [TECH-DEBT.md](TECH-DEBT.md).
