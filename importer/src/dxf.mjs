// Minimal ASCII DXF reader (own code, no dependency). Reads HEADER units, TABLES/LAYER, BLOCKS and ENTITIES:
// LINE, LWPOLYLINE (widths, bulges, closed), POLYLINE+VERTEX, ARC, CIRCLE, INSERT (blocks expanded, nested to a depth limit),
// TEXT and MTEXT. Output coordinates are converted to metres. Group codes per the AutoCAD DXF Reference.

// $INSUNITS codes -> metres per drawing unit (0 = unitless).
export const INSUNITS_M = { 1: 0.0254, 2: 0.3048, 3: 1609.344, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 8: 2.54e-8, 9: 2.54e-5, 10: 0.9144, 11: 1e-10, 12: 1e-9, 13: 1e-6, 14: 0.1, 15: 10, 16: 100, 21: 1200 / 3937, 22: 100 / 3937, 23: 3600 / 3937, 24: (5280 * 1200) / 3937 }; // 21 to 24: US survey foot, inch, yard, mile
export const INSUNITS_NAME = { 0: 'unitless', 1: 'inches', 2: 'feet', 3: 'miles', 4: 'millimetres', 5: 'centimetres', 6: 'metres', 7: 'kilometres', 10: 'yards', 14: 'decimetres', 21: 'US survey feet', 22: 'US survey inches', 23: 'US survey yards', 24: 'US survey miles' };

export class DxfError extends Error {}

// Classify raw bytes: 'dxf-ascii' | 'dxf-binary' | 'dwg' | 'unknown'
export function sniffCad(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 32));
  if (head.startsWith('AutoCAD Binary DXF')) return 'dxf-binary';
  if (/^AC10\d\d/.test(head)) return 'dwg';
  if (/^\s*0\s*[\r\n]+\s*SECTION/.test(head) || /^\s*999/.test(head)) return 'dxf-ascii';
  return 'unknown';
}

function pairs(text) {
  const lines = text.split(/\r\n|\r|\n/), out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) throw new DxfError(`Line ${i + 1}: expected a group code, found "${lines[i].slice(0, 20)}"`);
    out.push([code, lines[i + 1].replace(/\s+$/, '')]);
  }
  return out;
}

// Group the pairs of one section into records that each start with a 0 code.
function records(ps, from, to) {
  const out = [];
  for (let i = from; i < to; i++) {
    if (ps[i][0] === 0) out.push({ type: ps[i][1].trim(), codes: [] });
    else if (out.length) out[out.length - 1].codes.push(ps[i]);
  }
  return out;
}
const num = (rec, code, dflt = 0) => { const p = rec.codes.find(([c]) => c === code); return p ? parseFloat(p[1]) : dflt; };
const str = (rec, code, dflt = '') => { const p = rec.codes.find(([c]) => c === code); return p ? p[1].trim() : dflt; };

// MTEXT inline formatting -> plain text.
export function cleanMtext(s) {
  return s.replace(/\\P/g, ' ').replace(/\\[ACcFfHhQqTtWw][^;]*;/g, '').replace(/\\[LlOoKk]/g, '').replace(/\\S([^^;]*)\^([^;]*);/g, '$1/$2')
    .replace(/[{}]/g, '').replace(/\\\\/g, '\\').replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/\s+/g, ' ').trim();
}

// Polyline vertices with bulges -> points (arcs split into segments of at most 10 degrees).
function bulgePoints(verts, closed) {
  const out = [], n = verts.length, last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p = verts[i], q = verts[(i + 1) % n];
    out.push([p.x, p.y]);
    if (p.bulge) {
      const theta = 4 * Math.atan(p.bulge), dx = q.x - p.x, dy = q.y - p.y, chord = Math.hypot(dx, dy);
      if (chord > 0) {
        const r = chord / (2 * Math.sin(theta / 2)), mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, h = r * Math.cos(theta / 2);
        const cxp = mx - (dy / chord) * h, cyp = my + (dx / chord) * h, a0 = Math.atan2(p.y - cyp, p.x - cxp), steps = Math.max(2, Math.ceil(Math.abs(theta) / (Math.PI / 18)));
        for (let k = 1; k < steps; k++) { const a = a0 + (theta * k) / steps; out.push([cxp + Math.abs(r) * Math.cos(a), cyp + Math.abs(r) * Math.sin(a)]); }
      }
    }
  }
  if (!closed && n) out.push([verts[n - 1].x, verts[n - 1].y]);
  return out;
}
function arcPoints(cx0, cy0, r, a0deg, a1deg) {
  let a1 = a1deg; while (a1 <= a0deg) a1 += 360;
  const steps = Math.max(2, Math.ceil((a1 - a0deg) / 10)), out = [];
  for (let k = 0; k <= steps; k++) { const a = ((a0deg + ((a1 - a0deg) * k) / steps) * Math.PI) / 180; out.push([cx0 + r * Math.cos(a), cy0 + r * Math.sin(a)]); }
  return out;
}

