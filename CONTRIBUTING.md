# Contributing to OpenplanRF

Thanks for helping. Bug reports, hardware data and survey readings matter as much as code.

**Never used GitHub, or never sent a pull request?** Start with the [developer handbook](docs/handbook/README.md). It goes from making an account to a finished change, one step at a time. **Want something small to do?** Pick a [starter task](https://github.com/bgorzelic/openplanrf/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). **Have a question?** [Ask it](https://github.com/bgorzelic/openplanrf/issues/new?template=question.yml).

- [Report what breaks](#report-what-breaks)
- [Add a real access point](#add-a-real-access-point)
- [Share survey readings](#share-survey-readings)
- [Build project sharing for teams](#build-project-sharing-for-teams)
- [Change the code](#change-the-code)

## Five rules for everything

1. **Vendor-neutral.** No vendor branding in the product. Product names appear only to describe compatibility.
2. **Every hardware value has a source.** Give a datasheet or FCC filing, with its link and the date you read it. Anything else is labelled an assumption.
3. **No private data.** Never post a customer's floor plan, capture or survey file, in code, an issue or a screenshot. Redraw the problem as a made-up example.
4. **Honest numbers.** Predictions are called uncalibrated until they are fitted to readings from that building.
5. **Your own work only.** Nothing taken from another product: no code, screenshots, help text, equipment libraries or material tables, and nothing learned by taking its app apart or against its terms. Published standards, datasheets and papers are fine, with a link.

## Report what breaks

[Open a bug report](https://github.com/bgorzelic/openplanrf/issues/new?template=bug_report.yml). Say what you did, what you expected and what happened. If it happens in one of the built-in samples, name the sample.

For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Add a real access point

The planner offers a short list of sourced indoor models, and uses typical values for everything else. More models are welcome, outdoor ones too, though the planner cannot load an outdoor model yet.

1. Find the maker's datasheet and, for antenna gain and power, the FCC filing.
2. Open a [Vendor profile issue](https://github.com/bgorzelic/openplanrf/issues/new?template=vendor_profile.yml) with each value, its link, the date you read it and the exact words it came from. That is enough.
3. If you prefer a pull request, add `engine/profiles/<vendor>/<model>.json` in the format of [engine/profiles/SCHEMA.md](engine/profiles/SCHEMA.md). A value you cannot find is `null` with a note, never a guess. `engine/tools/verify-profile.mjs` checks that each quote is in its source. Then add the file to the list in `explorer/src/ap-models.js`.

## Share survey readings

Readings from real buildings show how far off the predictions are. Only share a building you have permission to publish.

Use the [Survey readings issue](https://github.com/bgorzelic/openplanrf/issues/new?template=survey_readings.yml) and attach a CSV with these columns:

| Column | Meaning |
|---|---|
| `x_m`, `y_m` | Position in meters, from a corner of the floor you choose |
| `floor` | Floor number, 1 if left out |
| `band` | `2.4`, `5` or `6` |
| `rssi` | Signal in dBm, such as `-62` |
| `ap` | An invented name for the access point, such as `AP-1` |

Also give each access point's position, height, transmit power and model, and a simple redrawn plan of the walls with their materials.

**Remove first:** the building's name and address, network names, MAC addresses (BSSIDs), GPS positions, room names that identify a place, and people's names. Photos and exported survey projects often carry these too, so don't attach them.

## Build project sharing for teams

Today a project lives in one browser, and people pass designs around with **Back up** and **Restore**, which write and read one JSON file (`explorer/src/backup.js`). Sharing live projects is not designed yet. Before writing code, open a feature request with how you would do it. Two things have to stay true: the planner still works offline from one file, and nothing leaves a user's machine unless they choose it.

## Change the code

You need Node.js 22 and Python 3. Rust is only needed for `engine/rf-kernel`.

```sh
for d in . engine explorer importer; do (cd "$d" && npm ci); done
node regression/run.mjs             # every test; add an area (engine, importer, planner, survey, saved, gate) to run only that one
(cd importer && node build.mjs)     # the planner is built by the line above
```

If the heat map speed test fails on a slow or busy computer, put `CI=1` in front of the test command. [regression/README.md](regression/README.md) explains what the suite covers and what to do when a pinned result changes. The same tests run on every pull request, along with the browser tests ([tests-e2e/README.md](tests-e2e/README.md)), the Rust checks and a secret scan. `scripts/check.sh` runs most of them in one go; it needs [gitleaks](https://github.com/gitleaks/gitleaks).

1. For anything bigger than a small fix, open an issue first so we agree on the direction.
2. Branch from `main` and add or update tests with the change.
3. Prefer checks against published references over snapshots. The pinned results in `regression/pinned` only show that an answer moved, not that it is right.
4. Open a pull request and fill in the checklist.
5. Someone reads it and answers. Accepted changes are tested in the maintainer's private repository first, then merged here under your name ([what happens next](docs/handbook/1-your-first-change.md#8-what-happens-next)).

[The code](docs/handbook/code.md) says which folder does what and how each kind of change is tested.

[AGENTS.md](AGENTS.md) has the short rules for coding agents. Its "one owner per path" rule is about the maintainer's own agents: you can propose a change to any folder. [DECISIONS.md](DECISIONS.md) says why the larger choices were made, and [DESIGN.md](DESIGN.md) covers how the apps look.

## Contribution terms

These terms are a draft and still under review. Until that is finished, pull requests are read and discussed but not merged.

You keep the copyright to your work. By opening a pull request and ticking the box in it, you agree that:

1. The work is yours to give, or you have permission to give it. If your employer has rights to what you write, they have agreed.
2. It is released under this repository's license, the [GNU AGPL, version 3 only](LICENSE).
3. You also give the project's owner, Brian Gorzelic, a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, change, distribute and sublicense it under other terms, including commercial ones, and the same for any patent you hold that your contribution would otherwise infringe.

The third point lets the owner ship the apps through app stores and sell separate licenses. Versions already published here stay available under their license. If you can't agree to it, open an issue instead: a good report helps as much.
