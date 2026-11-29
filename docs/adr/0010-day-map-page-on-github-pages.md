# 0010. Day-map links open an own static page with the pins in the link

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

A day intro's caption carries a link to the day's places. A Google Maps link can show only
one pin; the audience opens links on their phones, without accounts.

## Decision

A static page (`docs/map/index.html`, served by GitHub Pages at
`https://rookian.github.io/Wanderpost/map/`) draws the pins with Leaflet and OpenStreetMap
tiles. The title and the pins are in the link's fragment (`#t=…&p=…`), encoded like Google's
polyline format with a URL-safe alphabet, so the link survives WhatsApp. The page stores
nothing. The URL is configured as `mapPageUrl` in `settings.json`.

## Consequences

- Any number of pins, numbered in time order, without a server or API key.
- The page's address follows the repository name; renaming the repository changes it
  (GitHub Pages does not redirect) and requires a new Pages build.
- Without `mapPageUrl`, links fall back to Google Maps (one pin, or the area).
