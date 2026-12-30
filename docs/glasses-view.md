# OpenplanRF 3D (the glasses view)

OpenplanRF 3D, formerly View: a read-only 3D page for one design, meant for display glasses, a wall screen or a recorded walkthrough. It is a separate, small bundle
(`explorer/src/glasses.js`), not a mode of the design explorer: it cannot edit, save or sign anyone in.

Status 2026-11-29: built and browser-tested on the demo school and on a generated hospital design (no page errors, screenshots inspected).
Not yet tried on glasses hardware.

## What comes from the planner, and what does not

| On screen | Source | Honest label |
|---|---|---|
| Rooms, floors, AP positions | The design model | as designed |
| Channel on each AP (5, 6, 2.4 GHz) | `planAllBands` (engine/src/channelplan.mjs) | "planned" |
| Heat map, every layer | `heatmap()` painted by `paintFloor()` (explorer/src/heatmap.js), the same grid and painter as the Plan view | "predicted coverage, uncalibrated" |
| Signal from other floors | 3D paths by default: the straight ray is split where it passes each slab and every floor counts the walls it crosses (`floorSpans` in engine/src/rf.mjs, pinned to the Rust kernel by `fixtures/openplan-reference-3d.json`). The Design workspace uses the same default; `#paths=plan` gives the old midpoint split | caption names the path model |
| Receiver height | 1 m above each floor unless set | caption names it |
| Signal volume | The same `heatmap()` run at 3 to 8 heights per storey (`volume-core.js`), drawn as a field between that storey's slabs (`volume.js`) in the Plan view's own bands. A lighter shell marks the requirement | "predicted coverage, uncalibrated"; the caption says it is blended between predicted heights and that APs without a pattern radiate at peak gain in every direction |
| Measured dots | Readings posted by a survey app | "measured -61 · predicted -58 · -3 dB" per reading; mean and RMS difference in the caption |
| Furniture | `furnitureFor(room)`: archetype, then room name | decorative; corridors, shafts and outdoor areas stay empty |
| Scene figures (crowd load, uplink queue, QoS rates, sticky client, bleed, asset tracking) | Teaching models in `showcase.js` | each scene says illustrative; none feeds the design math |

Channel width in the scenes asks the planner for a 6 GHz plan at that width. Where the planner has no channel table for a width, the
scene falls back to an illustrative plan and says so.

## Build

```
cd explorer
node build-glasses.mjs <design.json> [out.html] [--project <id or name>]
```

`<design.json>` is a model, one project, or the explorer's project store. The explorer writes one from Design → Channels →
"Design file (JSON)". The result is one self-contained HTML file with the design inlined.

## Opening it without a sign-in

The hosted explorer sits behind a sign-in. The glasses view does not go through it. Instead the page is published to a relay that
serves private pages, one key per file:

```
node build-glasses.mjs design.json openplan.html --publish <relay pages dir> --key-file <relay secret file> --origin https://<relay host>
```

- Key = first 24 hex characters of HMAC-SHA256(relay secret, "app:" + file name). The secret is read at publish time and never written into the page.
- The printed link is the read-only view key for that one file. Anyone with the link can see that design and nothing else.
- Revoke by deleting the file from the relay's directory, or by rotating the relay secret (which revokes every link).
- The sign-in middleware is unchanged.

## Control

`window.hudInput({ key })` with `left`, `right`, `up`, `down`, `select` (next heat layer), `start` (spin), and
`window.hudInput({ ctl: {...} })`:

| ctl | Effect |
|---|---|
| `heat: true/false`, `layer: 'primary'/'snr'/'channel'/'cochannel'/'rate'/...`, `band: '2.4'/'5'/'6'` | Predicted heat map |
| `power: ±dB` | Re-run the prediction with all APs up or down |
| `paths: '3d'/'plan'` | Paths between floors: through each slab, or the plan midpoint split |
| `volume: true/false/'toggle'` | Signal volume for the current layer and band. Primary, secondary, SNR, SINR, rate and margin only: channel numbers and counts do not blend between heights |
| `density: 0.2 to 4` | How thick the volume looks. Display only |
| `rxHeight: m` | Receiver height above each floor, 0.3 to 3.5 m |
| `reveal`, `fly`, `spin`, `faster`, `slower` | Camera and shell |
| `width`, `bands`, `uplink`, `demand`, `bt`, `sticky`, `assist`, `replay`, `bleed`, `kill`, `heal`, `revive`, `rtls`, `find`, `qos`, `qosEnforce`, `guestCap`, `crowd` | Scenes (see `showcase.js`) |

URL flags: `#ui` on-screen buttons, `#hm` heat map on at load, `#vol` signal volume on at load, `#solid` keep the shell closed, `#spin=N`, `#rf=<survey>` poll the relay for readings, `#paths=plan` the old midpoint split for paths between floors, `#rx=<m>` receiver height.

Readings are compared again whenever the prediction changes (paths, height, power), so the caption's averages always refer to the prediction on screen.

## Measured readings

A reading is `{ x, y, rssi, band?, floor? }` with `x`, `y` from 0 to 1 across the bounding box of that floor, so the survey app's plan
image must be that floor edge to edge. `window.hudReadings([...])` adds readings directly. Each is compared with the predicted primary
signal in its own grid cell. This is a comparison, not a calibration: fitting the model stays in the Calibrate pane, with its own
point-count floor before the word "calibrated" is allowed.

## Limits

- The signal volume interpolates between heights about a metre apart and 1 m cells; only the slices are predicted. The model has no opening
  heights and no reflections, so the field does not change above a door head. An AP without a pattern is a peak-gain sphere, so the field
  right above and below it reads stronger than a real ceiling AP would give.
- Rooms whose floor is not at their storey's lowest level are left out of the volume (they still have a floor heat map).
- The demo campus (8 floors, 63 APs) took about 7 s to fill in a software-rendered test browser; floors appear as they finish.
- One building bounding box per floor for reading positions; no image registration.
- The full-house scene needs an auditorium; designs without one say so.
- Flights are written for gym, auditorium and classroom; other designs fall back to the first room.
- No vendor names or logos appear in the page.
