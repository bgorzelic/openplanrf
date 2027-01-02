import { connectPlanner } from './planner-bridge.js';
// Floor-plan importer UI: open a plan, set scale, detect and edit walls, detect and label rooms, save and export.
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import workerSource from 'virtual:pdf-worker';
import { defaultParams, detectWalls, barrierMask, detectRooms, roomAtPoint, mergeRoomPolygons, polygonBBox, pointInPolygon } from './detect.mjs';
import { serializeProject, parseProject, toDesigner, ARCHETYPES, FT } from './project.mjs';
import { MATERIALS, DEFAULT_MATERIAL, materialLabel } from './materials-list.mjs';
import { createHistory } from './history.mjs';
import { textItemCentre, baseToImage, nameRoomsFromText, inferArchetype } from './names.mjs';
import { parseDxf, toMetres, unitSanity, sniffCad, DxfError } from './dxf.mjs';
import { guessLayer, cadWalls, cadRooms, cadTexts, makeFrame, mainArea, inArea, skippedCurves, noWallsNote, keepRoomEdits, toPx, WALL_ROLES } from './cad.mjs';
import { readIfc } from './ifc.mjs';
import { wallLoss } from './attenuation.mjs';
import { polygonArea } from './detect.mjs';
import * as WebIFC from 'web-ifc';
import webIfcWasmB64 from 'virtual:web-ifc-wasm';
import pdfDecoders from 'virtual:pdf-decoders';
import { binaryData, lostImages, lostNote } from './pdf-assets.mjs';
import { wordsToLines, parseOcrJson, combineSources, proposeNames, estimateTextHeight, LOW_CONFIDENCE } from './ocr.mjs';
import { inkMask } from './detect.mjs';
import { SCAN, SHEET, lookOf } from './looks.mjs';
import { theme, initTheme, onTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage'), cv = $('#cv'), ctx = cv.getContext('2d');
const MAX_DPI = 300, MIN_K = 0.05, MAX_K = 16;

const S = {
  source: null, // {name, kind:'pdf'|'image', page, pageCount, dpi}
  pdf: null, bitmap: null, base: null, img: null, imgData: null, rotation: 0, crop: null,
  scale: { metresPerPixel: null, points: null, distance: null, unit: 'm' },
  params: defaultParams(150), walls: [], raster: null, rooms: [], preview: null,
  sel: { walls: new Set(), rooms: new Set() }, tool: 'select',
  layers: { plan: true, mask: true, vector: true, raster: true, rooms: true, text: false, ocr: true },
  ocr: null, // {engine, items:[{str, conf, x, y, box}], proposals:[{roomId, name, archetype, conf, low}], ms, scale}
  view: { x: 0, y: 0, k: 1 }, measures: [], draft: null, scaleDraft: null, cropDraft: null, cursor: null,
  exportOptions: { campus: 'N', building: 'A', floor: 1, floorHeightM: 4 }, embed: true, nextId: 1, pending: null, space: false,
  cadSaved: null, // how the drawing of an opened project was read (project.mjs parseCad), until the drawing itself is open again
  cad: null, // {kind:'dxf'|'ifc', layers, frame, unitM, unitSource, ...} while a CAD drawing is open
  text: null, // {items:[{str, base:[x,y]}], baseW, baseH} from the PDF text layer, or {items:[], reason}
  textLayer: null, // text items in working-image px (from the current render, or from a loaded project)
};
const hist = createHistory(60);
let maskCanvas = null, rasterCanvas = null;

// ---------- small helpers ----------
const mpp = () => S.scale.metresPerPixel;
const unitLen = () => (S.scale.unit === 'ft' ? FT : 1);
const fmtLen = (px) => (mpp() ? `${((px * mpp()) / unitLen()).toFixed(2)} ${S.scale.unit}` : `${px.toFixed(1)} px (unscaled)`);
const fmtArea = (areaPx) => (mpp() ? `${(areaPx * mpp() ** 2).toFixed(1)} m²` : `${Math.round(areaPx).toLocaleString()} px² (unscaled)`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const newId = (p) => `${p}${S.nextId++}`;
const hasWork = () => S.walls.length > 0 || S.rooms.length > 0 || !!mpp() || !!S.raster;
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(a[0] + u * dx - p[0], a[1] + u * dy - p[1]);
}
let toastTimer;
function toast(msg, s = 'info', ms = 4200) { const t = $('#toast'); t.textContent = msg; t.dataset.s = s; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms); }
function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const baseName = () => (S.source?.name || 'plan').replace(/\.[^.]+$/, '') + (S.source?.kind === 'pdf' && S.source.pageCount > 1 ? `-p${S.source.page}` : '');

// ---------- history ----------
const snap = () => ({ walls: JSON.stringify(S.walls), rooms: JSON.stringify(S.rooms), scale: JSON.stringify(S.scale), raster: S.raster });
function record() { hist.record(snap()); }
function restore(s) {
  S.walls = JSON.parse(s.walls); S.rooms = JSON.parse(s.rooms); S.scale = JSON.parse(s.scale); S.raster = s.raster;
  const wid = new Set(S.walls.map((w) => w.id)), rid = new Set(S.rooms.map((r) => r.id));
  S.sel.walls = new Set([...S.sel.walls].filter((id) => wid.has(id))); S.sel.rooms = new Set([...S.sel.rooms].filter((id) => rid.has(id)));
  buildRasterCanvas(); update();
}
function undo() { const s = hist.undo(snap()); if (s) { restore(s); toast('Undone'); } }
function redo() { const s = hist.redo(snap()); if (s) { restore(s); toast('Redone'); } }

// ---------- opening files ----------
const PdfData = binaryData(pdfDecoders);
let workerStarted = false;
function startPdfWorker() {
  if (workerStarted) return;
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  pdfjs.GlobalWorkerOptions.workerPort = new Worker(url);
  workerStarted = true;
}
function resetWork() {
  S.walls = []; S.rooms = []; S.raster = null; S.preview = null; S.measures = []; S.draft = null; S.scaleDraft = null;
  S.scale = { metresPerPixel: null, points: null, distance: null, unit: S.scale.unit };
  S.sel.walls.clear(); S.sel.rooms.clear(); hist.clear(); rasterCanvas = null; maskCanvas = null; S.ocr = null; S.cadSaved = null; hist.saved();
}
async function openFile(file) {
  if (!file) return;
  const name = file.name, ext = name.toLowerCase().split('.').pop();
  if (ext === 'json' || file.type === 'application/json') return openProject(file);
  if (ext === 'dwg') { $('#emptyMsg').textContent = DWG_MSG; return toast(DWG_MSG, 'fail', 15000); }
  if (ext === 'dxf' || ext === 'ifc') return openCad(file, ext);
  const isPdf = ext === 'pdf' || file.type === 'application/pdf', isImg = /^(png|jpe?g)$/.test(ext) || /^image\/(png|jpeg)$/.test(file.type);
  if (!isPdf && !isImg) return toast(`Cannot open ${name}: use a PDF, PNG or JPG plan, or a project .json`, 'fail');
  const restoring = S.pending && S.pending.source.name === name;
  if (!restoring && hasWork() && !confirm('Opening a new plan clears the current walls, rooms and scale. Continue?')) return;
  toast(`Opening ${name}…`, 'info', 60000);
  try {
    // Everything that can fail on a bad file comes first, so that the plan on screen stays whole when it does.
    if (isPdf) {
      startPdfWorker();
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWorkerFetch: false, BinaryDataFactory: PdfData }).promise;
      S.cad = null; S.pdf = pdf; S.bitmap = null; S.source = { name, kind: 'pdf', page: 1, pageCount: S.pdf.numPages, dpi: 150 };
    } else {
      const bitmap = await createImageBitmap(file);
      S.cad = null; S.bitmap = bitmap; S.pdf = null; S.source = { name, kind: 'image', page: 1, pageCount: 1, dpi: null };
    }
    if (restoring) {
      const p = S.pending;
      if (S.source.kind === 'pdf') { S.source.page = Math.min(p.source.page || 1, S.source.pageCount); S.source.dpi = p.source.dpi || 150; }
      S.rotation = p.image.rotation; S.crop = p.image.crop;
      await renderSource({ keep: true });
      if (S.img.width !== p.image.width || S.img.height !== p.image.height) toast(`Plan is ${S.img.width}x${S.img.height} px but the project expects ${p.image.width}x${p.image.height}: walls may not line up`, 'fail', 8000);
      else toast(`Attached ${name} to the project`);
      S.pending = null;
    } else {
      S.pending = null; S.rotation = 0; S.crop = null; resetWork();
      await renderSource();
      const problem = S.lost ?? (S.preview?.walls.length ? null : noWallsNote());
      if (problem) toast(`Opened ${name}. ${problem}`, 'info', 15000);
      else toast(`Opened ${name}${S.source.kind === 'pdf' ? `: page ${S.source.page} of ${S.source.pageCount} at ${S.source.dpi} dpi` : ''}. Set the scale next (S).`);
    }
  } catch (e) {
    console.error(e); toast(`Could not open ${name}: ${e.message}`, 'fail', 8000);
  }
}
async function renderSource(opts = {}) {
  S.lost = null;
  if (S.source.kind === 'pdf') {
    const page = await S.pdf.getPage(S.source.page), vp = page.getViewport({ scale: S.source.dpi / 72 });
    const c = canvasOf(Math.round(vp.width), Math.round(vp.height)), g = c.getContext('2d');
    g.fillStyle = SCAN.paper; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    S.base = c; S.lost = lostNote(lostImages(page));
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ str: i.str.trim(), base: textItemCentre(i, vp.transform) }));
    S.text = { items, baseW: c.width, baseH: c.height, reason: items.length ? null : 'This PDF page has no text layer (scanned or image-only)' };
  } else {
    const c = canvasOf(S.bitmap.width, S.bitmap.height), g = c.getContext('2d');
    g.fillStyle = SCAN.paper; g.fillRect(0, 0, c.width, c.height); g.drawImage(S.bitmap, 0, 0);
    S.base = c;
    S.text = { items: [], reason: 'PNG and JPG plans have no text layer' };
  }
  buildWorking(opts);
}
function buildWorking(opts = {}) {
  const b = S.base, rot = S.rotation, rw = rot % 180 ? b.height : b.width, rh = rot % 180 ? b.width : b.height;
  const r = canvasOf(rw, rh), g = r.getContext('2d');
  g.translate(rw / 2, rh / 2); g.rotate((rot * Math.PI) / 180); g.drawImage(b, -b.width / 2, -b.height / 2);
  let out = r;
  if (S.crop) {
    const c = S.crop, x = Math.max(0, Math.min(rw - 1, Math.round(c.x))), y = Math.max(0, Math.min(rh - 1, Math.round(c.y)));
    const w = Math.max(1, Math.min(rw - x, Math.round(c.w))), h = Math.max(1, Math.min(rh - y, Math.round(c.h)));
    S.crop = { x, y, w, h };
    out = canvasOf(w, h); out.getContext('2d').drawImage(r, x, y, w, h, 0, 0, w, h);
  }
  if (S.text) S.textLayer = S.text.items.map((t) => { const [x, y] = baseToImage(t.base, { baseW: S.text.baseW, baseH: S.text.baseH, rotation: rot, crop: S.crop }); return { str: t.str, x, y }; })
    .filter((t) => t.x >= 0 && t.y >= 0 && t.x < out.width && t.y < out.height);
  setImage(out, opts);
}
function setImage(c, { keep = false } = {}) {
  S.img = c;
  S.imgData = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
  if (!keep) S.params = { ...defaultParams(S.source?.dpi || 100), doorGapM: S.params.doorGapM, minRoomAreaM2: S.params.minRoomAreaM2 };
  buildRasterCanvas(); syncControls();
  if (S.cad) { S.preview = null; maskCanvas = null; } else runPreview();
  fit(); update();
}
// Changing page, resolution, rotation or crop changes pixel coordinates, so existing work is cleared (after a confirm).
async function changeRender(mutate) {
  if (!S.source || !S.base) return false;
  if (hasWork() && !confirm('Changing page, resolution, rotation or crop clears walls, rooms and scale. Continue?')) { syncControls(); return false; }
  resetWork(); mutate();
  toast('Rendering…', 'info', 60000);
  try { if (S.needsRender) { S.needsRender = false; await renderSource(); } else buildWorking(); if (S.lost) toast(S.lost, 'info', 15000); else toast(`Plan is now ${S.img.width} x ${S.img.height} px`); }
  catch (e) { toast(`Could not render: ${e.message}`, 'fail'); }
  return true;
}

