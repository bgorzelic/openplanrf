// The knob catalogue: one documented entry for every setting that changes the design, the checks
// or the RF model. This file is the single source of truth for the in-app Reference pane, the
// agent's answers, and docs/KNOBS.md. A test fails when a default in the engine or the app has no
// entry here, so the documentation cannot drift away from the code.
//
// kind:   what-if  a view-time setting; it changes a prediction, never the saved design
//         design   a saved design decision (placement, channel plan, requirement)
//         model    a physical-model assumption (loss, gain, margin)
//         process  a rollout or calibration rule
// affects: design | testing | both
// Every figure carries either a source or the word assumption. That is the repo's rule, not a style.

export const KNOB_GROUPS = [
  { id: 'coverage', label: 'Coverage requirements', blurb: 'What a pass means. These drive the heatmap verdict and the refine step.' },
  { id: 'placement', label: 'Auto-placement', blurb: 'How the engine decides where an AP goes. A saved design decision.' },
  { id: 'channels', label: 'Channels and power', blurb: 'Width, reuse and transmit power. Changes capacity and interference.' },
  { id: 'propagation', label: 'Propagation and materials', blurb: 'The physical model: path loss, walls, floors, antennas. Assumptions until calibrated.' },
  { id: 'client', label: 'Clients', blurb: 'What is holding the radio. The reference client is not the fastest one in the fleet.' },
  { id: 'interference', label: 'Interference and noise', blurb: 'What sits underneath the design: noise floor, outside Wi-Fi, radar, carrier sense.' },
  { id: 'calibration', label: 'Calibration', blurb: 'Fitting the model to survey readings, and the limits on the word “calibrated”.' },
  { id: 'rollout', label: 'Rollout capacity', blurb: 'Waves and transfer budgets. Process assumptions, not radio settings.' },
];

const K = (o) => ({ aliases: [], watch: '', source: 'Assumption', tab: 'rf', ...o });

