// PHY and link-budget layer for 802.11ac (VHT, Wi-Fi 5), 802.11ax (HE, Wi-Fi 6/6E) and 802.11be (EHT, Wi-Fi 7). Pure functions.
// Rate = N_SD x N_BPSCS x R x N_SS / T_sym, T_sym = 12.8 us + GI (HE/EHT) or 3.2 us + GI (VHT)   (OFDMA-less single-user rate)
export const MCS = [ // [modulation, bits per subcarrier, code rate, minimum receive sensitivity at 20 MHz (dBm), standard]
  ['BPSK', 1, 1 / 2, -82, 'HE'], ['QPSK', 2, 1 / 2, -79, 'HE'], ['QPSK', 2, 3 / 4, -77, 'HE'], ['16-QAM', 4, 1 / 2, -74, 'HE'], ['16-QAM', 4, 3 / 4, -70, 'HE'],
  ['64-QAM', 6, 2 / 3, -66, 'HE'], ['64-QAM', 6, 3 / 4, -65, 'HE'], ['64-QAM', 6, 5 / 6, -64, 'HE'], ['256-QAM', 8, 3 / 4, -59, 'HE'], ['256-QAM', 8, 5 / 6, -57, 'HE'],
  ['1024-QAM', 10, 3 / 4, -54, 'HE'], ['1024-QAM', 10, 5 / 6, -52, 'HE'],
  ['4096-QAM', 12, 3 / 4, -49, 'EHT'], ['4096-QAM', 12, 5 / 6, -46, 'EHT'], // EHT: IEEE 802.11-24/2043r0 (MCS set identical to 802.11be); was -47 until 2026-12-03
];
export const N_SD = { 20: 234, 40: 468, 80: 980, 160: 1960, 320: 3920 }; // data subcarriers (HE/EHT)
export const N_SD_VHT = { 20: 52, 40: 108, 80: 234, 160: 468 }; // data subcarriers (VHT, IEEE 802.11ac)
export const NOISE_FIGURE_DB = 7; // typical client receiver; an assumption, change per device

export function thermalNoiseDbm(widthMHz, nf = NOISE_FIGURE_DB) { return -174 + 10 * Math.log10(widthMHz * 1e6) + nf; }

// VHT leaves some (width, streams, MCS) combinations undefined (802.11-2020 clause 21.5): at 20 MHz MCS9 is valid only at 3 or 6 streams;
// 80 MHz drops MCS6 at 3 and 7 streams and MCS9 at 6 streams; 160 MHz drops MCS9 at 3 streams. HE and EHT define every combination.
// Same rule as engine/rf-kernel/src/wlan/vht.rs; both are checked against engine/rf-kernel/fixtures/phy-golden.json.
export function vhtValid(widthMHz, nss, mcs) {
  if (widthMHz === 20 && mcs === 9) return nss === 3 || nss === 6;
  if (widthMHz === 80) return !((mcs === 6 && (nss === 3 || nss === 7)) || (mcs === 9 && nss === 6));
  if (widthMHz === 160) return !(mcs === 9 && nss === 3);
  return true;
}
export const mcsValid = (std, widthMHz, nss, mcs) => std !== 'ac' || vhtValid(widthMHz, nss, mcs);

// Highest MCS a standard allows: VHT stops at MCS9 (and at 20 MHz MCS9 needs 3 or 6 streams), HE at 11, EHT at 13.
export function stdMaxMcs(std = 'ax', widthMHz = 20, nss = 1) { return std === 'ac' ? (widthMHz === 20 && nss % 3 !== 0 ? 8 : 9) : std === 'be' ? 13 : 11; }

export function phyRateMbps(mcs, { widthMHz = 20, nss = 1, gi = 0.8, std = 'ax' } = {}) {
  const [, bits, r] = MCS[mcs];
  return std === 'ac' ? (N_SD_VHT[widthMHz] * bits * r * nss) / (3.2 + gi) : (N_SD[widthMHz] * bits * r * nss) / (12.8 + gi);
}

// Highest MCS whose sensitivity (widened by 3 dB per doubling of width) is met. margin = how far a real client beats the spec minimum (assumption).
export function maxMcs(rssiDbm, { widthMHz = 20, margin = 0, ehtOk = false } = {}) {
  const widen = 3 * Math.log2(widthMHz / 20); let best = -1;
  MCS.forEach(([, , , sens, std], i) => { if ((std === 'HE' || ehtOk) && rssiDbm + margin >= sens + widen) best = i; });
  return best;
}

// Required SINR per MCS: the spec sensitivity minus the reference floor it implies in this model (thermal noise at the width with NF 7 dB,
// -94 dBm at 20 MHz), less the margin a real client beats the spec by. Sensitivity and floor both widen 3 dB per doubling, so the table is
// width-independent. With NF 7 and no interference, selecting by SINR gives exactly the MCS that maxMcs(rssi) gives; any rise in noise or
// interference can only lower it.
export const REF_FLOOR_20 = thermalNoiseDbm(20, NOISE_FIGURE_DB);
export const reqSinrDb = (mcs, margin = 0) => MCS[mcs][3] - REF_FLOOR_20 - margin;
export function mcsForSinr(sinrDb, { margin = 0, std = 'ax', widthMHz = 20, nss = 1, ehtOk = std === 'be' } = {}) {
  const cap = Math.min(stdMaxMcs(std, widthMHz, nss), ehtOk ? 13 : 11); let best = -1;
  for (let i = 0; i <= cap; i++) if (sinrDb >= reqSinrDb(i, margin) && mcsValid(std, widthMHz, nss, i)) best = i;
  return best;
}

