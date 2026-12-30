// Rollout planner: order and pace a first push so no link is saturated.
// Sizes and uplink speeds are assumptions (firmware image size and first-boot behaviour vary by vendor). The API limits are an example
// (60 mutations/min, 1000 requests/min per key); set your platform's documented limits.
export const DEFAULT_ROLLOUT = {
  imageMB: 400, // assumption: NOS image each device pulls
  configKB: 200, // assumption
  wanMbps: 1000, // assumption: school internet circuit
  uplinkMbps: 10000, // assumption: access-switch uplink
  headroom: 0.4, // never plan above this share of any link, so classes and the first-boot DHCP/DNS still work
  closetsAtOnce: 0, // 0 = derive from the WAN budget
  comparisonSeconds: 60, // comparison target only: bandwidth needed to finish every download inside this time
  mutationsPerMin: 60,
};
export const API_LIMITS = { mutationsPerMin: 60, requestsPerMin: 1000 };

const tier = (d) => ({ firewall: 0, gateway: 0, 'core-switch': 1, pdu: 1, 'access-switch': 2, ap: 3 })[d.type] ?? 4;

// Each device pulls the image once. The shared bottlenecks are the WAN and each closet's uplink.
export function planRollout(model, o = {}) {
  const p = { ...DEFAULT_ROLLOUT, ...o }, bits = (p.imageMB * 8 + (p.configKB * 8) / 1000) * 1e6;
  const devs = model.devices.filter((d) => d.serial);
  const closetOf = (d) => (d.type === 'ap' ? model.links.find((l) => (l.a === d.id || l.b === d.id) && l.kind === 'cable') : null);
  const swOf = (d) => { const l = closetOf(d); return l ? (l.a === d.id ? l.b : l.a) : d.id; };
  const wanBudget = p.wanMbps * p.headroom, uplinkBudget = p.uplinkMbps * p.headroom;
  const infra = devs.filter((d) => tier(d) < 3).sort((a, b) => tier(a) - tier(b));
  const aps = devs.filter((d) => d.type === 'ap'), byClosetMap = {};
  aps.forEach((d) => (byClosetMap[swOf(d)] ||= []).push(d));
  const closets = Object.entries(byClosetMap).sort((a, b) => b[1].length - a[1].length);
  const secs = (n, mbps) => (n * bits) / (mbps * 1e6);
  const waves = [];
  // infrastructure first, one tier per wave, paced by the WAN budget
  for (const t of [0, 1, 2]) { const g = infra.filter((d) => tier(d) === t); if (g.length) waves.push({ label: ['Firewalls and gateway', 'Core and PDU', 'Access switches'][t], devices: g.map((d) => d.id), closets: [], seconds: secs(g.length, wanBudget), limit: 'WAN' }); }
  // APs: every closet pulls through its own uplink and all of them share the WAN, so closets run together only while the WAN budget holds
  const perClosetMbps = Math.min(uplinkBudget, wanBudget), atOnce = p.closetsAtOnce || (perClosetMbps > 0 ? Math.max(1, Math.floor(wanBudget / perClosetMbps)) : 1); // no WAN: one closet per wave, infinite time
  for (let i = 0; i < closets.length; i += atOnce) {
    const grp = closets.slice(i, i + atOnce), n = grp.reduce((s, [, a]) => s + a.length, 0), mbps = Math.min(wanBudget, grp.length * uplinkBudget);
    waves.push({ label: `APs, closet ${grp.map(([k]) => k.replace(/^[A-Z]+-|-SW-\d+$/g, '')).join(', ')}`, devices: grp.flatMap(([, a]) => a.map((d) => d.id)), closets: grp.map(([k]) => k), seconds: secs(n, mbps), limit: mbps >= wanBudget ? 'WAN' : 'uplink' });
  }
  const total = devs.length;
  const targetMbps = p.comparisonSeconds > 0 ? (devs.length * bits) / p.comparisonSeconds / 1e6 : Infinity;
  // Org-level settings with documented public mutations: one per SSID, one per VLAN and an assumed eight firewall rules.
  // Radio-profile writes are not counted because no public mutation was found in the reviewed schema.
  const mutations = (model.ssids?.length || 0) + (model.vlans?.length || 0) + 8;
  // Per-device steps, counted honestly: claim the serial to the network, name and place it, then for an AP set its radio profile and channel
  // group, for a switch its port profiles. The public API documents no device-claim or serial-assignment mutation, so claiming is a UI
  // step (an assumption to recheck against your platform's API); the rest are counted as UI steps too until an API mutation is documented.
  const stepsOf = (d) => 2 + (d.type === 'ap' ? 2 : d.type === 'access-switch' ? 1 : 0);
  const deviceSteps = devs.reduce((x, d) => x + stepsOf(d), 0);
  return { params: p, waves, totalSeconds: waves.reduce((s, w) => s + w.seconds, 0), targetMbps, targetCircuitRatio: p.wanMbps > 0 ? targetMbps / p.wanMbps : Infinity, devices: total, mutations, mutationMinutes: Math.ceil(mutations / API_LIMITS.mutationsPerMin),
    deviceSteps, steps: { api: { count: mutations, what: 'SSIDs, VLANs and firewall rules (documented mutation classes; rule count assumed)' }, ui: { count: deviceSteps, what: 'claim serial, name and place, radio or port profile per device (no documented device mutation)' } } };
}
