// Design fingerprint: a SHA-256 digest printed on the report and the BOM CSV, so a document can be matched to the exact design and settings
// that produced it. It covers the whole model, the RF settings (an applied calibration included), the rollout and heatmap settings, and the
// bill-of-materials edits. It identifies the design, not the document: survey results have their own digest (evidenceDigest), and author, title
// and date are labels that neither value covers. Not a signature: it does not prove who made the document.
// The digest is @noble/hashes rather than WebCrypto because crypto.subtle is async and missing on plain http pages, and the app also runs from a file.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { DEFAULT_ROLLOUT } from './rollout.js';
import { DEFAULT_HM, DEFAULT_REQ } from './heatmap.js';

// Raise this when the inputs or their encoding change, so old and new fingerprints never look comparable.
// v1 was the unversioned 8-digit value over device ids and zero-touch records only.
export const FINGERPRINT_VERSION = 'v2';

// JSON with object keys sorted. Array order stays: the engine assigns channels in list order, so it can change results.
export const canonicalJson = (v) => {
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x) ?? 'null').join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().flatMap((k) => { const x = canonicalJson(v[k]); return x === undefined ? [] : [`${JSON.stringify(k)}:${x}`]; }).join(',')}}`;
  return JSON.stringify(v);
};

export const sha256Hex = (text) => bytesToHex(sha256(utf8ToBytes(text)));

export function designFingerprint(model, { rf = {}, rollout = {}, heatmap = {}, bomEdits = [] } = {}) {
  const { preset, ...rfSettings } = { ...DEFAULT_RF, ...rf }; // preset is the display name of the settings, not a setting
  const manifest = {
    model, rf: rfSettings, rollout: { ...DEFAULT_ROLLOUT, ...rollout }, heatmap: { ...DEFAULT_HM, ...heatmap, req: { ...DEFAULT_REQ, ...heatmap.req } }, // filled in the way the report does it
    bomEdits: [...bomEdits].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
  };
  return `${FINGERPRINT_VERSION}-${sha256Hex(canonicalJson(manifest))}`;
}

// Digest of the survey evidence in a report: the results as printed (summary, readings, rejected rows, file name, map sources) together with the
// fingerprint of the design they were compared with. Kept apart so two designs can be compared whatever was surveyed. null when there is no survey.
export const EVIDENCE_VERSION = 'e1';
export const evidenceDigest = (model, o = {}) => (o.outdoorSurvey ? `${EVIDENCE_VERSION}-${sha256Hex(canonicalJson({ design: designFingerprint(model, o), outdoorSurvey: o.outdoorSurvey }))}` : null);