export const KNOBS = [
  // ---------- coverage requirements ----------
  K({
    id: 'primary', group: 'coverage', label: 'Primary signal requirement', control: 'Checks · Requirements, Plan view',
    default: '-67 dBm', range: 'dBm threshold', kind: 'design', affects: 'both', tab: 'chk',
    source: 'Design requirement stated in the Checks step and the report. The Voice handsets target sets -65 dBm, from two makers\u2019 voice guides.',
    effect: 'A cell passes only when the best-server 5 GHz level is at or above this. The Plan view colours by it and the refine step adds APs where it is missed.',
    watch: 'The number is a model prediction. Without calibration it is a target, not a measurement.',
  }),
  K({
    id: 'clientH', group: 'coverage', label: 'Receiver height', control: 'Plan view (every layer), 3D page', default: '1 m above the floor', range: '0.3–3.5 m, step 0.1', kind: 'what-if', affects: 'testing', tab: 'chk',
    source: 'Assumption: a laptop or tablet on a desk. Raise it for ceiling-mounted sensors, a mezzanine.',
    effect: 'Height of the predicted client above its own floor, for the coverage map, the 3D drape and the report. With 3D paths it also moves where a path from another floor meets the slab.',
    watch: 'The engine\u2019s per-AP client points (capacity and edge checks) stay at 1 m; only the coverage grid moves.',
  }),
  K({
    id: 'secondary', group: 'coverage', label: 'Secondary signal requirement', control: 'Checks · Requirements',
    default: '-70 dBm', range: 'dBm threshold', kind: 'design', affects: 'testing', tab: 'chk',
    source: 'Design requirement stated in the Checks step.',
    effect: 'The second-best server must reach this, so a client has a roaming candidate. It is a coverage floor, not a handover test.',
    watch: 'A second server at -70 dBm does not prove the client will roam; 802.11k/v/r support is reported separately.',
  }),
  K({
    id: 'snr', group: 'coverage', label: 'SNR requirement', control: 'Checks · Requirements',
    default: '25 dB', range: 'dB threshold', kind: 'design', affects: 'testing', tab: 'chk',
    source: 'Assumption for a high-rate indoor cell.',
    effect: 'Signal minus thermal noise at the channel width. Below it the cell is marked weak even if the signal passes.',
    watch: 'SNR ignores other APs; SINR is the interference-aware figure. A passing SNR with a failing SINR is a capacity problem, not a coverage one.',
  }),
  K({
    id: 'maxCochannel', group: 'coverage', label: 'Co-channel AP limit', control: 'Checks · Requirements',
    default: '2', range: 'count', kind: 'design', affects: 'testing', tab: 'chk',
    source: 'Assumption for reuse-group sizing.',
    effect: 'Flags a reuse group with more than this many APs audible above the co-channel threshold.',
    watch: 'It counts modelled audibility, not airtime. Two quiet APs can still be worse than one busy AP.',
  }),
  K({
    id: 'edgeTarget', group: 'coverage', label: 'Placement edge target', control: 'Engine placement',
    default: 'null (not checked)', range: 'dBm or null', kind: 'design', affects: 'design', tab: 'des',
    source: 'Optional design rule; off unless a project sets it.',
    effect: 'When set, the placement engine checks the far-wall signal of every room against this and can add or move an AP.',
    watch: 'Null means the engine clusters by clients and spacing only. Turning it on changes the AP count.',
  }),

  // ---------- auto-placement ----------
  K({
    id: 'clientsPerAp', group: 'placement', label: 'Clients per AP', control: 'Design · Auto-place APs', default: '50', range: '10–200, step 5', kind: 'design', affects: 'design', tab: 'des',
    source: 'A published high-density guide: about 25 clients per radio, 50 per AP (https://documentation.meraki.com/MR/Deployment_Guides/High_Density_Wi-Fi_Deployments, accessed 2026-12-26).',
    effect: 'Divides each room archetype’s client demand into APs. Lower is more conservative and adds APs.',
    watch: 'It is a planning ratio, not a measured association count. Change it and the AP count changes; the checks then re-run against the new design.',
  }),
  K({
    id: 'corridorSpacingM', group: 'placement', label: 'Corridor AP spacing', control: 'Design · Auto-place APs', default: '25 m', range: '5–60 m, step 1', kind: 'design', affects: 'design', tab: 'des',
    source: 'Assumption: typical corridor coverage spacing.',
    effect: 'Places corridor APs at this interval along the corridor run.',
    watch: 'Shorter spacing adds APs and co-channel pressure. It does not by itself improve room coverage behind walls.',
  }),
  K({
    id: 'stagger', group: 'placement', label: 'Stagger APs between floors', control: 'Design · Auto-place APs', default: 'on', range: 'on / off', kind: 'design', affects: 'design', tab: 'des',
    source: 'Assumption: vertical reuse separation.',
    effect: 'Offsets APs on stacked floors instead of aligning them, which reduces the vertical co-channel overlap.',
    watch: 'Staggering changes positions, not the channel plan. Check both after applying.',
  }),
  K({
    id: 'refine', group: 'placement', label: 'Refine with coverage', control: 'Design · Auto-place APs', default: 'off', range: 'on / off', kind: 'design', affects: 'design', tab: 'des',
    source: 'Assumption: second pass against the coverage grid.',
    effect: 'After the first placement, adds an AP at the largest hole below the primary requirement and repeats until the holes are small.',
    watch: 'It is slower and always adds APs. It does not remove them, so run it on a design you are willing to grow.',
  }),
  K({
    id: 'rounds', group: 'placement', label: 'Refine rounds', control: 'Design · Auto-place APs', default: '6', range: '1–20', kind: 'design', affects: 'design', tab: 'des',
    source: 'Assumption: a cap so a hard plan cannot loop.',
    effect: 'The maximum number of refine passes when Refine is on.',
    watch: 'Hitting the cap means holes remain; the message says so. Raise it deliberately, not to make a warning disappear.',
  }),

  // ---------- channels and power ----------
  K({
    id: 'width', group: 'channels', label: '5 GHz channel width (RF what-if)', control: 'RF · AP and design', default: '20 MHz', range: '20 / 40 MHz', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'Assumption; 20 MHz is the conservative reuse choice.',
    effect: 'Sets the modelled width for the RF what-if and heatmap. Wider channels carry more rate but raise the thermal noise floor and halve the number of clean channels.',
    watch: 'It does not rewrite the saved design’s channels. Use the channel plan in Access points for that.',
  }),
  K({
    id: 'width5', group: 'channels', label: 'Planner 5 GHz width', control: 'Design · Channel plan', default: '20 MHz', range: '20 / 40 MHz', kind: 'design', affects: 'design', tab: 'des',
    source: 'Design choice.',
    effect: 'The width the per-AP channel planner assigns. Applying the plan changes each AP’s channel and reuse group.',
    watch: 'The plan is per AP, while the design’s reuse groups are per group. The Access points step reports where the two disagree.',
  }),
  K({
    id: 'width6', group: 'channels', label: 'Planner 6 GHz width', control: 'Design · Channel plan', default: '40 MHz', range: '20 / 40 / 80 MHz', kind: 'design', affects: 'design', tab: 'des',
    source: 'Design choice.',
    effect: 'The width used for 6 GHz assignments where the model has 6 GHz radios.',
    watch: '6 GHz client eligibility depends on the fleet class; a 6 GHz plan does not make a 5 GHz-only client use it.',
  }),
  K({
    id: 'share24', group: 'channels', label: 'APs with 2.4 GHz on', control: 'Design · Channel plan', default: 'one in three', range: '1/4, 1/3, 1/2, all', kind: 'design', affects: 'design', tab: 'des',
    source: 'Assumption: keep 2.4 GHz for IoT and legacy, not every AP.',
    effect: 'Chooses how many APs get a 2.4 GHz assignment in the planner.',
    watch: 'Turning 2.4 GHz off everywhere breaks legacy IoT; turning it on everywhere adds co-channel congestion. The ratio is a compromise, not a rule.',
  }),
  K({
    id: 'power', group: 'channels', label: 'Power change, all APs', control: 'RF · AP and design', default: '0 dB', range: '-9…+9 dB', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'What-if knob.',
    effect: 'Adds the same dB to every AP’s EIRP. Signal and interference move together, so SINR changes much less than the raw level.',
    watch: 'Do not use it to “fix” a coverage failure without re-checking the co-channel count; every AP moved, not just the weak one.',
  }),
  K({
    id: 'dfs', group: 'channels', label: 'Allow DFS channels', control: 'RF · Environment / Design · Channel plan', default: 'off', range: 'on / off', kind: 'design', affects: 'both', tab: 'rf',
    source: 'Rules per region in engine/src/dfs.mjs, each with its source; the dB margins are assumptions. DFS availability differs by country and firmware.',
    effect: 'Lets the channel engine use DFS channels where the others would carry clearly more interference (3 dB, more outdoors and near weather radar), and gives each such AP a safe channel to move to.',
    watch: 'The radar knob models what happens when radar is heard. US rules are assumed unless the site has a region.',
  }),
  K({
    id: 'radar', group: 'channels', label: 'Radar event on DFS channels', control: 'RF · Environment', default: 'off', range: 'on / off', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'Stress case, not a measured event.',
    effect: 'Models APs on DFS channels leaving the air, so neighbouring channels carry the load.',
    watch: 'It is a scenario. A green result with radar on means the plan survives the event; it does not mean radar is likely.',
  }),

  // ---------- propagation and materials ----------
  K({
    id: 'wallDb', group: 'propagation', label: 'Loss per wall', control: 'RF · Environment', default: '3.5 dB', range: '2–12 dB, step 0.5', kind: 'model', affects: 'both', tab: 'rf',
    source: 'Assumption: plasterboard at 5 GHz. iBwave 2018 drywall/brick figures and ITU-R P.2040 are the references in the report.',
    effect: 'Loss applied for each room-box wall crossed when the plan has no drawn wall segments. With drawn walls, the per-material loss from P.2040 scaling is used instead.',
    watch: 'Calibration’s wall scale multiplies this. If both are non-default, the effective loss is the product, not the sum.',
  }),
  K({
    id: 'floorDb', group: 'propagation', label: 'Loss per floor', control: 'RF · Environment', default: '13 dB', range: '8–24 dB', kind: 'model', affects: 'both', tab: 'rf',
    source: 'Assumption in the ITU-R P.1238 office range.',
    effect: 'Loss added for each floor between the AP and the client.',
    watch: 'A single figure for a slab with services penetrations is optimistic. Treat a vertical coverage claim as the weakest assumption in the model.',
  }),
  K({
    id: 'paths', group: 'propagation', label: 'Paths between floors', control: 'RF · Environment', default: '3d', range: 'plan / 3d', kind: 'model', affects: 'both', tab: 'rf',
    source: 'OpenplanRF 3D. The 3d rule is the Rust RF kernel\u2019s direct-path crossing rule (engine/rf-kernel, mw-direct/1) with plan-view openings; a committed parity fixture pins the two to 0.0001 dB.',
    effect: 'plan: a path between floors is split at its plan midpoint and each half counts its own end floor\u2019s walls. 3d: the straight 3D path is split where it passes each slab, so a floor in between and the share of the path on each floor count the walls actually crossed. The loss per floor is the same in both.',
    watch: 'Openings still span the full floor height and reflections are not modelled. Floor elevations come from the room boxes, or the model\u2019s levels for imported wall plans; with neither the split is even.',
  }),
  K({
    id: 'wallMaterial', group: 'propagation', label: 'Wall material', control: 'Plan model / importer', default: 'plasterboard', range: 'material name', kind: 'model', affects: 'both', tab: 'rf',
    source: 'ITU-R P.2040 material coefficients, applied per band.',
    effect: 'Selects the per-material, per-band loss for drawn wall segments.',
    watch: 'Imported plans get a reported drywall assumption. A material label is not a measurement of the actual wall.',
  }),
  K({
    id: 'outdoorEnv', group: 'propagation', label: 'Outdoor environment', control: 'RF · Environment (outdoor areas)', default: 'suburban', range: 'suburban / urban / rural', kind: 'model', affects: 'both', tab: 'rf',
    source: 'ITU-R P.1411 site-general parameters.',
    effect: 'Selects the outdoor path-loss curve for outdoor areas and campus links.',
    watch: 'It applies only where the plan has outdoor areas; it does not change indoor rooms.',
  }),
  K({
    id: 'buildingType', group: 'propagation', label: 'Building entry type', control: 'RF · Environment (outdoor to indoor)', default: 'traditional', range: 'traditional / thermally efficient', kind: 'model', affects: 'both', tab: 'rf',
    source: 'ITU-R P.2109 building entry loss, median.',
    effect: 'Adds entry loss when an outdoor AP serves an indoor client.',
    watch: 'A thermally efficient envelope is several dB worse; the default is the kinder case.',
  }),
  K({
    id: 'belP', group: 'propagation', label: 'Building entry probability', control: 'RF · Model internals', default: '0.5', range: '0–1', kind: 'model', affects: 'both', tab: 'rf',
    source: 'ITU-R P.2109 median (p = 0.5).',
    effect: 'Selects the entry-loss quantile. Higher p is a more pessimistic building.',
    watch: 'It is a statistical quantile, not a per-building measurement.',
  }),
  K({
    id: 'shadowDb', group: 'propagation', label: 'Carrier-sense shadow spread', control: 'RF · Model internals', default: '4 dB', range: '3–6 dB', kind: 'model', affects: 'testing', tab: 'rf',
    source: 'Assumption: spread of the carrier-sense decision.',
    effect: 'Widens the distribution used when deciding whether a device defers to another transmitter.',
    watch: 'It changes the probability of deferral, not the median signal. Two runs can differ around the threshold.',
  }),
  K({
    id: 'linkMargin', group: 'propagation', label: 'MCS link margin', control: 'Engine model', default: '6 dB', range: 'fixed', kind: 'model', affects: 'testing', tab: 'rf',
    source: 'Assumption: a real client beats spec sensitivity by about 6 dB.',
    effect: 'Subtracted from SINR before choosing an MCS, so reported rates are conservative.',
    watch: 'It is deliberately pessimistic. Removing it would make the rate table look better than a real client.',
  }),
  K({
    id: 'cca', group: 'propagation', label: 'Carrier-sense threshold', control: 'Engine model', default: '-82 dBm', range: 'fixed', kind: 'model', affects: 'testing', tab: 'rf',
    source: '802.11 CCA-ED / energy-detect convention.',
    effect: 'A transmitter at or above this is treated as occupying the channel for deferral and co-channel counting.',
    watch: 'It is a protocol constant, not a tunable. Change other knobs instead.',
  }),

  // ---------- clients ----------
  K({
    id: 'rssi', group: 'client', label: 'Client signal vs model (offset)', control: 'RF · Clients', default: '-62 dBm (0 dB offset)', range: '-75…-50 dBm (about -13…+12 dB)', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'What-if: a typical-client offset, not an absolute level.',
    effect: 'Shifts the signal the client hears for SNR, rate and verdict. In the heatmap, interferers and carrier sense keep the raw model.',
    watch: 'It is not an adapter calibration. A fitted per-band offset already absorbs the instrument’s bias; stacking this on top double-counts if you treat it as measurement.',
  }),
  K({
    id: 'clientTx', group: 'client', label: 'Client transmit power', control: 'RF · Clients', default: '14 dBm', range: '8–20 dBm', kind: 'model', affects: 'testing', tab: 'rf',
    source: 'Assumption for a typical client radio.',
    effect: 'Sets the uplink budget. A low-power client can fail uplink while the downlink heatmap looks fine.',
    watch: 'The heatmap is downlink. Read the uplink result in RF what-if, not from the plan colours.',
  }),
  K({
    id: 'crowd', group: 'client', label: 'People in the stands', control: 'RF · Crowd (sites with stands)', default: 'full', range: 'full, half full, empty', kind: 'model', affects: 'testing', tab: 'rf',
    source: '7.2 dB for a full stand: median measured at 5 GHz in the Japan National Stadium, December 2019 (Sasaki et al., NTT, IEICE 2020). Assumption: the same figure on 2.4 and 6 GHz, and half of it for half a crowd.',
    effect: 'Lowers the signal of every phone in a stand. It is saved with the design.',
    watch: 'The spread between places was wide (5.5 dB standard deviation) and is not modelled, so expect weaker seats than the map shows. Survey an empty stadium against Empty, not Full.',
  }),
  K({
    id: 'nss', group: 'client', label: 'Client streams', control: 'RF · Clients', default: '2', range: '1 / 2', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'What-if: the reference client is 2×2.',
    effect: 'Selects the rate table. One stream halves the peak PHY rate and is the honest test-morning case.',
    watch: 'A 2×2 AP can serve a 1×1 client; the client’s streams cap the rate regardless of AP capability.',
  }),
  K({
    id: 'fleet', group: 'client', label: 'Client fleet', control: 'RF · Clients', default: 'off', range: 'off / class list', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'CLIENT_RADIOS: ten sourced client classes (Intel, MediaTek, Qualcomm, Apple, Google).',
    effect: 'Runs the capacity model per radio class: streams, width, 6 GHz eligibility, 802.11k/v/r support.',
    watch: 'Class membership is a planning assumption. A Chromebook model-to-chipset mapping is retailer-level at best; confirm the real inventory.',
  }),
  K({
    id: 'demand', group: 'client', label: 'Client demand per room type', control: 'Engine model', default: 'per archetype', range: '[clients, Mbps each]', kind: 'model', affects: 'design', tab: 'rf',
    source: 'Planning assumptions per room archetype.',
    effect: 'Feeds the clients-per-AP ratio and the capacity verdict.',
    watch: 'A demand figure is not a measured association count. A room with 0 demand still needs coverage for staff devices.',
  }),

  // ---------- interference and noise ----------
  K({
    id: 'noiseRise', group: 'interference', label: 'Noise floor rise', control: 'RF · Environment', default: '0 dB', range: '0–20 dB, step 1', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'What-if above thermal noise; replace it with a spectrum capture when you have one.',
    effect: 'Adds to NF 7 dB before SNR and SINR, so rates fall and weak cells fail sooner.',
    watch: 'It does not move the drawn signal. A green coverage map with a high noise rise can still be a failing client experience.',
  }),
  K({
    id: 'duty', group: 'interference', label: 'Outside Wi-Fi activity', control: 'RF · Model internals', default: '35%', range: '5–100%, step 5', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'Assumption. `iw survey dump` on a privileged radio reports channel busy time, which is the real input.',
    effect: 'Weights external interference by how often it is active. Higher duty raises I and lowers SINR.',
    watch: 'It is a duty cycle, not a power. A strong interferer at 5% duty can matter less than a weak one at 90%.',
  }),
  K({
    id: 'ext', group: 'interference', label: 'Outside Wi-Fi power', control: 'RF · Environment', default: '-95 dBm (off)', range: '-95…-60 dBm', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'What-if: neighbouring buildings at a stated level.',
    effect: 'Adds external APs on the chosen channels at this power. -95 dBm is off.',
    watch: 'A single level for all outside APs is a coarse model. Use a spectrum capture to set it honestly.',
  }),
  K({
    id: 'extSet', group: 'interference', label: 'Outside channels in use', control: 'RF · Environment', default: 'few', range: 'few / most', kind: 'what-if', affects: 'testing', tab: 'rf',
    source: 'What-if: two neighbourhood shapes.',
    effect: 'Chooses how many 5 GHz channels the outside APs occupy.',
    watch: 'Few is the optimistic case. If the site is dense, test with most before claiming headroom.',
  }),

  // ---------- calibration ----------
  K({
    id: 'POINT_FLOOR', group: 'calibration', label: 'Readings before “calibrated”', control: 'Calibrate', default: '150', range: 'count', kind: 'process', affects: 'testing', tab: 'cal',
    source: 'Assumption, starting at the report’s own figure.',
    effect: 'Below this many usable readings the fit is reported but the word “calibrated” is withheld.',
    watch: 'A high count of readings in one corridor still does not calibrate another floor.',
  }),
  K({
    id: 'MIN_BAND', group: 'calibration', label: 'Readings before a band is fitted', control: 'Calibrate', default: '20', range: 'count', kind: 'process', affects: 'testing', tab: 'cal',
    source: 'Assumption: a band needs enough points for a stable fit.',
    effect: 'Bands below it keep their previous coefficients and are named in the result.',
    watch: 'A band that was not fitted is not calibrated, even if another band was.',
  }),
  K({
    id: 'pathN', group: 'calibration', label: 'Path-loss exponent', control: 'Calibrate · fit result', default: '3.0', range: '1.8–5.0', kind: 'model', affects: 'both', tab: 'cal',
    source: 'Fitted from the survey, bounded to a physically plausible range.',
    effect: 'Changes how fast the signal falls with distance. Higher n is a more lossy environment.',
    watch: 'n and the per-band offset trade against each other. A fit can match the readings with different pairs; the held-out error is the check that matters.',
  }),
  K({
    id: 'levelOff', group: 'calibration', label: 'Per-band level offset', control: 'Calibrate · fit result', default: '0 dB', range: '-12…+12 dB', kind: 'model', affects: 'both', tab: 'cal',
    source: 'Fitted from the survey.',
    effect: 'Adds a constant per band to the predicted level. It absorbs the measuring instrument’s RSSI mapping bias.',
    watch: 'This is why an adapter offset must not be stacked on top. One offset per comparison, each with provenance.',
  }),
  K({
    id: 'wallScale', group: 'calibration', label: 'Wall-loss scale', control: 'Calibrate · fit result', default: '1.0', range: '0.2–3.0', kind: 'model', affects: 'both', tab: 'cal',
    source: 'Fitted from the survey; multiplies the wall loss the model already uses.',
    effect: 'Scales every wall loss without changing the material table.',
    watch: 'It is a multiplier on wallDb, not a replacement. A large scale plus a high wallDb can hide a geometry error in the plan.',
  }),
  K({
    id: 'instrument', group: 'calibration', label: 'Measuring instrument', control: 'Calibrate · provenance', default: 'unknown', range: 'name', kind: 'process', affects: 'testing', tab: 'cal',
    source: 'Recorded by the person who took the readings.',
    effect: 'Scopes the calibration claim. A fit is only valid for the device that produced the readings.',
    watch: 'When it is unknown, the honest wording is uncalibrated. The self-heal check offers to withdraw the claim rather than invent an instrument.',
  }),

  // ---------- rollout ----------
  K({
    id: 'imageMB', group: 'rollout', label: 'Firmware image size', control: 'Deliver · Zero-touch rollout', default: '400 MB', range: 'MB', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption: the image each device pulls.',
    effect: 'Sizes the download budget per device when planning waves.',
    watch: 'A real image can be larger. The wave plan is about link capacity, not the vendor’s release notes.',
  }),
  K({
    id: 'configKB', group: 'rollout', label: 'Config size', control: 'Deliver · Zero-touch rollout', default: '200 KB', range: 'KB', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption.',
    effect: 'Small next to the image, but included in the per-device transfer.',
    watch: 'Config size rarely changes the wave plan. Image size and link headroom do.',
  }),
  K({
    id: 'wanMbps', group: 'rollout', label: 'WAN circuit', control: 'Deliver · Zero-touch rollout', default: '1000 Mbps', range: 'Mbps', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption: school internet circuit.',
    effect: 'Caps concurrent downloads from the cloud.',
    watch: 'A 1 Gbps circuit is not 1 Gbps of image traffic; headroom is applied first.',
  }),
  K({
    id: 'uplinkMbps', group: 'rollout', label: 'Access-switch uplink', control: 'Deliver · Zero-touch rollout', default: '10000 Mbps', range: 'Mbps', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption: 10G uplink.',
    effect: 'Caps per-closet downloads and therefore how many devices can adopt at once.',
    watch: 'The model assumes a non-blocking core. A real uplink shared with user traffic will be slower.',
  }),
  K({
    id: 'headroom', group: 'rollout', label: 'Link headroom', control: 'Deliver · Zero-touch rollout', default: '40%', range: 'share of link', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption: never plan above this share, so classes and first-boot DHCP/DNS still work.',
    effect: 'Reduces every link budget before waves are sized.',
    watch: 'Lower headroom means more concurrent downloads and a shorter plan that is less safe in production.',
  }),
  K({
    id: 'closetsAtOnce', group: 'rollout', label: 'Closets at once', control: 'Deliver · Zero-touch rollout', default: '0 (derive)', range: '0 or a count', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption; 0 derives from the WAN budget.',
    effect: 'Overrides how many closets may run in the same wave.',
    watch: 'A manual override can look faster and still saturate the WAN. The plan reports the saturated link.',
  }),
  K({
    id: 'comparisonSeconds', group: 'rollout', label: 'Comparison target', control: 'Deliver · Zero-touch rollout', default: '60 s', range: 'seconds', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Target only, not a guarantee.',
    effect: 'The bandwidth that would finish every download inside this time. It is a comparison, not the plan.',
    watch: 'Quoting the target as the plan overstates the circuit. The plan is the headroom-limited wave, not the target.',
  }),
  K({
    id: 'mutationsPerMin', group: 'rollout', label: 'Config changes per minute', control: 'Deliver · Zero-touch rollout', default: '60', range: 'count/min', kind: 'process', affects: 'design', tab: 'ztp',
    source: 'Assumption about the management plane.',
    effect: 'Paces how fast devices can be configured after adoption.',
    watch: 'It is a management-plane assumption, not a radio limit. A slow controller changes the wave duration, not the RF result.',
  }),
];

