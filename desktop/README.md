# The desktop app

A window around the same planner and importer files people download, for Windows, Mac and Linux. It adds no features. [How to install it](../docs/guide/install.md).

| File | Does |
|---|---|
| `main.js` | The window, the menu, and what a page may do |
| `rules.js` | Which files the app serves, and what each page may contact |
| `pack.mjs` | Copies the built pages in and makes the packages |
| `check.test.mjs` | Tests the rules |
| `smoke.mjs` | Starts a packaged app, does a short job, and fails if it contacts any server |
| `try.sh` | Installs or unpacks each package as a person would, and runs `smoke.mjs` on it. A release needs every package to pass. It installs for real, so run it on a machine you can throw away |

Build for your own system, after building the planner and the importer:

```sh
cp importer/plan-import.html importer/openplan-importer.html
node scripts/third-party-licenses.mjs LICENSES.txt
cd desktop && npm ci
node pack.mjs 0.0.0-test --dir          # without --dir it makes the installers
```

`smoke.mjs` needs Playwright: run `npm ci` in `tests-e2e` first, then give it the packaged program.

`.github/workflows/release.yml` builds every package when a version tag is pushed. A pull request that touches this folder builds and starts them, and publishes nothing.

It is built with Electron because that brings the same browser engine the planner is tested in.
