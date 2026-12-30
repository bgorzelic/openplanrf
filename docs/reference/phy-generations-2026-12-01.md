# Each Wi-Fi generation needs its own PHY module; propagation stays shared (DRAFT)

**Status:** draft, written 2026-12-01, not yet independently reviewed.
Failing release-gate items: owner review; several values are DOCUMENTED only through secondary sources (listed in "Not verified").

## Bottom line

1. Walls, floors and distance cost the same dB in every generation. Only frequency changes propagation, so `engine/rf-kernel` stays one shared core for Wi-Fi and 5G NR (INFERENCE from the model in `engine/rf-kernel/src/model.rs`).
2. The generations differ in the PHY: modulation family, subcarrier count, symbol time, MCS set, valid combinations, widths, bands and sensitivity. Each gets its own module (built 2026-12-03 in `engine/rf-kernel/src/wlan/` and `src/nr.rs`; see the update below).
3. Base sensitivity is the same −82 dBm at the most robust rate of every OFDM generation from 802.11a to 802.11be. Newer generations add speed near the AP, not range (DOCUMENTED, tables below).
4. Corrections owed to `engine/src/phy.mjs`: EHT MCS13 sensitivity is −46 dBm, not −47. The file covers no 802.11b, a, g or n. Its VHT MCS9 rule is incomplete (details in "Corrections").
5. 5G NR shares layer 1 only. Its link math runs per resource element, and it maps quality to rate through 3GPP CQI tables. It is scheduled, so there is no CSMA airtime model.

## The family tree

```mermaid
flowchart TD
  core["engine/rf-kernel (shared propagation)\nstatus: LIVE, tested (30 tests, parity with Openplan)"]
  core -- "RSSI grid, dBm, per AP, per frequency" --> dsss & ofdm & nr

  dsss["DSSS / CCK family\n802.11 (1997), 802.11b = Wi-Fi 1\nmodule: wlan::dsss  [BUILT, tested 2026-12-03]"]
  ofdm["OFDM family root\n802.11a = Wi-Fi 2 (5 GHz)\n802.11g = Wi-Fi 3 (2.4 GHz, ERP)\nmodule: wlan::ofdm  [BUILT, tested 2026-12-03]"]
  ht["HT  802.11n = Wi-Fi 4\nMIMO, 40 MHz, short GI\nmodule: wlan::ht  [BUILT, tested 2026-12-03]"]
  vht["VHT  802.11ac = Wi-Fi 5\n256-QAM, 80/160 MHz, 5 GHz only\nmodule: wlan::vht  [BUILT, tested 2026-12-03]"]
  he["HE  802.11ax = Wi-Fi 6 / 6E\n1024-QAM, 4x symbol, OFDMA, 6 GHz\nmodule: wlan::he  [BUILT, tested 2026-12-03]"]
  eht["EHT  802.11be = Wi-Fi 7\n4096-QAM, 320 MHz, MLO\nmodule: wlan::eht  [BUILT, tested 2026-12-03]"]
  nr["5G NR (3GPP Rel-15+)\nRSRP per RE, CQI/MCS tables, TDD\nmodule: nr  [BUILT, tested 2026-12-03]"]

  ofdm -- "keeps 64-QAM OFDM, adds MIMO + HT-MCS" --> ht
  ht -- "keeps HT-MCS 0-7 set, adds 256-QAM" --> vht
  vht -- "keeps MCS 0-9, 4x longer symbol, adds 1024-QAM" --> he
  he -- "keeps HE tone plan, adds 4096-QAM, 320 MHz" --> eht
  dsss -. "same 2.4 GHz air; forces protection on ERP/HT/HE" .-> ofdm

  dev["layer 3: client capability\nengine/src/clients.mjs  [LIVE, partial]"]
  cell["layer 4: cell behaviour\nprotection, basic rates, airtime\n[PROPOSED]"]
  dsss & ofdm & ht & vht & he & eht -- "MCS, PHY rate per client" --> dev --> cell
```

