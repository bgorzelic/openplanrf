// Radio reference: what shares the air with, or sits beside, a Wi-Fi design. US rules. Pure data and arithmetic, no DOM.
// Every range, channel and limit names its source in SOURCES (read 2026-12-23). Where a channel list could not be read in a source, `channels`
// is empty and `gap` says so; nothing is filled in from memory. Overlap here is spectrum only: it says two signals share megahertz, not how
// loud either is, so it is not an interference prediction.
import { US, centreMHz, channelsFor } from './channels.mjs';

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const r3 = (x) => Math.round(x * 1000) / 1000;
const span = (mhz, widthMHz) => ({ lowMHz: r3(mhz - widthMHz / 2), highMHz: r3(mhz + widthMHz / 2) });

export const SOURCES = {
  'fcc-15.247': { title: '47 CFR 15.247 (902-928, 2400-2483.5, 5725-5850 MHz)', url: 'https://www.law.cornell.edu/cfr/text/47/15.247' },
  'fcc-15.255': { title: '47 CFR 15.255 (57-71 GHz)', url: 'https://www.law.cornell.edu/cfr/text/47/15.255' },
  'fcc-15.319': { title: '47 CFR 15.319 (1920-1930 MHz)', url: 'https://www.law.cornell.edu/cfr/text/47/15.319' },
  'fcc-15.407': { title: '47 CFR 15.407 (5 and 6 GHz U-NII)', url: 'https://www.law.cornell.edu/cfr/text/47/15.407' },
  'fcc-15.519': { title: '47 CFR 15.519 (handheld ultra-wideband)', url: 'https://www.law.cornell.edu/cfr/text/47/15.519' },
  'fcc-95h': { title: '47 CFR part 95 subpart H (medical telemetry)', url: 'https://www.ecfr.gov/current/title-47/chapter-I/subchapter-D/part-95/subpart-H' },
  'fcc-96.41': { title: '47 CFR 96.41 (CBRS power)', url: 'https://www.law.cornell.edu/cfr/text/47/96.41' },
  'fcc-gvp': { title: 'FCC 6 GHz order, 91 FR 9140, effective 2026-04-27', url: 'https://www.govinfo.gov/content/pkg/FR-2026-02-25/html/2026-03744.htm' },
  'wifi-ch': { title: 'Valid Wi-Fi channel and width combinations', url: 'https://fr.mathworks.com/help/wlan/ug/valid-channel-number-and-bandwidth-combinations.html' },
  'ble-ch': { title: 'Bluetooth LE channel map', url: 'https://www.electronics-notes.com/articles/connectivity/bluetooth/bluetooth-low-energy-le-frequency-channels.php' },
  'ble-phy': { title: 'Bluetooth LE physical layer (sensitivity)', url: 'https://docs.silabs.com/bluetooth/11.0.2/bluetooth-le-fundamentals/03-physical-layer' },
  '154-phy': { title: 'IEEE 802.15.4b PHY clause draft, 6.1.2, 6.5.3 and 6.6.3', url: 'https://www.ieee802.org/15/pub/05/15-05-0101-01-004b-4b-phy-clause-draft.pdf' },
  'zwave': { title: 'Z-Wave Alliance region tables 1 and 3', url: 'https://sdomembers.z-wavealliance.org/document/dl/965' },
  'lorawan': { title: 'LoRaWAN regional parameters RP002-1.0.3', url: 'https://lora-alliance.org/wp-content/uploads/2021/05/RP002-1.0.3-FINAL-1.pdf' },
  'dect': { title: 'DECT 6.0 handset manual (band and channel count)', url: 'https://www.manualslib.com/manual/10574/AtAndt-El52200.html?page=78' },
  'dect-step': { title: 'DECT carrier spacing', url: 'https://electronics-notes.com/articles/connectivity/dect-cordless-telephones/channels-frequencies-bands.php' },
  'uwb-ch': { title: 'IEEE 802.15.4 ultra-wideband channel table (arXiv 2202.02190)', url: 'https://arxiv.org/pdf/2202.02190' },
  '60g-ch': { title: 'ITU-R M.2003-2 (60 GHz channels)', url: 'https://itu.int/dms_pubrec/itu-r/rec/m/R-REC-M.2003-2-201801-I!!PDF-E.pdf' },
  'halow': { title: '802.11ah module data sheet (band, widths)', url: 'https://docs.morsemicro.com/datasheets/mm6108-mf08651-us-data-sheet' },
  'rfid': { title: 'RAIN UHF RFID spectrum allocation, 2026-04-28', url: 'https://therainalliance.org/wp-content/uploads/2026/04/RAIN-RFID-Spectrum-Allocation-042826-FINAL-4.pdf' },
  'oven': { title: 'NTIA report 95-323 (oven emissions, 2300-2600 MHz)', url: 'https://its.ntia.gov/publications/download/95-323.pdf' },
  'nr-fr1': { title: '3GPP TS 38.101-1 V15.31.0, tables 5.2-1 and 5.4.2.1-1', url: 'https://www.3gpp.org/ftp/specs/PDF/2026-09/Rel-15/38_series/38101-1-fv0.pdf' },
  'nr-fr1-r18': { title: '3GPP draft change to TS 38.101-1 V18.7.0, table 5.2-1', url: 'https://3gpp.org/ftp/meetings_3gpp_sync/RAN4/Inbox/drafts/%5B112bis%5D%5B110%5D%20NR_LTE_TN_Bands/draft%20R4-2417059%20CR%20to%2038101-1%20on%20Band%20n110.docx' },
  'nr-fr2': { title: '3GPP TS 38.101-2 V19.5.0, table 5.2-1', url: 'https://www.3gpp.org/ftp/specs/PDF/2026-09/Rel-19/38_series/38101-2-j50.pdf' },
};

