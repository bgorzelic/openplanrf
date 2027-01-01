# Knob reference

Every setting that changes the design, the checks or the RF model. Generated from `explorer/src/knobs.js`; a test fails when a default in the code has no entry here, but it does not compare the values. Check those against the code.

`kind` says what a change does: **what-if** changes a prediction for the current view and is not saved; **design** is a saved decision; **model** is a physical-model assumption; **process** is a rollout or calibration rule.

Settings: 52 in 8 groups.

## Contents

- [Coverage requirements](#coverage) — 6 settings
- [Auto-placement](#placement) — 5 settings
- [Channels and power](#channels) — 7 settings
- [Propagation and materials](#propagation) — 10 settings
- [Clients](#client) — 6 settings
- [Interference and noise](#interference) — 4 settings
- [Calibration](#calibration) — 6 settings
- [Rollout capacity](#rollout) — 8 settings
- [Offsets](#offsets) — the things that move a level

## Coverage requirements

What a pass means. These drive the heatmap verdict and the refine step.

### Primary signal requirement `primary`

- **Kind:** design; **affects:** both
- **Where:** Checks · Requirements, Plan view
- **Default:** -67 dBm
- **Range:** dBm threshold
- **Effect:** A cell passes only when the best-server 5 GHz level is at or above this. The Plan view colours by it and the refine step adds APs where it is missed.
- **Watch:** The number is a model prediction. Without calibration it is a target, not a measurement.
- **Source:** Design requirement stated in the Checks step and the report. The Voice handsets target sets -65 dBm, from two makers’ voice guides.

### Receiver height `clientH`

- **Kind:** what-if; **affects:** testing
- **Where:** Plan view (every layer), 3D page
- **Default:** 1 m above the floor
- **Range:** 0.3–3.5 m, step 0.1
- **Effect:** Height of the predicted client above its own floor, for the coverage map, the 3D drape and the report. With 3D paths it also moves where a path from another floor meets the slab.
- **Watch:** The engine’s per-AP client points (capacity and edge checks) stay at 1 m; only the coverage grid moves.
- **Source:** Assumption: a laptop or tablet on a desk. Raise it for ceiling-mounted sensors, a mezzanine.

### Secondary signal requirement `secondary`

- **Kind:** design; **affects:** testing
- **Where:** Checks · Requirements
- **Default:** -70 dBm
- **Range:** dBm threshold
- **Effect:** The second-best server must reach this, so a client has a roaming candidate. It is a coverage floor, not a handover test.
- **Watch:** A second server at -70 dBm does not prove the client will roam; 802.11k/v/r support is reported separately.
- **Source:** Design requirement stated in the Checks step.

### SNR requirement `snr`

- **Kind:** design; **affects:** testing
- **Where:** Checks · Requirements
- **Default:** 25 dB
- **Range:** dB threshold
- **Effect:** Signal minus thermal noise at the channel width. Below it the cell is marked weak even if the signal passes.
- **Watch:** SNR ignores other APs; SINR is the interference-aware figure. A passing SNR with a failing SINR is a capacity problem, not a coverage one.
- **Source:** Assumption for a high-rate indoor cell.

### Co-channel AP limit `maxCochannel`

- **Kind:** design; **affects:** testing
- **Where:** Checks · Requirements
- **Default:** 2
- **Range:** count
- **Effect:** Flags a reuse group with more than this many APs audible above the co-channel threshold.
- **Watch:** It counts modelled audibility, not airtime. Two quiet APs can still be worse than one busy AP.
- **Source:** Assumption for reuse-group sizing.

### Placement edge target `edgeTarget`

- **Kind:** design; **affects:** design
- **Where:** Engine placement
- **Default:** null (not checked)
- **Range:** dBm or null
- **Effect:** When set, the placement engine checks the far-wall signal of every room against this and can add or move an AP.
- **Watch:** Null means the engine clusters by clients and spacing only. Turning it on changes the AP count.
- **Source:** Optional design rule; off unless a project sets it.

## Auto-placement

How the engine decides where an AP goes. A saved design decision.

### Clients per AP `clientsPerAp`

- **Kind:** design; **affects:** design
- **Where:** Design · Auto-place APs
- **Default:** 50
- **Range:** 10–200, step 5
- **Effect:** Divides each room archetype’s client demand into APs. Lower is more conservative and adds APs.
- **Watch:** It is a planning ratio, not a measured association count. Change it and the AP count changes; the checks then re-run against the new design.
- **Source:** A published high-density guide: about 25 clients per radio, 50 per AP (https://documentation.meraki.com/MR/Deployment_Guides/High_Density_Wi-Fi_Deployments, accessed 2026-12-26).

### Corridor AP spacing `corridorSpacingM`

- **Kind:** design; **affects:** design
- **Where:** Design · Auto-place APs
- **Default:** 25 m
- **Range:** 5–60 m, step 1
- **Effect:** Places corridor APs at this interval along the corridor run.
- **Watch:** Shorter spacing adds APs and co-channel pressure. It does not by itself improve room coverage behind walls.
- **Source:** Assumption: typical corridor coverage spacing.

### Stagger APs between floors `stagger`

- **Kind:** design; **affects:** design
- **Where:** Design · Auto-place APs
- **Default:** on
- **Range:** on / off
- **Effect:** Offsets APs on stacked floors instead of aligning them, which reduces the vertical co-channel overlap.
- **Watch:** Staggering changes positions, not the channel plan. Check both after applying.
- **Source:** Assumption: vertical reuse separation.

### Refine with coverage `refine`

- **Kind:** design; **affects:** design
- **Where:** Design · Auto-place APs
- **Default:** off
- **Range:** on / off
- **Effect:** After the first placement, adds an AP at the largest hole below the primary requirement and repeats until the holes are small.
- **Watch:** It is slower and always adds APs. It does not remove them, so run it on a design you are willing to grow.
- **Source:** Assumption: second pass against the coverage grid.

### Refine rounds `rounds`

- **Kind:** design; **affects:** design
- **Where:** Design · Auto-place APs
- **Default:** 6
- **Range:** 1–20
- **Effect:** The maximum number of refine passes when Refine is on.
- **Watch:** Hitting the cap means holes remain; the message says so. Raise it deliberately, not to make a warning disappear.
- **Source:** Assumption: a cap so a hard plan cannot loop.

## Channels and power

Width, reuse and transmit power. Changes capacity and interference.

### 5 GHz channel width (RF what-if) `width`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · AP and design
- **Default:** 20 MHz
- **Range:** 20 / 40 MHz
- **Effect:** Sets the modelled width for the RF what-if and heatmap. Wider channels carry more rate but raise the thermal noise floor and halve the number of clean channels.
- **Watch:** It does not rewrite the saved design’s channels. Use the channel plan in Access points for that.
- **Source:** Assumption; 20 MHz is the conservative reuse choice.

### Planner 5 GHz width `width5`

- **Kind:** design; **affects:** design
- **Where:** Design · Channel plan
- **Default:** 20 MHz
- **Range:** 20 / 40 MHz
- **Effect:** The width the per-AP channel planner assigns. Applying the plan changes each AP’s channel and reuse group.
- **Watch:** The plan is per AP, while the design’s reuse groups are per group. The Access points step reports where the two disagree.
- **Source:** Design choice.

### Planner 6 GHz width `width6`

- **Kind:** design; **affects:** design
- **Where:** Design · Channel plan
- **Default:** 40 MHz
- **Range:** 20 / 40 / 80 MHz
- **Effect:** The width used for 6 GHz assignments where the model has 6 GHz radios.
- **Watch:** 6 GHz client eligibility depends on the fleet class; a 6 GHz plan does not make a 5 GHz-only client use it.
- **Source:** Design choice.

### APs with 2.4 GHz on `share24`

- **Kind:** design; **affects:** design
- **Where:** Design · Channel plan
- **Default:** one in three
- **Range:** 1/4, 1/3, 1/2, all
- **Effect:** Chooses how many APs get a 2.4 GHz assignment in the planner.
- **Watch:** Turning 2.4 GHz off everywhere breaks legacy IoT; turning it on everywhere adds co-channel congestion. The ratio is a compromise, not a rule.
- **Source:** Assumption: keep 2.4 GHz for IoT and legacy, not every AP.

### Power change, all APs `power`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · AP and design
- **Default:** 0 dB
- **Range:** -9…+9 dB
- **Effect:** Adds the same dB to every AP’s EIRP. Signal and interference move together, so SINR changes much less than the raw level.
- **Watch:** Do not use it to “fix” a coverage failure without re-checking the co-channel count; every AP moved, not just the weak one.
- **Source:** What-if knob.

### Allow DFS channels `dfs`

- **Kind:** design; **affects:** both
- **Where:** RF · Environment / Design · Channel plan
- **Default:** off
- **Range:** on / off
- **Effect:** Lets the channel engine use DFS channels where the others would carry clearly more interference (3 dB, more outdoors and near weather radar), and gives each such AP a safe channel to move to.
- **Watch:** The radar knob models what happens when radar is heard. US rules are assumed unless the site has a region.
- **Source:** Rules per region in engine/src/dfs.mjs, each with its source; the dB margins are assumptions. DFS availability differs by country and firmware.

### Radar event on DFS channels `radar`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Environment
- **Default:** off
- **Range:** on / off
- **Effect:** Models APs on DFS channels leaving the air, so neighbouring channels carry the load.
- **Watch:** It is a scenario. A green result with radar on means the plan survives the event; it does not mean radar is likely.
- **Source:** Stress case, not a measured event.

## Propagation and materials

The physical model: path loss, walls, floors, antennas. Assumptions until calibrated.

### Loss per wall `wallDb`

- **Kind:** model; **affects:** both
- **Where:** RF · Environment
- **Default:** 3.5 dB
- **Range:** 2–12 dB, step 0.5
- **Effect:** Loss applied for each room-box wall crossed when the plan has no drawn wall segments. With drawn walls, the per-material loss from P.2040 scaling is used instead.
- **Watch:** Calibration’s wall scale multiplies this. If both are non-default, the effective loss is the product, not the sum.
- **Source:** Assumption: plasterboard at 5 GHz. iBwave 2018 drywall/brick figures and ITU-R P.2040 are the references in the report.

### Loss per floor `floorDb`

- **Kind:** model; **affects:** both
- **Where:** RF · Environment
- **Default:** 13 dB
- **Range:** 8–24 dB
- **Effect:** Loss added for each floor between the AP and the client.
- **Watch:** A single figure for a slab with services penetrations is optimistic. Treat a vertical coverage claim as the weakest assumption in the model.
- **Source:** Assumption in the ITU-R P.1238 office range.

### Paths between floors `paths`

- **Kind:** model; **affects:** both
- **Where:** RF · Environment
- **Default:** 3d
- **Range:** plan / 3d
- **Effect:** plan: a path between floors is split at its plan midpoint and each half counts its own end floor’s walls. 3d: the straight 3D path is split where it passes each slab, so a floor in between and the share of the path on each floor count the walls actually crossed. The loss per floor is the same in both.
- **Watch:** Openings still span the full floor height and reflections are not modelled. Floor elevations come from the room boxes, or the model’s levels for imported wall plans; with neither the split is even.
- **Source:** OpenplanRF 3D. The 3d rule is the Rust RF kernel’s direct-path crossing rule (engine/rf-kernel, mw-direct/1) with plan-view openings; a committed parity fixture pins the two to 0.0001 dB.

### Wall material `wallMaterial`

- **Kind:** model; **affects:** both
- **Where:** Plan model / importer
- **Default:** plasterboard
- **Range:** material name
- **Effect:** Selects the per-material, per-band loss for drawn wall segments.
- **Watch:** Imported plans get a reported drywall assumption. A material label is not a measurement of the actual wall.
- **Source:** ITU-R P.2040 material coefficients, applied per band.

### Outdoor environment `outdoorEnv`

- **Kind:** model; **affects:** both
- **Where:** RF · Environment (outdoor areas)
- **Default:** suburban
- **Range:** suburban / urban / rural
- **Effect:** Selects the outdoor path-loss curve for outdoor areas and campus links.
- **Watch:** It applies only where the plan has outdoor areas; it does not change indoor rooms.
- **Source:** ITU-R P.1411 site-general parameters.

### Building entry type `buildingType`

- **Kind:** model; **affects:** both
- **Where:** RF · Environment (outdoor to indoor)
- **Default:** traditional
- **Range:** traditional / thermally efficient
- **Effect:** Adds entry loss when an outdoor AP serves an indoor client.
- **Watch:** A thermally efficient envelope is several dB worse; the default is the kinder case.
- **Source:** ITU-R P.2109 building entry loss, median.

### Building entry probability `belP`

- **Kind:** model; **affects:** both
- **Where:** RF · Model internals
- **Default:** 0.5
- **Range:** 0–1
- **Effect:** Selects the entry-loss quantile. Higher p is a more pessimistic building.
- **Watch:** It is a statistical quantile, not a per-building measurement.
- **Source:** ITU-R P.2109 median (p = 0.5).

### Carrier-sense shadow spread `shadowDb`

- **Kind:** model; **affects:** testing
- **Where:** RF · Model internals
- **Default:** 4 dB
- **Range:** 3–6 dB
- **Effect:** Widens the distribution used when deciding whether a device defers to another transmitter.
- **Watch:** It changes the probability of deferral, not the median signal. Two runs can differ around the threshold.
- **Source:** Assumption: spread of the carrier-sense decision.

### MCS link margin `linkMargin`

- **Kind:** model; **affects:** testing
- **Where:** Engine model
- **Default:** 6 dB
- **Range:** fixed
- **Effect:** Subtracted from SINR before choosing an MCS, so reported rates are conservative.
- **Watch:** It is deliberately pessimistic. Removing it would make the rate table look better than a real client.
- **Source:** Assumption: a real client beats spec sensitivity by about 6 dB.

### Carrier-sense threshold `cca`

- **Kind:** model; **affects:** testing
- **Where:** Engine model
- **Default:** -82 dBm
- **Range:** fixed
- **Effect:** A transmitter at or above this is treated as occupying the channel for deferral and co-channel counting.
- **Watch:** It is a protocol constant, not a tunable. Change other knobs instead.
- **Source:** 802.11 CCA-ED / energy-detect convention.

## Clients

What is holding the radio. The reference client is not the fastest one in the fleet.

### Client signal vs model (offset) `rssi`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Clients
- **Default:** -62 dBm (0 dB offset)
- **Range:** -75…-50 dBm (about -13…+12 dB)
- **Effect:** Shifts the signal the client hears for SNR, rate and verdict. In the heatmap, interferers and carrier sense keep the raw model.
- **Watch:** It is not an adapter calibration. A fitted per-band offset already absorbs the instrument’s bias; stacking this on top double-counts if you treat it as measurement.
- **Source:** What-if: a typical-client offset, not an absolute level.

### Client transmit power `clientTx`

- **Kind:** model; **affects:** testing
- **Where:** RF · Clients
- **Default:** 14 dBm
- **Range:** 8–20 dBm
- **Effect:** Sets the uplink budget. A low-power client can fail uplink while the downlink heatmap looks fine.
- **Watch:** The heatmap is downlink. Read the uplink result in RF what-if, not from the plan colours.
- **Source:** Assumption for a typical client radio.

### People in the stands `crowd`

- **Kind:** model; **affects:** testing
- **Where:** RF · Crowd (sites with stands)
- **Default:** full
- **Range:** full, half full, empty
- **Effect:** Lowers the signal of every phone in a stand. It is saved with the design.
- **Watch:** The spread between places was wide (5.5 dB standard deviation) and is not modelled, so expect weaker seats than the map shows. Survey an empty stadium against Empty, not Full.
- **Source:** 7.2 dB for a full stand: median measured at 5 GHz in the Japan National Stadium, December 2019 (Sasaki et al., NTT, IEICE 2020). Assumption: the same figure on 2.4 and 6 GHz, and half of it for half a crowd.

### Client streams `nss`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Clients
- **Default:** 2
- **Range:** 1 / 2
- **Effect:** Selects the rate table. One stream halves the peak PHY rate and is the honest test-morning case.
- **Watch:** A 2×2 AP can serve a 1×1 client; the client’s streams cap the rate regardless of AP capability.
- **Source:** What-if: the reference client is 2×2.

### Client fleet `fleet`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Clients
- **Default:** off
- **Range:** off / class list
- **Effect:** Runs the capacity model per radio class: streams, width, 6 GHz eligibility, 802.11k/v/r support.
- **Watch:** Class membership is a planning assumption. A Chromebook model-to-chipset mapping is retailer-level at best; confirm the real inventory.
- **Source:** CLIENT_RADIOS: ten sourced client classes (Intel, MediaTek, Qualcomm, Apple, Google).

### Client demand per room type `demand`

- **Kind:** model; **affects:** design
- **Where:** Engine model
- **Default:** per archetype
- **Range:** [clients, Mbps each]
- **Effect:** Feeds the clients-per-AP ratio and the capacity verdict.
- **Watch:** A demand figure is not a measured association count. A room with 0 demand still needs coverage for staff devices.
- **Source:** Planning assumptions per room archetype.

## Interference and noise

What sits underneath the design: noise floor, outside Wi-Fi, radar, carrier sense.

### Noise floor rise `noiseRise`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Environment
- **Default:** 0 dB
- **Range:** 0–20 dB, step 1
- **Effect:** Adds to NF 7 dB before SNR and SINR, so rates fall and weak cells fail sooner.
- **Watch:** It does not move the drawn signal. A green coverage map with a high noise rise can still be a failing client experience.
- **Source:** What-if above thermal noise; replace it with a spectrum capture when you have one.

### Outside Wi-Fi activity `duty`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Model internals
- **Default:** 35%
- **Range:** 5–100%, step 5
- **Effect:** Weights external interference by how often it is active. Higher duty raises I and lowers SINR.
- **Watch:** It is a duty cycle, not a power. A strong interferer at 5% duty can matter less than a weak one at 90%.
- **Source:** Assumption. `iw survey dump` on a privileged radio reports channel busy time, which is the real input.

### Outside Wi-Fi power `ext`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Environment
- **Default:** -95 dBm (off)
- **Range:** -95…-60 dBm
- **Effect:** Adds external APs on the chosen channels at this power. -95 dBm is off.
- **Watch:** A single level for all outside APs is a coarse model. Use a spectrum capture to set it honestly.
- **Source:** What-if: neighbouring buildings at a stated level.

### Outside channels in use `extSet`

- **Kind:** what-if; **affects:** testing
- **Where:** RF · Environment
- **Default:** few
- **Range:** few / most
- **Effect:** Chooses how many 5 GHz channels the outside APs occupy.
- **Watch:** Few is the optimistic case. If the site is dense, test with most before claiming headroom.
- **Source:** What-if: two neighbourhood shapes.

## Calibration

Fitting the model to survey readings, and the limits on the word “calibrated”.

### Readings before “calibrated” `POINT_FLOOR`

- **Kind:** process; **affects:** testing
- **Where:** Calibrate
- **Default:** 150
- **Range:** count
- **Effect:** Below this many usable readings the fit is reported but the word “calibrated” is withheld.
- **Watch:** A high count of readings in one corridor still does not calibrate another floor.
- **Source:** Assumption, starting at the report’s own figure.

### Readings before a band is fitted `MIN_BAND`

- **Kind:** process; **affects:** testing
- **Where:** Calibrate
- **Default:** 20
- **Range:** count
- **Effect:** Bands below it keep their previous coefficients and are named in the result.
- **Watch:** A band that was not fitted is not calibrated, even if another band was.
- **Source:** Assumption: a band needs enough points for a stable fit.

### Path-loss exponent `pathN`

- **Kind:** model; **affects:** both
- **Where:** Calibrate · fit result
- **Default:** 3.0
- **Range:** 1.8–5.0
- **Effect:** Changes how fast the signal falls with distance. Higher n is a more lossy environment.
- **Watch:** n and the per-band offset trade against each other. A fit can match the readings with different pairs; the held-out error is the check that matters.
- **Source:** Fitted from the survey, bounded to a physically plausible range.

### Per-band level offset `levelOff`

- **Kind:** model; **affects:** both
- **Where:** Calibrate · fit result
- **Default:** 0 dB
- **Range:** -12…+12 dB
- **Effect:** Adds a constant per band to the predicted level. It absorbs the measuring instrument’s RSSI mapping bias.
- **Watch:** This is why an adapter offset must not be stacked on top. One offset per comparison, each with provenance.
- **Source:** Fitted from the survey.

### Wall-loss scale `wallScale`

- **Kind:** model; **affects:** both
- **Where:** Calibrate · fit result
- **Default:** 1.0
- **Range:** 0.2–3.0
- **Effect:** Scales every wall loss without changing the material table.
- **Watch:** It is a multiplier on wallDb, not a replacement. A large scale plus a high wallDb can hide a geometry error in the plan.
- **Source:** Fitted from the survey; multiplies the wall loss the model already uses.

### Measuring instrument `instrument`

- **Kind:** process; **affects:** testing
- **Where:** Calibrate · provenance
- **Default:** unknown
- **Range:** name
- **Effect:** Scopes the calibration claim. A fit is only valid for the device that produced the readings.
- **Watch:** When it is unknown, the honest wording is uncalibrated. The self-heal check offers to withdraw the claim rather than invent an instrument.
- **Source:** Recorded by the person who took the readings.

## Rollout capacity

Waves and transfer budgets. Process assumptions, not radio settings.

### Firmware image size `imageMB`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 400 MB
- **Range:** MB
- **Effect:** Sizes the download budget per device when planning waves.
- **Watch:** A real image can be larger. The wave plan is about link capacity, not the vendor’s release notes.
- **Source:** Assumption: the image each device pulls.

### Config size `configKB`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 200 KB
- **Range:** KB
- **Effect:** Small next to the image, but included in the per-device transfer.
- **Watch:** Config size rarely changes the wave plan. Image size and link headroom do.
- **Source:** Assumption.

### WAN circuit `wanMbps`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 1000 Mbps
- **Range:** Mbps
- **Effect:** Caps concurrent downloads from the cloud.
- **Watch:** A 1 Gbps circuit is not 1 Gbps of image traffic; headroom is applied first.
- **Source:** Assumption: school internet circuit.

### Access-switch uplink `uplinkMbps`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 10000 Mbps
- **Range:** Mbps
- **Effect:** Caps per-closet downloads and therefore how many devices can adopt at once.
- **Watch:** The model assumes a non-blocking core. A real uplink shared with user traffic will be slower.
- **Source:** Assumption: 10G uplink.

### Link headroom `headroom`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 40%
- **Range:** share of link
- **Effect:** Reduces every link budget before waves are sized.
- **Watch:** Lower headroom means more concurrent downloads and a shorter plan that is less safe in production.
- **Source:** Assumption: never plan above this share, so classes and first-boot DHCP/DNS still work.

### Closets at once `closetsAtOnce`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 0 (derive)
- **Range:** 0 or a count
- **Effect:** Overrides how many closets may run in the same wave.
- **Watch:** A manual override can look faster and still saturate the WAN. The plan reports the saturated link.
- **Source:** Assumption; 0 derives from the WAN budget.

### Comparison target `comparisonSeconds`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 60 s
- **Range:** seconds
- **Effect:** The bandwidth that would finish every download inside this time. It is a comparison, not the plan.
- **Watch:** Quoting the target as the plan overstates the circuit. The plan is the headroom-limited wave, not the target.
- **Source:** Target only, not a guarantee.

### Config changes per minute `mutationsPerMin`

- **Kind:** process; **affects:** design
- **Where:** Deliver · Zero-touch rollout
- **Default:** 60
- **Range:** count/min
- **Effect:** Paces how fast devices can be configured after adoption.
- **Watch:** It is a management-plane assumption, not a radio limit. A slow controller changes the wave duration, not the RF result.
- **Source:** Assumption about the management plane.

## Offsets

Two of these can double-count if they are stacked. The rule is one offset per comparison, each with provenance: raw reading → instrument offset → reference domain → compare with the model.

| Offset | Where | Range | Kind | Applies to | Why it matters |
|---|---|---|---|---|---|
| Per-band model offset (`levelOff`) | Calibrate · fit | ±12 dB | fitted | Predicted level, per band | Absorbs the measuring instrument’s RSSI mapping. Do not stack an adapter offset on top. |
| Path-loss exponent (`pathN`) | Calibrate · fit | 1.8–5.0 | fitted | Distance slope | Trades against levelOff. Judge the pair by held-out error, not by fit alone. |
| Wall-loss scale (`wallScale`) | Calibrate · fit | 0.2–3.0 | fitted | Every wall loss | A multiplier, not a replacement for wallDb. A large value can hide a wrong plan. |
| Client signal offset (`rssi`) | RF · Clients | −13…+12 dB | what-if | Signal the client hears | Not a calibration. It shifts predictions for a scenario; it does not retrain the model. |
| Client transmit power (`clientTx`) | RF · Clients | 8–20 dBm | assumption | Uplink only | Downlink heatmaps do not show it. An uplink failure can coexist with a green map. |
| MCS link margin (`linkMargin`) | Engine model | 6 dB | assumption | Rate selection | Deliberately pessimistic. Removing it would flatter the rate table. |
| Carrier-sense spread (`shadowDb`) | RF · Model internals | 3–6 dB | assumption | Deferral decision | Moves the probability around the threshold, not the median signal. |
| Adapter/device offset (`adapter`) | Not implemented | planned | measured | Raw reading → reference domain | One offset per comparison, with provenance. Never chain it silently with levelOff. |

## How to read a predicted number

A dBm value in this app is a model output, not a measurement. It is either uncalibrated (a design estimate) or calibrated to a named instrument and a bounded survey area. The interface says which one, everywhere a level is shown.

- Direction and ranking are more trustworthy than the absolute dBm.
- A green map with a high noise rise can still be a failing client experience: the map is downlink, noise is not drawn.
- A calibration is scoped to the instrument that took the readings. Without an instrument, “calibrated” is withdrawn.
- Every assumption names itself. A reference profile is typical values, never a product claim.
