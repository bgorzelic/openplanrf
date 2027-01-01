// Pure rule engine for the campus design. Same code runs in the browser and in node tests.
// Every rule returns {id, title, status: 'pass'|'warn'|'fail'|'info', detail, offenders: [deviceId]}.
import { apLevels, usesDfs, assignChannels, safeChannels, apTxDbm, peakGain, AP_GAIN, DEFAULT_RF, CCA, POOLS, CLIENT_HEIGHT_M } from '../../engine/src/rf.mjs';
import { regionOf, maxTxDbm } from '../../engine/src/dfs.mjs';
import { DEFAULT_REQ } from './heatmap.js';
import { primaryCoverage } from './coverage-check.js';
export const LIMITS = {
  poePct: 0.9, spareMin: 6, cableMax: 90, cableWarn: 80, cableSlack: 6,
  reuseNear: 16, reuseVertical: 8, // legacy distance radii, no longer used by the reuse rule (it asks the RF engine); kept for the exported interface
  vlanPerAp: 128,
};
const byId = (m) => Object.fromEntries(m.devices.map((d) => [d.id, d]));
const DEPLOYABLE = new Set(['firewall', 'gateway', 'core-switch', 'access-switch', 'ap', 'pdu']);
const cidrRange = (cidr) => {
  const [ip, bitsRaw] = String(cidr).split('/'), parts = ip?.split('.').map(Number), bits = Number(bitsRaw);
  if (parts?.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255) || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  const value = parts.reduce((n, part) => n * 256 + part, 0), size = 2 ** (32 - bits), start = Math.floor(value / size) * size;
  return [start, start + size - 1];
};
const res = (id, title, offenders, ok, detail, warn = false) => ({
  id, title, offenders, status: offenders.length === 0 ? (ok ?? 'pass') : (warn ? 'warn' : 'fail'), detail,
});

export function cableLength(m, link) {
  const d = byId(m), a = d[link.a], b = d[link.b];
  return Math.abs(a.pos[0] - b.pos[0]) + Math.abs(a.pos[2] - b.pos[2]) + Math.abs(a.pos[1] - b.pos[1]) + LIMITS.cableSlack;
}
export function apsOn(m, swId) { return m.links.filter((l) => l.kind === 'cable' && l.b === swId).length; }
// Worst-case PoE draw of one access switch, shared by the PoE rule and the bill of materials so the two cannot disagree.
// Each powered device draws its own `watts` (30 W, 802.3at, when unset); extra PoE ports are budgeted at 30 W.
// A standby cable link (dual uplink, role 'standby') carries no PoE in normal operation, so only primary links count; see failoverLoad for the loss of a switch.
export function poeDraw(m, s) {
  const dev = byId(m);
  return m.links.filter((l) => l.kind === 'cable' && l.role !== 'standby' && l.b === s.id).reduce((x, l) => x + (dev[l.a]?.watts ?? 30), 0) + (s.extra_poe_ports || 0) * 30;
}

