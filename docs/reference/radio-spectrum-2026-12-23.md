# Radios around a Wi-Fi design: channels, frequencies and limits (DRAFT)

Status: DRAFT. Written by AI (Claude Opus 5.6), 2026-12-23. Not yet reviewed by the owner. US rules only.

The data is in `engine/src/spectrum.mjs`; source addresses are in its `SOURCES` table. This page says what was found, what matters for a design, and what is missing.

## What matters for a design

1. **Zigbee and Thread need planning around Wi-Fi.** They stay on one channel. With Wi-Fi on 1, 6 and 11, the channels that share no spectrum are 15, 20, 25 and 26. Channels 25 and 26 have at least 2 MHz of clearance, 15 and 20 only 1 MHz. (Calculated from the channel plans.) One chip maker's test found a co-channel Zigbee radio could hear a signal only about 9 dB below the Wi-Fi power reaching it, and advises 20 MHz Wi-Fi at 2.4 GHz. [S1]
2. **Bluetooth mostly looks after itself.** It hops, and LE's three advertising channels (2402, 2426, 2480 MHz) avoid the middle of Wi-Fi 1, 6 and 11. 2402 MHz touches the bottom edge of channel 1.
3. **5G can share 6 GHz and 5 GHz spectrum with Wi-Fi.** 3GPP bands n46, n96 and n102 are for shared, unlicensed spectrum. Band n104 (6425 to 7125 MHz) covers the upper part of the US Wi-Fi band. That is a band definition; whether anyone uses it in a country is a separate question.
4. **Ultra-wideband channel 5 (6489.6 MHz) lies inside 6 GHz Wi-Fi.** Channel 9 (7987.2 MHz) does not.
5. **902 to 928 MHz is crowded but clear of Wi-Fi.** LoRaWAN, Z-Wave, HaLow, RFID and 802.15.4 share it with each other.
6. **Medical telemetry and DECT phones do not share spectrum with Wi-Fi.** WMTS is at 608 to 614, 1395 to 1400 and 1427 to 1432 MHz, in health care facilities only and with registration. DECT 6.0 is at 1920 to 1930 MHz.

## Rules that changed in 2026

| Change | State | Effect here |
|---|---|---|
| 6 GHz geofenced variable power: 11 dBm/MHz and 24 dBm e.i.r.p. at 5925 to 6425 and 6525 to 6875 MHz | In force since 2026-04-27 [S2] | In the power table |
| Upper C-band: 3.98 to 4.14 GHz goes to auction for mobile use | Rules effective 2026-09-29; some sections wait for approval [S3] | Inside 5G band n77. No Wi-Fi overlap |
| Bluetooth Core 7.0 adds High Data Throughput, up to 7.5 Mbps at 2.4 GHz | Announced 2026-11-04 [S4] | Keeps the LE channel spacing, so the channel table stands |
| Bluetooth LE at 5 and 6 GHz | Specification project under way [S5] | Nothing to add yet; would share Wi-Fi spectrum |
| Satellite direct-to-device in 2400 to 2483.5 and 5725 to 5850 MHz | FCC asked for comment 2026-08-06; not a rule [S6] | Watch |
| Wi-Fi 8 (802.11bn) | Final approval expected May 2028 [S7] | Not modelled |

## Gaps

- **HaLow and US RFID channel lists.** No readable source was found, so only the band is listed.
- **Occupied width** of Z-Wave and 802.15.4 at 915 MHz: not read, so overlap uses the centre frequency.
- **Ultra-wideband:** only channels 5 and 9. The table read has misprints: several rows do not fit the 499.2 MHz raster the others follow.
- **802.15.4** values come from a 2005 draft of the PHY clause, not the current standard.
- **5G bands** marked `nr-fr1-r18` come from a draft change document that reprints the table of TS 38.101-1 V18.7.0, not from the published PDF. Band n30 and newer bands are not listed. LTE band numbers are not listed.
- **Outside the US:** nothing. Europe has different 5 and 6 GHz limits and 868 MHz plans.
- **Overlap is not interference.** No power, distance, duty cycle or receiver filter is taken into account.

## Proposed next steps

1. A Zigbee and Thread channel suggestion in the channel plan: the clear channels for the 2.4 GHz channels the design uses. The function (`clearChannels`) exists.
2. Coverage maps for one more radio, on the same walls and floors. Bluetooth LE and Zigbee are nearest, because the 2.4 GHz loss model is already there; they need sourced transmit power and receiver figures per device.
3. CBRS and private 5G coverage. The Rust kernel has the 5G path loss and rate tables; the browser engine does not.
4. A region setting, starting with Europe.

## Sources not in `spectrum.mjs`

- [S1] https://www.silabs.com/documents/public/user-guides/ug103-17-wi-fi-coexistence-fundamentals.pdf
- [S2] https://www.govinfo.gov/content/pkg/FR-2026-02-25/html/2026-03744.htm
- [S3] https://www.federalregister.gov/documents/2026/07/31/2026-15598/upper-c-band-398-42-ghz-expanding-flexible-use-of-the-37-to-42-ghz-band
- [S4] https://audioxpress.com/news/bluetooth-sig-adopts-high-data-throughput-setting-the-stage-for-standardized-lossless-wireless-audio
- [S5] https://www.bluetooth.com/specifications/specifications-in-development/
- [S6] https://broadbandbreakfast.com/fcc-approves-proposal-on-unlicensed-spectrum-for-direct-to-device-without-900-mhz/
- [S7] https://wifinowglobal.com/news-blog/wi-fi-8-standard-on-track-for-completion-in-1h2028-with-certification-scheduled-for-january-2028/

Pages were read through a tool that summarises them, on 2026-12-23. Check a figure against its source before quoting it outside the product.
