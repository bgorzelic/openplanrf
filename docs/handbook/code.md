# Reference: the code

**What am I looking at?** Where things live, how they fit together and how each kind of change is tested.<br>
**Who is it for?** Anyone about to change the code. Look things up here. Don't read it from top to bottom.

## The shape of it

Everything runs in the browser. There is no server to start, no database and no framework: plain JavaScript modules, bundled into one HTML file per app.

```mermaid
flowchart LR
  P[Floor plan: picture, PDF, DXF, IFC] --> I[importer/]
  I -->|project file| F[(plan.json)]
  E[engine/: the radio and planning math] --> X[explorer/: the planner]
  E --> I
  X --> R[Report, parts list, backup file]
```

The planner can't open the importer's file yet. That is the [first item on the roadmap](../../ROADMAP.md#now-your-own-building).

| Folder | What is in it | Tests |
|---|---|---|
| `engine/src` | Signal, channels, placement, antennas, calibration. No page code at all | `engine/tests` |
| `engine/profiles` | Real access points, each figure with its source. Format: [SCHEMA.md](../../engine/profiles/SCHEMA.md) | `engine/tests/verify-profile.test.mjs` |
| `engine/rf-kernel` | A Rust version of the path-loss model, used to cross-check the JavaScript one | `cargo test` in that folder |
| `engine/bench` | Predictions scored against readings from a real building | [Its page](../../engine/bench/README.md) |
| `explorer/src` | The planner | `explorer/tests`, and `tests-e2e` in a real browser |
| `importer/src` | Wall and room detection, scale, drawings, text recognition | `importer/tests` |
| `desktop` | The Windows, Mac and Linux app: a window around the two built files | `desktop/check.test.mjs`, and `desktop/smoke.mjs` on a packaged app |
| `regression` | Whole jobs from start to end, pinned results, files from earlier releases | [Its page](../../regression/README.md) |
| `site`, `middleware.js` | Sign-in for a hosted copy | `site/tests` |

**The first lines of almost every source file say what it is for.** To get an overview of a folder:

```sh
head -n 2 engine/src/*.mjs
```

### Three habits of this code

- **The math knows nothing about the page.** If a function needs `document`, it doesn't belong in `engine/`. In `explorer/src`, files named `*-ui.js` build the screen, and the file without `-ui` does the work and can be tested in Node.
- **Inputs aren't changed.** A change to a design returns a new design. That is what makes undo work.
- **Numbers carry their source.** A constant from a standard has the standard and the table next to it. A guess is called an assumption.

`explorer/src/app.js` is the exception to most of this. It is long and holds too much. Put new logic in its own file with its own test, and keep what you add to `app.js` to a few lines.

## Commands

From the root of the repo, after the [setup](1-your-first-change.md#3-set-up-once):

| To | Run |
|---|---|
| Test everything | `node regression/run.mjs` |
| Test one area | `node regression/run.mjs engine`, or `importer`, `planner`, `survey`, `saved`, `gate` |
| Test one file | `node --test engine/tests/channels.test.mjs`, with the file you need |
| Build the planner | `cd explorer && python3 spec.py && node build.mjs model.json openplan-explorer.html` |
| Open the planner | `cd explorer && node serve.mjs`, then http://localhost:4173 |
| Build the importer | `cd importer && node build.mjs`, then open `plan-import.html` |
| Test in a real browser | [tests-e2e/README.md](../../tests-e2e/README.md) |
| Check the Rust part | `cd engine/rf-kernel && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` |

Tests use Node's own test runner. There is no test framework to learn.

## How to change something

| You want to | Where | Don't forget |
|---|---|---|
| Add an access point | A file in `engine/profiles/<vendor>/`, then the list in `explorer/src/ap-models.js` | Every value needs its source and quote. A missing one is `null`, never a guess |
| Change how signal is predicted | `engine/src/rf.mjs`, or `outdoor.mjs` for outside | Name the published model. Pinned results will move: say why |
| Change wall losses | `engine/src/materials.mjs` | The source of the new figure |
| Add a design check | `explorer/src/rules.js` | A design that breaks the rule, and one that doesn't |
| Add a setting | `explorer/src/knobs.js` | What it does, its default and its range |
| Add a building | `explorer/src/layouts.js` and `projects.js` | Its id in `GROUPS` (`regression/lib/designs.mjs`), then `--update` |
| Read another survey format | `explorer/src/survey-csv.js` | An invented file as the example, never a customer's |
| Fix the importer's screen | `importer/src/app.js` | It has no browser test yet, so move what you fix into a small file you can test |
| Change how things look | [DESIGN.md](../../DESIGN.md) first | Light and dark, and a phone width |

## What a good test looks like here

It checks the code against something outside the code. From `engine/tests/phy-golden.test.mjs`:

```js
test('published VHT, HE and EHT rates match', () => {
  for (const r of golden.rates.filter((x) => STD[x.gen])) {
    const got = phyRateMbps(r.mcs, { widthMHz: r.width, nss: r.nss, gi: r.gi, std: STD[r.gen] });
    assert.ok(Math.abs(got - r.mbps) < 0.06, `${r.gen} ${r.width} MHz ${r.nss}ss MCS${r.mcs}: ${got} vs ${r.mbps}`);
  }
});
```

The expected rates come from the published tables, not from running the function once and copying the answer. And when it fails, the message says which row, what came out and what should have.

New test files named `*.test.mjs` in the right folder join the suite by themselves. A source file that no test uses makes the suite fail.

## Files people already have

Saved projects and backups from every release have to keep opening. If you change what is saved, old files must still load, and `regression/saved` must not be rewritten: those files stand for ones on other people's computers.

## Our words

| Word | What we mean by it |
|---|---|
| **Engine** | The radio math, in `engine/`. It knows nothing about the page |
| **Explorer, planner** | The same thing: the app people plan with. The folder is called `explorer` |
| **Importer** | The app that turns a floor plan into walls and rooms |
| **Profile** | The record of one real access point, each figure with its source |
| **Knob** | A setting the user can turn |
| **Design check** | A rule a design is tested against, such as coverage or power |
| **Pinned result** | A number from the last accepted run. The suite says so when it moves. It doesn't say which one is right |
| **Calibration** | Fitting the prediction to readings from the real building. Without it a plan is **uncalibrated**, and we say so on the screen |
| **Worktree** | A second folder of the same repo on another branch, so two tasks don't touch each other |
| **RSSI, SNR** | How strong the signal is, and how far it stands above the noise. In dBm and dB. Closer to zero is stronger: -55 dBm beats -70 |
| **EIRP** | The power that leaves the antenna in its best direction: transmit power plus antenna gain |
| **Path loss** | What the signal loses on the way, by distance and by walls |
| **Channel width** | How much of the band one access point uses. Wider is faster, and leaves fewer channels to share |