// ---------- Wi-Fi ----------
export const wifiSpan = (band, ch, widthMHz = 20) => ({ band, ch, widthMHz, mhz: centreMHz(band, ch), ...span(centreMHz(band, ch), widthMHz) });

// US 5 and 6 GHz e.i.r.p. ceilings: the lower of a total and a density (dBm per MHz) that grows with channel width. 47 CFR 15.407(a).
export const WIFI_EIRP = {
  'unii4-indoor-ap': { label: 'U-NII-4 indoor access point', ranges: [[5850, 5895]], psd: 20, max: 36 },
  'unii4-client': { label: 'U-NII-4 client', ranges: [[5850, 5895]], psd: 14, max: 30 },
  '6-standard-ap': { label: '6 GHz standard power (needs AFC)', ranges: [[5925, 6425], [6525, 6875]], psd: 23, max: 36 },
  '6-standard-client': { label: '6 GHz client of a standard-power AP', ranges: [[5925, 6425], [6525, 6875]], psd: 17, max: 30, note: 'and at least 6 dB below the AP' },
  '6-lpi-ap': { label: '6 GHz low-power indoor', ranges: [[5925, 7125]], psd: 5, max: 30 },
  '6-lpi-client': { label: '6 GHz client of an indoor AP', ranges: [[5925, 7125]], psd: -1, max: 24 },
  '6-gvp-ap': { label: '6 GHz geofenced variable power', ranges: [[5925, 6425], [6525, 6875]], psd: 11, max: 24 },
  '6-gvp-client': { label: '6 GHz client of a geofenced AP', ranges: [[5925, 6425], [6525, 6875]], psd: 5, max: 18, note: 'and at least 6 dB below the AP' },
  '6-vlp': { label: '6 GHz very low power', ranges: [[5925, 7125]], psd: -5, max: 14 },
};
export function wifiEirpDbm(cls, widthMHz) { const c = WIFI_EIRP[cls]; if (!c) throw new Error(`unknown power class ${cls}`); return Math.min(c.max, c.psd + 10 * Math.log10(widthMHz)); }

