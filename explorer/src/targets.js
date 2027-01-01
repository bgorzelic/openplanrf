// Ready-made targets for the Coverage step. A target sets the requirements the map, the checks, the fixes and the report already read, so nothing
// new is saved with a project: the choice shown is worked out from the values, and moving a slider makes it Custom. Pure and DOM-free.
// Sources read 2026-12-26. They are design rules from equipment makers, not limits set by a standard, and signal is only part of a voice design.
import { DEFAULT_REQ, LOCATE } from './heatmap.js';

export const TARGETS = [
  { id: 'data', name: 'General data', layer: 'primary', req: DEFAULT_REQ,
    note: `${DEFAULT_REQ.primary} dBm from the best access point and ${DEFAULT_REQ.secondary} dBm from a second one.` },
  // -65 dBm and 25 dB: https://pubs.vocera.com/solution/vig/production/docs/vig_vig_wlan_guide.pdf and Zebra's voice guide, https://docs.zebra.com/us/en/mobile-computers/software/bpg-voice-depoly-cisco-wlan-infrastructure/c-voice-network-settings-and-device-rf-characteristics/r-cisco-extreme-recommended-environment.html
  // -67 dBm for the second access point: the voice cell edge in https://www.cisco.com/en/US/docs/solutions/Enterprise/Mobility/emob30dg/Voice.html. Vocera asks for two at -65.
  { id: 'voice', name: 'Voice handsets', layer: 'primary', req: { primary: -65, secondary: -67, snr: 25, maxCochannel: 2 },
    note: 'Two makers of voice devices ask for -65 dBm and 25 dB SNR. The second access point, for roaming, is at -67 dBm, a published voice cell edge; one maker asks for two at -65. Check the guide for your handset.' },
  // https://www3-realm.cisco.com/en/US/docs/solutions/Enterprise/Mobility/wifich5.html
  { id: 'track', name: 'Asset tracking', layer: 'locate', req: null,
    note: `Placing a tag needs access points around it, not only signal: one within ${Math.round(LOCATE.rangeM)} m that hears it at ${LOCATE.heardDbm} dBm or better in at least ${LOCATE.directions} of four directions. The signal requirements stay as they were.` },
];
export const targetById = (id) => TARGETS.find((t) => t.id === id) ?? null;
// The target the current values amount to, or null when they match none (Custom).
export function targetOf(req, layer) {
  if (layer === 'locate') return targetById('track');
  return TARGETS.find((t) => t.req && Object.keys(DEFAULT_REQ).every((k) => t.req[k] === req[k])) ?? null;
}