Plain-text equivalent: one propagation core (live) feeds three branches. DSSS/CCK (802.11b) is its own branch. OFDM runs as one line of descent: 802.11a/g, then 802.11n (HT), 802.11ac (VHT), 802.11ax (HE) and 802.11be (EHT). Each generation keeps its parent's modulation set and adds to it. 5G NR is a separate branch that shares only propagation. Every Wi-Fi branch feeds client capability (layer 3, partly live in `clients.mjs`), and that feeds cell behaviour (layer 4, proposed). Old DSSS clients reach across into the OFDM branch: they force protection frames on the newer generations.

## Evidence: per-generation PHY parameters

Rate formula for every OFDM generation (DOCUMENTED; checked by arithmetic, see Proof block):
`rate = N_SD x N_BPSCS x R x N_SS / T_sym`. N_SD = data subcarriers, N_BPSCS = bits per subcarrier, R = code rate, N_SS = spatial streams, T_sym = symbol time including guard interval.

| Generation | Modulation / rates | N_SD by width (MHz) | T_sym (µs) | Widths | Bands (GHz) | Status |
|---|---|---|---|---|---|---|
| 802.11b (Wi-Fi 1) | DSSS 1, 2 Mbps; CCK 5.5, 11 Mbps; no MCS | n/a (spread spectrum, 22 MHz) | n/a | 22 | 2.4 | DOCUMENTED [K1, W1] |
| 802.11a/g (Wi-Fi 2/3) | 8 rates, 6-54 Mbps, BPSK-64-QAM | 20: 48 | 4.0 (3.2 + 0.8 GI) | 20 | a: 5, g: 2.4 | derived; matches 6-54 Mbps |
| 802.11n HT (Wi-Fi 4) | HT-MCS 0-31; index encodes streams (MCS 8 = 2 streams BPSK) | 20: 52, 40: 108 | 4.0 or 3.6 (short GI) | 20, 40 | 2.4, 5 | DOCUMENTED [IB1]; derived rates match [C1] |
| 802.11ac VHT (Wi-Fi 5) | VHT-MCS 0-9 per stream, up to 8 streams, 256-QAM | 20: 52, 40: 108, 80: 234, 160: 468 | 4.0 or 3.6 | 20-160 | 5 only | DOCUMENTED [KS1, OR1] |
| 802.11ax HE (Wi-Fi 6/6E) | HE-MCS 0-11, 1024-QAM, OFDMA | 20: 234, 40: 468, 80: 980, 160: 1960 | 13.6 / 14.4 / 16.0 (12.8 + 0.8/1.6/3.2 GI) | 20-160 | 2.4, 5, 6 | DOCUMENTED [NI1]; derived 600.5 and 9607.8 Mbps match |
| 802.11be EHT (Wi-Fi 7) | EHT-MCS 0-13 (+ MCS 14/15 DCM modes), 4096-QAM | HE values + 320: 3920 | as HE | 20-320 (320 at 6 GHz only) | 2.4, 5, 6 | DOCUMENTED [TU1]; derived 46.1 Gbps matches ">46 Gbps" |

### Receiver minimum input sensitivity (dBm, 20 MHz; +3 dB per doubling of width)

These figures are the standard's **floor**, not what a real radio achieves. Shipping radios beat them by 6-13 dB [W1, M1].

| Index | Modulation, R | 802.11a/g rate | HT / VHT / HE / EHT | First generation | Source |
|---|---|---|---|---|---|
| 0 | BPSK 1/2 | 6 Mbps: −82 | −82 | a | [W1, LG1, MW1] |
| — | BPSK 3/4 | 9 Mbps: −81 | (not an HT+ MCS) | a | [W1, LG1] |
| 1 | QPSK 1/2 | 12 Mbps: −79 | −79 | a | [LG1, MW1] |
| 2 | QPSK 3/4 | 18 Mbps: −77 | −77 | a | [LG1, MW1] |
| 3 | 16-QAM 1/2 | 24 Mbps: −74 | −74 | a | [LG1, MW1] |
| 4 | 16-QAM 3/4 | 36 Mbps: −70 | −70 | a | [LG1, MW1] |
| 5 | 64-QAM 2/3 | 48 Mbps: −66 | −66 | a | [LG1, MW1] |
| 6 | 64-QAM 3/4 | 54 Mbps: −65 | −65 | a | [LG1, MW1] |
| 7 | 64-QAM 5/6 | — | −64 | n (HT) | [DL1, MW1] |
| 8 | 256-QAM 3/4 | — | −59 | ac (VHT) | [MW1] (802.11-2020 Table 21-25) |
| 9 | 256-QAM 5/6 | — | −57 | ac | [MW1] |
| 10 | 1024-QAM 3/4 | — | −54 | ax (HE) | [IE2, RF2] |
| 11 | 1024-QAM 5/6 | — | −52 | ax | [IE2, RF2] |
| 12 | 4096-QAM 3/4 | — | −49 | be (EHT) | [IE1, RF1] |
| 13 | 4096-QAM 5/6 | — | **−46** | be | [IE1, RF1] |