// Draw each switch carries if switch `lost` fails: its own load plus every device whose primary uplink is `lost` and whose standby uplink is that switch.
export function failoverLoad(m, lost) {
  const dev = byId(m), load = new Map();
  for (const l of m.links) {
    if (l.kind !== 'cable' || l.role !== 'standby') continue;
    const main = m.links.find((x) => x.a === l.a && x.kind === 'cable' && x.role !== 'standby');
    if (main?.b === lost) load.set(l.b, (load.get(l.b) ?? 0) + (dev[l.a]?.watts ?? 30));
  }
  return load;
}
// The most a profile may send at 5 GHz, dBm: room cells stay quiet for their neighbours; a narrow antenna aimed down at a stand may match the phones it hears.
export const maxTx = (p) => (p.aimed ? DEFAULT_RF.clientTx : 10);
// Access points over the US limit for their 5 GHz channel, and how many have an antenna or a power that can reach it: [{ id, ch, tx, gain, max }].
export function overUsLimit(m, aps, settings, lvl) {
  const { region, assumed } = regionOf(m, settings.region); if (region !== 'US') return null;
  const list = aps.map((a) => { const p = peakGain(a), gain = (typeof p === 'object' ? p?.['5'] : p) ?? AP_GAIN['5']; return { id: a.id, gain, tx: apTxDbm(a, m, '5') + settings.power }; }), near = list.filter((x) => x.gain > 6 || x.tx > 24);
  if (!near.length) return null; const ch = assignChannels(aps, settings, m, lvl);
  return { assumed, count: near.length, over: near.map((x) => ({ ...x, ch: ch.get(x.id) })).filter((x) => x.ch != null).map((x) => ({ ...x, max: maxTxDbm(region, x.ch, settings.width, x.gain) })).filter((x) => x.tx > x.max + 1e-9) };
}
export const w1 = (x) => Math.round(x * 10) / 10; // watts to 0.1: fractional device draw would otherwise print as 408.5999999999998
export function runRules(m, { rf, primary = DEFAULT_REQ.primary, clientH = CLIENT_HEIGHT_M, scenario } = {}) {
  const settings = { ...DEFAULT_RF, ...rf };
  const rfLabel = scenario || (rf ? 'active RF settings' : 'default RF settings');
  const dev = byId(m), out = [];
  const switches = m.devices.filter((d) => d.type === 'access-switch');
  const aps = m.devices.filter((d) => d.type === 'ap');

  const draw = (s) => poeDraw(m, s);
  const poe = switches.filter((s) => draw(s) > s.watts_budget * LIMITS.poePct);
  const worstSw = switches.slice().sort((a, b) => draw(b) / b.watts_budget - draw(a) / a.watts_budget)[0];
  out.push(res('poe', 'PoE budget under 90% per access switch', poe.map((s) => s.id), 'pass',
    poe.length ? `${poe.length} switch(es) over ${LIMITS.poePct * 100}% of budget: ${poe.map((s) => `${s.id} ${w1(draw(s))} W of ${s.watts_budget} W`).join(', ')}`
      : worstSw ? `worst case per-device draw stays under ${LIMITS.poePct * 100}% everywhere; highest ${worstSw.id} ${w1(draw(worstSw))} W of ${worstSw.watts_budget} W (limit ${Math.round(worstSw.watts_budget * LIMITS.poePct)} W)` : 'no access switches'));

  // Dual uplink: losing any one switch must leave the standby switches inside the PoE limit (the spare-port rule below already counts standby ports).
  const standby = m.links.some((l) => l.kind === 'cable' && l.role === 'standby');
  if (standby) {
    const bad = []; for (const lost of switches) for (const [id, extra] of failoverLoad(m, lost.id)) { const t = switches.find((x) => x.id === id); if (t && poeDraw(m, t) + extra > t.watts_budget * LIMITS.poePct) bad.push(`${lost.id} down: ${id}`); }
    out.push(res('failover', 'Losing one switch keeps its standby switches within the PoE limit', bad, 'pass',
      bad.length ? `if a switch fails its devices move to a standby that exceeds ${LIMITS.poePct * 100}% of budget: ${bad.join('; ')}` : 'every single-switch failure leaves the standby switches under the PoE limit', true));
  }
  const ports = switches.filter((s) => apsOn(m, s.id) + s.extra_poe_ports > s.ports - LIMITS.spareMin);
  out.push(res('ports', 'At least 6 spare ports (25%) per access switch', ports.map((s) => s.id), 'pass',
    ports.length ? 'a closet has fewer than 6 spare ports of 24' : 'every access switch keeps 6 or more spare ports'));

  const holder = new Map(), clash = []; // two devices recorded on one port: one of the two cables has nowhere to go
  for (const d of m.devices) {
    const sw = d.closet ?? m.links.find((l) => l.a === d.id && l.kind === 'cable' && l.role !== 'standby')?.b; if (d.port == null || !sw) continue;
    const k = `${sw} port ${d.port}`, first = holder.get(k); if (first) clash.push({ id: d.id, text: `${k}: ${first} and ${d.id}` }); else holder.set(k, d.id);
  }
  out.push(res('portclash', 'Every cabled device has its own switch port', clash.map((c) => c.id), 'pass',
    clash.length ? `${clash.length} device(s) share a port that is already taken: ${clash.slice(0, 3).map((c) => c.text).join('; ')}${clash.length > 3 ? '; ...' : ''}` : 'no port is used twice'));

  const cableRuns = (x) => x.links.filter((l) => l.kind === 'cable');
  const long = m.links.filter((l) => l.kind === 'cable' && cableLength(m, l) > LIMITS.cableMax);
  const near = m.links.filter((l) => l.kind === 'cable' && cableLength(m, l) > LIMITS.cableWarn && cableLength(m, l) <= LIMITS.cableMax);
  out.push(res('cable', 'Cat6A runs 90 m or less (6 m slack added)', long.map((l) => l.a), near.length ? 'warn' : 'pass',
    long.length ? `${long.length} run(s) over 90 m` : near.length ? `${near.length} run(s) over 80 m` : cableRuns(m).length ? 'longest run: ' + Math.ceil(Math.max(...cableRuns(m).map((l) => cableLength(m, l)))) + ' m' : 'no cable runs yet (no APs placed)'));

  const single = switches.filter((s) => m.links.filter((l) => l.kind === 'fiber' && l.a === s.id).length < 2);
  out.push(res('uplinks', 'Two uplinks per access switch', single.map((s) => s.id), 'pass',
    single.length ? 'single uplink: one fibre fault isolates the closet' : 'every access switch has two SFP28 uplinks to core'));

  const wan = (id) => m.links.filter((l) => l.kind === 'wan' && (l.a === id || l.b === id)).map((l) => (l.a === id ? l.b : l.a));
  const fws = m.devices.filter((d) => d.type === 'firewall');
  const shared = fws.filter((f, i) => fws.some((g, j) => j > i && g.campus === f.campus && wan(f.id).some((x) => wan(g.id).includes(x))) || wan(f.id).length === 0);
  out.push(res('ha', 'Each firewall has its own ISP (HA pair rule)', shared.map((f) => f.id), 'pass',
    shared.length ? 'two firewalls share an ISP, or one has none' : `${fws.length} ${fws.length === 1 ? 'firewall uses an independent WAN connection' : 'firewalls use independent WAN connections'}`));

  // Reuse: the RF engine's own contention test. Two APs in one reuse group contend when either hears the other above carrier sense
  // (mean level, selected wall/floor loss and power). Then the channel supply: can the groups get distinct channels?
  const lvl = apLevels(aps, settings, m), bad = [], pairs = [];
  aps.forEach((a, i) => aps.forEach((b, j) => { if (j > i && a.campus === b.campus && a.group === b.group && Math.max(lvl[i][j], lvl[j][i]) >= CCA) { bad.push(a.id, b.id); pairs.push(`${a.id}/${b.id} ${Math.round(Math.max(lvl[i][j], lvl[j][i]))} dBm`); } }));
  if (usesDfs(settings, m)) { // only when the design may use radar channels: does each access point on one have somewhere to go?
    const ch = assignChannels(aps, settings, m, lvl), safe = safeChannels(aps, ch, settings, lvl, regionOf(m, settings.region).region), stuck = [...safe].filter(([, c]) => c == null).map(([id]) => id);
    out.push(res('dfs', 'Every access point on a DFS channel has a channel to move to if it hears radar', stuck, 'pass', stuck.length ? `${stuck.length} of ${safe.size} would go off the air` : `${safe.size} of ${aps.length} access points use DFS channels, each with a safe channel (${rfLabel})`));
  }
  const us = overUsLimit(m, aps, settings, lvl); // only when an antenna over 6 dBi or a high power makes the limit matter
  if (us) { const d1 = (x) => Math.round(x * 10) / 10, n = us.over.length;
    out.push(res('us-power', '5 GHz power with the antenna stays within the US limit for its channel', us.over.map((x) => x.id), 'pass',
      (n ? `${n} over: ${us.over.slice(0, 3).map((x) => `${x.id} sends ${d1(x.tx)} dBm into ${d1(x.gain)} dBi on channel ${x.ch}, limit ${d1(x.max)} dBm`).join('; ')}${n > 3 ? '; ...' : ''}` : `${us.count} access point(s) with an antenna over 6 dBi or more than 24 dBm checked`)
      + `. Based on 47 CFR 15.407${us.assumed ? ', US assumed because the site has no country set' : ''}; a planning check, not a compliance test (${rfLabel})`)); }
  const nGroups = new Set(aps.map((a) => a.group)).size, fits = [[20, false], [20, true], [40, false], [40, true]].filter(([w, d]) => POOLS[w].std.length + (d ? POOLS[w].dfs.length : 0) >= nGroups).map(([w, d]) => `${w} MHz${d ? ' with DFS' : ''}`);
  out.push(res('reuse', `No two APs in one reuse group hear each other above ${CCA} dBm (engine contention test)`, [...new Set(bad)], 'pass',
    (bad.length ? `${pairs.length} same-group pair(s) above carrier sense, they will take turns on air: ${pairs.slice(0, 3).join('; ')}${pairs.length > 3 ? '; ...' : ''}`
      : `${nGroups} reuse groups, none hears itself above carrier sense; distinct channels per group fit ${fits.length ? fits.join(', ') : 'no 5 GHz plan (groups exceed the channel supply)'}`) + ` (${rfLabel}, 5 GHz)`));

  // Coverage: the Plan view's primary requirement at 5 GHz, judged room by room so one uncovered room cannot hide in a site-wide average.
  // A room is flagged when most of it (more than half its floor area) falls short. A warning, not a failure: the levels are predictions.
  // Lift and riser shafts are left out, nobody works in them, and so is an outdoor area marked as having no devices (a pitch, a car park without Wi-Fi).
  const need = primary, cov = aps.length ? primaryCoverage(m, { target: need, rf: settings, clientH }).filter((f) => f.cells) : [], pc = (x) => `${Math.floor(x + 1e-9)}%`;
  const thin = cov.flatMap((f) => f.rooms.filter((r) => r.archetype !== 'shaft' && !r.idle && r.pct < 50).map((r) => ({ ...r, floor: f }))).sort((a, b) => a.pct - b.pct), low = cov.slice().sort((a, b) => a.pct - b.pct)[0];
  const lowest = low ? `lowest floor ${low.key} at ${pc(low.pct)} of its area` : '';
  out.push(res('coverage', `Predicted 5 GHz signal reaches ${need} dBm in most of every room`, thin.map((r) => `room:${r.floor.key} ${r.name}`), low ? 'pass' : 'info',
    !low ? 'nothing to predict yet: it needs rooms and access points'
      : (thin.length ? `${thin.length} room(s) mostly below ${need} dBm: ${thin.slice(0, 3).map((r) => `${r.name} (floor ${r.floor.floor}) ${pc(r.pct)} covered`).join('; ')}${thin.length > 3 ? '; ...' : ''}; ${lowest}`
        : `no room is mostly below it; ${lowest}`) + ` (prediction, ${rfLabel}, receiver ${clientH} m)`, true));

  const nets = (m.subnets || []).map((s) => ({ ...s, range: cidrRange(s.cidr) })), overlap = [], invalid = nets.filter((s) => !s.range);
  nets.forEach((a, i) => nets.slice(i + 1).forEach((b) => { if (a.range && b.range && a.range[0] <= b.range[1] && b.range[0] <= a.range[1]) overlap.push(a, b); }));
  const ipBad = [...new Set([...invalid, ...overlap].map((s) => `${s.campus}-${s.building}`))];
  out.push(res('ip', 'Valid, non-overlapping subnets across all buildings and campuses', ipBad, 'pass',
    invalid.length ? `invalid CIDR: ${invalid.map((s) => s.cidr).join(', ')}` : overlap.length ? 'subnet ranges overlap, so they cannot be routed independently' : `${nets.length} subnets, no overlap`));

  const SAFE6 = ['WPA3-Enterprise', 'WPA3-SAE', 'OWE'];
  const bad6 = m.ssids.filter((s) => s.bands.includes('6') && !SAFE6.includes(s.security));
  out.push(res('ssid6', 'Only explicit WPA3 or OWE security modes are offered on 6 GHz', bad6.map((s) => 'SSID:' + s.name), 'pass',
    bad6.length ? 'a 6 GHz SSID lacks an explicit WPA3-Enterprise, WPA3-SAE or OWE security mode' : 'every 6 GHz SSID declares a WPA3-class security mode; IoT and Guest stay on 2.4 and 5'));

  const iso = m.ssids.filter((s) => (s.vlan_by_group && s.isolation !== 'per-role') || (s.name === 'Guest' && s.isolation !== 'ssid-wide'));
  const wideIso = iso.some((s) => s.isolation === 'ssid-wide');
  out.push(res('isolation', 'School SSID uses per-role isolation (SSID-wide would break casting); Guest is isolated', iso.map((s) => 'SSID:' + s.name), 'pass',
    iso.length ? (wideIso ? 'isolation set per SSID also isolates staff devices and breaks casting' : 'students are not isolated from each other; fallback is a separate Student SSID') : 'students isolated by role, staff can cast, Guest isolated', !wideIso && !iso.some((s) => s.name === 'Guest')));

  const radius = (m.policy?.radius?.servers || []).length;
  out.push(res('radius', 'At least two RADIUS servers (about 600 devices re-authenticate at the bell)', radius >= 2 ? [] : ['RADIUS'], 'pass',
    radius >= 2 ? `${radius} servers across ${Object.keys(m.campuses || {}).length} campus${Object.keys(m.campuses || {}).length === 1 ? '' : 'es'}` : 'a single RADIUS server is a single point of failure for every device'));

  const wide = Object.entries(m.radio || {}).filter(([, p]) => p['5'].width > 20 || p['6'].width > 40 || p['2.4'].width > 20).map(([k]) => 'profile:' + k);
  const wideDesign = wide.length > 0;
  if (rf && settings.width > 20) wide.push(`scenario:${settings.width} MHz on 5 GHz`);
  out.push(res('widths', 'Widths favour reuse: 20 MHz on 2.4 and 5 GHz, 40 MHz or less on 6 GHz', wide, 'pass',
    (wide.length ? 'wider channels leave fewer channels to alternate between rooms' : '20 MHz on 2.4 and 5 GHz, 40 MHz on 6 GHz') + ` (design profiles; ${rfLabel}: ${settings.width} MHz on 5 GHz)`, !wideDesign));

  const loud = Object.entries(m.radio || {}).filter(([, p]) => p['5'].tx > maxTx(p) || p['6'].tx > 10 || p['5'].tx < 5 || p['2.4'].tx > p['5'].tx - 6).map(([k]) => 'profile:' + k);
  const loudDesign = loud.length > 0;
  if (rf && settings.power) for (const [k, p] of Object.entries(m.radio || {})) {
    if (p['5'].tx + settings.power > maxTx(p) || p['5'].tx + settings.power < 5 || p['6'].tx + settings.power > 10) loud.push(`scenario:${k}`);
  }
  out.push(res('power', 'Tx power 5 to 10 dBm at 5 and 6 GHz, 2.4 GHz at least 6 dB lower', loud, 'pass',
    (loud.length ? 'loud cells reach second-ring neighbours that share a channel; quiet ones leave holes' : 'within the design targets; tune in the pilot room') + ` (design profiles; ${rfLabel}: ${settings.power} dB power offset)`, !loudDesign));

  const gw = m.policy?.casting;
  out.push(res('casting', 'Per-room discovery gateway serves staff casting to displays', gw && gw.gateway === 'per-room' && gw.serves.includes('staff') ? [] : ['casting'], 'pass',
    gw && gw.gateway === 'per-room' ? 'staff reach only their own room\'s displays' : 'mDNS does not cross VLANs, so casting fails without a gateway'));

  out.push(res('vlans', 'VLAN count per AP within the 128 limit', m.vlans.length > LIMITS.vlanPerAp ? ['all'] : [], 'pass', `${m.vlans.length} VLANs per AP`));

  const re = /^[NS]-[A-D](\d{1,2})?-(AP|SW|CAM|NVR|SEN)-\d{2,3}$|^[NS]-(FW|CORE|PDU|GW|ISP)-[A-Z0-9]{1,2}$|^DASHBOARD$/;
  const names = m.devices.filter((d) => !re.test(d.id));
  out.push(res('names', 'Device names follow the convention', names.map((d) => d.id), 'pass', names.length ? 'name does not match <campus>-<building><floor>-<type>-<nn>' : 'all names match'));

  const deployable = m.devices.filter((d) => DEPLOYABLE.has(d.type));
  const ztp = deployable.filter((d) => !d.serial || !d.ztp || (d.type === 'ap' && (!d.closet || !d.port || !d.ztp.location || !d.ztp.uplink?.port)));
  out.push(res('ztp', 'Every device is ready to adopt: serial, location, and for APs a closet and port', ztp.map((d) => d.id), 'pass',
    ztp.length ? 'a deployable device cannot be pre-staged: it lacks a serial, config, or required AP location/uplink field' : `${deployable.length} deployable devices have a serial slot and a config`));

  out.push({ id: 'accept', title: 'Acceptance tests defined per AP (speed test, roam, DHCP)', status: 'info', offenders: [], detail: 'planned for turn-up; not run in this mock' });
  return out;
}