// The offsets taxonomy. There are seven things that shift a level, and two of them can double-count
// if they are stacked. This table is the honest answer to "why is this number different?".
export const OFFSETS = [
  { id: 'levelOff', label: 'Per-band model offset', where: 'Calibrate · fit', range: '±12 dB', kind: 'fitted', applies: 'Predicted level, per band', note: 'Absorbs the measuring instrument’s RSSI mapping. Do not stack an adapter offset on top.' },
  { id: 'pathN', label: 'Path-loss exponent', where: 'Calibrate · fit', range: '1.8–5.0', kind: 'fitted', applies: 'Distance slope', note: 'Trades against levelOff. Judge the pair by held-out error, not by fit alone.' },
  { id: 'wallScale', label: 'Wall-loss scale', where: 'Calibrate · fit', range: '0.2–3.0', kind: 'fitted', applies: 'Every wall loss', note: 'A multiplier, not a replacement for wallDb. A large value can hide a wrong plan.' },
  { id: 'rssi', label: 'Client signal offset', where: 'RF · Clients', range: '−13…+12 dB', kind: 'what-if', applies: 'Signal the client hears', note: 'Not a calibration. It shifts predictions for a scenario; it does not retrain the model.' },
  { id: 'clientTx', label: 'Client transmit power', where: 'RF · Clients', range: '8–20 dBm', kind: 'assumption', applies: 'Uplink only', note: 'Downlink heatmaps do not show it. An uplink failure can coexist with a green map.' },
  { id: 'linkMargin', label: 'MCS link margin', where: 'Engine model', range: '6 dB', kind: 'assumption', applies: 'Rate selection', note: 'Deliberately pessimistic. Removing it would flatter the rate table.' },
  { id: 'shadowDb', label: 'Carrier-sense spread', where: 'RF · Model internals', range: '3–6 dB', kind: 'assumption', applies: 'Deferral decision', note: 'Moves the probability around the threshold, not the median signal.' },
  { id: 'adapter', label: 'Adapter/device offset', where: 'Not implemented', range: 'planned', kind: 'measured', applies: 'Raw reading → reference domain', note: 'One offset per comparison, with provenance. Never chain it silently with levelOff.' },
];