// ---------- everything else ----------
const list = (n, f) => seq(n, f).map((c) => ({ ...c, ...span(c.mhz, c.widthMHz ?? 0) }));
export const RADIOS = [
  { id: 'ble', name: 'Bluetooth LE', group: 'Short range', access: 'unlicensed', ranges: [[2400, 2483.5]],
    channels: list(40, (k) => ({ ch: k === 0 ? 37 : k === 12 ? 38 : k === 39 ? 39 : k < 12 ? k - 1 : k - 2, mhz: 2402 + 2 * k, widthMHz: 2, role: [0, 12, 39].includes(k) ? 'advertising' : 'data' })),
    sensitivityDbm: -70, power: 'Up to 1 W conducted for digital modulation; Bluetooth itself stops at 20 dBm', note: 'The three advertising channels sit between or beside Wi-Fi 1, 6 and 11. Data channels hop around busy Wi-Fi.', sources: ['ble-ch', 'ble-phy', 'fcc-15.247'] },
  { id: 'bt-classic', name: 'Bluetooth Classic', group: 'Short range', access: 'unlicensed', ranges: [[2400, 2483.5]],
    channels: list(79, (k) => ({ ch: k, mhz: 2402 + k, widthMHz: 1, role: 'hopping' })), power: '0.125 W conducted, or 1 W with at least 75 hopping channels', note: 'Hops over 79 channels of 1 MHz.', sources: ['ble-ch', 'fcc-15.247'] },
  { id: 'zigbee', name: 'Zigbee and Thread (802.15.4, 2.4 GHz)', group: 'Building and IoT', access: 'unlicensed', ranges: [[2400, 2483.5]],
    channels: list(16, (i) => ({ ch: 11 + i, mhz: 2405 + 5 * i, widthMHz: 2 })), sensitivityDbm: -85, power: 'Up to 1 W conducted for digital modulation', note: 'Stays on one channel, so it has to be planned around Wi-Fi. Matter over Thread uses the same channels.', sources: ['154-phy', 'fcc-15.247'] },
  { id: '154-915', name: '802.15.4, 915 MHz', group: 'Building and IoT', access: 'unlicensed', ranges: [[902, 928]],
    channels: list(10, (i) => ({ ch: 1 + i, mhz: 906 + 2 * i, widthMHz: null })), sensitivityDbm: -92, power: 'Up to 1 W conducted', gap: 'Occupied width was not read in a source, so overlap uses the centre frequency only.', sources: ['154-phy', 'fcc-15.247'] },
  { id: 'zwave', name: 'Z-Wave and Z-Wave Long Range (US)', group: 'Building and IoT', access: 'unlicensed', ranges: [[902, 928]],
    channels: list(4, (i) => ({ ch: ['F1', 'F2', 'LR1', 'LR2'][i], mhz: [916, 908.4, 912, 920][i], widthMHz: null, role: i > 1 ? 'long range' : 'mesh' })), power: 'Part 15 limits for 902-928 MHz', gap: 'Occupied width was not read in a source, so overlap uses the centre frequency only.', sources: ['zwave'] },
  { id: 'lorawan', name: 'LoRaWAN US902-928', group: 'Building and IoT', access: 'unlicensed', ranges: [[902, 928]],
    channels: [...list(64, (i) => ({ ch: i, mhz: r3(902.3 + 0.2 * i), widthMHz: 0.125, role: 'uplink' })), ...list(8, (i) => ({ ch: 64 + i, mhz: r3(903 + 1.6 * i), widthMHz: 0.5, role: 'uplink' })), ...list(8, (i) => ({ ch: i, mhz: r3(923.3 + 0.6 * i), widthMHz: 0.5, role: 'downlink' }))],
    eirpDbm: 30, power: '30 dBm e.i.r.p. default ceiling', note: 'Downlink channels are numbered 0 to 7 again, so give the direction with the number.', sources: ['lorawan'] },
  { id: 'halow', name: 'Wi-Fi HaLow (802.11ah)', group: 'Building and IoT', access: 'unlicensed', ranges: [[902, 928]], channels: [], power: 'Up to 1 W conducted for digital modulation', note: 'Widths of 1, 2, 4, 8 and 16 MHz are defined.', gap: 'The US channel numbers were not readable in any source found, so none are listed.', sources: ['halow', 'fcc-15.247'] },
  { id: 'rfid', name: 'UHF RFID (US)', group: 'Building and IoT', access: 'unlicensed', ranges: [[902, 928]], channels: [], eirpDbm: 36, power: '4 W (36 dBm) e.i.r.p.', gap: 'Readers hop; the exact hop table was not readable in a source, so none is listed.', sources: ['rfid', 'fcc-15.247'] },
  { id: 'dect', name: 'DECT 6.0 cordless (US)', group: 'Voice and medical', access: 'unlicensed', ranges: [[1920, 1930]],
    channels: list(5, (i) => ({ ch: i + 1, mhz: r3(1921.536 + 1.728 * i), widthMHz: 1.728 })), power: '100 microwatts times the square root of the bandwidth in hertz', note: 'Clear of Wi-Fi. Channels are numbered upward here for reading; handsets may number them differently.', sources: ['dect', 'dect-step', 'fcc-15.319'] },
  { id: 'wmts', name: 'Medical telemetry (WMTS)', group: 'Voice and medical', access: 'coordinated', ranges: [[608, 614], [1395, 1400], [1427, 1432]], channels: [], power: '200 mV/m at 3 m (608-614 MHz); 740 mV/m at 3 m (1395-1400 and 1427-1432 MHz)', note: 'Health care facilities only, and each device is registered with a coordinator before use. Clear of Wi-Fi.', gap: 'No fixed channels in the two upper bands; 1.5 MHz channels for broadband use at 608-614 MHz.', sources: ['fcc-95h'] },
  { id: 'uwb', name: 'Ultra-wideband (802.15.4 HRP)', group: 'Short range', access: 'unlicensed', ranges: [[3100, 10600]],
    channels: list(2, (i) => ({ ch: [5, 9][i], mhz: [6489.6, 7987.2][i], widthMHz: 499.2 })), power: '-41.3 dBm per MHz average', note: 'Used for ranging and location. Channel 5 lies inside 6 GHz Wi-Fi; channel 9 is above it.', gap: 'Only channels 5 and 9 are listed. The table read has misprints in other rows.', sources: ['uwb-ch', 'fcc-15.519'] },
  { id: 'wigig', name: '60 GHz (802.11ad and ay)', group: 'Short range', access: 'unlicensed', ranges: [[57000, 71000]],
    channels: list(6, (i) => ({ ch: i + 1, mhz: 58320 + 2160 * i, widthMHz: 2160 })), eirpDbm: 40, power: '40 dBm average, 43 dBm peak e.i.r.p.', sources: ['60g-ch', 'fcc-15.255'] },
  { id: 'cbrs', name: 'CBRS (private LTE and 5G, band 48)', group: 'Cellular', access: 'shared', ranges: [[3550, 3700]], channels: [], power: 'Per 10 MHz: handset 23 dBm, indoor-class base 30 dBm, outdoor-class base 47 dBm e.i.r.p.', note: 'A spectrum access system assigns the frequency. Clear of Wi-Fi.', gap: 'Channels are assigned, not chosen, so none are listed.', sources: ['fcc-96.41', 'nr-fr1-r18'] },
  { id: 'oven', name: 'Microwave oven', group: 'Interference', access: 'noise', ranges: [[2400, 2500]], channels: [], power: 'Not a transmitter; leakage', note: 'Measured peaks cluster at 2450 to 2460 MHz, inside or just below Wi-Fi channel 11 (2452 to 2472 MHz).', gap: 'Real ovens also emit outside this band.', sources: ['oven'] },
];
export const radio = (id) => RADIOS.find((r) => r.id === id);

