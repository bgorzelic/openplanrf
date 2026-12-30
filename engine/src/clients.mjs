// Client radio classes for school capacity models. Every row is sourced; src is 'V' (read on the page) or 'S' (search snippet only).
// std: PHY generation the radio uses for rate tables ('ac' VHT, 'ax' HE, 'be' EHT), from the same product pages. 'null' means not found publicly. Accessed 2026-10-30. Chromebook model-to-chipset mappings are retailer-level at best: confirm against the real fleet inventory.
export const CLIENT_RADIOS = [
  { id: 'intel-ax200-201', std: 'ax', name: 'Intel AX200/AX201 (Wi-Fi 6)', streams: 2, maxWidth: 160, sixGhz: false, roam11kvr: true, src: 'V', url: 'https://www.intel.com/content/www/us/en/products/details/wireless/wi-fi-6-series/products.html' },
  { id: 'intel-ax203', std: 'ax', name: 'Intel AX203 (Wi-Fi 6)', streams: 2, maxWidth: 80, sixGhz: false, roam11kvr: null, src: 'V', url: 'https://www.intel.com/content/www/us/en/products/sku/229220/intel-wifi-6-ax203/specifications.html', note: 'Dell Chromebook 3120 lists AX203 (V, dell.com/en-ie)' },
  { id: 'intel-ax210-211', std: 'ax', name: 'Intel AX210/AX211 (Wi-Fi 6E)', streams: 2, maxWidth: 160, sixGhz: true, roam11kvr: true, src: 'V', url: 'https://www.intel.com/content/www/us/en/support/articles/000102258.html' },
  { id: 'intel-be200', std: 'be', name: 'Intel BE200 (Wi-Fi 7)', streams: 2, maxWidth: 320, sixGhz: true, roam11kvr: true, src: 'V', url: 'https://www.intel.com/content/www/us/en/products/sku/230078/intel-wifi-7-be200/specifications.html' },
  { id: 'mt7921', std: 'ax', name: 'MediaTek MT7921 (Wi-Fi 6)', streams: 2, maxWidth: 80, sixGhz: false, roam11kvr: null, src: 'S', url: 'https://i.mediatek.com/hubfs/MediaTek%20Assets/Pdfs/Genio%20Documents/MT7921LEN-Product_Brief_202308.pdf' },
  { id: 'qca6174a', std: 'ac', name: 'Qualcomm QCA6174A (Wi-Fi 5)', streams: 2, maxWidth: 80, sixGhz: false, roam11kvr: null, src: 'S', url: 'https://www.qualcomm.com/products/technology/wi-fi/qca6174a' },
  { id: 'ipad-wifi5', std: 'ac', name: 'iPad 8th/9th gen (Wi-Fi 5)', streams: 2, maxWidth: 80, sixGhz: false, roam11kvr: true, src: 'V', url: 'https://support.apple.com/en-ie/guide/deployment/dep268652e6c/web' },
  { id: 'ipad-wifi6', std: 'ax', name: 'iPad 10th gen, Air 4, mini 6 (Wi-Fi 6)', streams: 2, maxWidth: 80, sixGhz: false, roam11kvr: true, src: 'V', url: 'https://support.apple.com/en-ie/guide/deployment/dep268652e6c/web' },
  { id: 'ipad-wifi6e', std: 'ax', name: 'iPad Air M2/M3, Pro M4 (Wi-Fi 6E)', streams: 2, maxWidth: 160, sixGhz: true, roam11kvr: true, src: 'V', url: 'https://support.apple.com/en-ie/guide/deployment/dep268652e6c/web' },
  { id: 'chromecast', std: 'ac', name: 'Chromecast / Google TV (802.11ac)', streams: 1, maxWidth: 80, sixGhz: false, roam11kvr: null, src: 'V', url: 'https://support.google.com/chromecast/answer/3046409', note: 'Ultra is 1x2 MISO' },
];
// Typical client transmit power, dBm. Old (2015-16) figures from Hejnar (HPE, Wi-Fi Trek 2016, V): laptop about 15, old iPad 11, newer iPad 17, Android 10-11. AP indoor over 23.
export const CLIENT_TX_DBM = { low: 10, typical: 14, high: 17 };
// Roaming facts, V: Apple roam scan starts at -70 dBm (iOS/iPadOS), -75 on Mac; candidate must be 8 dB stronger when transmitting, 12 dB when idle. Source: support.apple.com/guide/deployment/wi-fi-roaming-support-dep98f116c0f/web (2024-09-25).
export const APPLE_ROAM = { scanStartDbm: -70, candidateDbActive: 8, candidateDbIdle: 12 };