// ---------- project files ----------
function projectState() {
  const cad = S.cad ?? S.cadSaved;
  return {
    source: S.source,
    image: { width: S.img.width, height: S.img.height, rotation: S.rotation, crop: S.crop, dataUrl: S.embed ? S.img.toDataURL('image/png') : null },
    scale: S.scale, detection: S.params, walls: S.walls, raster: S.raster, rooms: S.rooms, exportOptions: S.exportOptions, textLayer: S.textLayer,
    cadFrame: cad?.frame ? { x0: cad.frame.x0, y1: cad.frame.y1, padPx: cad.frame.pad } : null,
    cad: cad && { unitM: cad.unitM, storey: cad.storey ?? null, frame: { res: cad.frame.res, x0: cad.frame.x0, y1: cad.frame.y1, pad: cad.frame.pad }, layers: cad.layers.map(({ name, role, include, material, materialSource }) => ({ name, role, include, material, materialSource })) },
  };
}
function saveProject() {
  if (!S.img) return;
  const json = JSON.stringify(serializeProject(projectState()));
  download(`${baseName()}.plan.json`, new Blob([json], { type: 'application/json' })); hist.saved();
  toast(`Saved ${baseName()}.plan.json (${Math.round(json.length / 1024)} KB${S.embed ? ', plan image embedded' : ', plan image not embedded'})`);
}
async function openProject(file) {
  let p;
  try { p = parseProject(await file.text()); } catch (e) { return toast(e.message, 'fail', 8000); }
  if (hasWork() && !confirm('Opening a project replaces the current plan and work. Continue?')) return;
  resetWork();
  S.source = p.source; S.rotation = p.image.rotation; S.crop = p.image.crop; S.scale = p.scale; S.pdf = null; S.bitmap = null; S.base = null;
  S.params = { ...defaultParams(p.source.dpi || 100), ...p.detection };
  S.walls = p.walls.map((w) => ({ ...w })); S.raster = p.raster; S.rooms = p.rooms; S.exportOptions = { ...S.exportOptions, ...p.exportOptions };
  S.text = null; S.textLayer = p.textLayer; S.cad = null; S.cadSaved = p.cad;
  S.nextId = 1 + Math.max(0, ...[...S.walls, ...S.rooms].map((o) => parseInt(String(o.id).replace(/\D/g, ''), 10) || 0));
  if (p.image.dataUrl) {
    const im = new Image(); im.src = p.image.dataUrl; await im.decode();
    const c = canvasOf(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0);
    S.pending = null; setImage(c, { keep: true });
    toast(`Opened project ${file.name}: ${S.walls.length} walls, ${S.rooms.length} rooms`);
  } else {
    S.img = null; S.imgData = null; S.pending = p;
    $('#emptyMsg').textContent = `This project does not embed its plan image. Open "${p.source.name}" to attach it; walls and rooms are kept.`;
    update(); toast('Project loaded without its plan image: open the source file to attach it', 'info', 8000);
  }
}