// 5G NR bands: [name, uplink MHz, downlink MHz, duplex, source]. SUL is uplink only, SDL downlink only.
const F1 = 'nr-fr1', R18 = 'nr-fr1-r18', F2 = 'nr-fr2', tdd = (n, a, b, s) => [n, [a, b], [a, b], 'TDD', s];
export const NR_BANDS = [
  ['n1', [1920, 1980], [2110, 2170], 'FDD', F1], ['n2', [1850, 1910], [1930, 1990], 'FDD', F1], ['n3', [1710, 1785], [1805, 1880], 'FDD', F1], ['n5', [824, 849], [869, 894], 'FDD', F1],
  ['n7', [2500, 2570], [2620, 2690], 'FDD', F1], ['n8', [880, 915], [925, 960], 'FDD', F1], ['n12', [699, 716], [729, 746], 'FDD', F1], ['n13', [777, 787], [746, 756], 'FDD', R18],
  ['n14', [788, 798], [758, 768], 'FDD', R18], ['n20', [832, 862], [791, 821], 'FDD', F1], ['n25', [1850, 1915], [1930, 1995], 'FDD', F1], ['n26', [814, 849], [859, 894], 'FDD', R18],
  ['n28', [703, 748], [758, 803], 'FDD', F1], ['n29', null, [717, 728], 'SDL', R18], tdd('n34', 2010, 2025, F1), tdd('n38', 2570, 2620, F1), tdd('n39', 1880, 1920, F1), tdd('n40', 2300, 2400, F1),
  tdd('n41', 2496, 2690, F1), tdd('n46', 5150, 5925, R18), tdd('n48', 3550, 3700, R18), tdd('n50', 1432, 1517, F1), tdd('n51', 1427, 1432, F1), tdd('n53', 2483.5, 2495, R18),
  ['n66', [1710, 1780], [2110, 2200], 'FDD', F1], ['n70', [1695, 1710], [1995, 2020], 'FDD', F1], ['n71', [663, 698], [617, 652], 'FDD', F1], ['n74', [1427, 1470], [1475, 1518], 'FDD', F1],
  ['n75', null, [1432, 1517], 'SDL', F1], ['n76', null, [1427, 1432], 'SDL', F1], tdd('n77', 3300, 4200, F1), tdd('n78', 3300, 3800, F1), tdd('n79', 4400, 5000, F1),
  ['n80', [1710, 1785], null, 'SUL', F1], ['n81', [880, 915], null, 'SUL', F1], ['n82', [832, 862], null, 'SUL', F1], ['n83', [703, 748], null, 'SUL', F1], ['n84', [1920, 1980], null, 'SUL', F1], ['n86', [1710, 1780], null, 'SUL', F1],
  ['n85', [698, 716], [728, 746], 'FDD', R18], tdd('n96', 5925, 7125, R18), tdd('n102', 5925, 6425, R18), tdd('n104', 6425, 7125, R18), ['n105', [663, 703], [612, 652], 'FDD', R18], ['n106', [896, 901], [935, 940], 'FDD', R18],
  tdd('n257', 26500, 29500, F2), tdd('n258', 24250, 27500, F2), tdd('n259', 39500, 43500, F2), tdd('n260', 37000, 40000, F2), tdd('n261', 27500, 28350, F2), tdd('n262', 47200, 48200, F2), tdd('n263', 57000, 71000, F2),
].map(([name, ul, dl, duplex, source]) => ({ name, ul, dl, duplex, source, unlicensed: ['n46', 'n96', 'n102', 'n263'].includes(name) }));