export function mixedUsableMbps(phy, efficiency = 0.65) { return phy * efficiency; } // MAC overhead, ack, contention; assumption

// One-stop link report for a client at a given signal and a list of interferer powers (dBm, already weighted or rejected by the caller).
export function linkReport({ rssi, widthMHz = 20, nss = 2, gi = 0.8, interferersDbm = [], margin = 0, ehtOk = false, nf = NOISE_FIGURE_DB, std = ehtOk ? 'be' : 'ax' }) {
  const noise = thermalNoiseDbm(widthMHz, nf), snr = rssi - noise;
  const mw = (d) => 10 ** (d / 10), denom = mw(noise) + interferersDbm.reduce((s, x) => s + mw(x), 0), sinr = rssi - 10 * Math.log10(denom);
  const o = { margin, std, widthMHz, nss, ehtOk: ehtOk || std === 'be' }, mcs = mcsForSinr(snr, o), mcsSinr = mcsForSinr(sinr, o);
  const phy = mcsSinr >= 0 ? phyRateMbps(mcsSinr, { widthMHz, nss, gi, std }) : 0;
  return { noiseDbm: noise, snrDb: snr, sinrDb: sinr, mcsNoiseOnly: mcs, mcs: mcsSinr, modulation: mcsSinr >= 0 ? MCS[mcsSinr][0] + ' ' + (MCS[mcsSinr][2] === 5 / 6 ? '5/6' : MCS[mcsSinr][2] === 3 / 4 ? '3/4' : MCS[mcsSinr][2] === 2 / 3 ? '2/3' : '1/2') : 'none', phyMbps: phy, usableMbps: mixedUsableMbps(phy) };
}

// Adjacent-channel rejection. IEEE 802.11-2020 clause 21.3.18 (VHT receiver), Table 21-25 "minimum required adjacent and nonadjacent channel
// rejection levels" (recalled from the standard, verify the table before quoting): adjacent 16 13 11 8 4 0 -1 -2 -7 -9 dB and nonadjacent
// 32 29 27 24 20 16 15 14 9 7 dB for MCS0-9, measured with the wanted signal 3 dB above sensitivity. ACR + sensitivity is -66 dBm
// (adjacent) and -50 dBm (nonadjacent) at every MCS, so the table encodes one MCS-independent attenuation. In this model's frame
// (required SINR = sensitivity - (-94 dBm) - margin) that is 3 + ACR + reqSinr: 25 dB adjacent, 41 dB two or more channels away at the
// default 6 dB margin. A minimum-compliant receiver: real ones reject more, so this is conservative.
export const ACR_VHT = { adjacent: [16, 13, 11, 8, 4, 0, -1, -2, -7, -9], nonadjacent: [32, 29, 27, 24, 20, 16, 15, 14, 9, 7] };
export function aciRejectionDb(stepsApart, margin = 6) {
  if (stepsApart <= 0) return 0;
  const t = stepsApart === 1 ? ACR_VHT.adjacent : ACR_VHT.nonadjacent;
  return 3 + t[0] + reqSinrDb(0, margin);
}

// Airtime load of a cell: clients x demand against usable capacity. Above about 50 percent a cell is struggling (assumption, a common design rule of thumb).
export function airtimeLoad({ clients, perClientMbps, usableMbps }) { return usableMbps > 0 ? (clients * perClientMbps) / usableMbps : Infinity; }

// Client classes: what a client can use. A 2x2 AP serves at most min(AP streams, client streams).
export const CLIENT_CLASSES = {
  'Wi-Fi 5 (11ac)': { bands: ['5'], maxMcs: 9, maxWidth: 160, eht: false, std: 'ac' },
  'Wi-Fi 6 (11ax)': { bands: ['2.4', '5'], maxMcs: 11, maxWidth: 160, eht: false, std: 'ax' },
  'Wi-Fi 6E (11ax, 6 GHz)': { bands: ['2.4', '5', '6'], maxMcs: 11, maxWidth: 160, eht: false, std: 'ax' },
  'Wi-Fi 7 (11be)': { bands: ['2.4', '5', '6'], maxMcs: 13, maxWidth: 320, eht: true, std: 'be' },
};
export function clientLink(cls, { band, rssi, widthMHz, nss, margin = 0 }) {
  const c = CLIENT_CLASSES[cls]; if (!c.bands.includes(band)) return { supported: false, reason: `${cls} cannot use ${band} GHz` };
  const w = Math.min(widthMHz, c.maxWidth); let m = maxMcs(rssi, { widthMHz: w, margin, ehtOk: c.eht }); m = Math.min(m, c.maxMcs, stdMaxMcs(c.std, w, nss));
  while (m > 0 && !mcsValid(c.std, w, nss, m)) m--;
  return { supported: true, widthMHz: w, mcs: m, phyMbps: m >= 0 ? phyRateMbps(m, { widthMHz: w, nss, std: c.std }) : 0 };
}