802.11b: −76 dBm at 11 Mbps CCK, FER < 8 % with 1024-octet frames [K1]. −80 dBm at 2 Mbps DQPSK [W1]. No requirement is stated for 1 Mbps [W1]. OFDM tests use PER < 10 % [K1, MW1].

### Valid-combination rules (they matter for rate tables)

| Rule | Status |
|---|---|
| VHT, 20 MHz: MCS 9 valid only at 3 or 6 streams | DOCUMENTED [WS1] (802.11ac-2013 Tables 22-30..22-35) |
| VHT, 80 MHz, 6 streams: MCS 9 invalid; VHT 160 MHz, 3 streams: MCS 9 invalid | DOCUMENTED, secondary [RF3] |
| VHT, 80 MHz, 3 streams: MCS 6 invalid | DOCUMENTED in a draft only [IE3] (D0.1 comment resolution); final table not read |
| HT supports MCS 0-7 per stream only (no 256-QAM) | DOCUMENTED [IB1] |
| 320 MHz exists only at 6 GHz | DOCUMENTED [TU1] |

### Adjacent-channel rejection, 802.11a/g (dB, minimum)

6 Mbps 16, 9 Mbps 15, 12 Mbps 13, 18 Mbps 11, 24 Mbps 8, 36 Mbps 4, 48 Mbps 0, 54 Mbps −1 [LG1]. This matches the VHT MCS0-7 values `phy.mjs` already uses (its comment marks them "recalled, verify"). The VHT table itself was not read this session.

## Evidence: 5G NR (FR1, indoor)

| Item | Value | Source |
|---|---|---|
| InH-Office LOS path loss | 32.4 + 17.3 log10(d3D) + 20 log10(fc), σSF = 3 dB | 3GPP TR 38.901 V19.5.0 Table 7.4.1-1 [G1] |
| InH-Office NLOS | max(LOS, 38.3 log10(d3D) + 17.30 + 24.9 log10(fc)), σSF = 8.03 dB | [G1] |
| NLOS optional | 32.4 + 20 log10(fc) + 31.9 log10(d3D), σSF = 8.29 dB | [G1] |
| Validity | 1 m ≤ d3D ≤ 150 m; 0.5 < fc < 100 GHz; fc in GHz, d in m | [G1] |
| Peak rate | 10⁻⁶ · Σ v_layers · Q_m · f · R_max · (N_PRB · 12 / T_s^µ) · (1 − OH); R_max = 948/1024; T_s^µ = 10⁻³ / (14 · 2^µ); OH = 0.14 FR1 DL | TS 38.306 V18.5.0 §4.1.2 [G3] |
| N_RB, 30 kHz SCS | 10 MHz: 24, 20: 51, 40: 106, 50: 133, 80: 217, 100: 273 | TS 38.101-1 V15.31.0 Table 5.3.2-1 [G4] |
| Bands | n41 2496-2690 MHz, n77 3300-4200, n78 3300-3800, n79 4400-5000 (all TDD) [G4]; n48 3550-3700 TDD (US CBRS) [G5] | |
| CQI Table 2 (256-QAM) | CQI 1-15 efficiency 0.1523 to 7.4063 bit/s/Hz, BLER target 0.1 | TS 38.214 V15.15.0 Table 5.2.2.1-3, §5.2.2.1 [G2] |
| SINR → CQI mapping | not standardised; vendor-specific | UNKNOWN as a standard value; the model must state its own |

