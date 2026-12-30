// OCR as a second source of room names (after the PDF text layer). Pure helpers, no DOM:
// word boxes -> lines, Vision helper JSON -> items, PDF-wins merge, per-room proposals with confidence.
import { nameRoomsFromText } from './names.mjs';
import { label as labelComponents, pointInPolygon } from './detect.mjs';

export const LOW_CONFIDENCE = 70;

// Median height of text-like blobs (small dark components) inside rooms, in px. Used to decide whether to upscale before OCR.
export function estimateTextHeight(mask, w, h, rooms) {
  const { stats } = labelComponents(mask, w, h, true), hs = [];
  for (const s of stats) {
    const bw = s.maxX - s.minX + 1, bh = s.maxY - s.minY + 1;
    if (bh < 4 || bh > 40 || bw > 60 || s.area < 8) continue;
    const cx = (s.minX + s.maxX) / 2, cy = (s.minY + s.maxY) / 2;
    if (rooms.length && !rooms.some((r) => pointInPolygon(cx, cy, r.polygon))) continue;
    hs.push(bh);
  }
  if (hs.length < 5) return null;
  hs.sort((a, b) => a - b);
  return hs[hs.length >> 1];
}

// Merge word boxes [{text, conf, x0, y0, x1, y1}] into lines: same row (centres within 0.6 x height) and a gap under 1.2 x height.
export function wordsToLines(words) {
  const ws = words.filter((w) => w.text && w.text.trim()).map((w) => ({ ...w, text: w.text.trim(), h: w.y1 - w.y0, cy: (w.y0 + w.y1) / 2 })).sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
  const lines = [];
  for (const w of ws) {
    const line = lines.find((l) => Math.abs(l.cy - w.cy) <= 0.6 * Math.max(l.h, w.h) && w.x0 - l.x1 <= 1.2 * Math.max(l.h, w.h) && w.x1 >= l.x0 - 1.2 * Math.max(l.h, w.h));
    if (line) {
      line.words.push(w); line.x0 = Math.min(line.x0, w.x0); line.x1 = Math.max(line.x1, w.x1); line.y0 = Math.min(line.y0, w.y0); line.y1 = Math.max(line.y1, w.y1);
      line.h = line.y1 - line.y0; line.cy = (line.y0 + line.y1) / 2;
    } else lines.push({ words: [w], x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, h: w.h, cy: w.cy });
  }
  return lines.map((l) => {
    l.words.sort((a, b) => a.x0 - b.x0);
    return { str: l.words.map((w) => w.text).join(' '), conf: Math.round(Math.min(...l.words.map((w) => w.conf))), x: (l.x0 + l.x1) / 2, y: (l.y0 + l.y1) / 2, box: [l.x0, l.y0, l.x1 - l.x0, l.y1 - l.y0] };
  });
}

// Results of tools/ocr-mac.swift (or any tool): [{text, confidence 0-100, box:[x, y, w, h]}] in pixels of the image it read.
// scale converts those pixels to working-image pixels (1 when the PNG was exported from the importer at 1x).
export function parseOcrJson(input, scale = 1) {
  const arr = typeof input === 'string' ? JSON.parse(input) : input, list = Array.isArray(arr) ? arr : arr?.results;
  if (!Array.isArray(list)) throw new Error('OCR JSON: expected an array of {text, confidence, box:[x, y, w, h]}');
  return list.filter((r) => r && typeof r.text === 'string' && Array.isArray(r.box) && r.box.length === 4 && r.box.every(Number.isFinite)).map((r) => {
    const [x, y, w, h] = r.box.map((v) => v * scale);
    return { str: r.text.trim(), conf: Math.round(Number.isFinite(r.confidence) ? r.confidence : 0), x: x + w / 2, y: y + h / 2, box: [x, y, w, h] };
  }).filter((r) => r.str);
}

// PDF text wins: drop OCR items whose box covers a PDF text item, then combine. Items: {str, x, y, box?, conf?, source}.
export function combineSources(pdfItems, ocrItems) {
  const inBox = (p, b) => p.x >= b[0] - 2 && p.x <= b[0] + b[2] + 2 && p.y >= b[1] - 2 && p.y <= b[1] + b[3] + 2;
  const keptOcr = ocrItems.filter((o) => !pdfItems.some((p) => (o.box ? inBox(p, o.box) : Math.hypot(o.x - p.x, o.y - p.y) < 8)));
  return [...pdfItems.map((p) => ({ ...p, source: p.source ?? 'pdf-text', conf: p.conf ?? 100 })), ...keptOcr.map((o) => ({ ...o, source: o.source ?? 'ocr' }))];
}

// One proposal per room that has name-like text: {roomIndex, name, archetype, conf (lowest OCR confidence used; 100 if PDF only), low, sources}.
export function proposeNames(rooms, items) {
  return nameRoomsFromText(rooms, items).map((r, i) => {
    if (!r) return null;
    const used = r.items ?? [], ocrUsed = used.filter((t) => t.source !== 'pdf-text');
    const conf = ocrUsed.length ? Math.min(...ocrUsed.map((t) => t.conf ?? 0)) : 100;
    return { roomIndex: i, name: r.name, archetype: r.archetype, conf, low: conf < LOW_CONFIDENCE, sources: [...new Set(used.map((t) => t.source))] };
  }).filter(Boolean);
}