// NR channel number (NR-ARFCN) to MHz and back, TS 38.101-1 table 5.4.2.1-1. Below 24.25 GHz only; null outside.
export function nrArfcnToMHz(n) { return !Number.isInteger(n) || n < 0 || n > 2016666 ? null : r3(n < 600000 ? n * 0.005 : 3000 + (n - 600000) * 0.015); }
export function mhzToNrArfcn(mhz) { return !(mhz >= 0 && mhz < 24250) ? null : mhz < 3000 ? Math.round(mhz / 0.005) : 600000 + Math.round((mhz - 3000) / 0.015); }

// ---------- overlap ----------
// Shared spectrum in MHz between two { lowMHz, highMHz } spans. Touching edges share none. A channel of unknown width is a point: 0 MHz, but
// `overlaps` still reports it when its centre lies inside the other span.
export const overlapMHz = (a, b) => Math.max(0, r3(Math.min(a.highMHz, b.highMHz) - Math.max(a.lowMHz, b.lowMHz)));
export const overlaps = (a, b) => (a.lowMHz === a.highMHz ? a.lowMHz > b.lowMHz && a.lowMHz < b.highMHz : b.lowMHz === b.highMHz ? overlaps(b, a) : overlapMHz(a, b) > 0);

// The 20 MHz US Wi-Fi channels (1, 6, 11 at 2.4 GHz; every one, extras included, at 5 and 6 GHz) that share spectrum with a span: { '2.4': [...], '5': [...], '6': [...] }
export function wifiOverlaps(s) {
  return Object.fromEntries(Object.keys(US).map((band) => [band, channelsFor(band, 20, { extra: true }).filter((ch) => overlaps(s, wifiSpan(band, ch))).sort((x, y) => x - y)]));
}
// Channels of a radio that share no spectrum with any of the given Wi-Fi channels ([{ band, ch, widthMHz }]). guardMHz widens each Wi-Fi channel on both sides.
export function clearChannels(id, wifi, { guardMHz = 0 } = {}) {
  const r = radio(id); if (!r) throw new Error(`unknown radio ${id}`);
  const w = wifi.map(({ band, ch, widthMHz = 20 }) => { const s = wifiSpan(band, ch, widthMHz); return { lowMHz: s.lowMHz - guardMHz, highMHz: s.highMHz + guardMHz }; });
  return r.channels.filter((c) => !w.some((x) => overlaps(c, x)));
}
