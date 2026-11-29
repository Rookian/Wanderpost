# 0002. No build step: plain browser scripts, few dependencies

- **Status:** Accepted
- **Date:** 2026-10 (recorded 2026-11-29)

## Context

The app is developed in short sessions, often on the road, and updates itself while it runs
([ADR-0009](0009-self-updating-server-with-supervisor.md)). A build pipeline (bundler,
transpiler, framework) would add tooling, a compile step and many dependencies.

## Decision

The page is plain HTML, CSS and JavaScript in `public/`, loaded as classic scripts in a fixed
order (`index.html`). There is no framework and no bundler. The only runtime dependency is
`playwright-core` (for publishing); `@playwright/test` is a development dependency. Code
that page and server share (`grade.js`, `textsplit.js`) and the page's rules (`rules.js`) are
written to run in both, so they can be unit-tested in Node. On the server, the building
blocks are CommonJS modules in `lib/`.

## Alternatives considered

- **React/Vue with Vite:** components and modules, but a build step, a dev server and a
  large dependency tree.
- **ES modules without a bundler:** possible, and the natural next step if the scripts are
  split up further (see [TD-02](../TECH-DEBT.md#td-02-large-files-and-one-global-scope-in-the-page)).

## Consequences

- What is in the repository is what runs; edits are live after a reload.
- Few dependencies to update or audit.
- The scripts share one global scope, so dependencies between them are implicit and the load
  order matters. Large files (`posts.js`, `app.js`) are hard to test in isolation; the UI
  tests cover them instead ([ADR-0011](0011-testing-strategy.md)).
- No type checking; JSDoc comments are the only help. ESLint runs in CI.