// ---------- CAD: DXF and IFC ----------
const DWG_MSG = 'DWG is a closed binary format and is not read here. Export an ASCII DXF from AutoCAD, BricsCAD or Revit, or convert outside this tool with the free ODA File Converter or LibreDWG (dwg2dxf, GPL), then open the DXF.';
const UNIT_CHOICES = [['0.001', 'millimetres'], ['0.01', 'centimetres'], ['1', 'metres'], ['0.0254', 'inches'], ['0.3048', 'feet']];
let ifcApiPromise = null;
function ifcApi() {
  // web-ifc runs single-threaded from its wasm, inlined in this file and served from a Blob URL (no network).
  ifcApiPromise ??= (async () => {
    const bin = Uint8Array.from(atob(webIfcWasmB64), (c) => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([bin], { type: 'application/wasm' }));
    const api = new WebIFC.IfcAPI();
    await api.Init((path) => (path.endsWith('.wasm') ? url : path), true);
    return api;
  })();
  return ifcApiPromise;
}
async function openCad(file, ext) {
  const p = S.pending?.source.name === file.name ? S.pending : null; // a project saved without its plan: attach the drawing to the work
  if (!p && hasWork() && !confirm('Opening a new plan clears the current walls, rooms and scale. Continue?')) return;
  toast(`Reading ${file.name}…`, 'info', 60000);
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let cad;
    if (ext === 'dxf') {
      const kind = sniffCad(bytes);
      if (kind === 'dwg') return toast(DWG_MSG, 'fail', 15000);
      const dxf = parseDxf(new TextDecoder('utf-8').decode(bytes));
      cad = { kind: 'dxf', dxf, unitM: dxf.unitM ?? 0.001, unitAssumed: !dxf.unitM, unitSource: dxf.unitM ? dxf.unitSource : 'not stated in the file; millimetres assumed (change below)', warnings: dxf.warnings };
      cad.layers = dxf.layers.map((l) => { const gl = guessLayer(l.name); return { ...l, ...gl, include: l.on && !l.frozen, materialSource: gl.material ? 'layer-guess' : null, count: dxf.prims.filter((p) => p.layer === l.name).length }; });
    } else {
      const model = readIfc(await ifcApi(), WebIFC, bytes);
      if (!model.storeys.length) throw new Error('no walls, doors, windows or spaces found');
      const storey = model.storeys.reduce((bi, st, i, all) => (st.walls.length > all[bi].walls.length ? i : bi), 0);
      cad = { kind: 'ifc', model, storey, unitM: model.unitM, unitSource: `IFC length unit ${model.unitM} m; geometry read in metres`, warnings: model.warnings };
      cad.layers = ifcGroups(cad);
    }
    if (p?.cad) {
      if (cad.unitM !== p.cad.unitM) Object.assign(cad, { unitM: p.cad.unitM, unitAssumed: false, unitSource: `${p.cad.unitM} m per unit, from the project` });
      if (ext === 'ifc' && cad.model.storeys[p.cad.storey]) { cad.storey = p.cad.storey; cad.layers = ifcGroups(cad); }
      for (const l of cad.layers) { const { name, role, ...was } = p.cad.layers.find((x) => x.name === l.name) ?? {}; Object.assign(l, was, ext === 'dxf' && role ? { role } : {}); }
    }
    const plan = cadPlan(cad, true); // can fail: the plan on screen is still whole
    S.pending = null; S.pdf = null; S.bitmap = null; S.base = null; S.text = { items: [], reason: null }; S.lost = null;
    S.source = { name: file.name, kind: ext, page: 1, pageCount: 1, dpi: null };
    S.rotation = 0; S.crop = null;
    if (p) {
      const fits = Math.abs(cad.frame.width - p.image.width) <= 2 && Math.abs(cad.frame.height - p.image.height) <= 2;
      cad.frame = { ...cad.frame, ...p.cad?.frame, width: p.image.width, height: p.image.height };
      cad.attached = true; S.cad = cad; S.cadSaved = null; setImage(renderCad(plan.draw, cad.frame), { keep: true });
      if (fits) toast(`Attached ${file.name} to the project`); else toast(`${file.name} has another size than the drawing this project was made from: walls may not line up`, 'fail', 8000);
      return;
    }
    resetWork(); S.cad = cad;
    buildFromCad(true, plan);
    if (!S.walls.length) return toast(`Opened ${file.name}. ${noWallsNote(ext)}`, 'info', 15000);
    const roomsFrom = S.rooms.filter((r) => r.nameSource).length;
    toast(`${file.name}: ${S.walls.length} walls, ${S.rooms.length} rooms${roomsFrom ? ` (${roomsFrom} named from the drawing)` : ''}. Units: ${cad.unitSource}.${cadNotes(cad).length ? ` ${cadNotes(cad).length} warning(s) in the layer panel.` : ''}`, cad.unitAssumed ? 'fail' : 'info', 9000);
  } catch (e) {
    if (!(e instanceof DxfError)) console.error(e);
    toast(`Could not read ${file.name}: ${e.message}`, 'fail', 9000);
  }
}
function ifcGroups(cad) {
  const st = cad.model.storeys[cad.storey], groups = new Map();
  for (const w of st.walls) { const g = groups.get(w.ifcType) ?? { name: w.ifcType, role: w.role, material: null, include: true, count: 0, materialSource: 'ifc-material', why: 'IFC element type' }; g.count++; groups.set(w.ifcType, g); }
  return [...groups.values()];
}
const thickest = (layers) => layers.filter((l) => l.material && l.material !== 'air').sort((a, b) => (b.thicknessM ?? 0) - (a.thicknessM ?? 0))[0]?.material;
const cadNotes = (c) => [...c.warnings, ...(c.notes ?? [])];
function cadModelMetres(c, fresh) {
  if (c.kind === 'dxf') {
    const every = toMetres(c.dxf, c.unitM);
    if (fresh || !c.area) c.area = mainArea(every, c.layers);
    const prims = inArea(every, c.area), far = every.length - prims.length;
    c.notes = [unitSanity(prims, 1), far && `Left out ${far} ${far === 1 ? 'item' : 'items'} drawn far away from the building`, skippedCurves(prims, c.layers)].filter(Boolean);
    const inc = new Set(c.layers.filter((l) => l.include).map((l) => l.name));
    return { all: prims, draw: prims.filter((p) => inc.has(p.layer)), walls: cadWalls(prims, c.layers), rooms: cadRooms(prims, c.layers), texts: cadTexts(prims, c.layers) };
  }
  const st = c.model.storeys[c.storey], inc = new Set(c.layers.filter((l) => l.include).map((l) => l.name));
  const walls = st.walls.filter((w) => inc.has(w.ifcType)).map((w) => {
    const full = w.layers.length && w.layers.every((l) => l.thicknessM > 0 && l.material);
    return { a: w.a, b: w.b, thicknessM: w.thicknessM, layer: w.ifcType, role: w.role, name: w.name, ifcType: w.ifcType,
      material: thickest(w.layers) ?? (w.role === 'door' ? 'wood' : w.role === 'window' ? 'glass' : DEFAULT_MATERIAL),
      materialSource: w.layers.length ? 'ifc-material' : 'role-guess', thicknessSource: 'IFC body footprint', ...(full ? { layers: w.layers.map((l) => ({ name: l.name, material: l.material, thicknessM: l.thicknessM })) } : {}) };
  });
  const rect = (w) => { const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, nx = (-(w.b[1] - w.a[1]) / L) * (w.thicknessM / 2), ny = ((w.b[0] - w.a[0]) / L) * (w.thicknessM / 2); return [[w.a[0] + nx, w.a[1] + ny], [w.b[0] + nx, w.b[1] + ny], [w.b[0] - nx, w.b[1] - ny], [w.a[0] - nx, w.a[1] - ny]]; };
  const draw = [...st.walls.map((w) => ({ kind: 'poly', layer: w.ifcType, pts: rect(w), closed: true })), ...st.spaces.map((sp) => ({ kind: 'poly', layer: 'IfcSpace', pts: sp.polygon, closed: true }))];
  return { all: draw, draw, walls, rooms: st.spaces.map((sp) => ({ polygon: sp.polygon, name: sp.name })), texts: [] };
}
function renderCad(prims, f) {
  const c = canvasOf(f.width, f.height), g = c.getContext('2d');
  g.fillStyle = SCAN.paper; g.fillRect(0, 0, f.width, f.height); g.strokeStyle = SCAN.ink; g.lineWidth = 1; g.lineJoin = 'round';
  for (const p of prims) {
    if (p.kind === 'text') {
      const [x, y] = toPx(f, p.pts[0]); g.fillStyle = SCAN.ink; g.font = `${Math.max(8, Math.min(40, (p.height || 0.25) / f.res))}px "SF Pro Text",system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.str, x, y); continue;
    }
    g.beginPath(); p.pts.forEach((q, i) => { const [x, y] = toPx(f, q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (p.closed) g.closePath();
    g.lineWidth = p.width ? Math.max(1, p.width / f.res) : 1; g.stroke();
  }
  return c;
}
function cadPlan(c, fresh) { const m = cadModelMetres(c, fresh); if (fresh || !c.frame) c.frame = makeFrame(m.all); return m; }
// Rebuild walls, rooms and the drawing image from the CAD model. fresh: new frame and cleared history (open, units, storey).
function buildFromCad(fresh, m = cadPlan(S.cad, fresh)) {
  const c = S.cad, drawn = fresh ? [] : S.walls.filter((w) => w.origin === 'drawn');
  if (fresh) c.lastRooms = []; else if (S.rooms.length) c.lastRooms = S.rooms; // hiding the wall layer takes the rooms away; showing it again brings them back by name
  const f = c.frame, r1 = (v) => Math.round(v * 10) / 10;
  S.walls = m.walls.map((w) => ({ id: newId('w'), a: toPx(f, w.a), b: toPx(f, w.b), thicknessPx: r1(Math.max(w.thicknessM / f.res, 0.5)), material: w.material ?? DEFAULT_MATERIAL, origin: 'cad',
    layer: w.layer, role: w.role, materialSource: w.materialSource ?? 'layer-guess', thicknessSource: w.thicknessSource, ...(w.layers ? { layers: w.layers } : {}), ...(w.name ? { name: w.name } : {}) })).concat(drawn);
  S.raster = null;
  S.scale = { metresPerPixel: f.res, points: null, distance: null, unit: 'm' };
  S.textLayer = m.texts.map((t) => { const [x, y] = toPx(f, [t.x, t.y]); return { str: t.str, x, y }; });
  if (m.rooms.length) {
    S.rooms = m.rooms.map((rm, i) => { const poly = rm.polygon.map((q) => toPx(f, q)); return { id: newId('r'), name: rm.name || `Room ${i + 1}`, archetype: inferArchetype(rm.name) ?? 'other', polygon: poly, areaPx: Math.round(polygonArea(poly)), ...(rm.name ? { nameSource: 'ifc-space' } : {}) }; });
  } else if (S.walls.length) {
    const found = detectRooms(barrierMask(S.walls, null, f.width, f.height), f.width, f.height, { gapPx: S.params.doorGapM / f.res, minAreaPx: S.params.minRoomAreaM2 / f.res ** 2 });
    S.rooms = found.map((rm, i) => ({ id: newId('r'), name: `Room ${i + 1}`, archetype: 'other', polygon: rm.polygon, areaPx: rm.areaPx }));
  } else S.rooms = [];
  if (S.textLayer.length) applyTextNames(false, 'cad-text');
  S.rooms = keepRoomEdits(S.rooms, c.lastRooms ?? []);
  S.sel.walls.clear(); S.sel.rooms.clear();
  if (fresh) hist.clear();
  setImage(renderCad(m.draw, f), { keep: true });
}
function cadLayerChange(fn, rebuild) { record(); fn(); if (rebuild) buildFromCad(false); else { selKey = ''; update(); } }
function updateCad() {
  const c = S.cad;
  $('#secCad').hidden = !c; $('#secDetect').hidden = !!c;
  if (!c) return;
  $('#cadSum').textContent = `${c.kind.toUpperCase()} · ${S.walls.length} walls`;
  $('#cadUnits').innerHTML = `${c.unitAssumed ? '<span class="guess">units assumed</span> ' : ''}Units: ${esc(c.unitSource)}. Scale is set from the units (${c.frame ? c.frame.res.toFixed(3) : '?'} m/px), no scale step needed.${cadNotes(c).length ? `<br>Warnings: ${cadNotes(c).map(esc).join('; ')}` : ''}`;
  const ctl = $('#cadCtl');
  const ctlKey = `${c.kind}:${c.unitM}:${c.storey}`;
  if (ctl.dataset.key !== ctlKey) {
    ctl.dataset.key = ctlKey;
    ctl.innerHTML = c.kind === 'dxf'
      ? `<label class="field"><span>Drawing units</span><select id="cadUnit">${UNIT_CHOICES.map(([v, n]) => `<option value="${v}"${+v === c.unitM ? ' selected' : ''}>${n}</option>`).join('')}${UNIT_CHOICES.some(([v]) => +v === c.unitM) ? '' : `<option selected value="${c.unitM}">${c.unitM} m per unit</option>`}</select></label>`
      : `<label class="field"><span>Storey</span><select id="cadStorey">${c.model.storeys.map((st, i) => `<option value="${i}"${i === c.storey ? ' selected' : ''}>${esc(st.name)} (${st.walls.length} elements, ${st.spaces.length} spaces)</option>`).join('')}</select></label>`;
    const u = $('#cadUnit'), st = $('#cadStorey');
    if (u) u.onchange = () => { if (hasWork() && !confirm('Changing units rebuilds walls and rooms. Continue?')) { u.value = c.unitM; return; } c.unitM = +u.value; c.unitAssumed = false; c.unitSource = `set by you: ${u.selectedOptions[0].text}`; buildFromCad(true); };
    if (st) st.onchange = () => { if ((hist.canUndo || c.attached) && !confirm('Changing the storey rebuilds walls and rooms, and your changes to this storey are lost. Save the project first to keep them. Continue?')) { st.value = c.storey; return; } c.attached = false; c.storey = +st.value; c.layers = ifcGroups(c); buildFromCad(true); };
  }
  const rows = c.layers.filter((l) => l.count > 0);
  $('#cadLayers').innerHTML = rows.map((l) => {
    const i = c.layers.indexOf(l), wallish = WALL_ROLES.has(l.role), n = S.walls.filter((w) => w.layer === l.name).length;
    const roleSel = c.kind === 'dxf' ? `<select data-role="${i}" aria-label="Role of layer ${esc(l.name)}">${['wall', 'window', 'door', 'room', 'column', 'text', 'other'].map((r) => `<option${r === l.role ? ' selected' : ''}>${r}</option>`).join('')}</select>` : `<span class="mono">${esc(l.role)}</span>`;
    const mat = wallish && c.kind === 'dxf' ? `<span>Material</span><select data-mat="${i}" aria-label="Material of layer ${esc(l.name)}">${matOptions(l.material ?? DEFAULT_MATERIAL)}</select>${l.materialSource === 'user' ? '<span class="confirmed">confirmed</span>' : `<span class="guess" title="${esc(l.why)}">guess</span><button class="btn" data-ok="${i}">Confirm</button>`}` : wallish ? `<span>Material</span><span class="note" style="grid-column:2/-1;margin:0">from IFC material layers per element (see a selected wall)</span>` : '';
    return `<div class="lrow"><input type="checkbox" data-inc="${i}"${l.include ? ' checked' : ''} aria-label="Include layer ${esc(l.name)}"><span class="ln" title="${esc(l.name)}">${esc(l.name)} <span class="note">${l.count} ent.${wallish ? `, ${n} walls` : ''}</span></span>${roleSel}${mat ? `<div class="l2">${mat}</div>` : ''}</div>`;
  }).join('') || '<p class="note">No layers with geometry.</p>';
  document.querySelectorAll('[data-inc]').forEach((el) => (el.onchange = () => cadLayerChange(() => { c.layers[+el.dataset.inc].include = el.checked; }, true)));
  document.querySelectorAll('[data-role]').forEach((el) => (el.onchange = () => cadLayerChange(() => { c.layers[+el.dataset.role].role = el.value; }, true)));
  document.querySelectorAll('[data-mat]').forEach((el) => (el.onchange = () => cadLayerChange(() => {
    const l = c.layers[+el.dataset.mat]; l.material = el.value; l.materialSource = 'user';
    for (const w of S.walls) if (w.layer === l.name) { w.material = el.value; w.materialSource = 'user'; }
  }, false)));
  document.querySelectorAll('[data-ok]').forEach((el) => (el.onclick = () => cadLayerChange(() => {
    const l = c.layers[+el.dataset.ok]; l.materialSource = 'user'; l.material ??= DEFAULT_MATERIAL;
    for (const w of S.walls) if (w.layer === l.name) w.materialSource = 'user';
  }, false)));
}


// ---------- OCR (second source of room names; the PDF text layer wins where both read a label) ----------
let ocrJob = null;
function ocrStatus(html) { $('#ocrStatus').innerHTML = html; }
// The plan as OCR sees it: only inside room outlines, walls (vector and raster) painted out, upscaled 2x for small labels.
function ocrCanvas() {
  const { width: w, height: h } = S.img, th = estimateTextHeight(inkMask(S.imgData, S.params).mask, w, h, S.rooms);
  const sc = th !== null && th < 12 ? 2 : 1, c = canvasOf(w * sc, h * sc), g = c.getContext('2d');
  g.fillStyle = SCAN.paper; g.fillRect(0, 0, c.width, c.height); g.save(); g.scale(sc, sc);
  g.beginPath(); for (const r of S.rooms) r.polygon.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.clip('evenodd');
  g.drawImage(S.img, 0, 0);
  g.strokeStyle = SCAN.paper; g.lineCap = 'square';
  for (const wl of S.walls) { g.lineWidth = wl.thicknessPx + 3; g.beginPath(); g.moveTo(...wl.a); g.lineTo(...wl.b); g.stroke(); }
  if (S.raster) { const m = canvasOf(w, h), mg = m.getContext('2d'), id = mg.createImageData(w, h); for (let i = 0; i < S.raster.length; i++) if (S.raster[i]) { id.data.set(SCAN.paperRgb, i * 4); id.data[i * 4 + 3] = 255; } mg.putImageData(id, 0, 0); g.drawImage(m, 0, 0); }
  g.restore();
  return { canvas: c, scale: sc, textHeight: th };
}
async function runOcr() {
  if (!S.img) return;
  if (!S.rooms.length) return toast('Detect rooms first: OCR reads the labels inside room outlines', 'fail');
  const job = { stopped: false, t0: performance.now() }; ocrJob = job; updateOcr();
  const show = (msg, pct) => { ocrStatus(`${esc(msg)}${pct != null ? ` <span class="num">${Math.round(pct * 100)}%</span>` : ''} <button class="btn" id="ocrCancel">Cancel</button>`); $('#ocrCancel').onclick = cancelOcr; };
  show('Loading the OCR engine (first use decodes about 9 MB embedded in this file)…');
  try {
    const { startTesseract, recognizeWords } = await import('./ocr-browser.js');
    job.worker = await startTesseract((m) => { if (ocrJob === job && m.status) show(m.status, m.progress); });
    if (job.stopped) return;
    const { canvas, scale, textHeight } = ocrCanvas();
    show(`Reading ${canvas.width} x ${canvas.height} px${scale > 1 ? ` (upscaled 2x: labels about ${textHeight} px tall)` : ''}…`);
    const words = await recognizeWords(job.worker, canvas);
    await job.worker.terminate(); job.worker = null;
    if (job.stopped) return;
    const items = wordsToLines(words.map((w) => ({ ...w, x0: w.x0 / scale, y0: w.y0 / scale, x1: w.x1 / scale, y1: w.y1 / scale })));
    applyOcr('tesseract', items, Math.round(performance.now() - job.t0), scale);
  } catch (e) {
    console.error(e); ocrStatus(''); if (!job.stopped) toast(`OCR failed: ${e.message}`, 'fail', 9000);
  } finally { if (ocrJob === job) ocrJob = null; updateOcr(); }
}
function cancelOcr() { const j = ocrJob; if (!j) return; j.stopped = true; j.worker?.terminate(); ocrJob = null; ocrStatus('OCR cancelled.'); updateOcr(); }
function applyOcr(engine, items, ms, scale = 1) {
  const pdfItems = S.cad ? [] : (S.textLayer ?? []).map((t) => ({ ...t, source: 'pdf-text' }));
  const all = combineSources(pdfItems, items.map((t) => ({ ...t, source: `ocr-${engine}` })));
  const proposals = proposeNames(S.rooms, all).map((p) => ({ ...p, roomId: S.rooms[p.roomIndex].id })).filter((p) => p.name !== S.rooms[p.roomIndex].name || (p.archetype && p.archetype !== S.rooms[p.roomIndex].archetype));
  S.ocr = { engine, items, proposals, ms, scale };
  S.layers.ocr = true; const cb = document.querySelector('[data-layer="ocr"]'); if (cb) cb.checked = true;
  ocrStatus(`${engine === 'tesseract' ? 'Tesseract' : 'Imported OCR'}: ${items.length} text lines${ms ? ` in ${(ms / 1000).toFixed(1)} s` : ''}; ${proposals.length} room name proposals (${proposals.filter((p) => p.low).length} low confidence, under ${LOW_CONFIDENCE}).`);
  update();
}
function acceptProposals(list) {
  if (!list.length) return;
  record();
  for (const p of list) {
    const r = S.rooms.find((x) => x.id === p.roomId);
    if (!r) continue;
    r.name = p.name; r.nameSource = `ocr-${S.ocr.engine}`; if (p.archetype) r.archetype = p.archetype;
  }
  S.ocr.proposals = S.ocr.proposals.filter((p) => !list.includes(p));
  selKey = ''; update(); toast(`Accepted ${list.length} OCR name${list.length > 1 ? 's' : ''}`);
}
function updateOcr() {
  const has = !!S.img;
  $('#ocrRun').disabled = !has || !S.rooms.length || !!ocrJob; $('#ocrImport').disabled = !has || !S.rooms.length; $('#ocrPng').disabled = !has;
  const box = $('#ocrList');
  if (!S.ocr?.proposals.length) { box.innerHTML = ''; return; }
  const ps = S.ocr.proposals;
  box.innerHTML = `<div class="btnrow" style="margin:4px 0 6px"><button class="btn primary" id="ocrAcceptHi">Accept all ${LOW_CONFIDENCE}+ (${ps.filter((p) => !p.low).length})</button><button class="btn" id="ocrAcceptAll">Accept all (${ps.length})</button><button class="btn" id="ocrClear">Clear OCR</button></div>`
    + ps.map((p, i) => { const r = S.rooms.find((x) => x.id === p.roomId); return `<div class="prop"><span class="pn" data-goto="${esc(p.roomId)}">${esc(r?.name ?? p.roomId)} → ${esc(p.name)}</span><span class="btnrow"><button class="btn" data-acc="${i}">Accept</button><button class="btn" data-rej="${i}">Reject</button></span><span class="pc">${esc(p.archetype ?? 'no archetype')} · conf ${p.conf}${p.low ? ' · <span class="guess">LOW</span>' : ''} · ${esc(p.sources.join(' + '))}</span></div>`; }).join('');
  $('#ocrAcceptHi').onclick = () => acceptProposals(ps.filter((p) => !p.low));
  $('#ocrAcceptAll').onclick = () => acceptProposals(ps.slice());
  $('#ocrClear').onclick = () => { S.ocr = null; ocrStatus(''); update(); };
  box.querySelectorAll('[data-acc]').forEach((b) => (b.onclick = () => acceptProposals([ps[+b.dataset.acc]])));
  box.querySelectorAll('[data-rej]').forEach((b) => (b.onclick = () => { ps.splice(+b.dataset.rej, 1); update(); }));
  box.querySelectorAll('[data-goto]').forEach((b) => (b.onclick = () => { S.sel.rooms = new Set([b.dataset.goto]); S.sel.walls.clear(); setTool('select'); }));
}

// ---------- detection ----------
let previewTimer = 0;
const schedulePreview = () => { clearTimeout(previewTimer); previewTimer = setTimeout(runPreview, 140); };
function runPreview() {
  if (!S.imgData || S.cad) return;
  const t = performance.now();
  S.preview = detectWalls(S.imgData, S.params);
  S.preview.ms = Math.round(performance.now() - t);
  buildMaskCanvas(); update();
}
function buildMaskCanvas() {
  const { width: w, height: h } = S.img, m = S.preview?.mask;
  if (!m) { maskCanvas = null; return; }
  maskCanvas = canvasOf(w, h);
  const g = maskCanvas.getContext('2d'), id = g.createImageData(w, h);
  for (let i = 0; i < m.length; i++) if (m[i]) { id.data.set(SHEET.maskRgba, i * 4); }
  g.putImageData(id, 0, 0);
}
function buildRasterCanvas() {
  if (!S.raster || !S.img) { rasterCanvas = null; return; }
  const { width: w, height: h } = S.img;
  rasterCanvas = canvasOf(w, h);
  const g = rasterCanvas.getContext('2d'), id = g.createImageData(w, h);
  for (let i = 0; i < S.raster.length; i++) if (S.raster[i]) { id.data.set(SHEET.rasterWallRgba, i * 4); }
  g.putImageData(id, 0, 0);
}
function applyWalls() {
  if (!S.preview) return;
  record();
  S.walls = S.preview.walls.map((w) => ({ id: newId('w'), ...w, material: DEFAULT_MATERIAL, origin: 'detected' }));
  S.raster = S.preview.residual.slice();
  S.sel.walls.clear(); buildRasterCanvas(); update();
  if (!S.walls.length) return toast(`${noWallsNote()}${S.preview.stats.residualPx ? ` ${S.preview.stats.residualPx.toLocaleString()} px of other marks were kept as raster walls.` : ''}`, 'info', 15000);
  toast(`Applied ${S.walls.length} vector walls and ${S.preview.stats.residualPx.toLocaleString()} raster wall px.${S.rooms.length ? ' Rooms were kept: run Detect rooms to refresh them.' : ' Detect rooms next.'}`);
}
const gapPx = () => (mpp() ? S.params.doorGapM / mpp() : S.params.doorGapPx);
const minAreaPx = () => (mpp() ? S.params.minRoomAreaM2 / mpp() ** 2 : S.params.minRoomAreaPx);
const barrier = () => barrierMask(S.walls, S.raster, S.img.width, S.img.height);
function runRooms() {
  if (!S.img || (!S.walls.length && !S.raster)) return toast('Apply detected walls (or draw walls) before detecting rooms', 'fail');
  const t = performance.now(), found = detectRooms(barrier(), S.img.width, S.img.height, { gapPx: gapPx(), minAreaPx: minAreaPx() });
  record();
  const old = S.rooms;
  // Keep names and archetypes where a new room's centre falls inside an old room.
  found.sort((p, q) => (Math.round(p.bbox[1] / 40) - Math.round(q.bbox[1] / 40)) || p.bbox[0] - q.bbox[0]);
  S.rooms = found.map((r, i) => {
    const c = [(r.bbox[0] + r.bbox[2]) / 2, (r.bbox[1] + r.bbox[3]) / 2], prev = old.find((o) => pointInPolygon(c[0], c[1], o.polygon));
    return { id: newId('r'), name: prev?.name ?? `Room ${i + 1}`, archetype: prev?.archetype ?? 'other', polygon: r.polygon, areaPx: r.areaPx };
  });
  const named = S.textLayer?.length ? applyTextNames() : 0;
  S.sel.rooms.clear(); update();
  toast(`Found ${S.rooms.length} rooms in ${Math.round(performance.now() - t)} ms${named ? `; ${named} named from the PDF text layer` : ''}${mpp() ? '' : ' (unscaled: door gap and size in px)'}`);
}
// Names from the PDF text layer for rooms that still have a default name ("Room 12"); archetype only when it is still "other".
const DEFAULT_NAME = /^Room \d+$/;
function applyTextNames(force = false, source = 'pdf-text') {
  const named = nameRoomsFromText(S.rooms, S.textLayer || []);
  let n = 0;
  S.rooms.forEach((r, i) => {
    const t = named[i];
    if (!t || (!force && !DEFAULT_NAME.test(r.name) && r.nameSource !== source)) return;
    r.name = t.name; r.nameSource = source; n++;
    if (t.archetype && r.archetype === 'other') r.archetype = t.archetype;
  });
  return n;
}
function nameFromText() {
  if (!S.textLayer?.length || !S.rooms.length) return;
  record();
  const n = applyTextNames(false, S.cad ? 'cad-text' : 'pdf-text');
  selKey = ''; update();
  toast(n ? `Named ${n} room${n > 1 ? 's' : ''} from ${S.cad ? 'the drawing text' : 'the PDF text layer'}` : 'No room-name text falls inside a room with a default name', n ? 'info' : 'fail');
}
function addRoom(room) {
  record();
  const r = { id: newId('r'), name: `Room ${S.rooms.length + 1}`, archetype: 'other', polygon: room.polygon, areaPx: room.areaPx };
  S.rooms.push(r); S.sel.rooms = new Set([r.id]); S.sel.walls.clear(); update();
  toast(`Added ${r.name}: ${fmtArea(r.areaPx)}`);
}
function mergeSelectedRooms() {
  const rs = S.rooms.filter((r) => S.sel.rooms.has(r.id));
  if (rs.length < 2) return;
  const tMax = Math.max(4, ...S.walls.map((w) => w.thicknessPx)), m = mergeRoomPolygons(rs.map((r) => r.polygon), rs.map((r) => r.areaPx), S.img.width, S.img.height, Math.ceil(tMax * 1.5));
  if (!m) return;
  record();
  const keep = rs[0], merged = { ...keep, polygon: m.polygon, areaPx: m.areaPx };
  S.rooms = S.rooms.filter((r) => !S.sel.rooms.has(r.id)).concat(merged);
  S.sel.rooms = new Set([merged.id]); update();
  toast(m.pieces > 1 ? `Merged ${rs.length} rooms; they are not adjacent, so the outline covers the largest part only` : `Merged ${rs.length} rooms into ${merged.name}`);
}
function deleteSelection() {
  const nw = S.sel.walls.size, nr = S.sel.rooms.size;
  if (!nw && !nr) return;
  record();
  S.walls = S.walls.filter((w) => !S.sel.walls.has(w.id)); S.rooms = S.rooms.filter((r) => !S.sel.rooms.has(r.id));
  S.sel.walls.clear(); S.sel.rooms.clear(); update();
  toast(`Deleted ${[nw && `${nw} wall${nw > 1 ? 's' : ''}`, nr && `${nr} room${nr > 1 ? 's' : ''}`].filter(Boolean).join(' and ')}`);
}

// ---------- view ----------
function fit() {
  if (!S.img) return;
  const W = stage.clientWidth, H = stage.clientHeight, pad = 40, k = Math.min((W - pad * 2) / S.img.width, (H - pad * 2) / S.img.height);
  S.view = { k, x: (W - S.img.width * k) / 2, y: (H - S.img.height * k) / 2 }; draw();
}
function zoomAt(f, sx = stage.clientWidth / 2, sy = stage.clientHeight / 2) {
  const v = S.view, k = Math.max(MIN_K, Math.min(MAX_K, v.k * f));
  S.view = { k, x: sx - ((sx - v.x) * k) / v.k, y: sy - ((sy - v.y) * k) / v.k }; draw();
}
function actual() { const v = S.view, sx = stage.clientWidth / 2, sy = stage.clientHeight / 2; zoomAt(1 / v.k, sx, sy); }
const toImg = (sx, sy) => [(sx - S.view.x) / S.view.k, (sy - S.view.y) / S.view.k];

// ---------- drawing ----------
// The page values of the look on screen. Marks on the plan itself use SHEET and the plan's own pixels use SCAN: neither follows the look.
const page = () => lookOf(theme());
let raf = 0;
function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); }
function nonDefaultTag(m) { return m === DEFAULT_MATERIAL ? '' : m.slice(0, 3).toUpperCase(); }

// Geometry in image coordinates; k is the screen scale so line widths stay constant on screen.
function drawLayers(g, k, forExport = false) {
  const { width: w, height: h } = S.img, px = (n) => n / k;
  g.fillStyle = SCAN.paper; g.fillRect(0, 0, w, h);
  const overlays = S.layers.vector || S.layers.rooms || S.layers.raster;
  if (S.layers.plan) { g.imageSmoothingEnabled = k < 2; g.globalAlpha = overlays ? 0.55 : 1; g.drawImage(S.img, 0, 0); g.globalAlpha = 1; }
  g.imageSmoothingEnabled = false;
  if (S.layers.mask && maskCanvas && !forExport) g.drawImage(maskCanvas, 0, 0);
  if (S.layers.rooms) for (const r of S.rooms) {
    const sel = S.sel.rooms.has(r.id);
    g.beginPath(); r.polygon.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.fillStyle = sel ? SHEET.roomFillSelected : SHEET.roomFill; g.fill();
    g.setLineDash(sel ? [] : [px(5), px(3)]); g.strokeStyle = sel ? SHEET.select : SHEET.roomEdge; g.lineWidth = px(sel ? 2.5 : 1.25); g.stroke(); g.setLineDash([]);
  }
  if (S.layers.raster && rasterCanvas) g.drawImage(rasterCanvas, 0, 0);
  if (S.layers.vector) {
    // Preview walls (dashed) only while the preview differs from the applied walls.
    if (!forExport && S.preview && S.layers.mask && S.preview.walls.length !== S.walls.length) {
      g.setLineDash([px(6), px(4)]); g.strokeStyle = SHEET.select; g.lineWidth = px(1.5);
      for (const wl of S.preview.walls) { g.beginPath(); g.moveTo(...wl.a); g.lineTo(...wl.b); g.stroke(); }
      g.setLineDash([]);
    }
    g.lineCap = 'butt';
    for (const wl of S.walls) {
      const sel = S.sel.walls.has(wl.id);
      if (sel) { g.strokeStyle = SHEET.halo; g.lineWidth = Math.max(wl.thicknessPx, px(3)) + px(4); g.beginPath(); g.moveTo(...wl.a); g.lineTo(...wl.b); g.stroke(); }
      g.strokeStyle = sel ? SHEET.select : SHEET.wall; g.lineWidth = Math.max(wl.thicknessPx, px(sel ? 3 : 2));
      g.beginPath(); g.moveTo(...wl.a); g.lineTo(...wl.b); g.stroke();
      if (sel) for (const p of [wl.a, wl.b]) { g.fillStyle = SHEET.knob; g.strokeStyle = SHEET.select; g.lineWidth = px(1.5); g.fillRect(p[0] - px(3.5), p[1] - px(3.5), px(7), px(7)); g.strokeRect(p[0] - px(3.5), p[1] - px(3.5), px(7), px(7)); }
    }
  }
  if (forExport) return;
  if (S.layers.ocr && S.ocr) for (const t of S.ocr.items) { const [x, y, w, h] = t.box, low = t.conf < LOW_CONFIDENCE; g.setLineDash(low ? [px(4), px(3)] : []); g.strokeStyle = low ? SHEET.lowConfidence : SHEET.select; g.lineWidth = px(1.5); g.strokeRect(x, y, w, h); g.setLineDash([]); }
  if (S.layers.text && S.textLayer) for (const t of S.textLayer) { g.strokeStyle = SHEET.textMark; g.lineWidth = px(1.5); g.beginPath(); g.moveTo(t.x - px(5), t.y); g.lineTo(t.x + px(5), t.y); g.moveTo(t.x, t.y - px(5)); g.lineTo(t.x, t.y + px(5)); g.stroke(); }
  const line = (a, b, color, dash = []) => { g.setLineDash(dash.map(px)); g.strokeStyle = color; g.lineWidth = px(2); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]); };
  const dot = (p, color) => { g.fillStyle = SHEET.knob; g.strokeStyle = color; g.lineWidth = px(2); g.beginPath(); g.arc(p[0], p[1], px(4.5), 0, 7); g.fill(); g.stroke(); };
  if (S.scale.points && !S.scaleDraft) { line(...S.scale.points, SHEET.select, [8, 4]); S.scale.points.forEach((p) => dot(p, SHEET.select)); }
  for (const m of S.measures) { line(m.a, m.b, SHEET.measure); dot(m.a, SHEET.measure); dot(m.b, SHEET.measure); }
  if (S.scaleDraft) { const [a, b] = S.scaleDraft; line(a, b || S.cursor || a, SHEET.select, [6, 3]); dot(a, SHEET.select); if (b) dot(b, SHEET.select); }
  if (S.draft && S.cursor) {
    const end = S.draft.kind === 'wall' ? snapWallEnd(S.draft.a, S.cursor, S.shift) : S.cursor;
    if (S.draft.kind === 'wall') { g.strokeStyle = SHEET.draftWall; g.lineWidth = Math.max(typicalThickness(), px(2)); g.beginPath(); g.moveTo(...S.draft.a); g.lineTo(...end); g.stroke(); }
    else if (S.draft.kind === 'rect' || S.draft.kind === 'crop') { const [x0, y0] = S.draft.a, [x1, y1] = S.cursor; g.setLineDash([px(6), px(4)]); g.strokeStyle = SHEET.select; g.lineWidth = px(1.5); g.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); g.setLineDash([]); }
    else line(S.draft.a, end, SHEET.measure, [6, 3]);
    dot(S.draft.a, SHEET.select);
  }
  if (S.cropDraft) { const c = S.cropDraft; g.fillStyle = SHEET.cropShade; g.beginPath(); g.rect(0, 0, w, h); g.rect(c.x, c.y, c.w, c.h); g.fill('evenodd'); g.strokeStyle = SHEET.select; g.lineWidth = px(2); g.strokeRect(c.x, c.y, c.w, c.h); }
  if (S.tool === 'erase' && S.cursor) { g.strokeStyle = SHEET.erase; g.lineWidth = px(1.5); g.beginPath(); g.arc(S.cursor[0], S.cursor[1], eraseRadius(), 0, 7); g.stroke(); }
}
function label(g, x, y, lines, opts = {}) {
  const fs = opts.size || 12, P = opts.look || page();
  g.font = `600 ${fs}px "SF Pro Text",-apple-system,system-ui,sans-serif`;
  const widths = lines.map((l, i) => { g.font = i ? `${fs - 1}px "SF Mono",ui-monospace,Menlo,monospace` : `600 ${fs}px "SF Pro Text",-apple-system,system-ui,sans-serif`; return g.measureText(l).width; });
  const bw = Math.max(...widths) + 10, bh = lines.length * (fs + 3) + 6;
  g.fillStyle = P.float; g.strokeStyle = opts.border || P.edge; g.lineWidth = 1;
  g.beginPath(); g.roundRect(x - bw / 2, y - bh / 2, bw, bh, 4); g.fill(); g.stroke();
  lines.forEach((l, i) => { g.font = i ? `${fs - 1}px "SF Mono",ui-monospace,Menlo,monospace` : `600 ${fs}px "SF Pro Text",-apple-system,system-ui,sans-serif`; g.fillStyle = i ? P.mute : P.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(l, x, y - bh / 2 + 3 + (fs + 3) * (i + 0.5)); });
}
// Labels in output coordinates: map(x, y) converts image to output coordinates. P is the look they are drawn in.
function drawLabels(g, map, scaleK, fs = 12, P = page()) {
  if (S.layers.rooms) for (const r of S.rooms) {
    const [x0, y0, x1, y1] = polygonBBox(r.polygon);
    if ((x1 - x0) * scaleK < 46 || (y1 - y0) * scaleK < 26) continue;
    const [sx, sy] = map((x0 + x1) / 2, (y0 + y1) / 2);
    label(g, sx, sy, [r.name || r.id, `${fmtArea(r.areaPx).replace(' (unscaled)', '')}${r.archetype !== 'other' ? ` · ${r.archetype}` : ''}`], { size: fs, look: P, border: S.sel.rooms.has(r.id) ? P.sig : undefined });
  }
  if (S.layers.vector && scaleK > 0.6) for (const wl of S.walls) {
    const t = nonDefaultTag(wl.material);
    if (!t) continue;
    const [sx, sy] = map((wl.a[0] + wl.b[0]) / 2, (wl.a[1] + wl.b[1]) / 2);
    g.font = `600 ${fs - 2}px "SF Mono",ui-monospace,Menlo,monospace`; const tw = g.measureText(t).width + 6;
    g.fillStyle = P.panel; g.strokeStyle = P.sig; g.lineWidth = 1; g.fillRect(sx - tw / 2, sy - 8, tw, 16); g.strokeRect(sx - tw / 2, sy - 8, tw, 16);
    g.fillStyle = P.sig; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, sx, sy);
  }
}
function render() {
  const P = page(), dpr = window.devicePixelRatio || 1, W = stage.clientWidth, H = stage.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = `${W}px`; cv.style.height = `${H}px`; }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = P.bg; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!S.img) return;
  const { x, y, k } = S.view;
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
  drawLayers(ctx, k);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.strokeRect(x - 0.5, y - 0.5, S.img.width * k + 1, S.img.height * k + 1); // the edge of the page: the light stage is as white as the paper
  const map = (ix, iy) => [ix * k + x, iy * k + y];
  drawLabels(ctx, map, k);
  if (S.layers.ocr && S.ocr && k > 0.35) for (const t of S.ocr.items) { const [sx, sy] = map(t.box[0], t.box[1] + t.box[3]), low = t.conf < LOW_CONFIDENCE; ctx.font = '600 11px "SF Mono",ui-monospace,Menlo,monospace'; const lab = `${t.str} ${t.conf}${low ? ' LOW' : ''}`; const tw = ctx.measureText(lab).width + 6; ctx.fillStyle = P.float; ctx.fillRect(sx, sy + 1, tw, 15); ctx.fillStyle = low ? P.warn : P.sig; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(lab, sx + 3, sy + 2); }
  if (S.layers.text && S.textLayer) for (const t of S.textLayer) { const [sx, sy] = map(t.x, t.y); ctx.font = '11px "SF Mono",ui-monospace,Menlo,monospace'; const lab = `"${t.str}"`; ctx.fillStyle = P.float; ctx.fillRect(sx + 3, sy - 17, ctx.measureText(lab).width + 6, 15); ctx.fillStyle = P.ok; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(lab, sx + 6, sy - 3); }
  for (const m of S.measures) { const [sx, sy] = map((m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2); label(ctx, sx, sy - 14, [fmtLen(dist(m.a, m.b))]); }
  if (S.draft && S.cursor && (S.draft.kind === 'measure' || S.draft.kind === 'wall')) {
    const end = S.draft.kind === 'wall' ? snapWallEnd(S.draft.a, S.cursor, S.shift) : S.cursor, [sx, sy] = map((S.draft.a[0] + end[0]) / 2, (S.draft.a[1] + end[1]) / 2);
    label(ctx, sx, sy - 14, [fmtLen(dist(S.draft.a, end))]);
  }
  if (S.scale.points && !S.scaleDraft) { const [a, b] = S.scale.points, [sx, sy] = map((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); label(ctx, sx, sy - 14, [`scale ref ${S.scale.distance} ${S.scale.unit}`], { border: P.ok }); }
  renderScaleBar();
  $('#zoomPct').textContent = `${Math.round(k * 100)}%`;
}
function renderScaleBar() {
  const el = $('#scalebar');
  if (!S.img) { el.hidden = true; return; }
  el.hidden = false;
  if (!mpp()) { el.dataset.s = 'unscaled'; el.innerHTML = 'UNSCALED · lengths and areas in px'; return; }
  el.dataset.s = 'ok';
  const per = (mpp() / unitLen()) / S.view.k, target = 120 * per, nice = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => n >= target * 0.6) || 1000;
  el.innerHTML = `${nice} ${S.scale.unit}<div class="bar" style="width:${(nice / per).toFixed(1)}px"></div>`;
}

// ---------- tools and pointer ----------
const HINTS = {
  select: 'Click a wall or room to select it; <b>Shift</b>-click adds. Drag empty space to pan.',
  scale: 'Click two points a known distance apart, then type the distance in the inspector.',
  measure: 'Click two points to measure. Lengths use the scale (or px when unscaled).',
  wall: 'Click the start, then the end. Snaps horizontal or vertical; hold <b>Shift</b> for any angle. <b>Esc</b> cancels.',
  erase: 'Click a vector wall to delete it, or drag over raster walls to erase pixels.',
  room: 'Click inside an enclosed area to add it as a room, or drag a rectangle.',
  crop: 'Drag a rectangle around the part of the plan to keep, then Apply crop.',
};
function setTool(t) {
  if (!S.img && t !== 'select') return;
  S.tool = t; S.draft = null; if (t !== 'scale') S.scaleDraft = null; if (t !== 'crop') S.cropDraft = null;
  update();
}
const typicalThickness = () => { const ts = S.walls.map((w) => w.thicknessPx).sort((a, b) => a - b); return ts.length ? ts[ts.length >> 1] : Math.max(2, Math.round(3 * (S.source?.dpi || 100) / 100)); };
const eraseRadius = () => Math.max(2, 10 / S.view.k);
function snapWallEnd(a, p, free) {
  let q = p;
  if (!free) q = Math.abs(p[0] - a[0]) >= Math.abs(p[1] - a[1]) ? [p[0], a[1]] : [a[0], p[1]];
  const tol = 8 / S.view.k;
  for (const w of S.walls) for (const e of [w.a, w.b]) if (dist(e, q) < tol) return free ? e.slice() : Math.abs(p[0] - a[0]) >= Math.abs(p[1] - a[1]) ? [e[0], a[1]] : [a[0], e[1]];
  return q;
}
function snapPoint(p) {
  const tol = 8 / S.view.k;
  for (const w of S.walls) for (const e of [w.a, w.b]) if (dist(e, p) < tol) return e.slice();
  return p;
}
function wallAt(p) {
  let best = null, bd = Infinity;
  for (const w of S.walls) { const d = segDist(p, w.a, w.b); if (d <= w.thicknessPx / 2 + 5 / S.view.k && d < bd) { bd = d; best = w; } }
  return best;
}
function roomAt(p) {
  let best = null;
  for (const r of S.rooms) if (pointInPolygon(p[0], p[1], r.polygon) && (!best || r.areaPx < best.areaPx)) best = r;
  return best;
}
let pan = null, erasing = false, roomDown = null;
function eraseAt(p) {
  if (!S.raster) return;
  const { width: w, height: h } = S.img, r = eraseRadius();
  for (let y = Math.max(0, Math.floor(p[1] - r)); y <= Math.min(h - 1, Math.ceil(p[1] + r)); y++)
    for (let x = Math.max(0, Math.floor(p[0] - r)); x <= Math.min(w - 1, Math.ceil(p[0] + r)); x++)
      if ((x + 0.5 - p[0]) ** 2 + (y + 0.5 - p[1]) ** 2 <= r * r) S.raster[y * w + x] = 0;
}
cv.addEventListener('pointerdown', (e) => {
  if (!S.img) return;
  cv.setPointerCapture(e.pointerId);
  const rect = cv.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top, p = toImg(sx, sy);
  S.shift = e.shiftKey;
  if (e.button === 1 || e.button === 2 || S.space) { pan = { sx, sy, x: S.view.x, y: S.view.y }; return; }
  const t = S.tool;
  if (t === 'select') {
    const w = wallAt(p), r = w ? null : roomAt(p);
    if (!e.shiftKey) { S.sel.walls.clear(); S.sel.rooms.clear(); }
    if (w) S.sel.walls.has(w.id) && e.shiftKey ? S.sel.walls.delete(w.id) : S.sel.walls.add(w.id);
    else if (r) S.sel.rooms.has(r.id) && e.shiftKey ? S.sel.rooms.delete(r.id) : S.sel.rooms.add(r.id);
    else pan = { sx, sy, x: S.view.x, y: S.view.y };
    update();
  } else if (t === 'scale') {
    const q = snapPoint(p);
    if (!S.scaleDraft || S.scaleDraft[1]) S.scaleDraft = [q];
    else { S.scaleDraft = [S.scaleDraft[0], q]; update(); setTimeout(() => $('#scaleDist')?.focus(), 0); }
    update();
  } else if (t === 'measure') {
    const q = snapPoint(p);
    if (!S.draft) S.draft = { kind: 'measure', a: q };
    else { S.measures.push({ a: S.draft.a, b: q }); S.draft = null; update(); }
    draw();
  } else if (t === 'wall') {
    if (!S.draft) S.draft = { kind: 'wall', a: snapPoint(p) };
    else {
      const b = snapWallEnd(S.draft.a, p, e.shiftKey);
      if (dist(S.draft.a, b) >= 2) {
        record();
        const wl = { id: newId('w'), a: S.draft.a.map((v) => Math.round(v * 10) / 10), b: b.map((v) => Math.round(v * 10) / 10), thicknessPx: typicalThickness(), material: DEFAULT_MATERIAL, origin: 'drawn' };
        S.walls.push(wl); S.sel.walls = new Set([wl.id]); S.sel.rooms.clear();
        toast(`Wall ${wl.id} added: ${fmtLen(dist(wl.a, wl.b))}`);
      }
      S.draft = null; update();
    }
    draw();
  } else if (t === 'erase') {
    const w = wallAt(p);
    if (w) { record(); S.walls = S.walls.filter((x) => x !== w); S.sel.walls.delete(w.id); toast(`Deleted wall ${w.id}`); update(); return; }
    if (S.raster) { record(); S.raster = S.raster.slice(); erasing = true; eraseAt(p); buildRasterCanvas(); draw(); }
  } else if (t === 'room') {
    roomDown = { sx, sy, p }; S.draft = { kind: 'rect', a: p };
  } else if (t === 'crop') {
    S.draft = { kind: 'crop', a: p }; S.cropDraft = null;
  }
});
cv.addEventListener('pointermove', (e) => {
  if (!S.img) return;
  const rect = cv.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top, p = toImg(sx, sy);
  S.cursor = p; S.shift = e.shiftKey;
  $('#cursor').textContent = p[0] >= 0 && p[1] >= 0 && p[0] < S.img.width && p[1] < S.img.height ? `x ${p[0].toFixed(0)} y ${p[1].toFixed(0)} px${mpp() ? ` · ${(p[0] * mpp()).toFixed(2)}, ${(p[1] * mpp()).toFixed(2)} m` : ''}` : '';
  if (pan) { S.view.x = pan.x + sx - pan.sx; S.view.y = pan.y + sy - pan.sy; draw(); return; }
  if (erasing) { eraseAt(p); buildRasterCanvasThrottled(); }
  draw();
});
let rasterTimer = 0;
function buildRasterCanvasThrottled() { if (!rasterTimer) rasterTimer = setTimeout(() => { rasterTimer = 0; buildRasterCanvas(); draw(); }, 50); }
cv.addEventListener('pointerup', (e) => {
  if (pan) { pan = null; return; }
  if (erasing) { erasing = false; buildRasterCanvas(); draw(); return; }
  const rect = cv.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top, p = toImg(sx, sy);
  if (S.tool === 'room' && roomDown) {
    const moved = Math.hypot(sx - roomDown.sx, sy - roomDown.sy) > 6, a = roomDown.p;
    roomDown = null; S.draft = null;
    if (moved) {
      const x0 = Math.max(0, Math.min(a[0], p[0])), y0 = Math.max(0, Math.min(a[1], p[1])), x1 = Math.min(S.img.width, Math.max(a[0], p[0])), y1 = Math.min(S.img.height, Math.max(a[1], p[1]));
      if ((x1 - x0) * (y1 - y0) >= 16) addRoom({ polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((q) => q.map((v) => Math.round(v))), areaPx: Math.round((x1 - x0) * (y1 - y0)) });
    } else {
      const existing = roomAt(p);
      if (existing) { S.sel.rooms = new Set([existing.id]); S.sel.walls.clear(); update(); return; }
      if (!S.walls.length && !S.raster) return toast('Apply detected walls first, or drag a rectangle', 'fail');
      const r = roomAtPoint(barrier(), S.img.width, S.img.height, p[0], p[1], { gapPx: gapPx() });
      if (r) addRoom(r); else toast('No enclosed area here (on a wall, or open to the outside). Drag a rectangle instead.', 'fail');
    }
    draw();
  } else if (S.tool === 'crop' && S.draft?.kind === 'crop') {
    const a = S.draft.a, x0 = Math.max(0, Math.min(a[0], p[0])), y0 = Math.max(0, Math.min(a[1], p[1])), x1 = Math.min(S.img.width, Math.max(a[0], p[0])), y1 = Math.min(S.img.height, Math.max(a[1], p[1]));
    S.draft = null; S.cropDraft = x1 - x0 > 20 && y1 - y0 > 20 ? { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } : null;
    update();
  }
});
cv.addEventListener('pointerleave', () => { S.cursor = null; $('#cursor').textContent = ''; draw(); });
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => {
  if (!S.img) return;
  e.preventDefault();
  const rect = cv.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey || !e.deltaX) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - rect.left, e.clientY - rect.top);
  else { S.view.x -= e.deltaX; S.view.y -= e.deltaY; draw(); }
}, { passive: false });
new ResizeObserver(() => draw()).observe(stage);

// ---------- scale ----------
function applyScale() {
  const d = parseFloat($('#scaleDist').value), unit = $('#scaleUnit').value, [a, b] = S.scaleDraft || [];
  if (!a || !b) return;
  if (!(d > 0)) return toast('Type a positive distance', 'fail');
  const px = dist(a, b);
  if (px < 5) return toast('The two points are too close together: pick points further apart', 'fail');
  record();
  S.scale = { metresPerPixel: (unit === 'ft' ? d * FT : d) / px, points: [a, b], distance: d, unit };
  S.scaleDraft = null; S.tool = 'select';
  syncControls(); update();
  toast(`Scale set: ${mpp().toFixed(4)} m/px from ${d} ${unit} over ${px.toFixed(1)} px`);
}
function clearScale() { record(); S.scale = { metresPerPixel: null, points: null, distance: null, unit: S.scale.unit }; syncControls(); update(); toast('Scale cleared: lengths and areas are in px'); }

// ---------- inspector ----------
function syncControls() {
  const p = S.params;
  $('#pInk').value = p.inkMode; $('#pCon').value = p.contrast; $('#pThr').value = p.threshold; $('#pComp').value = p.minComponentPx; $('#pLen').value = p.minWallLenPx; $('#pClose').value = p.closeRadiusPx;
  $('#pDiag').checked = p.vectorizeDiagonals !== false; $('#pSimp').value = p.simplifyPx; $('#pSnap').value = p.snapDeg;
  const gap = $('#pGap'), area = $('#pArea');
  if (mpp()) {
    Object.assign(gap, { min: 0.3, max: 4, step: 0.1 }); gap.value = p.doorGapM;
    Object.assign(area, { min: 0.5, max: 60, step: 0.5 }); area.value = p.minRoomAreaM2;
  } else {
    Object.assign(gap, { min: 0, max: 120, step: 1 }); gap.value = p.doorGapPx;
    Object.assign(area, { min: 50, max: 40000, step: 50 }); area.value = p.minRoomAreaPx;
  }
  $('#exBuilding').value = S.exportOptions.building; $('#exFloor').value = S.exportOptions.floor; $('#exHeight').value = S.exportOptions.floorHeightM;
}
function update() {
  const has = !!S.img, sc = mpp();
  $('#empty').hidden = has; $('#hint').hidden = !has; $('#zoom').hidden = !has;
  // top bar
  const fn = $('#fname'); fn.textContent = S.source?.name || 'No plan'; fn.classList.toggle('none', !S.source); fn.title = S.source?.name || '';
  const page = $('#page'), canRender = has && !!S.base;
  page.disabled = !canRender || S.source.kind !== 'pdf' || S.source.pageCount < 2;
  if (S.source?.kind === 'pdf' && page.options.length !== S.source.pageCount) page.innerHTML = Array.from({ length: S.source.pageCount }, (_, i) => `<option value="${i + 1}">${i + 1} of ${S.source.pageCount}</option>`).join('');
  if (S.source?.kind === 'pdf') page.value = S.source.page;
  $('#dpi').disabled = !canRender || S.source.kind !== 'pdf'; if (S.source?.dpi) $('#dpi').value = S.source.dpi;
  $('#rotate').disabled = !canRender; $('#cropBtn').disabled = !canRender; $('#cropBtn').setAttribute('aria-pressed', S.tool === 'crop');
  for (const id of ['#page', '#dpi', '#rotate', '#cropBtn']) { const el = $(id); el.dataset.title ??= el.title; el.title = has && !S.base ? 'Re-open the source file to change page, resolution, rotation or crop' : el.dataset.title; }
  const badge = $('#scaleBadge');
  if (!has) { badge.dataset.s = 'none'; badge.textContent = S.pending ? 'Plan image missing' : 'No plan'; }
  else if (sc) { badge.dataset.s = 'ok'; badge.textContent = `Scale: ${sc.toFixed(4)} m/px`; }
  else { badge.dataset.s = 'unscaled'; badge.textContent = '! Unscaled'; }
  $('#undo').disabled = !hist.canUndo; $('#redo').disabled = !hist.canRedo; $('#saveProj').disabled = !has;
  // rail
  document.querySelectorAll('.tool').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.tool === S.tool); b.disabled = !has && b.dataset.tool !== 'select'; });
  let hint = HINTS[S.tool];
  if (S.tool === 'scale' && S.scaleDraft?.length === 1) hint = 'Click the second point of the known dimension.';
  if (S.tool === 'scale' && S.scaleDraft?.length === 2) hint = 'Type the real distance in the inspector and press Enter.';
  $('#hint').innerHTML = `<b>${S.tool[0].toUpperCase() + S.tool.slice(1)}</b> · ${hint}`;
  $('#cropbar').hidden = S.tool !== 'crop'; $('#cropApply').disabled = !S.cropDraft; $('#cropReset').disabled = !S.crop;
  updateSelection(); updateScaleSection(); updateDetection(); updateRooms(); updateLegend(); updateExport(); updateCad(); updateOcr();
  cv.setAttribute('aria-label', has ? `Plan ${S.img.width} by ${S.img.height} px, ${S.walls.length} walls, ${S.rooms.length} rooms, ${sc ? `scale ${sc.toFixed(4)} metres per pixel` : 'unscaled'}` : 'No plan loaded');
  cv.style.cursor = S.tool === 'select' ? 'default' : 'crosshair';
  draw();
}
function updateScaleSection() {
  const body = $('#scaleBody'), sc = mpp();
  $('#scaleSum').textContent = sc ? `${sc.toFixed(4)} m/px` : S.img ? 'unscaled' : '';
  if (!S.img) { body.innerHTML = '<p class="note">Open a plan first.</p>'; }
  else if (S.scaleDraft?.length === 2) {
    const px = dist(...S.scaleDraft);
    if (!$('#scaleDist')) {
      body.innerHTML = `<p class="note">Reference line: <span class="num" id="scalePx"></span>. Real distance:</p>
        <div class="inrow"><input id="scaleDist" type="number" min="0" step="any" inputmode="decimal" aria-label="Real distance"><select id="scaleUnit" aria-label="Unit"><option value="m">m</option><option value="ft">ft</option></select><button class="btn primary" id="scaleSet">Set scale</button></div>
        <button class="btn" id="scaleCancel">Cancel</button>`;
      $('#scaleUnit').value = S.scale.unit;
      $('#scaleSet').onclick = applyScale; $('#scaleCancel').onclick = () => { S.scaleDraft = null; update(); };
      $('#scaleDist').onkeydown = (e) => { if (e.key === 'Enter') applyScale(); if (e.key === 'Escape') { S.scaleDraft = null; update(); } };
    }
    $('#scalePx').textContent = `${px.toFixed(1)} px`;
  } else if (sc && !S.scale.points) {
    body.innerHTML = `<div class="okline">Scaled from ${S.cad ? 'CAD units' : 'the project file'}: ${sc.toFixed(4)} m/px</div><dl class="kv"><dt>Units</dt><dd>${esc(S.cad?.unitSource ?? 'stored scale')}</dd><dt>Plan size</dt><dd class="num">${(S.img.width * sc).toFixed(1)} x ${(S.img.height * sc).toFixed(1)} m</dd></dl>`;
  } else if (sc) {
    body.innerHTML = `<div class="okline">Scaled: ${sc.toFixed(4)} m/px</div><dl class="kv"><dt>Reference</dt><dd class="num">${S.scale.distance} ${S.scale.unit} over ${dist(...S.scale.points).toFixed(1)} px</dd><dt>Plan size</dt><dd class="num">${((S.img.width * sc) / unitLen()).toFixed(1)} x ${((S.img.height * sc) / unitLen()).toFixed(1)} ${S.scale.unit}</dd></dl>
      <div class="btnrow"><button class="btn" id="rescale">Set again (S)</button><button class="btn" id="clrScale">Clear scale</button></div>`;
    $('#rescale').onclick = () => setTool('scale'); $('#clrScale').onclick = clearScale;
  } else {
    body.innerHTML = `<div class="warnline">! Unscaled: lengths and areas are in px, and the designer export is disabled.</div><p class="note">This plan may have no scale bar. Use a dimension you know (a door leaf, a room width from drawings) and say where it came from.</p><div class="btnrow"><button class="btn primary" id="startScale">Set scale (S)</button></div>`;
    $('#startScale').onclick = () => setTool('scale');
  }
  const ml = $('#measures');
  ml.innerHTML = S.measures.map((m, i) => `<li><span>Measure ${i + 1}</span><span>${fmtLen(dist(m.a, m.b))}</span></li>`).join('');
  $('#measureBtns').hidden = !S.measures.length;
}
function updateDetection() {
  const p = S.params, pv = S.preview, has = !!S.img;
  $('#oCon').textContent = p.contrast; $('#oThr').textContent = p.threshold; $('#oComp').textContent = `${p.minComponentPx} px`; $('#oLen').textContent = `${p.minWallLenPx} px`; $('#oClose').textContent = `${p.closeRadiusPx} px`;
  $('#oSimp').textContent = `${(+p.simplifyPx).toFixed(1)} px`; $('#oSnap').textContent = `${p.snapDeg}°`;
  const ink = pv?.stats.ink; // what 'auto' settled on for this plan
  $('#oInk').textContent = p.inkMode === 'auto' && ink ? `${ink}${pv.stats.darkPage ? ', dark' : ''}` : '';
  $('#pCon').disabled = !has || p.inkMode === 'fixed' || (p.inkMode === 'auto' && ink !== 'adaptive');
  for (const id of ['#pInk', '#pThr', '#pComp', '#pLen', '#pClose', '#pDiag']) $(id).disabled = !has;
  if (p.inkMode === 'adaptive') $('#pThr').disabled = true;
  $('#pSimp').disabled = $('#pSnap').disabled = !has || p.vectorizeDiagonals === false;
  $('#applyWalls').disabled = !pv;
  if (pv) {
    const st = pv.stats, share = st.maskPx ? Math.round((100 * st.residualPx) / st.maskPx) : 0, cov = st.nonOrthoPx ? Math.round(100 * (1 - st.residualPx / st.nonOrthoPx)) : 100;
    $('#detSum').textContent = `${pv.walls.length} walls`;
    $('#detNote').innerHTML = `Preview: <span class="num">${pv.walls.length}</span> walls, <span class="num">${st.diagonal}</span> of them diagonal. ${p.vectorizeDiagonals === false ? 'Diagonal vectorising is off: ' : `Vectors cover <span class="num">${cov}%</span> of the non-orthogonal pixels; `}<span class="num">${share}%</span> of wall pixels stay raster (mostly door swings, text and fixtures). <span class="num">${pv.ms} ms</span>. Apply replaces current walls; undo restores them.`;
  } else $('#detSum').textContent = '';
}
function updateRooms() {
  const sc = mpp(), p = S.params;
  $('#lGap').textContent = sc ? 'Close door gaps under' : 'Close door gaps under (unscaled, px)';
  $('#lArea').textContent = sc ? 'Smallest room' : 'Smallest room (unscaled, px²)';
  $('#oGap').textContent = sc ? `${(+p.doorGapM).toFixed(1)} m` : `${p.doorGapPx} px`;
  $('#oArea').textContent = sc ? `${p.minRoomAreaM2} m²` : `${p.minRoomAreaPx}`;
  $('#pGap').disabled = $('#pArea').disabled = !S.img;
  $('#detectRooms').disabled = !S.img || (!S.walls.length && !S.raster);
  $('#roomSum').textContent = S.rooms.length ? `${S.rooms.length} rooms` : '';
  const tl = S.textLayer?.length || 0, fromText = S.rooms.filter((r) => r.nameSource === 'pdf-text').length;
  $('#nameText').disabled = !tl || !S.rooms.length;
  const fromCad = S.rooms.filter((r) => r.nameSource === 'cad-text' || r.nameSource === 'ifc-space').length;
  $('#textNote').textContent = !S.img ? '' : S.cad ? `Drawing text: ${tl} TEXT/MTEXT items${fromCad ? `; ${fromCad} room names came from the drawing (${S.cad.kind === 'ifc' ? 'IfcSpace names' : 'text inside room outlines'})` : ''}.`
    : tl ? `PDF text layer: ${tl} text items${fromText ? `; ${fromText} room names came from it` : ''}. Names come only from text inside a room outline; words drawn as pixels need OCR (below).`
    : S.text?.reason ? `${S.text.reason}: use OCR below, or name rooms by hand.` : 'No PDF text layer available (re-open the source PDF to read it).';
  $('#roomNote').textContent = !S.walls.length && !S.raster ? 'Apply detected walls first. Rooms are enclosed areas between walls.' : `Regions closed off by walls, with openings narrower than the door gap treated as closed. ${S.rooms.length ? 'Running again keeps names where rooms overlap.' : ''}`;
}
function updateLegend() {
  const counts = new Map();
  for (const w of S.walls) counts.set(w.material, (counts.get(w.material) || 0) + 1);
  $('#matSum').textContent = S.walls.length ? `${S.walls.length} walls` : '';
  $('#legend').innerHTML = counts.size ? [...counts].sort((a, b) => b[1] - a[1]).map(([m, n]) => `<li><button data-mat="${esc(m)}">${esc(materialLabel(m))}${nonDefaultTag(m) ? ` <span class="mono">[${nonDefaultTag(m)}]</span>` : ''}</button><span class="num">${n}</span></li>`).join('') : '<li class="note">No walls yet.</li>';
  document.querySelectorAll('#legend button').forEach((b) => (b.onclick = () => { S.sel.walls = new Set(S.walls.filter((w) => w.material === b.dataset.mat).map((w) => w.id)); S.sel.rooms.clear(); setTool('select'); }));
}
function updateExport() {
  const has = !!S.img, sc = mpp();
  $('#exPng').disabled = !has; $('#exDesigner').disabled = !has || !sc || !S.rooms.length;
  $('#exNote').innerHTML = !has ? 'Open a plan first.' : !sc ? '<span style="color:var(--warn);font-weight:600">! Designer export needs a scale</span> (it works in metres).' : !S.rooms.length ? 'Detect or add rooms to export them.' : `Exports ${S.rooms.length} rooms as boxes in metres (campus model format) and ${S.walls.length} vector walls.${S.raster ? ' Raster walls are not exported.' : ''}`;
}
const matOptions = (sel) => {
  const groups = [...new Set(MATERIALS.map((m) => m.group))];
  return groups.map((g) => `<optgroup label="${esc(g)}">${MATERIALS.filter((m) => m.group === g).map((m) => `<option value="${m.id}"${m.id === sel ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</optgroup>`).join('');
};

const MATERIAL_SOURCE = { 'layer-guess': 'guessed from layer name', 'ifc-material': 'IFC material layers', 'role-guess': 'guessed from element type', user: 'set by you' };
const fmtDb = (v) => (v == null ? '–' : v.toFixed(1));
function wallDetails(w) {
  const sc = mpp(), L = wallLoss({ ...w, thicknessM: sc ? w.thicknessPx * sc : null });
  const prov = w.layer ? `<dt>Layer</dt><dd class="mono">${esc(w.layer)}${w.name ? ` · ${esc(w.name)}` : ''}</dd><dt>Role</dt><dd>${esc(w.role ?? 'wall')}</dd><dt>Material from</dt><dd>${w.materialSource === 'layer-guess' ? '<span class="guess">guess</span> ' : ''}${esc(MATERIAL_SOURCE[w.materialSource] ?? 'detected default')}</dd><dt>Thickness from</dt><dd>${esc(w.thicknessSource ?? '')}</dd>` : `<dt>Angle</dt><dd class="num">${((((Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) * 180) / Math.PI) % 180 + 180) % 180).toFixed(1)}°</dd>`;
  const layers = w.layers?.length ? `<ul>${w.layers.map((l) => `<li>${esc(l.name)}: ${esc(l.material ?? 'unrecognised')}${Number.isFinite(l.thicknessM) && l.thicknessM > 0 ? `, ${(l.thicknessM * 1000).toFixed(1)} mm` : ''}</li>`).join('')}</ul>` : '';
  return `<dl class="kv">${prov}</dl><div class="att"><h3>Attenuation per wall crossing (normal incidence)</h3><dl class="kv">
    <dt>P.2040 idealised</dt><dd class="num">${L.p2040 ? `2.4 GHz ${fmtDb(L.p2040[2.4])} · 5 GHz ${fmtDb(L.p2040[5])} · 6 GHz ${fmtDb(L.p2040[6])} dB` : '–'}</dd><dt></dt><dd class="note" style="margin:0">${esc(L.p2040Note)}</dd>
    <dt>Measured-style</dt><dd class="num">${L.measured ? `${L.measured[5]} dB @5 GHz` : 'none for this material'}</dd>${L.measured ? `<dt></dt><dd class="note" style="margin:0">${esc(L.measuredNote)}</dd>` : ''}</dl>${layers}
    <label class="field"><span>Export uses</span><select id="selLoss"><option value="measured"${L.model === 'measured' ? ' selected' : ''}${L.measured ? '' : ' disabled'}>measured-style${L.measured ? '' : ' (none)'}</option><option value="p2040"${L.model === 'p2040' ? ' selected' : ''}>P.2040 idealised</option></select></label>
    <p class="note" style="margin:2px 0 0">P.2040 treats the wall as a homogeneous slab; real stud partitions measure about 8-10x more loss, so measured-style is the default where it exists.</p></div>`;
}
let selKey = '', preEdit = null;
function updateSelection() {
  const ws = S.walls.filter((w) => S.sel.walls.has(w.id)), rs = S.rooms.filter((r) => S.sel.rooms.has(r.id));
  const key = JSON.stringify([ws.map((w) => [w.id, w.material, w.a, w.b, w.lossModel, w.materialSource]), rs.map((r) => [r.id, r.archetype, r.areaPx]), mpp()]);
  if (key === selKey && $('#selBody').contains(document.activeElement)) return; // do not rebuild under the user's cursor
  selKey = key;
  const body = $('#selBody');
  if (!ws.length && !rs.length) { body.innerHTML = `<p class="note">${S.img ? 'Nothing selected. Use Select (V) and click a wall or room.' : 'Open a plan to start.'}</p>`; return; }
  let html = '';
  if (ws.length) {
    const mats = new Set(ws.map((w) => w.material)), one = ws[0];
    html += ws.length === 1
      ? `<dl class="kv"><dt>Wall</dt><dd class="num">${esc(one.id)} · ${{ drawn: 'drawn', cad: 'from CAD' }[one.origin] ?? 'detected'}</dd><dt>Length</dt><dd class="num">${fmtLen(dist(one.a, one.b))}</dd><dt>Thickness</dt><dd class="num">${mpp() ? `${(one.thicknessPx * mpp()).toFixed(2)} m · ` : ''}${one.thicknessPx} px</dd></dl>`
      : `<p class="note"><b style="color:var(--ink)">${ws.length} walls selected</b>, total ${fmtLen(ws.reduce((s, w) => s + dist(w.a, w.b), 0))}</p>`;
    if (ws.length === 1) html += wallDetails(one);
    html += `<label class="field"><span>Material${mats.size > 1 ? ' (mixed)' : ''}</span><select id="selMat">${mats.size > 1 ? '<option value="" selected>Mixed: choose to set all</option>' : ''}${matOptions(mats.size === 1 ? one.material : '')}</select></label>`;
  }
  if (rs.length) {
    const r = rs[0];
    html += rs.length === 1
      ? `<label class="field"><span>Room name</span><input id="selName" value="${esc(r.name)}" autocomplete="off"></label>
         <label class="field"><span>Archetype</span><select id="selArch">${ARCHETYPES.map((a) => `<option${a === r.archetype ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
         <dl class="kv"><dt>Area</dt><dd class="num">${fmtArea(r.areaPx)}</dd><dt>Outline</dt><dd class="num">${r.polygon.length} points</dd><dt>Name from</dt><dd>${{ 'pdf-text': 'PDF text layer', 'cad-text': 'drawing TEXT/MTEXT', 'ifc-space': 'IfcSpace name', user: 'typed' }[r.nameSource] ?? 'default'}</dd></dl>`
      : `<p class="note"><b style="color:var(--ink)">${rs.length} rooms selected</b>, total ${fmtArea(rs.reduce((s, x) => s + x.areaPx, 0))}</p><label class="field"><span>Archetype for all selected</span><select id="selArchAll"><option value="" selected>Choose to set all</option>${ARCHETYPES.map((a) => `<option>${a}</option>`).join('')}</select></label><div class="btnrow"><button class="btn primary" id="selMerge">Merge rooms</button></div>`;
  }
  html += `<div class="btnrow"><button class="btn" id="selDel">Delete ${[ws.length && `${ws.length > 1 ? ws.length + ' ' : ''}wall${ws.length > 1 ? 's' : ''}`, rs.length && `${rs.length > 1 ? rs.length + ' ' : ''}room${rs.length > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} <kbd>Del</kbd></button></div>`;
  body.innerHTML = html;
  $('#selDel').onclick = deleteSelection;
  const mat = $('#selMat');
  if (mat) mat.onchange = () => { if (!mat.value) return; record(); for (const w of ws) { w.material = mat.value; w.materialSource = 'user'; delete w.layers; } selKey = ''; update(); toast(`Material set on ${ws.length} wall${ws.length > 1 ? 's' : ''}: ${materialLabel(mat.value)}`); };
  const nm = $('#selName');
  if (nm) {
    nm.onfocus = () => { preEdit = snap(); };
    nm.oninput = () => { rs[0].name = nm.value; rs[0].nameSource = 'user'; draw(); };
    nm.onchange = () => { if (preEdit) hist.record(preEdit); preEdit = null; updateExport(); $('#undo').disabled = !hist.canUndo; };
    nm.onkeydown = (e) => { if (e.key === 'Enter') nm.blur(); };
  }
  const ar = $('#selArch');
  if (ar) ar.onchange = () => { record(); rs[0].archetype = ar.value; selKey = ''; update(); };
  const lm = $('#selLoss');
  if (lm) lm.onchange = () => { record(); ws[0].lossModel = lm.value; selKey = ''; update(); };
  const aa = $('#selArchAll');
  if (aa) aa.onchange = () => { if (!aa.value) return; record(); for (const r of rs) r.archetype = aa.value; selKey = ''; update(); toast(`Set ${rs.length} rooms to ${aa.value}`); };
  const mg = $('#selMerge');
  if (mg) mg.onclick = mergeSelectedRooms;
}

// ---------- exports ----------
function exportDesigner() {
  try {
    const d = toDesigner(projectState(), S.exportOptions);
    download(`${baseName()}.designer.json`, new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' }));
    toast(`Exported ${d.rooms.length} rooms and ${d.walls.length} walls in metres`);
  } catch (e) { toast(e.message, 'fail', 7000); }
}
function exportPng() {
  const { width: w, height: h } = S.img, foot = 34, c = canvasOf(w, h + foot), g = c.getContext('2d');
  drawLayers(g, 1, true);
  const fs = Math.max(12, Math.round(w / 140));
  drawLabels(g, (x, y) => [x, y], 1, fs, lookOf('light')); // an exported sheet is always the light look, like a printed report
  g.fillStyle = SCAN.paper; g.fillRect(0, h, w, foot); g.fillStyle = SCAN.ink; g.font = `${Math.max(12, Math.round(fs * 0.95))}px "SF Mono",ui-monospace,Menlo,monospace`; g.textAlign = 'left'; g.textBaseline = 'middle';
  const sc = mpp();
  g.fillText(`${S.source?.name || 'plan'}${S.source?.kind === 'pdf' ? ` p${S.source.page} ${S.source.dpi} dpi` : ''} · ${sc ? `scale ${sc.toFixed(4)} m/px (from ${S.scale.distance} ${S.scale.unit} reference)` : 'UNSCALED'} · ${S.walls.length} walls, ${S.rooms.length} rooms · detected, not surveyed`, 10, h + foot / 2);
  c.toBlob((b) => { download(`${baseName()}-overlay.png`, b); toast('Exported overlay PNG (stays on this machine)'); }, 'image/png');
}

// ---------- wiring ----------
const fileIn = $('#fileIn'), projIn = $('#projIn');
$('#openPlan').onclick = $('#emptyOpen').onclick = () => fileIn.click();
$('#openProj').onclick = $('#emptyProj').onclick = () => projIn.click();
fileIn.onchange = () => { openFile(fileIn.files[0]); fileIn.value = ''; };
projIn.onchange = () => { if (projIn.files[0]) openProject(projIn.files[0]); projIn.value = ''; };
$('#saveProj').onclick = saveProject;
$('#undo').onclick = undo; $('#redo').onclick = redo;
$('#page').onchange = (e) => changeRender(() => { S.source.page = +e.target.value; S.needsRender = true; });
$('#dpi').onchange = (e) => changeRender(() => { S.source.dpi = Math.min(MAX_DPI, +e.target.value); S.needsRender = true; S.crop = null; });
$('#rotate').onclick = () => changeRender(() => { S.rotation = (S.rotation + 90) % 360; S.crop = null; });
$('#cropBtn').onclick = () => setTool(S.tool === 'crop' ? 'select' : 'crop');
$('#cropCancel').onclick = () => setTool('select');
$('#cropApply').onclick = async () => {
  const c = S.cropDraft; if (!c) return;
  const prev = S.crop;
  if (await changeRender(() => { S.crop = prev ? { x: prev.x + c.x, y: prev.y + c.y, w: c.w, h: c.h } : c; })) setTool('select');
};
$('#cropReset').onclick = async () => { if (await changeRender(() => { S.crop = null; })) setTool('select'); };
document.querySelectorAll('.tool').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('#zIn').onclick = () => zoomAt(1.25); $('#zOut').onclick = () => zoomAt(0.8); $('#zFit').onclick = fit; $('#z1').onclick = actual;
$('#clearMeasures').onclick = () => { S.measures = []; update(); };
const slider = (id, key, after = schedulePreview) => $(id).addEventListener('input', (e) => { S.params[key] = +e.target.value; update(); after(); });
slider('#pThr', 'threshold'); slider('#pCon', 'contrast'); slider('#pComp', 'minComponentPx'); slider('#pLen', 'minWallLenPx'); slider('#pClose', 'closeRadiusPx');
$('#pGap').addEventListener('input', (e) => { S.params[mpp() ? 'doorGapM' : 'doorGapPx'] = +e.target.value; update(); });
$('#pArea').addEventListener('input', (e) => { S.params[mpp() ? 'minRoomAreaM2' : 'minRoomAreaPx'] = +e.target.value; update(); });
$('#ocrRun').onclick = runOcr;
$('#ocrImport').onclick = () => $('#ocrIn').click();
$('#ocrIn').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { applyOcr('vision', parseOcrJson(await f.text()), 0); toast(`Imported ${S.ocr.items.length} OCR lines from ${f.name}`); } catch (err) { toast(err.message, 'fail', 8000); }
};
$('#ocrPng').onclick = () => S.img.toBlob((b) => { download(`${baseName()}-for-ocr.png`, b); toast('Saved the plan PNG at 1x; run tools/ocr-mac.swift on it, then Import OCR results'); }, 'image/png');
$('#applyWalls').onclick = applyWalls; $('#detectRooms').onclick = runRooms; $('#nameText').onclick = nameFromText;
slider('#pSimp', 'simplifyPx'); slider('#pSnap', 'snapDeg');
$('#pInk').addEventListener('change', (e) => { S.params.inkMode = e.target.value; update(); schedulePreview(); });
$('#pDiag').addEventListener('change', (e) => { S.params.vectorizeDiagonals = e.target.checked; update(); schedulePreview(); });
document.querySelectorAll('[data-layer]').forEach((c) => (c.onchange = () => { S.layers[c.dataset.layer] = c.checked; draw(); }));
$('#exBuilding').onchange = (e) => { S.exportOptions.building = e.target.value.trim() || 'A'; };
$('#exFloor').onchange = (e) => { S.exportOptions.floor = Math.max(1, Math.round(+e.target.value || 1)); };
$('#exHeight').onchange = (e) => { S.exportOptions.floorHeightM = Math.max(2, +e.target.value || 4); };
$('#embed').onchange = (e) => { S.embed = e.target.checked; };
$('#exDesigner').onclick = exportDesigner; $('#exPng').onclick = exportPng;

// Drag and drop anywhere on the canvas area.
stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drag-over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('drag-over'));
stage.addEventListener('drop', (e) => { e.preventDefault(); stage.classList.remove('drag-over'); const f = e.dataTransfer?.files?.[0]; if (f) openFile(f); });

const TOOL_KEYS = { v: 'select', s: 'scale', m: 'measure', w: 'wall', e: 'erase', r: 'room', c: 'crop' };
window.addEventListener('beforeunload', (e) => { if (hist.unsaved) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (mod && k === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y' && !typing) { e.preventDefault(); redo(); return; }
  if (mod && k === 's') { e.preventDefault(); saveProject(); return; }
  if (mod && k === 'o') { e.preventDefault(); fileIn.click(); return; }
  if (typing) return;
  if (mod && k === 'a' && S.img) { e.preventDefault(); S.sel.walls = new Set(S.walls.map((w) => w.id)); S.sel.rooms.clear(); update(); return; }
  if (mod || e.altKey) return;
  if (e.key === ' ') { S.space = true; cv.style.cursor = 'grab'; e.preventDefault(); return; }
  if (e.key === 'Escape') { if (S.draft || S.scaleDraft || S.cropDraft) { S.draft = null; S.scaleDraft = null; S.cropDraft = null; } else { S.sel.walls.clear(); S.sel.rooms.clear(); } update(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
  if (TOOL_KEYS[k]) { if (k === 'c' && S.base) setTool(S.tool === 'crop' ? 'select' : 'crop'); else if (k !== 'c') setTool(TOOL_KEYS[k]); return; }
  if (k === 'f') fit(); else if (k === '1') actual(); else if (k === '+' || k === '=') zoomAt(1.25); else if (k === '-') zoomAt(0.8);
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') { S.space = false; update(); } if (e.key === 'Shift') { S.shift = false; draw(); } });
window.addEventListener('keydown', (e) => { if (e.key === 'Shift') { S.shift = true; draw(); } });

initTheme(); onTheme(draw);
syncControls(); update();

if (typeof __PLANNER_EMBED__ !== 'undefined' && __PLANNER_EMBED__) connectPlanner({S, openFile, mpp, record, syncControls, update, applyWalls, runRooms, serializeProject, projectState});
