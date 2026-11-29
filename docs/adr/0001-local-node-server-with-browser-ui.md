# 0001. A local Node.js server with the UI in the browser

- **Status:** Accepted
- **Date:** 2026-10 (recorded 2026-11-29)

## Context

The traveller works on a Windows laptop while travelling, often offline, with thousands of
photos and large videos on a local or USB drive. The app has to read those files, run ffmpeg
and drive a browser for WhatsApp Web. It is used by one person.

## Decision

Wanderpost is a small Node.js HTTP server (`server.js`) that listens on 127.0.0.1 and serves
a web page. The user starts it with `Start.bat`; the server opens the default browser. All
file and process work happens in the server; the page is the UI.

## Alternatives considered

- **Electron or Tauri desktop app:** a real window and installer, but a much bigger toolchain,
  packaging and updates for a single user.
- **A hosted web app:** would need to upload the media, which contradicts privacy and fails
  offline.
- **A phone app:** the media from action cam and drone are on the PC; WhatsApp Status
  automation on a phone is far harder.

## Consequences

- Easy to run and change: a text editor and Node.js are enough; changes show on reload.
- The browser does what browsers do well (canvas rendering, video playback, layout).
- Windows specifics live in `lib/platform.js` (folder dialog through PowerShell, Explorer).
- A local HTTP API is reachable by other pages in the same browser; it protects itself
  ([ADR-0012](0012-protecting-the-local-api.md)).
