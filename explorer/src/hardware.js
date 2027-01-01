// Reference profiles: vendor-neutral placeholders with typical figures, not products. Replace with your vendor's datasheet (phase 2: vendor profiles).
// One table for the device drawer and the bill of materials, so both describe a model the same way.
import { AP_SPECS } from './ap-models.js';
export const SPECS = {
  ...AP_SPECS, // real models, each with its source
  'REF-AP': 'Reference AP: Wi-Fi 7, 2x2:2 tri-band, 2.4 GHz at 20 MHz, 6 GHz low-power indoor, 2.5GbE, PoE+ (30 W). Typical values, an assumption.',
  'REF-AP-OUTDOOR': 'Reference outdoor AP profile: vendor-neutral planning placeholder for weather-exposed mounting and outdoor coverage. Antenna pattern, transmit power, supported bands, enclosure rating and environmental limits are unverified assumptions; replace with a sourced product profile before deployment.',
  'REF-ACCESS-24': 'Reference access switch: 24 x 2.5GbE, 802.3bt, 720 W PoE budget, 6 x SFP28 uplinks. Typical values, an assumption.',
  'REF-CORE-48': 'Reference core switch: 48 x 2.5GbE, 6 x SFP28. Typical values, an assumption.',
  'REF-FW': 'Reference firewall pair: HA with config sync; each firewall on its own ISP.',
  'REF-5G': 'Reference 5G backup gateway: 2 x 2.5GbE, powered over PoE.',
  'REF-CAM': 'Reference PoE camera: 802.3af, 1 x 100M, ceiling mount. Typical draw 15.4 W (the port class limit), an assumption.',
  'REF-NVR': 'Reference NVR: 1 x 1GbE network recorder, powered over PoE in this design at 15.4 W (the port class limit), an assumption.',
  'REF-SEN': 'Reference wired sensor: 1 x 100M, 802.3af PD, 5 W. Typical value, an assumption.',
  PDU: 'Reference PDU: 1U, 6 outlets, per-outlet power cycling.',
};
