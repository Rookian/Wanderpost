# 0012. Protecting the local API: own host, own page, JSON only

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The server listens on 127.0.0.1 ([ADR-0001](0001-local-node-server-with-browser-ui.md)), but
that only keeps other machines out. Any web page open in the same browser can send requests
to `http://localhost:4870`: "simple" cross-site requests (a form, `fetch` with `no-cors`)
reach the server without the browser asking it first, and a page using DNS rebinding can
even read the answers. Through the API such a page could publish to WhatsApp, read every
photo of a journey, change keys or delete captions (found in the review, TD-01).

## Decision

Every request goes through `guard()` in `server.js` before any route runs:

1. The `Host` header must be the server itself (`127.0.0.1`, `localhost` or `[::1]` with its
   port). This stops DNS rebinding, also for media and the page.
2. Requests the browser marks as coming from another site (`Sec-Fetch-Site: cross-site` or
   `same-site`) are refused, and so is any request with an `Origin` other than the app's own.
3. Every `/api/…` call carries the header `X-Wanderpost: 1` (the page's `api()` sets it), or
   comes with the app's own `Origin` (for `navigator.sendBeacon`, which can't set headers).
   A page from another site can't add that header without a CORS preflight, and the server
   never allows one.
4. POST bodies must be `application/json`, and must be a JSON object.

## Alternatives considered

- **A secret token per start, handed to the page:** stronger against a local program, but
  every call and every reload has to carry it, and a restart (ADR-0009) changes it. Against
  web pages, the header plus `Host` and `Origin` checks are enough.
- **Binding to a random port:** hides the server, but doesn't protect it, and breaks
  bookmarks.

## Consequences

- Other web pages can't drive the app; API tests check each rule (`test/api/safety.test.js`).
- Tools that call the API (tests, scripts) must send `X-Wanderpost: 1` and JSON.
- A program running on the PC itself can still call the API; that is out of scope (it could
  read the files directly anyway).
