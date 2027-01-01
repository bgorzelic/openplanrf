import { DEFAULT_RF, DEFAULT_FLEET, CLIENT_HEIGHT_M } from '../../engine/src/rf.mjs';
import { DEFAULT_REQ, DEFAULT_IOT, BANDS, LAYERS, IOT_LAYER } from './heatmap.js';
import { DEFAULT_ROLLOUT } from './rollout.js';

const PLAN_KEYS = ['band', 'layer', 'clientH', 'heardDbm', 'coDbm', 'ssid', 'iotTx', 'iotReq', 'req'];
const pick = (o, keys) => Object.fromEntries(keys.map((key) => [key, o[key]]));
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const range = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const shape = (v, defaults, check) => object(v) && Object.keys(v).length === Object.keys(defaults).length && Object.keys(defaults).every((k) => Object.hasOwn(v, k) && check(v[k], k));
const enums = { width: [20, 40], nss: [1, 2], extSet: ['few', 'most'], paths: ['plan', '3d'], wallMaterial: [DEFAULT_RF.wallMaterial], outdoorEnv: [DEFAULT_RF.outdoorEnv], buildingType: [DEFAULT_RF.buildingType] };
const bounds = { rssi: [-75, -50], ext: [-95, -60], clientTx: [8, 20], wallDb: [2, 12], floorDb: [8, 24], noiseRise: [0, 20], power: [-9, 9], duty: [0.05, 1], belP: [0, 1], shadowDb: [0, 100] };
const DEFAULT_PLAN = { band: '5', layer: 'primary', clientH: CLIENT_HEIGHT_M, heardDbm: -75, coDbm: -82, ssid: '', iotTx: DEFAULT_IOT.txDbm, iotReq: DEFAULT_IOT.reqDbm, req: DEFAULT_REQ }; // what the Plan view starts with (HM in app.js)
export const validRfValue = (value, key) => {
  if (enums[key]) return enums[key].includes(value);
  if (bounds[key]) return range(value, ...bounds[key]);
  if (key === 'fleet') return value === null || (object(value) && range(value.sixShare, 0, 1) && shape(value.shares, DEFAULT_FLEET.shares, (v) => range(v, 0, 1)));
  if (key === 'demand' || key === 'edgeTarget') return value === null; // no workspace control exposes these engine-only overrides
  return typeof value === 'boolean' && typeof DEFAULT_RF[key] === 'boolean';
};
export function captureRfSettings(preset, rf, plan, rollout) {
  return structuredClone({ version: 1, preset, rf: pick(rf, Object.keys(DEFAULT_RF)), plan: pick(plan, PLAN_KEYS), rollout: pick(rollout, Object.keys(DEFAULT_ROLLOUT)) });
}
export function validRfSettings(v) {
  if (!object(v) || v.version !== 1 || !['baseline', 'hd', 'cap', 'test', 'crowd', 'radar', 'block'].includes(v.preset) || !shape(v.rf, DEFAULT_RF, validRfValue)) return false;
  const p = v.plan;
  return object(p) && Object.keys(p).length === PLAN_KEYS.length && BANDS.includes(p.band) && [...LAYERS, IOT_LAYER].some((l) => l.id === p.layer)
    && typeof p.ssid === 'string' && range(p.clientH, 0.3, 3.5) && range(p.heardDbm, -90, -60) && range(p.coDbm, -95, -70) && range(p.iotTx, 0, 20) && range(p.iotReq, -85, -55)
    && shape(p.req, DEFAULT_REQ, (n, k) => range(n, ...({ primary: [-80, -55], secondary: [-85, -60], snr: [10, 40], maxCochannel: [0, 5] }[k])))
    && shape(v.rollout, DEFAULT_ROLLOUT, (n, k) => (k !== 'closetsAtOnce' || Number.isSafeInteger(n)) && range(n, ['comparisonSeconds', 'mutationsPerMin', 'uplinkMbps'].includes(k) ? 0.0001 : 0, k === 'headroom' ? 1 : Number.MAX_SAFE_INTEGER));
}
// Settings saved by another version, made to fit this one: a setting it did not have yet gets its default, and one this version does not have is left out. null when a value cannot be used.
export function readRfSettings(v) {
  if (!object(v) || !object(v.rf) || !object(v.plan) || !object(v.plan.req) || !object(v.rollout)) return null;
  const fill = (defaults, o) => pick({ ...defaults, ...o }, Object.keys(defaults)), plan = { ...fill(DEFAULT_PLAN, v.plan), req: fill(DEFAULT_REQ, v.plan.req) };
  const out = structuredClone({ version: v.version, preset: v.preset, rf: fill(DEFAULT_RF, v.rf), plan, rollout: fill(DEFAULT_ROLLOUT, v.rollout) });
  return validRfSettings(out) ? out : null;
}
