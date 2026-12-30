# Calibration and robustness references

Compiled 2026-11-06 from a 99-agent research run (65 claims extracted, 25 verified by three-vote checks, 10 kept, 6 killed) plus RepoHunter searches and vendor pages. Every item gives its source. Vendor pages are marketing and are labelled so. Items marked *inference* are ours, not the source's.

## Use now (primary sources, verified)

**ITU-R P.1238-9 (2017), indoor propagation.** itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.1238-9-201706-I!!PDF-E.pdf
- Site-general model: `L = 20 log10(f) + N log10(d) + Lf(n) - 28`, f in MHz, d in metres. N already absorbs walls on one floor; it is not a per-wall figure.
- Office N: 30 at 2.4 GHz, 31 at 5.2 GHz, 24 at 5.8 GHz. Residential: 28 at 2.4 GHz, 30 (apartment) or 28 (house) at 5.2 GHz; many cells blank.
- Office shadow fading, log-normal sigma: 10 dB at 1.8 to 2 GHz, 12 dB at 5.2 GHz, 17 dB at 5.8 GHz. No 2.4 GHz row; the table is not monotonic (8 dB at 3.5 GHz).
- *Inference:* an uncalibrated prediction carries roughly 10 to 17 dB of scatter. Our default exponent of 3 (30 log10 d) agrees with the office row. A later revision may supersede -9; check before citing.

**US 6 GHz limits.** FCC DA 25-362 (May 2025), docs.fcc.gov/public/attachments/DA-25-362A1.pdf; FCC Report and Order, FR 2020-11236; binding text 47 CFR 15.407(a).
- LPI access point: 30 dBm EIRP and 5 dBm/MHz across 5.925 to 7.125 GHz, indoor only, no AFC. LPI client: 24 dBm and -1 dBm/MHz.
- Standard power under AFC: AP 36 dBm and 23 dBm/MHz; client 30 dBm and 17 dBm/MHz. Limited to U-NII-5 (5.925 to 6.425) and U-NII-7 (6.525 to 6.875 GHz).
- PSD caps the EIRP below the headline at narrow widths (derived, not quoted: about 27 dBm at 160 MHz LPI).
- LPI access points: integrated antennas only, not weather-resistant, not battery powered, labelled indoor-only. A 6 GHz external-antenna or outdoor BOM item needs standard power under AFC. One Federal Register restatement of the form-factor rule failed a check while DA 25-362 passed; cite DA 25-362.
- Not covered: very low power and geofenced variable power classes. Re-check before relying on it; rules and AFC availability change.

**RSSI is relative.** 802.11 gives no absolute RSSI accuracy and the dBm mapping is vendor-specific (nirsoft.net/utils/wifi_channel_monitor.html; medium confidence, a second cited URL looked like a placeholder). TamoGraph's adapter signal level correction shifts reported RSSI and cannot be changed after the survey, and its knowledge base gives no way to derive the offset (pal.tamos.com, vendor material). Consequence for the collector: record an adapter profile and measure a per-adapter, per-band offset against a reference before comparing absolute dBm.

**Open ray tracing.** Sionna RT (NVlabs): Apache-2.0, built on Mitsuba 3, releases 2.0.0 (2026-03-19) through 2.2.0 (2026-09-29) (pypi.org/project/sionna-rt/). A possible comparator for empirical models. Cost is runtime weight (Mitsuba, Dr.Jit, LLVM or GPU), not licence. NVlabs/diff-rt (material and orientation learning by gradient descent, arXiv 2303.11103): proprietary licence header, stale Sionna 0.16 stack, learns from simulated data. Methods pointer only; no code.

**Datasets and validation evidence.** WiSegRT (arXiv 2312.11245) is synthetic; dataset licence unconfirmed. A 2026 preprint (arXiv 2602.13340) reports 0.98 spatial correlation of a LiDAR digital twin with onsite RSSI after calibration; correlation, not dB error, single preprint. **No measured indoor dataset survived verification.**

**IFC.** IfcOpenShell documents C++, Python and JS/TS bindings (docs.ifcopenshell.org). An IFC importer is feasible; Python is the safer binding (JS/TS maturity unknown).

## Do not use (killed in verification)
- Monitor mode raises RSS capture from about 1 Hz to 8 to 9 samples per second, so dwell can shrink (arXiv 1902.05646).
- A 5 dB RSSI gap between a USB and an onboard adapter at 10 m, as a general rule.
- Ray-traced synthetic fingerprints as a substitute for real collection (arXiv 2608.23901).

## Gaps (no surviving claim; do not state as fact)
Minimum readings and sampling design for calibration; typical prediction error in dB against measurement; P.2040 and P.1411 beyond what our engine tests already encode; DFS rules; capacity, airtime and roaming design; MCS sensitivity tables (802.11n, ac, ax, be); Kismet and WLAN Pi capabilities; DXF.

## Other projects worth studying for calibration (reference only; no code reuse, licences not checked unless stated)
Survey and heatmap tools: jantman/python-wifi-survey-heatmap (497 stars, Linux), hnykda/wifi-heatmapper (281, adds iperf3), ecoAPM/WiFiSurveyor (81), benmwebb/wifi-heatmap (36). Datasets and tools list: domienschepers/wifi-surveying (21). Planner: enukane/nk-wlan-planner (11). Indoor ray tracing: Phlekies/smart-home-simulator (1). Ecosystem: yourwificz/oiconvert (Apache-2.0), shark-fi/unifi-hamina-export (MIT), jolla/OpenClutter (MIT). RepoHunter found no mature open WLAN planner or ray-tracing project. Stars and activity are from GitHub on 2026-11-06.

## What this changes for Openplan (our decisions, not the sources')
1. Calibrate pane: when uncalibrated, say the site-general model carries about 10 to 17 dB of scatter (P.1238-9 Table 4), citing it, instead of only "uncalibrated".
2. Calibration tests: add a synthetic case with 10 dB log-normal shadow fading, and check the honesty gate still refuses to call a thin fit "calibrated".
3. Collector: adapter profile plus a measured per-band offset before mixed-adapter data is trusted; `adapters.json` already planned.
4. RF checks: encode the 6 GHz LPI and standard-power limits as sourced constants and confirm the engine's existing 6 GHz client cap against DA 25-362.
5. Open work: find a measured indoor dataset or build our own by collecting; read the 802.11 MCS tables and the DFS rules from primary sources.