export const KNOB_BY_ID = Object.fromEntries(KNOBS.map((k) => [k.id, k]));

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Find a knob from free text: an exact id first, then an alias, then a label. Word boundaries keep
// "width" from matching inside another word.
export function findKnob(text = '') {
  const t = String(text).toLowerCase();
  if (!t.trim()) return null;
  const exact = KNOBS.find((k) => new RegExp(`\\b${esc(k.id.toLowerCase())}\\b`).test(t));
  if (exact) return exact;
  const alias = KNOBS.find((k) => k.aliases.some((a) => t.includes(a.toLowerCase())));
  if (alias) return alias;
  return KNOBS.find((k) => t.includes(k.label.toLowerCase())) ?? null;
}

export const knobsByGroup = (id) => KNOBS.filter((k) => k.group === id);
export const groupOf = (id) => KNOB_GROUPS.find((g) => g.id === id) ?? null;

// Coverage list for the drift test. Keys are the defaults object each knob lives in. A default
// present in the code but absent here fails the test in tests/knobs.test.mjs.
export const DOCUMENTED_DEFAULTS = Object.freeze({
  DEFAULT_RF: ['ext', 'extSet', 'noiseRise', 'power', 'radar', 'dfs', 'width', 'nss', 'duty', 'rssi', 'wallDb', 'wallMaterial', 'floorDb', 'outdoorEnv', 'buildingType', 'belP', 'clientTx', 'fleet', 'demand', 'edgeTarget', 'shadowDb', 'paths'],
  AUTO_DEFAULTS: ['clientsPerAp', 'corridorSpacingM', 'stagger', 'refine', 'rounds'],
  CH_DEFAULTS: ['width5', 'dfs', 'width6', 'share24'],
  DEFAULT_REQ: ['primary', 'secondary', 'snr', 'maxCochannel'],
  DEFAULT_ROLLOUT: ['imageMB', 'configKB', 'wanMbps', 'uplinkMbps', 'headroom', 'closetsAtOnce', 'comparisonSeconds', 'mutationsPerMin'],
  CALIBRATION: ['POINT_FLOOR', 'MIN_BAND', 'pathN', 'levelOff', 'wallScale', 'instrument'],
});