// One record -> primitives in local (block or model) coordinates, drawing units.
function toPrims(rec, layer, extra = {}) {
  const L = str(rec, 8, '0');
  switch (rec.type) {
    case 'LINE': return [{ kind: 'line', layer: L, pts: [[num(rec, 10), num(rec, 20)], [num(rec, 11), num(rec, 21)]] }];
    case 'LWPOLYLINE': {
      const verts = [];
      for (const [c, v] of rec.codes) {
        if (c === 10) verts.push({ x: parseFloat(v), y: 0, w0: null, w1: null, bulge: 0 });
        else if (verts.length && c === 20) verts[verts.length - 1].y = parseFloat(v);
        else if (verts.length && c === 40) verts[verts.length - 1].w0 = parseFloat(v);
        else if (verts.length && c === 41) verts[verts.length - 1].w1 = parseFloat(v);
        else if (verts.length && c === 42) verts[verts.length - 1].bulge = parseFloat(v);
      }
      const closed = (num(rec, 70) & 1) === 1, cw = num(rec, 43, 0);
      const widths = verts.map((v) => (v.w0 !== null || v.w1 !== null ? ((v.w0 ?? 0) + (v.w1 ?? v.w0 ?? 0)) / 2 : cw));
      return [{ kind: 'poly', layer: L, pts: bulgePoints(verts, closed), closed, width: Math.max(0, ...widths), hasBulge: verts.some((v) => v.bulge) }];
    }
    case 'POLYLINE': {
      const flags = num(rec, 70);
      if (flags & (16 | 64)) return []; // polygon meshes and polyface meshes are not plan geometry
      const verts = (extra.vertices || []).filter((v) => !(num(v, 70) & 16)).map((v) => ({ x: num(v, 10), y: num(v, 20), bulge: num(v, 42), w0: num(v, 40, NaN), w1: num(v, 41, NaN) }));
      const cw = num(rec, 40, 0), widths = verts.map((v) => (Number.isFinite(v.w0) ? (v.w0 + (Number.isFinite(v.w1) ? v.w1 : v.w0)) / 2 : cw));
      return [{ kind: 'poly', layer: L, pts: bulgePoints(verts, (flags & 1) === 1), closed: (flags & 1) === 1, width: Math.max(0, ...widths), hasBulge: verts.some((v) => v.bulge) }];
    }
    case 'ARC': return [{ kind: 'arc', layer: L, pts: arcPoints(num(rec, 10), num(rec, 20), num(rec, 40), num(rec, 50), num(rec, 51)), closed: false }];
    case 'CIRCLE': return [{ kind: 'circle', layer: L, pts: arcPoints(num(rec, 10), num(rec, 20), num(rec, 40), 0, 360).slice(0, -1), closed: true }];
    case 'TEXT': {
      const h = num(rec, 40, 1), justified = num(rec, 72) || num(rec, 73), s = str(rec, 1), rot = (num(rec, 50) * Math.PI) / 180;
      let x = num(rec, 10), y = num(rec, 20);
      if (justified && rec.codes.some(([c]) => c === 11)) { x = num(rec, 11); y = num(rec, 21); }
      else { const w = 0.6 * h * s.length; x += (Math.cos(rot) * w) / 2 - (Math.sin(rot) * h) / 2; y += (Math.sin(rot) * w) / 2 + (Math.cos(rot) * h) / 2; }
      return s ? [{ kind: 'text', layer: L, str: s, pts: [[x, y]], height: h }] : [];
    }
    case 'MTEXT': {
      const raw = rec.codes.filter(([c]) => c === 3).map(([, v]) => v).join('') + str(rec, 1), s = cleanMtext(raw), h = num(rec, 40, 1);
      const att = num(rec, 71, 1), w = Math.min(num(rec, 41, 0) || 0.6 * h * s.length, 0.6 * h * s.length), col = (att - 1) % 3, row = Math.floor((att - 1) / 3);
      // Attachment 1-9 = top/middle/bottom x left/centre/right; move the insertion point to the text centre (y up).
      const x = num(rec, 10) + (1 - col) * (w / 2), y = num(rec, 20) + (row - 1) * (h / 2);
      return s ? [{ kind: 'text', layer: L, str: s, pts: [[x, y]], height: h }] : [];
    }
    default: return [];
  }
}
const READ = new Set(['LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'TEXT', 'MTEXT']);
const QUIET = new Set(['VIEWPORT', 'ATTDEF', 'SEQEND', 'VERTEX']); // nothing of the plan is lost with these
// These give 2D points in their own plane. Seen from behind (extrusion 0, 0, -1, which AutoCAD writes for mirrored parts) that plane's x runs the other way.
const OWN_PLANE = new Set(['LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'TEXT', 'INSERT']);
const fromBehind = (rec) => OWN_PLANE.has(rec.type) && num(rec, 230, 1) < -0.5;
const SKIPPED_NAMES = { ATTRIB: 'ATTRIB (text in block tags, often room names)' };
// "Not read: 2 MLINE on A-WALL, 1 SPLINE on A-WALL, S-WALL": what the drawing holds that the import leaves out.
function skippedNote(skipped) {
  const types = [...skipped].sort((a, b) => b[1].n - a[1].n), some = ({ layers }) => `${[...layers].slice(0, 3).join(', ')}${layers.size > 3 ? ` and ${layers.size - 3} more` : ''}`;
  return `Not read: ${types.map(([t, s]) => `${s.n} ${SKIPPED_NAMES[t] ?? t} on ${some(s)}`).join('; ')}`;
}

// Collect POLYLINE ... VERTEX ... SEQEND runs into single records.
function groupPolylines(recs) {
  const out = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.type === 'POLYLINE') { const vertices = []; while (i + 1 < recs.length && recs[i + 1].type === 'VERTEX') vertices.push(recs[++i]); if (recs[i + 1]?.type === 'SEQEND') i++; out.push({ ...r, vertices }); }
    else out.push(r);
  }
  return out;
}

const MAX_DEPTH = 8;

export function parseDxf(text) {
  if (text.startsWith('AutoCAD Binary DXF')) throw new DxfError('Binary DXF is not supported: save as ASCII DXF (DXF R12 or later, "ASCII" option) and try again.');
  const ps = pairs(text), sections = {};
  for (let i = 0; i < ps.length; i++) {
    if (ps[i][0] === 0 && ps[i][1].trim() === 'SECTION' && ps[i + 1]?.[0] === 2) {
      const name = ps[i + 1][1].trim();
      let j = i + 2; while (j < ps.length && !(ps[j][0] === 0 && ps[j][1].trim() === 'ENDSEC')) j++;
      sections[name] = [i + 2, j]; i = j;
    }
  }
  if (!sections.ENTITIES) throw new DxfError('No ENTITIES section: this does not look like a DXF drawing.');
  // HEADER
  const header = {};
  if (sections.HEADER) for (let i = sections.HEADER[0]; i < sections.HEADER[1]; i++) if (ps[i][0] === 9) { const name = ps[i][1].trim(); if (ps[i + 1]) header[name] = ps[i + 1][1].trim(); }
  const insunits = header.$INSUNITS !== undefined ? parseInt(header.$INSUNITS, 10) : null, measurement = header.$MEASUREMENT !== undefined ? parseInt(header.$MEASUREMENT, 10) : null;
  let unitM = INSUNITS_M[insunits] ?? null, unitSource = unitM ? `$INSUNITS ${insunits} (${INSUNITS_NAME[insunits] ?? 'code ' + insunits})` : null;
  if (!unitM && measurement !== null) { unitM = measurement === 1 ? 0.001 : 0.0254; unitSource = `$MEASUREMENT ${measurement} (${measurement === 1 ? 'metric, millimetres assumed' : 'imperial, inches assumed'}); $INSUNITS ${insunits ?? 'absent'}`; }
  // LAYER table
  const layers = new Map();
  if (sections.TABLES) for (const r of records(ps, ...sections.TABLES)) if (r.type === 'LAYER') {
    const colour = num(r, 62, 7), flags = num(r, 70);
    layers.set(str(r, 2), { name: str(r, 2), colour: Math.abs(colour), on: colour >= 0, frozen: (flags & 1) === 1 });
  }
  // BLOCKS
  const blocks = new Map();
  if (sections.BLOCKS) {
    let cur = null;
    for (const r of groupPolylines(records(ps, ...sections.BLOCKS))) {
      if (r.type === 'BLOCK') cur = { name: str(r, 2), base: [num(r, 10), num(r, 20)], recs: [] };
      else if (r.type === 'ENDBLK') { if (cur) blocks.set(cur.name, cur); cur = null; }
      else if (cur) cur.recs.push(r);
    }
  }
  // ENTITIES with INSERT expansion. Entities on layer "0" inside a block take the INSERT's layer.
  const prims = [], warnings = new Set(), skipped = new Map();
  // k: how much the blocks around an entity enlarge it, for line widths and text heights
  const emit = (recs, xf, depth, parentLayer, k = 1) => {
    for (const r of recs) {
      if (r.type === 'INSERT') {
        const b = blocks.get(str(r, 2));
        if (!b) { warnings.add(`Block "${str(r, 2)}" is referenced but not defined`); continue; }
        if (depth >= MAX_DEPTH) { warnings.add(`Blocks nested deeper than ${MAX_DEPTH} levels were skipped`); continue; }
        if (num(r, 70, 1) > 1 || num(r, 71, 1) > 1) warnings.add('INSERT arrays (rows/columns) are expanded as a single insert');
        const sx = num(r, 41, 1), sy = num(r, 42, 1), rot = (num(r, 50) * Math.PI) / 180, ix = num(r, 10), iy = num(r, 20), [bx, by] = b.base;
        const side = fromBehind(r) ? -1 : 1, own = (p) => { const x = (p[0] - bx) * sx, y = (p[1] - by) * sy; return [side * (ix + x * Math.cos(rot) - y * Math.sin(rot)), iy + x * Math.sin(rot) + y * Math.cos(rot)]; };
        const insLayer = str(r, 8, '0') === '0' && parentLayer ? parentLayer : str(r, 8, '0');
        emit(b.recs, (p) => xf(own(p)), depth + 1, insLayer, k * Math.sqrt(Math.abs(sx * sy)));
        continue;
      }
      if (!READ.has(r.type) || (r.type === 'POLYLINE' && num(r, 70) & (16 | 64))) {
        if (QUIET.has(r.type)) continue;
        const s = skipped.get(r.type) ?? { n: 0, layers: new Set() }, L = str(r, 8, '0'); s.n++; s.layers.add(L === '0' && parentLayer ? parentLayer : L); skipped.set(r.type, s);
        continue;
      }
      const behind = fromBehind(r);
      for (const prim of toPrims(r, null, r)) {
        if (prim.layer === '0' && parentLayer) prim.layer = parentLayer;
        prim.pts = prim.pts.map(behind ? ([x, y]) => xf([-x, y]) : xf);
        if (prim.width) prim.width *= k; if (prim.height) prim.height *= k;
        prims.push(prim);
      }
    }
  };
  // Paper space (67 = 1) is the printed sheet, in sheet units: its border and title are not part of the building. A drawing with nothing else keeps it.
  const entities = groupPolylines(records(ps, ...sections.ENTITIES)), inModel = entities.filter((r) => num(r, 67) !== 1), sheet = entities.filter((r) => num(r, 67) === 1 && !QUIET.has(r.type)).length;
  emit(inModel.length ? inModel : entities, (p) => p, 0, null);
  if (inModel.length && sheet) warnings.add(`Left out ${sheet} ${sheet === 1 ? 'item' : 'items'} of the printed sheet (paper space)`);
  if (skipped.size) warnings.add(skippedNote(skipped));
  if (!ps.some(([c, v]) => c === 0 && v.trim() === 'EOF')) warnings.add('The file stops early (it has no EOF mark), so part of the drawing may be missing');
  // Layers that only appear on entities still get an entry.
  for (const p of prims) if (!layers.has(p.layer)) layers.set(p.layer, { name: p.layer, colour: 7, on: true, frozen: false });
  return { header, insunits, measurement, unitM, unitSource, layers: [...layers.values()], prims, warnings: [...warnings] };
}

// Scale primitives to metres (widths and text heights too).
// Sanity check on the drawing's size after unit conversion: a building plan is usually 5 m to 2 km across
export function unitSanity(prims, unitM) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of prims) for (const [x, y] of p.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x0 === Infinity) return null; const span = Math.max(x1 - x0, y1 - y0) * unitM;
  return span < 5 ? `The drawing is only ${span.toFixed(2)} m across after unit conversion: the units ($INSUNITS) are probably wrong; choose them by hand.` : span > 2000 ? `The drawing is ${Math.round(span)} m across after unit conversion: check the units ($INSUNITS).` : null;
}
export function toMetres(dxf, unitM) {
  return dxf.prims.map((p) => ({ ...p, pts: p.pts.map(([x, y]) => [x * unitM, y * unitM]), ...(p.width ? { width: p.width * unitM } : {}), ...(p.height ? { height: p.height * unitM } : {}) }));
}
