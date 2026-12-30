<p align="center">
  <img src="brand/openplanrf-mark.svg" width="88" alt="">
</p>

<h1 align="center">OpenplanRF</h1>

<p align="center">
  <b>Free, open, vendor-neutral Wi-Fi design that runs in your browser.</b><br>
  Bring a floor plan. Get predicted coverage, a channel plan, design checks and a bill of materials, all from one model.
</p>

<p align="center">
  <a href="https://github.com/bgorzelic/openplanrf/actions/workflows/ci.yml"><img src="https://github.com/bgorzelic/openplanrf/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0F6E8C" alt="Apache 2.0 license"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributions-welcome-1E7A46" alt="Contributions welcome"></a>
</p>

<p align="center">
  <a href="https://github.com/bgorzelic/openplanrf/releases/latest"><b>Download</b></a> ·
  <a href="#get-it-running">Get it running</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/coverage-dark.webp">
  <img src="docs/images/coverage-light.webp" alt="The planner showing predicted 5 GHz coverage of a sample clinic: 31 access points on the plan, signal contours with their dBm values, and a list of the weakest rooms.">
</picture>

## Why this exists

Wi-Fi planning tools tend to be either free and tied to one vendor's hardware, or neutral and sold by the seat. OpenplanRF is neutral and free, and you can open it up: every model is a published equation, every hardware value names its source or is labelled an assumption, and the code is here to check.

- **One file, no account.** Each app is a single HTML file that works offline. Your plans stay on your machine unless you use a feature that goes online, such as address search or a model server you connect.
- **Any vendor.** Design first, choose hardware later.
- **Honest numbers.** Predictions say "uncalibrated" until you fit them to a survey of your building.

## Get it running

**No coding needed.** Download `openplanrf-planner.html` from the [latest release](https://github.com/bgorzelic/openplanrf/releases/latest) and open it in your browser (we test in Chrome). Sample buildings are already inside. To trace walls from PDF, DXF and IFC drawings, also try `openplanrf-importer.html`.

Then follow the [user guide](docs/guide/README.md), starting with [your first design](docs/guide/first-design.md).

**From source.** You need Git, Node.js 22 and Python 3.

```sh
git clone https://github.com/bgorzelic/openplanrf.git
cd openplanrf/explorer
npm ci
python3 spec.py                                      # makes the demo campus
node build.mjs model.json openplan-explorer.html     # builds the planner
node serve.mjs                                       # http://localhost:4173
```

The importer builds the same way:

```sh
cd importer && npm ci && node build.mjs              # writes plan-import.html
```

## What it does

| Step | What you get |
|---|---|
| **1. Floor plan** | Import a PNG or JPEG, describe the building in a sentence, or start from a sample. The importer reads PDF, DXF and IFC and traces the walls; the planner cannot open its files yet. |
| **2. Access points** | Automatic placement, then drag any access point and watch the coverage change. |
| **3. Coverage** | Heat maps on 2.4, 5 and 6 GHz, through walls and floors, indoors and out. It explains why a room is weak and measures a fix. |
| **4. Checks** | Design rules for coverage, channels, power over Ethernet, cabling and more, with the problem shown on the plan. |
| **5. Deliver** | A printable report, bill of materials and cabling sheet that follow the design. |

<table>
  <tr>
    <td width="50%"><img src="docs/images/clinic-3d.webp" alt="The same clinic in the 3D view, with the roof off to show rooms, furniture and access points."></td>
    <td width="50%"><img src="docs/images/report.webp" alt="The Deliver step: a bill of materials beside the printable design report."></td>
  </tr>
  <tr>
    <td align="center">Walk around the design in 3D</td>
    <td align="center">Hand over a report anyone can price</td>
  </tr>
</table>

**Ask** answers questions about the open design without a language model. You can connect one if you want: it works with any OpenAI-compatible server, and by default looks for one on your own computer.

## Help build it

You don't have to write code. These are the most useful things right now:

| You have | You can |
|---|---|
| A datasheet | [Add a real access point](CONTRIBUTING.md#add-a-real-access-point) |
| Survey readings from a real building | [Help check the predictions](CONTRIBUTING.md#share-survey-readings) |
| Experience with sync, storage or accounts | [Help build project sharing for teams](CONTRIBUTING.md#build-project-sharing-for-teams) |
| Ten minutes | [Try it and report what breaks](CONTRIBUTING.md#report-what-breaks) |

Start with [CONTRIBUTING.md](CONTRIBUTING.md). [ROADMAP.md](ROADMAP.md) lists what we want to build next.

## Honest limits

- This is an early release. Expect rough edges.
- Treat absolute dBm values as estimates until you calibrate. Compare designs with each other before then.
- The access points included are typical values, not real products. No sourced vendor profile is in the repository yet.
- Channel tables follow US rules. Radar (DFS) rules cover the US and Europe.
- Wall detection on pictures makes mistakes, and every detected wall starts as drywall. Check it.
- A predicted design does not replace a validation survey.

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

Every setting is listed in [docs/KNOBS.md](docs/KNOBS.md).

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

[Apache-2.0](LICENSE). Bundled fonts, libraries and sample files keep their own licenses, listed in [NOTICE](NOTICE). Other products are named only to describe compatibility; OpenplanRF is not affiliated with them or with other software called Openplan.
