// Browser-only controller for the project wizard's raster import. The source image stays in memory;
// detectFloorPlan returns the plain model that projects-ui.js persists after visual review.
import { detectFloorPlan, referenceScale } from './floorplan.js';
import { PLAN_TYPES, guessType } from './plan3d.js';

const MAX_DIM = 2400, MAX_PIXELS = 4_000_000;
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));

export function initFloorPlanImport({ file, canvas, distance, unit, detect, status, rooms = null, onFileName = () => {}, onChange = () => {} }) {
  let image = null, sourceName = '', points = [], design = null, mpp = null, busy = false, generation = 0, picked = -1;

  function notify() { onChange({ ready: !!design && !busy, busy }); }
  function show(text, error = false) { status.textContent = text; status.dataset.error = error ? '1' : ''; }
  function controls() {
    file.disabled = busy;
    detect.disabled = busy || !image;
    notify();
  }
  // One line per detected room: its number on the picture, its size, and what it is for. The first answer is a guess from its size and shape.
  function listRooms() {
    if (!rooms) return;
    rooms.hidden = !design; const list = rooms.querySelector('ol'); list.textContent = ''; picked = -1;
    design?.rooms.forEach((room, i) => {
      const li = document.createElement('li'), label = document.createElement('label'), select = document.createElement('select');
      select.id = `pimportroom${i + 1}`; label.htmlFor = select.id; label.textContent = `${i + 1} \u00b7 ${Math.round(room.areaM2)} m\u00b2`;
      for (const t of PLAN_TYPES) select.append(new Option(t.one, t.id));
      select.value = room.type = guessType(room);
      select.addEventListener('change', () => { room.type = select.value; draw(); });
      select.addEventListener('focus', () => { picked = i; draw(); });
      li.append(label, select); list.append(li);
    });
  }
  function path(poly, scale = 1) {
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    poly.forEach(([x, y], i) => { if (i) ctx.lineTo(x * scale, y * scale); else ctx.moveTo(x * scale, y * scale); });
    ctx.closePath();
  }
  function draw() {
    if (!image) return;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(image, 0, 0);
    const line = Math.max(2, Math.round(image.width / 600));
    ctx.lineWidth = line;
    if (design && mpp) {
      const scale = 1 / mpp;
      for (const [i, room] of design.rooms.entries()) {
        path(room.polygon, scale);
        ctx.fillStyle = i === picked ? 'rgba(15,110,140,.42)' : 'rgba(15,110,140,.14)'; ctx.fill();
        ctx.strokeStyle = '#0F6E8C'; ctx.stroke();
      }
      ctx.strokeStyle = '#1C1E26';
      for (const wall of design.walls) {
        ctx.beginPath(); ctx.moveTo(wall.a[0] * scale, wall.a[1] * scale); ctx.lineTo(wall.b[0] * scale, wall.b[1] * scale); ctx.stroke();
      }
      const px = Math.max(12, Math.round(image.width / 45)); ctx.font = `700 ${px}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      design.rooms.forEach((room, i) => {
        const x = (room.box[0] + room.box[3] / 2) * scale, y = (room.box[2] + room.box[5] / 2) * scale, w = ctx.measureText(i + 1).width + px * 0.7;
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - w / 2, y - px * 0.7, w, px * 1.4); ctx.fillStyle = '#0F6E8C'; ctx.fillText(i + 1, x, y);
      });
    } else if (points.length) {
      ctx.strokeStyle = '#0F6E8C'; ctx.fillStyle = '#ffffff';
      if (points.length === 2) { ctx.beginPath(); ctx.moveTo(...points[0]); ctx.lineTo(...points[1]); ctx.stroke(); }
      for (const [x, y] of points) { ctx.beginPath(); ctx.arc(x, y, line * 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
  }
  function reset() {
    generation++;
    image = null; sourceName = ''; points = []; design = null; mpp = null; busy = false;
    file.value = ''; file.disabled = false; distance.value = ''; unit.value = 'm'; detect.disabled = true;
    canvas.hidden = true;
    const ctx = canvas.getContext('2d'); ctx?.clearRect(0, 0, canvas.width, canvas.height);
    listRooms();
    show('Choose a PNG or JPEG. Then click two points on a known dimension, enter its length, and detect walls and rooms.');
    controls();
  }
  function invalidate() {
    if (!design) return;
    design = null; mpp = null; listRooms();
    show('The scale changed. Run detection again before creating the project.');
    draw(); controls();
  }
  function addPoint(p) {
    if (!image || busy) return;
    design = null; mpp = null; listRooms();
    points = points.length >= 2 ? [p] : [...points, p];
    draw(); controls();
    show(points.length === 1 ? 'Click the other end of the known dimension.' : 'Enter the reference distance, then choose “Detect walls & rooms”.');
  }

  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    const run = ++generation;
    busy = true; image = null; design = null; mpp = null; points = []; listRooms(); controls();
    show(`Reading ${chosen.name} locally…`);
    try {
      if (chosen.type && !['image/png', 'image/jpeg'].includes(chosen.type)) throw new Error('Choose a PNG or JPEG image. PDF and CAD files belong in the full importer for this slice.');
      const bitmap = await createImageBitmap(chosen);
      if (run !== generation) { bitmap.close(); return; }
      const scale = Math.min(1, MAX_DIM / bitmap.width, MAX_DIM / bitmap.height, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
      image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      sourceName = chosen.name;
      canvas.hidden = false;
      onFileName(sourceName.replace(/\.[^.]+$/, ''));
      show(`Click two points on a known dimension.${scale < 1 ? ' The image was downscaled for local detection.' : ''}`);
    } catch (e) {
      canvas.hidden = true;
      show(e.message || 'Could not decode that image.', true);
    } finally {
      if (run === generation) { busy = false; controls(); draw(); }
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!image || busy) return;
    const r = canvas.getBoundingClientRect();
    addPoint([
      Math.max(0, Math.min(image.width, (e.clientX - r.left) * image.width / r.width)),
      Math.max(0, Math.min(image.height, (e.clientY - r.top) * image.height / r.height)),
    ]);
  });
  distance.addEventListener('input', invalidate);
  unit.addEventListener('change', invalidate);
  detect.addEventListener('click', async () => {
    if (!image || busy) return;
    const run = ++generation;
    busy = true; controls(); show('Detecting walls and rooms locally…');
    await nextFrame(); // paint the busy state before the synchronous detector runs
    try {
      const scale = referenceScale(points, distance.value, unit.value);
      const result = detectFloorPlan(image, { metresPerPixel: scale, sourceName });
      if (run !== generation) return;
      mpp = scale; design = result; listRooms();
      show(`Detected ${result.stats.walls} walls and ${result.stats.rooms} rooms. Say what each room is below; the first answers are guesses. ${result.notes.join(' ')}`);
    } catch (e) {
      if (run === generation) { design = null; mpp = null; show(e.message, true); }
    } finally {
      if (run === generation) { busy = false; controls(); draw(); }
    }
  });

  reset();
  return { reset, getDesign: () => design, isBusy: () => busy };
}
