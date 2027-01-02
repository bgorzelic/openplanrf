# OpenplanRF user guide

**DRAFT.** Not yet reviewed by the maintainer. See [what was checked](#what-was-checked).

For engineers opening OpenplanRF for the first time. It assumes you know Wi-Fi, not this tool.

Start with [Your first design](first-design.md). It uses a built-in sample, so you need no floor plan. To get the planner itself, see [Install OpenplanRF](install.md).

| Guide | Read it to |
|---|---|
| [Install OpenplanRF](install.md) | Choose between the browser, one file and an app for your computer |
| [Your first design](first-design.md) | Go from an empty screen to a report, fixing one weak room on the way |
| [Bring in a floor plan](floor-plan.md) | Import a picture, or get there from PDF, DXF or IFC |
| [Access points and channels](access-points.md) | Place, move and refine access points, and plan channels |
| [Read and fix coverage](coverage.md) | Read the map, find out why a room is weak, use Ask |
| [Checks and RF what-if](checks-and-what-if.md) | Test the design against rules, interference and radar |
| [Survey and calibrate](survey-and-calibrate.md) | Compare predictions with real readings, indoors and out |
| [Report and materials](deliver.md) | Produce the report, bill of materials and cabling sheet |
| [Projects and backups](projects-and-backups.md) | Keep your work, move it to another computer |
| [Troubleshooting](troubleshooting.md) | Look up a problem, a limit or a keyboard shortcut |

## How much to trust the numbers

The planner marks every prediction **Modelled, uncalibrated** until you fit it to readings from your own building.

- Before calibration, a level at any one point can be off by 10 to 17 dB. That is the one-standard-deviation spread for offices in ITU-R P.1238-9, as quoted in the planner's Calibrate step.
- Use uncalibrated results to compare one layout with another. Don't promise a dBm value from them.
- The hardware named `REF-…` has typical values. It is not a real product.
- A predicted design doesn't replace a validation survey.

## Words used on screen

| On screen | Meaning |
|---|---|
| Primary signal | Level from the strongest access point at that spot |
| Secondary signal | Level from the second strongest, which a client needs to roam to |
| Requirement | The level that counts as a pass. Default: −67 dBm primary, −70 dBm secondary |
| Co-channel | How many access points on the same channel are heard at that spot |
| Reuse group | Access points that share a 5 GHz channel |
| Receiver height | Height of the client above the floor. Default: 1 m |

Every setting, with its default and source, is in the [settings reference](../KNOBS.md).

## What was checked

Checked 2026-12-30 (UTC), built from source, in Chrome for Testing 159 (headless, Linux). The pictures come from that build and show only built-in samples and [a floor plan drawn for this guide](practice-floor-plan.png).

**Done in the running app, with the results given in each guide**

- New project, coverage, a room fix, dragging an access point, automatic placement with refinement, checks, a what-if scenario.
- PNG import from the practice plan. In the importer: PDF, PNG, DXF and IFC, setting scale, detecting rooms, reading room names.
- Calibration with 192 invented readings, and an outdoor survey with the synthetic clinic sample.
- Report, bill of materials, cabling sheet, backup and restore.
- Opening PDF files, reading room names and using Ask after calibration were checked again after their fixes, with both apps opened as files.

**Not checked**

- Other browsers, phones and tablets, and the ready-made downloads.
- A connected language model, the outdoor map and site elevation.
- Calibration against real readings. The invented ones say nothing about accuracy.

Written by Claude Opus 5.6 (AI), 2026-12-30.