Tribal-knowledge flag (derived): at 3.6 GHz the InH LOS formula gives 60.83 dB at 10 m, which is 2.7 dB *less* than free space (63.57 dB). That is the exponent 1.73 at work, waveguiding in corridors. NLOS gives 69.45 dB. Mixing the two models up costs up to 18.7 dB at 30 m.

## Corrections owed to `engine/src/phy.mjs` (applied 2026-12-03)

| Line content | Now | Should be | Evidence |
|---|---|---|---|
| EHT MCS13 sensitivity | −47, "approximate" | −46 | [IE1, RF1] |
| EHT MCS12 | −49, "approximate" | −49 (confirmed) | [IE1, RF1] |
| `stdMaxMcs('ac', 20)` returns 8 | MCS 9 is never valid at 20 MHz | MCS 9 valid at 3 or 6 streams | [WS1] |
| VHT invalid combinations at 80/160 MHz | not modelled | 80 MHz/6 streams MCS 9; 160 MHz/3 streams MCS 9 | [RF3] |
| Generations covered | VHT, HE, EHT | add DSSS/CCK, OFDM a/g, HT | this document |

## Proof block

| What was run | Where | When | Result |
|---|---|---|---|
| `python3 check.py`: every derived rate from the formula, exact fractions | cloud workspace, Python 3 | 2026-12-01 ET | legacy 6-54 Mbps exact; HT20 MCS7 65.0 / 72.2; VHT80 MCS9 1 stream short GI 433.3; VHT20 3 streams MCS9 260.0 / 288.9; VHT160 8 streams 6933.3; HE80 MCS11 600.5; HE160 8 streams 9607.8; EHT320 16 streams 46117.6 Mbps |
| Cross-check of those against published values | same | same | VHT80 433 and HE80 600.4 [NI1]; VHT160 6933 and HE160 9607.8 [NI1]; VHT20 3 streams 260 / 288.9 [C1]; EHT >46 Gbps [TU1]. All match (600.49 rounds to 600.5; NI truncates to 600.4) |
| NR peak, 100 MHz, 30 kHz, 4 layers, 256-QAM, FR1 DL | same | same | 2337.0 Mbps (derived) |
| Implied SNR at the spec sensitivity, NF 7 dB, 20 MHz | same | same | noise −93.99 dBm; MCS0 needs 12.0 dB; EHT MCS13 48.0 dB (derived) |

Not run on 2026-12-01: no code was written for the new modules (built 2026-12-03, below). The IEEE 802.11-2020 and 802.11be-2024 PDFs were not opened (IEEE GET requires sign-in). No measurements.

## Update 2026-12-03: modules built, values re-checked

| What was run | Where | Result |
|---|---|---|
| `cargo test` in `engine/rf-kernel` | cloud container, rustc 1.97.0 | 49 passed, 0 failed (30 existing, 14 `tests/wlan.rs`, 5 `tests/nr.rs`); `cargo fmt --check` and `cargo clippy --all-targets -D warnings` clean |
| `node --test tests/*.test.mjs` in `engine` | same, Node 22 | 95 passed, 0 failed, including the new `phy-golden.test.mjs` |
| `openplan-rf phy-table ac` | same | 310 valid VHT combinations: 320 minus the 10 undefined ones |

Re-checked against sources on 2026-12-03:
- **EHT MCS13 = -46 dBm** at 20 MHz, -34 at 320 MHz: IEEE 802.11-24/2043r0 Table 38-xx1 and the RF Wireless World Wi-Fi 7 table agree. Applied to `phy.mjs`.
- **CQI Table 2** read in full from ETSI TS 138 214 V15.15.0 Table 5.2.2.1-3; every efficiency equals Q_m x rate / 1024 (tested).
- **VHT undefined combinations**: 20 MHz MCS9 except 3 and 6 streams; 80 MHz MCS6 at 3 and 7 streams; 80 MHz MCS9 at 6 streams; 160 MHz MCS9 at 3 streams. Sources: Wireshark bug 12591 (802.11ac-2013 Tables 22-30..22-35), Cisco's published MCS table (n/a cells), IEEE 802.11-11/0577r1, RF Wireless World. The 20 MHz rule is checked arithmetically: 52 x 8 x 5/6 x N_SS is whole only at multiples of 3. The full 802.11-2020 clause 21.5 tables are still unread.
- A published value was misread once and caught by the tests: Cisco's 3120 Mbps (160 MHz, MCS8, short GI) is four streams, not three; three streams is 2340.
- Known edge: noise widens 3.0103 dB per doubling and sensitivity exactly 3 dB, so `mcs_for_rssi` and `mcs_for_sinr` can differ within 0.01 dB of a threshold at widths above 20 MHz. Same in `phy.mjs`.

