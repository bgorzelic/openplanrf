<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.webp">
    <img src="docs/images/banner-light.webp" alt="OpenplanRF: free, open Wi-Fi design for any vendor's hardware" width="100%">
  </picture>
</h1>

<p align="center">
  Bring a floor plan. See predicted coverage in 2D and 3D, plan channels, check the design<br>and hand over a report with a bill of materials. It runs in your browser, with no account.
</p>

<p align="center">
  <a href="https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-planner.html"><img src="docs/images/download-button.png" height="46" alt="Download the planner"></a>
</p>

<p align="center">
  One HTML file, 4 MB. Open it in your browser and pick a sample building.
</p>

<p align="center">
  <a href="docs/guide/README.md">User guide</a> &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="https://openplanrf.com">Website</a> &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="docs/ACCURACY.md">Accuracy</a> &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="ROADMAP.md">Roadmap</a> &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/bgorzelic/openplanrf/releases/latest"><img src="https://img.shields.io/github/v/release/bgorzelic/openplanrf?color=0F6078&label=release" alt="Latest release"></a>
  <a href="https://github.com/bgorzelic/openplanrf/actions/workflows/ci.yml"><img src="https://github.com/bgorzelic/openplanrf/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-0F6078" alt="AGPL 3.0 license"></a>
</p>

## Move an access point, see what it costs

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/move-an-access-point-dark.webp">
  <img src="docs/images/move-an-access-point-light.webp" width="100%" alt="Animation: an access point is dragged out of a clinic's pharmacy. The pharmacy turns red, its level drops to -74 dBm and the share of the floor that meets -67 dBm falls from 99.9% to 98%. Then it is dragged back.">
</picture>

A sample clinic on 5 GHz. All levels on this page are predicted and uncalibrated.

## From floor plan to report

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/step-floor-plan.webp" alt="An imported floor plan with eight detected rooms and a reference distance of 24 metres."><br><b>Bring in the building</b><br>Import a PNG or JPEG, describe the building in a sentence, or start from a sample. Walls and rooms are detected for you to check.</td>
    <td width="50%" valign="top"><img src="docs/images/step-access-points.webp" alt="An office floor with access points placed and signal contours drawn. One proposed access point is marked new."><br><b>Place access points</b><br>Let the planner place them and assign channels, then drag any of them. Heat maps cover 2.4, 5 and 6 GHz, through walls and floors, indoors and out.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/step-fix.webp" alt="A proposed fix for a weak room, with before and after buttons and the predicted gain."><br><b>Fix what is weak</b><br>Ask why a room is weak and compare the fix before you apply it. Design rules check coverage, channels, power over Ethernet and cabling.</td>
    <td width="50%" valign="top"><img src="docs/images/step-report.webp" alt="The bill of materials beside the first page of the wireless design report."><br><b>Hand it over</b><br>A printable report, bill of materials and cabling sheet that follow the design.</td>
  </tr>
</table>

New here? [Your first design](docs/guide/first-design.md) walks through all four with a built-in sample.

## Why this exists

The planners most Wi-Fi engineers use are either free and tied to one vendor's hardware, or neutral and sold by the seat. OpenplanRF is neutral and free, and it shows its work: you can read the math, rerun the accuracy test and see what has not been tested.

- **Your plans stay with you.** The planner works offline. Nothing leaves your machine unless you use a feature that goes online, such as address search or a model server you connect.
- **Any vendor.** Design first, choose hardware later.
- **Numbers you can check.** Every model is a published equation, and every hardware value names its source or is labelled an assumption.

## Help build it

You don't have to write code. These are the most useful things right now:

| You have | You can |
|---|---|
| A datasheet | [Add a real access point](CONTRIBUTING.md#add-a-real-access-point) |
| Survey readings from a real building | [Help check the predictions](CONTRIBUTING.md#share-survey-readings) |
| Experience with sync, storage or accounts | [Help build project sharing for teams](CONTRIBUTING.md#build-project-sharing-for-teams) |
| Ten minutes | [Try it and report what breaks](CONTRIBUTING.md#report-what-breaks) |

New to GitHub? The [developer handbook](docs/handbook/README.md) takes you from making an account to your first change, and then shows how to build a software factory of your own. Small, ready-made tasks are labelled [good first issue](https://github.com/bgorzelic/openplanrf/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).

The rules are in [CONTRIBUTING.md](CONTRIBUTING.md). [ROADMAP.md](ROADMAP.md) lists what we want to build next.

## Honest limits

- This is an early release. Expect rough edges.
- Treat absolute dBm values as estimates until you calibrate. On the one real floor we have checked, the default settings were off by 10 to 15 dB. [How accurate are the predictions?](docs/ACCURACY.md)
- A new design uses a reference access point with typical values. Eleven real indoor models can be chosen instead, each figure with its source. The prediction takes their peak antenna gain in every direction, so it flatters a real antenna.
- Channel tables follow US rules. Radar (DFS) rules cover the US and Europe.
- Wall detection on pictures makes mistakes, and every detected wall starts as drywall. Check it.
- A predicted design does not replace a validation survey.

## Other ways to run it

**PDF, DXF and IFC drawings.** [Download the importer](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-importer.html) (18 MB). It traces the walls and saves its own project file. The integrated planner accepts saved Import JSON, PDF, DXF and IFC. Review scale and materials before using predictions.

**From source.** You need Git, Node.js 22 and Python 3.

```sh
git clone https://github.com/bgorzelic/openplanrf.git
cd openplanrf/explorer
npm ci --prefix ../importer
npm ci
python3 spec.py                                      # makes the demo campus
node build.mjs model.json openplan-explorer.html     # builds the planner
node serve.mjs                                       # http://localhost:4173
```

For indoor field verification choose **Floor plan → Import site survey**. Register two landmarks, map each known radio to an AP, and inspect **Explore signal errors**. An uncalibrated preview is available before a fit. Read the [drawing and survey guide](tests-e2e/workflow/README.md) for limits, field checks and the local verifier.

The importer builds the same way:

```sh
cd importer && npm ci && node build.mjs              # writes plan-import.html
```

**With a language model.** Ask answers questions about the open design without one. You can connect any OpenAI-compatible server if you want; by default it looks for one on your own computer.

**Checksums and licenses** for the downloads are on the [release page](https://github.com/bgorzelic/openplanrf/releases/latest). [What changed in each version](CHANGELOG.md), and [what is tested and what is not](docs/TESTED.md).

## How the numbers are made

| Piece | Basis |
|---|---|
| Wall and material loss | ITU-R P.2040, per band |
| Outdoor paths | ITU-R P.1411, with ITU-R P.526 over and round buildings |
| Signal entering a building | ITU-R P.2109 |
| Trees | ITU-R P.833 |
| Antenna patterns | 3GPP TR 38.901, or a measured MSI/Planet file |
| Data rates and sensitivity | IEEE 802.11 tables (`engine/src/phy.mjs`) |
| Interference sources | Each cited or labelled as an assumption (`engine/src/interferers.mjs`) |

Every setting is listed in [docs/KNOBS.md](docs/KNOBS.md). The [accuracy bench](engine/bench/README.md) scores all of it against readings from a real building.

## Find your way around the code

| Folder | What is in it |
|---|---|
| [`engine/`](engine) | The radio and planning math, in plain JavaScript |
| [`engine/rf-kernel/`](engine/rf-kernel) | A Rust version of the path-loss model, tested against the JavaScript one |
| [`explorer/`](explorer) | The planner |
| [`importer/`](importer) | Floor-plan import |
| [`tests-e2e/`](tests-e2e) | Browser tests |
| [`site/`](site), `middleware.js` | Optional hosted build with sign-in ([docs/HOSTING.md](docs/HOSTING.md)) |
| [`examples/`](examples) | Two real building models to try in the importer |

## License

OpenplanRF is free software under the [GNU AGPL, version 3 only](LICENSE). Anyone can use it, including for paid work, and the plans and reports you make with it are yours. If you change it and pass it on, or let others use your changed version over a network, you have to offer them your source code under the same license.

Release v0.1.0 came out under Apache-2.0 and stays that way. For a license with other terms, open an issue.

Bundled fonts, libraries and sample files keep their own licenses, listed in [NOTICE](NOTICE). Other products are named only to describe compatibility; OpenplanRF is not affiliated with them or with other software called Openplan.
