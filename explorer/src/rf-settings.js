import { DEFAULT_RF, DEFAULT_FLEET } from '../../engine/src/rf.mjs';
import { DEFAULT_REQ, BANDS, LAYERS, IOT_LAYER } from './heatmap.js';
import { DEFAULT_ROLLOUT } from './rollout.js';

const PLAN_KEYS = ['band', 'layer', 'clientH', 'heardDbm', 'coDbm', 'ssid', 'iotTx', 'iotReq', 'req'];
const pick = (o, keys) => Object.fromEntries(keys.map((key) => [key, o[key]]));
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const range = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const shape = (v, defaults, check) => object(v) && Object.keys(v).length === Object.keys(defaults).length && Object.keys(defaults).every((k) => Object.hasOwn(v, k) && check(v[k], k));
const enums = { width: [20, 40], nss: [1, 2], extSet: ['few', 'most'], paths: ['plan', '3d'], wallMaterial: [DEFAULT_RF.wallMaterial], outdoorEnv: [DEFAULT_RF.outdoorEnv], buildingType: [DEFAULT_RF.buildingType] };
const bounds = { rssi: [-75, -50], ext: [-95, -60], clientTx: [8, 20], wallDb: [2, 12], floorDb: [8, 24], noiseRise: [0, 20], power: [-9, 9], duty: [0.05, 1], belP: [0, 1], shadowDb: [0, 100] };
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