## Not verified and open questions

- **IEEE tables read only through secondary sources.** 802.11-2020 and 802.11be-2024 are free through IEEE GET, but they need an IEEE account, so no table was read in the standard itself. Every 802.11 sensitivity value above comes from a test-equipment vendor (MathWorks, Keysight), an IEEE working-group document, or device manuals that restate the spec. Opening the standard is the next check.
- **EHT MCS13.** −46 dBm comes from IEEE 802.11-24/2043r0 (the 802.11bn UHR draft, whose MCS 0-15 its own motion says are "identical to 11be") and from one secondary page. The 802.11be clause 36 table itself was not read.
- **VHT 80 MHz, 3 streams, MCS 6.** Seen only in a 2011 draft comment.
- **Conflict, unresolved.** One source says 4096-QAM 5/6 needs 32.5 dB SNR [TU2]. The spec sensitivity implies 48 dB at NF 7. Spec sensitivities build in implementation-loss margin; the model has to pick one convention and state it.
- **TS 38.306 OH values.** The ETSI text extraction garbled the overhead table. FR1 DL 0.14 agrees across all sources; the FR1 UL and FR2 values are not confirmed from the primary text.
- **Layer 4 (cell behaviour).** Protection overhead, basic-rate cell sizing and DSSS airtime were not researched in this pass.

## Sources (all read 2026-12-01)

