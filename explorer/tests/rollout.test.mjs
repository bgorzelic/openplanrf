import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { planRollout, DEFAULT_ROLLOUT, API_LIMITS } from '../src/rollout.js';

const m = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'model.json'), 'utf8'));
const plan = (o) => planRollout(m, o);

test('every device with a serial is in exactly one wave', () => {
  const ids = plan().waves.flatMap((w) => w.devices), want = m.devices.filter((d) => d.serial).map((d) => d.id);
  assert.equal(ids.length, new Set(ids).size); assert.deepEqual([...ids].sort(), want.sort());
});
test('tiers go in dependency order: firewalls, core, access switches, then APs', () => {
  const type = Object.fromEntries(m.devices.map((d) => [d.id, d.type])), r = { firewall: 0, gateway: 0, 'core-switch': 1, pdu: 1, 'access-switch': 2, ap: 3 };
  const seq = plan().waves.flatMap((w) => w.devices.map((id) => r[type[id]]));
  assert.deepEqual(seq, [...seq].sort((a, b) => a - b));
});
test('the explicit completion target can exceed circuit capacity; planned waves stay inside headroom', () => {
  const r = plan(); assert.ok(r.targetCircuitRatio > 1);
  for (const w of r.waves) { const mbps = (w.devices.length * (r.params.imageMB * 8)) / w.seconds; assert.ok(mbps <= r.params.wanMbps * r.params.headroom + 1e-6, w.label); }
});
test('completion-target bandwidth is derived from the configured duration and is not labelled demand', () => {
  const a = plan({ comparisonSeconds: 60 }), b = plan({ comparisonSeconds: 120 });
  assert.ok(Math.abs(a.targetMbps / 2 - b.targetMbps) < 1e-9);
  assert.ok(Math.abs(a.targetCircuitRatio - a.targetMbps / a.params.wanMbps) < 1e-9);
});
test('a bigger circuit shortens the rollout; a smaller headroom lengthens it', () => {
  assert.ok(plan({ wanMbps: 10000 }).totalSeconds < plan().totalSeconds);
  assert.ok(plan({ headroom: 0.2 }).totalSeconds > plan().totalSeconds);
});
test('API minutes follow from the org-level mutation count at the documented 60 per minute; per-device steps are counted separately', () => {
  const r = plan(); assert.equal(r.mutationMinutes, Math.ceil(r.mutations / API_LIMITS.mutationsPerMin));
  assert.equal(r.mutations, m.ssids.length + m.vlans.length + 8); assert.ok(r.deviceSteps >= 2 * r.devices, 'at least claim and place per device');
  assert.doesNotMatch(r.steps.api.what, /radio profile/i);
  assert.equal(r.steps.api.count, r.mutations); assert.equal(r.steps.ui.count, r.deviceSteps);
});
test('total time equals each wave\'s devices times image bits over its budget', () => {
  const r = plan(), bits = (r.params.imageMB * 8 + (r.params.configKB * 8) / 1000) * 1e6, budget = r.params.wanMbps * r.params.headroom * 1e6;
  for (const w of r.waves.filter((x) => x.limit === 'WAN')) assert.ok(Math.abs(w.seconds - (w.devices.length * bits) / budget) < 1e-6, w.label);
  const N = r.waves.reduce((x, w) => x + w.devices.length, 0); if (r.waves.every((w) => w.limit === 'WAN')) assert.ok(Math.abs(r.totalSeconds - (N * bits) / budget) < 1e-6);
});
test('edge cases: no APs and a zero WAN do not throw, and every device still lands in a wave', () => {
  const noAp = planRollout({ ...m, devices: m.devices.filter((d) => d.type !== 'ap') }); assert.ok(noAp.waves.every((w) => !w.devices.some((id) => id.includes('-AP-'))));
  const z = plan({ wanMbps: 0 }); assert.equal(z.totalSeconds, Infinity); assert.equal(z.waves.flatMap((w) => w.devices).length, m.devices.filter((d) => d.serial).length);
  assert.equal(planRollout({ devices: [], links: [] }).totalSeconds, 0);
});
test('defaults are labelled assumptions with sane values', () => assert.ok(DEFAULT_ROLLOUT.headroom > 0 && DEFAULT_ROLLOUT.headroom < 1));
