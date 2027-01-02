# Regression suite

One command that answers "does everything that worked still work?"

```bash
for d in . engine explorer importer; do (cd "$d" && npm ci); done   # once
node regression/run.mjs                 # everything
node regression/run.mjs survey          # one area while you work: engine, importer, planner, survey, saved, gate
node regression/run.mjs --browser       # everything plus the browser tests (install them first: tests-e2e/README.md)
```

On GitHub every pull request runs all of it, browser tests included. The check named **Regression suite** passes only when every part passed.

## What it protects

| Area | What a user does | Where |
|---|---|---|
| Engine | Signal, channels, placement, wall losses | `engine/tests` |
| Importer | Opens a CAD drawing, a building model or a picture, saves it, exports it, gets a planned site | `importer/tests`, `regression/tests/importer-*` |
| Planner | Makes a design, moves access points, checks it, prints the report and parts list, backs up and restores | `explorer/tests`, `regression/tests/planner-*` |
| Survey | Loads readings, fits the model, saves, restores and prints it; compares an outdoor walk | `explorer/tests/{calibration,outdoor-survey,survey}*`, `regression/tests/survey-*` |
| Saved files | Opens files made with an earlier release | `regression/saved`, `regression/tests/saved-files*` |
| Gate | Signs in to the hosted build | `site/tests` |
| Browser | Clicks and drags in the built planner | `tests-e2e` |
| Other browsers | Opens, reads coverage, turns 3D, backs up and reloads in Chromium, Firefox and WebKit, and compares the answers | `regression/browsers/smoke.mjs` (GitHub only, or install the browsers; on a machine with no screen, run it with `xvfb-run -a`) |

Not covered: the importer's screen in a real browser, real Microsoft sign-in, and files exported by a real phone. All survey readings here are invented.

## Pinned results

`regression/pinned/` holds the answers for the demo and every template: rooms, equipment, coverage per floor and band, channels, checks and bill of materials, plus what the importer reads from three pictures and two drawings. They say "the same as before", not "correct": predictions are still uncalibrated.

When a result changes, the test lists the old and new values. If you meant it:

```bash
node regression/run.mjs --update
git diff regression/pinned      # every line is a number users will see change
```

Commit the difference with the change that caused it, and say why in the pull request.

## Adding to it

- **A test:** put `*.test.mjs` in the `tests` folder of the part it covers. It joins the suite by itself.
- **A fixed bug:** add the test that would have caught it.
- **A source file:** some test has to use it, or `regression/tests/suite.test.mjs` fails and names it.
- **A template:** add its id to `GROUPS` in `regression/lib/designs.mjs`, then run `--update`.
- **A release:** if the saved formats changed since the last folder in `regression/saved/`, run `node regression/make-saved.mjs <release source> v1.2.3`. Never rewrite an older folder: people still have those files. `v0.1.0` also stands for v0.2.0 and v0.3.0, which write the same fields.