- [MW1] MathWorks, 802.11ac Receiver Minimum Input Sensitivity Test (cites IEEE 802.11-2020 §21.3.18.1, Table 21-25). https://www.mathworks.com/help/wlan/ug/802-11ac-receiver-minimum-input-sensitivity-test.html
- [IE1] IEEE 802.11-24/2043r0, PDT PHY receiver specification (TGbn), Table 38-xx1. https://mentor.ieee.org/802.11/dcn/24/11-24-2043-00-00bn-pdt-phy-receiver-specification.docx
- [IE2] IEEE 802.11-18/0868r0, spec change on 1024-QAM sensitivity (802.11ax D2.x Table 28-47: −54/−52 dBm). https://mentor-ieee-org.bibliotheek.ehb.be/802.11/dcn/18/11-18-0868-00-00ax-spec-change-on-receiver-minimum-input-sensitivity-on-1024-qam-for-20mhz-bandwidth.docx
- [IE3] IEEE 802.11-11/0577r1, D0.1 comment resolution (VHT 80 MHz NSS 3/7 notes). https://bibliotheek.ehb.be:3499/802.11/dcn/11/11-11-0577-01-00ac-d0-1-comment-resolution-brianh-part-4.docx
- [RF1] RF Wireless World, receiver minimum input sensitivity in Wi-Fi 7. https://www.rfwireless-world.com/test-and-measurement/wifi-testing/receiver-minimum-input-sensitivity-in-wifi-7
- [RF2] RF Wireless World, Wi-Fi 6 receiver input sensitivity. https://www.rfwireless-world.com/test-and-measurement/wifi-6-802-11ax-receiver-input-sensitivity-testing
- [RF3] RF Wireless World, 802.11ac data rates. https://www.rfwireless-world.com/Tutorials/802-11ac-data-rates.html
- [K1] Keysight, receiver minimum input level sensitivity (802.11b-1999 §18.4.8.1, 802.11a-1999 §17.3.10.1). https://keysight.com/mx/en/lib/resources/training-materials/receiver-minimum-input-level-sensitivity-339504.html
- [W1] WARP project, 802.11 receiver characterization (802.11-2016 §15.4.6.2, §17.3.10.2, §19.3.19.1). https://warpproject.org/trac/wiki/802.11/Benchmarks/Rx_Char?version=10
- [LG1] LG E475f service manual, 802.11g transceiver spec (vendor). https://www.manualslib.com/manual/2624756/Lg-E475f.html?page=20
- [DL1] D-Link DIR-615 manual, HT20/HT40 sensitivity (vendor). https://Manualslib.com/manual/2396147/D-Link-Dir-615.html?page=7
- [M1] Microchip module datasheet receiver performance (vendor, typical values). https://onlinedocs.microchip.com/oxy/GUID-A0DD6C27-6240-4657-8E2D-AC9A95225324-en-US-5/GUID-49E93B52-A6C5-43B0-ADC2-0A40F5A217C5.html
- [WS1] Wireshark bug 12591 comment 5 (VHT 20 MHz MCS 9). https://www.wireshark.org/lists/wireshark-bugs/201606/msg00988.html
- [KS1] Keysight, 802.11ac introduction (52/108/234/468 data subcarriers). https://helpfiles.keysight.com/csg/m9484/Content/WLAN/802%2011ac%20Introduction.htm
- [OR1] O'Reilly, 802.11ac: A Survival Guide, ch. 2 (80/160 MHz tone plans). https://oreilly.com/library/view/80211ac-a-survival/9781449357702/ch02.html
- [IB1] iBwave, 802.11 wireless standards poster (vendor). https://www.ibwave.com/storage/app/media/pdf/posters/iBwave-Wireless-Standards-802.11.pdf
- [C1] Cisco community, MCS index 802.11n and 802.11ac. https://community.cisco.com/kxiwq67737/attachments/kxiwq67737/discussions-wireless/109358/1/mcs-index-802.11n-and-802.11ac_0.pdf
- [NI1] NI, Introduction to 802.11ax (vendor). https://www.ni.com/en/solutions/semiconductor/wireless-connectivity-test/introduction-to-802-11ax-high-efficiency-wireless.html
- [TU1] TU Berlin telecom book, 802.11be section. https://commit-web.commit.tu-berlin.de/en/book/telecom/chapter/ch25/section/s04
- [TU2] TU Berlin, Wi-Fi 6/7 LDPC + 1024/4096-QAM. https://commit-web.commit.tu-berlin.de/en/book/cm/chapter/ch09/section/s02
- [G1] 3GPP TR 38.901 V19.5.0 (2026-09). https://www.3gpp.org/ftp/specs/PDF/2026-09/Rel-19/38_series/38901-j50.pdf
- [G2] ETSI TS 138 214 V15.15.0 (3GPP TS 38.214). https://www.etsi.org/deliver/etsi_ts/138200_138299/138214/15.15.00_60/ts_138214v151500p.pdf
- [G3] ETSI TS 138 306 V18.5.0 (3GPP TS 38.306). https://www.etsi.org/deliver/etsi_ts/138300_138399/138306/18.05.00_60/ts_138306v180500p.pdf
- [G4] 3GPP TS 38.101-1 V15.31.0 (2026-09). https://www.3gpp.org/ftp/specs/PDF/2026-09/Rel-15/38_series/38101-1-fv0.pdf
- [G5] 3GPP RAN4 draft CR R4-21xxxxx to TS 38.101-1 V16.8.0 (Table 5.2-1 row n48). https://www.3gpp.org/ftp/tsg_Ran/WG4_Radio/TSGR4_100-e/Inbox/Drafts/

## Provenance

- Written by: AI (Claude Opus 5.5), 2026-12-01
- Verified in this session: derived rates and NR peak rate by arithmetic (Proof block); cross-checks against published values
- Not verified: IEEE standard text itself; VHT 80 MHz/3-stream MCS 6; TS 38.306 OH values other than FR1 DL; layer 4
- Code version: `engine/src/phy.mjs` and `engine/rf-kernel` at `main` `4577b6b`
- Brand: not applied (plain formatting)
- Review: not yet independently reviewed
