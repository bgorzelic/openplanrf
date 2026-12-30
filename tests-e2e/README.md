# tests-e2e

Repeatable browser-level verification for the built single-file explorer.

## Scope

- Opens the real built app at `../explorer/openplan-explorer.html` (local file URL).
- Uses Chromium via Playwright.
- Verifies AP drag behavior in plan view:
  - live preview appears while dragging,
  - model is unchanged mid-drag,
  - release commits exactly one undoable move,
  - undo restores the AP position,
  - `Esc` cancels an in-progress drag with no commit.

## Prerequisites

- Node 22

## Install

Run from the repository root (`openplan-wlan-maturity/`):

```bash
(cd explorer && npm ci)
(cd tests-e2e && npm ci)
(cd tests-e2e && PLAYWRIGHT_BROWSERS_PATH=0 npx playwright install chromium)
```

`PLAYWRIGHT_BROWSERS_PATH=0` keeps browser binaries local to this project under `tests-e2e/`.

## Build explorer artifact

Run from the repository root:

```bash
(cd tests-e2e && npm run build:explorer)
```

This runs:

```bash
(cd explorer && node build.mjs model.json openplan-explorer.html)
```

## Run

Run from the repository root:

```bash
(cd tests-e2e && PLAYWRIGHT_BROWSERS_PATH=0 npm test)
```

## CI note

If CI downloads a prebuilt `explorer/openplan-explorer.html` artifact, the e2e job only needs:

```bash
(cd tests-e2e && npm ci)
(cd tests-e2e && PLAYWRIGHT_BROWSERS_PATH=0 npx playwright install chromium)
(cd tests-e2e && PLAYWRIGHT_BROWSERS_PATH=0 npm test)
```