// Fault injection: each takes a model copy and breaks one rule so the panel can show it.
export const FAULTS = {
  overload: { label: 'Overload one closet (+16 APs)', apply(m) {
    const sw = m.devices.find((d) => d.id === 'N-A1-SW-01'); sw.extra_poe_ports = 16; } },
  neighbours: { label: 'Give neighbouring APs the same group', apply(m) {
    const aps = m.devices.filter((d) => d.type === 'ap' && d.building === 'A' && d.floor === 1).slice(0, 2); aps.forEach((a) => (a.group = 'A')); } },
  uplink: { label: 'Drop one uplink on a closet', apply(m) {
    const i = m.links.findIndex((l) => l.kind === 'fiber' && l.a === 'N-B2-SW-01'); if (i >= 0) m.links.splice(i, 1); } },
  subnet: { label: 'Reuse one building\'s subnet in another', apply(m) {
    const n = m.subnets.find((s) => s.campus === 'N' && s.vlan === 20 && s.building === 'A'); const s = m.subnets.find((x) => x.vlan === 20 && (x.campus !== 'N' || x.building !== 'A')); s.cidr = n.cidr; } },
  ipsk6: { label: 'Offer iPSK on 6 GHz', apply(m) { m.ssids.find((s) => s.name === 'IoT').bands.push('6'); } },
  ssidIso: { label: 'Turn on SSID-wide isolation for School', apply(m) { m.ssids.find((s) => s.name === 'School').isolation = 'ssid-wide'; } },
  noRoleIso: { label: 'Remove per-role isolation', apply(m) { m.ssids.find((s) => s.name === 'School').isolation = 'none'; } },
  oneRadius: { label: 'Run a single RADIUS server', apply(m) { m.policy.radius.servers = m.policy.radius.servers.slice(0, 1); } },
  wide5: { label: 'Set 5 GHz to 80 MHz', apply(m) { m.radio.classroom['5'].width = 80; } },
  loudTx: { label: 'Run every AP at 20 dBm', apply(m) { for (const p of Object.values(m.radio)) { p['5'].tx = 20; p['6'].tx = 20; } } },
  noGateway: { label: 'Remove the casting gateway', apply(m) { m.policy.casting.gateway = 'none'; } },
  port: { label: 'Leave an AP without a port', apply(m) {
    const aps = m.devices.filter((d) => d.type === 'ap'); const a = aps.filter((d) => d.building === 'D')[0] || aps[aps.length - 1]; a.port = null; a.ztp.uplink.port = null; } },
  longrun: { label: 'Mount an AP far from its closet', apply(m) {
    const aps = m.devices.filter((d) => d.type === 'ap'); const a = aps.filter((d) => d.building === 'C')[0] || aps[aps.length - 1]; a.pos = [a.pos[0] - 62, a.pos[1], a.pos[2] + 30]; } },
};
// The design with one fault in it, as a copy so that Undo can go back; null when the fault does not apply (the devices or SSID it breaks are not in this design, or it is already broken).
export function withFault(model, key) {
  const m = structuredClone(model); try { FAULTS[key].apply(m); } catch { return null; }
  return JSON.stringify(m) === JSON.stringify(model) ? null : m;
}
