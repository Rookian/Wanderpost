# 0004. Publish through WhatsApp Web, driven by Playwright

- **Status:** Accepted
- **Date:** 2026-10 (recorded 2026-11-29)

## Context

Posting 30 to 80 Status items by hand (attach, wait, caption, send) takes long and goes wrong
easily. WhatsApp has no API for Status (the Business API does not post a personal Status).

## Decision

`publisher.js` opens a separate Chrome window with its own persistent profile
(`whatsapp-profile/`), signed in once by QR code, and posts each item through the WhatsApp Web
page with Playwright. Controls are found by their accessible names. An item counts as posted
only after WhatsApp shows it as sent; unclear outcomes stop and ask the traveller.

## Alternatives considered

- **Unofficial WhatsApp libraries (e.g. reverse-engineered protocols):** fragile, higher risk
  for the account.
- **Posting from the phone:** the files would have to be moved to the phone first (space, time).
- **Manual posting with a helper (copy caption, open folder):** kept as a fallback ("Mark as
  sent", captions.txt).

## Consequences

- Publishing depends on WhatsApp Web's page; controls are found by their English names, so the
  window is opened in English. A change on WhatsApp's side can stop publishing until the
  publisher is adapted. The real page can't be tested in CI
  ([TD-05](../TECH-DEBT.md#td-05-no-automated-check-against-the-real-whatsapp-web)); the
  posting logic is tested with a fake driver.
- "Sent" is a heuristic: the publisher reads WhatsApp's "My status" line and wants to see a
  change after the click. Every unclear outcome stops and asks the traveller.
- WhatsApp Web has its own limits (about 10 MB per Status video, single-line captions) that
  shape the release files ([ADR-0007](0007-video-size-limit-and-quality-based-splitting.md)).
- Automating WhatsApp Web may not be covered by WhatsApp's terms; it is used for the owner's
  own account at a normal pace.
