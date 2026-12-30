// Showcase mode for the glasses and for video (#show): solid buildings that dissolve to reveal furnished interiors, generic
// ceiling-mount access points with pulsing signal rings, Wi-Fi 7 multi-link clients, a 5G small cell, and camera flights.
// Presentational: nothing here feeds the design math. Channels come from the planner when a `plan` is passed (plannerChannels in
// glasses-core.js); without one, or at a width the planner has no table for, they fall back to an illustrative plan and the label says so.
// Furniture follows furnitureFor(room). Every throughput and load figure in the scenes is a teaching value, not a prediction.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const BAND = { '2.4': 0xffb02e, '5': 0x2fd8ff, '6': 0xb46bff };
const CH6 = ['5', '37', '69', '101', '133', '165', '197', '229', '21', '53', '85', '117']; // 6 GHz PSC channels, one per reuse group
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })(); // repeatable layout between takes

export function createShowcase({ scene, camera, controls, model, meshes = new Map(), el, CSS2DObject, say = () => {}, plan = null, furnitureFor = (r) => ({ gym: 'court', auditorium: 'seats', classroom: 'desks', library: 'shelves', cafeteria: 'tables' })[r.archetype] || 'none' }) {
  const root = new THREE.Group(); scene.add(root);
  // The engineering labels and the colour-key caption are for the design view; the showcase keeps the frame clean.
  document.head.append(Object.assign(document.createElement('style'), { textContent: 'body.show .hl,body.show #hudkey{display:none}.sl{font:600 13px/1.2 system-ui,sans-serif;color:#eef2ff;background:rgba(0,0,0,.6);padding:2px 8px;border-radius:5px;white-space:nowrap}' }));
  document.body.classList.add('show');
  const anim = []; // per-frame updaters
  const bandsOn = { '2.4': true, '5': true, '6': true }; // radios switched on, campus-wide
  let time = 0;

  // ---------- buildings: footprint and height from the rooms ----------
  const blds = [];
  for (const [ck, c] of Object.entries(model.campuses)) for (const [bk, b] of Object.entries(c.buildings)) {
    const rs = model.rooms.filter((r) => r.campus === ck && r.building === bk); if (!rs.length) continue;
    const x0 = Math.min(...rs.map((r) => r.box[0])), z0 = Math.min(...rs.map((r) => r.box[2]));
    const x1 = Math.max(...rs.map((r) => r.box[0] + r.box[3])), z1 = Math.max(...rs.map((r) => r.box[2] + r.box[5]));
    const y0 = Math.min(...rs.map((r) => r.box[1])), y1 = Math.max(...rs.map((r) => r.box[1] + r.box[4]));
    blds.push({ ck, bk, name: b.name, floorH: b.floor_h, floors: b.floors, x0, x1, z0, z1, y0, y1, rooms: rs });
  }

  // ---------- exterior shell: facade tiles that dissolve outward, top first ----------
  const tiles = []; const S = 2; // tile size, metres
  for (const B of blds) {
    const push = (x, y, z, nx, nz, win) => tiles.push({ x, y, z, nx, nz, win, b: B });
    const fl = (y) => ((y - B.y0) % B.floorH) / B.floorH; // position within a storey
    for (let y = B.y0 + S / 2; y < B.y1; y += S) {
      const win = fl(y) > 0.3 && fl(y) < 0.8;
      for (let x = B.x0 + S / 2; x < B.x1; x += S) { push(x, y, B.z0, 0, -1, win); push(x, y, B.z1, 0, 1, win); }
      for (let z = B.z0 + S / 2; z < B.z1; z += S) { push(B.x0, y, z, -1, 0, win); push(B.x1, y, z, 1, 0, win); }
    }
    for (let x = B.x0 + S / 2; x < B.x1; x += S) for (let z = B.z0 + S / 2; z < B.z1; z += S) push(x, B.y1, z, 0, 0, false);
  }
  const tileGeo = new THREE.BoxGeometry(S * 0.96, S * 0.96, S * 0.96);
  const tileMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15, emissive: 0x0a1420, transparent: true, opacity: 1 });
  const shell = new THREE.InstancedMesh(tileGeo, tileMat, tiles.length); shell.frustumCulled = false; root.add(shell);
  const glass = new THREE.Color(0x3a6c9a), wall = new THREE.Color(0xc9c4ba), roof = new THREE.Color(0x8a8f99), hot = new THREE.Color(0x40f0ff);
  tiles.forEach((t, i) => {
    t.base = t.nx === 0 && t.nz === 0 ? roof : t.win ? glass : wall;
    t.delay = (1 - (t.y - t.b.y0) / Math.max(1, t.b.y1 - t.b.y0)) * 0.45 + rnd() * 0.35; // roof and upper floors go first
    t.spin = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(); t.speed = 6 + rnd() * 10;
    shell.setColorAt(i, t.base);
  });
  let reveal = 0, revealTarget = 0; // 0 = solid building, 1 = gone
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  function paintShell() {
    tiles.forEach((t, i) => {
      const p = Math.max(0, Math.min(1, (reveal * 1.6 - t.delay) / 0.6)); // this tile's own progress
      const out = p * p * t.speed;
      v.set(t.x + t.nx * out, t.y + out * 0.6 + (t.nx === 0 && t.nz === 0 ? out : 0), t.z + t.nz * out);
      q.setFromAxisAngle(t.spin, p * 4); const s = (1 - p) * (1 - p); sc.set(s, s, s);
      shell.setMatrixAt(i, m4.compose(v, q, sc));
      shell.setColorAt(i, col.copy(t.base).lerp(hot, Math.min(1, p * 3)));
    });
    shell.instanceMatrix.needsUpdate = true; shell.instanceColor.needsUpdate = true; shell.visible = reveal < 0.999;
  }
  paintShell();

  // ---------- interiors ----------
  const furn = new THREE.Group(); root.add(furn);
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
  const inst = (geo, m, list) => { const im = new THREE.InstancedMesh(geo, m, list.length); list.forEach((p, i) => { im.setMatrixAt(i, m4.compose(v.set(p[0], p[1], p[2]), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p[3] || 0), sc.set(1, 1, 1))); }); furn.add(im); return im; };
  const canvasTex = (w, h, draw) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const desks = [], chairs = [], seats = [], shelves = [], tables = [], beds = [], racks = [], crates = [], benches = [];
  for (const r of model.rooms) {
    const [rx, ry, rz, rw, rh, rd] = r.box, cx = rx + rw / 2, cz = rz + rd / 2;
    const kind = furnitureFor(r);
    if (kind === 'court') {
      const long = rw >= rd, L = long ? rw : rd, W = long ? rd : rw;
      const court = canvasTex(1024, 600, (g, w, h) => {
        g.fillStyle = '#c98a4b'; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(90,50,20,${0.05 + rnd() * 0.08})`; g.fillRect(0, i * h / 60, w, 2); }
        g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(30, 30, w - 60, h - 60); g.beginPath(); g.moveTo(w / 2, 30); g.lineTo(w / 2, h - 30); g.stroke();
        g.beginPath(); g.arc(w / 2, h / 2, 70, 0, Math.PI * 2); g.stroke();
        for (const s of [1, -1]) { const x = s > 0 ? 30 : w - 30; g.fillStyle = 'rgba(30,60,140,0.55)'; g.fillRect(s > 0 ? x : x - 190, h / 2 - 80, 190, 160); g.strokeRect(s > 0 ? x : x - 190, h / 2 - 80, 190, 160); g.beginPath(); g.arc(x, h / 2, 250, -Math.PI / 2 * s + (s < 0 ? Math.PI : 0), Math.PI / 2 * s + (s < 0 ? Math.PI : 0), s < 0); g.stroke(); }
      });
      const f = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.92, W * 0.88), new THREE.MeshStandardMaterial({ map: court, roughness: 0.4, emissive: 0x2a1a0a, emissiveMap: court, emissiveIntensity: 0.5 }));
      f.rotation.x = -Math.PI / 2; if (!long) f.rotation.z = Math.PI / 2; f.position.set(cx, ry + 0.2, cz); furn.add(f);
      for (const s of [1, -1]) { // hoops at the short ends
        const hx = long ? cx + s * L * 0.43 : cx, hz = long ? cz : cz + s * L * 0.43, g = new THREE.Group(); g.position.set(hx, ry, hz); if (!long) g.rotation.y = Math.PI / 2; if (s < 0) g.rotation.y += Math.PI;
        g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.6), mat(0x9aa0aa)), 0.9, 1.8, 0));
        g.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 1.8), mat(0xffffff, { transparent: true, opacity: 0.85, emissive: 0x334455 })), 0.5, 3.4, 0));
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 8, 24), mat(0xff6a1a, { emissive: 0xff4a00, emissiveIntensity: 0.6 })); rim.rotation.x = Math.PI / 2; rim.position.set(0.2, 3.05, 0); g.add(rim);
        furn.add(g);
      }
    } else if (kind === 'seats') {
      const long = rw >= rd, L = long ? rw : rd, W = long ? rd : rw, dir = long ? [1, 0] : [0, 1];
      const stage = new THREE.Mesh(new THREE.BoxGeometry(long ? L * 0.2 : W * 0.8, 1, long ? W * 0.8 : L * 0.2), mat(0x3a2a55, { emissive: 0x2a1a45 }));
      stage.position.set(cx - dir[0] * L * 0.38, ry + 0.5, cz - dir[1] * L * 0.38); furn.add(stage);
      for (let row = 0; row < 12; row++) for (let k = 0; k < Math.floor(W * 0.8 / 0.7); k++) {
        const a = -L * 0.2 + row * (L * 0.6 / 12), b = -W * 0.4 + k * 0.7 + 0.35, y = ry + 0.35 + row * 0.28;
        seats.push(long ? [cx + a, y, cz + b] : [cx + b, y, cz + a]);
      }
    } else if (kind === 'desks') {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = rx + rw * (0.22 + i * 0.17), z = rz + rd * (0.3 + j * 0.15); desks.push([x, ry + 0.75, z]); chairs.push([x, ry + 0.45, z + 0.55]); }
      const board = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(rw * 0.6, 4), 1.2), mat(0xf4f6f8, { emissive: 0x556070, side: THREE.DoubleSide })); board.position.set(cx, ry + 1.6, rz + 0.25); furn.add(board);
    } else if (kind === 'shelves') {
      for (let i = 0; i < 5; i++) shelves.push([rx + rw * (0.2 + i * 0.15), ry + 1, cz]);
    } else if (kind === 'tables') {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) tables.push([rx + rw * (0.2 + i * 0.2), ry + 0.75, rz + rd * (0.25 + j * 0.25)]);
    } else if (kind === 'beds') {
      beds.push([cx, ry + 0.55, rz + rd * 0.35]);
    } else if (kind === 'office') {
      for (let i = 0; i < 2; i++) { const x = rx + rw * (0.3 + i * 0.4); desks.push([x, ry + 0.75, cz]); chairs.push([x, ry + 0.45, cz + 0.55]); }
    } else if (kind === 'racks') {
      for (let i = 0; i < Math.max(2, Math.floor(rw / 3)); i++) racks.push([rx + 1.5 + i * 3, ry + 1.1, cz]);
    } else if (kind === 'crates') {
      for (let i = 0; i < 4; i++) crates.push([rx + rw * (0.25 + (i % 2) * 0.5), ry + 0.5, rz + rd * (0.3 + Math.floor(i / 2) * 0.4)]);
    } else if (kind === 'benches') {
      for (let i = 0; i < Math.max(1, Math.floor(rw / 4)); i++) benches.push([rx + 2 + i * 4, ry + 0.4, cz]);
    }
  }
  if (desks.length) inst(new THREE.BoxGeometry(1.1, 0.06, 0.6), mat(0xd9c39a, { emissive: 0x2a2010 }), desks);
  if (chairs.length) inst(new THREE.BoxGeometry(0.45, 0.45, 0.45), mat(0x2f6fd0, { emissive: 0x0a1a40 }), chairs);
  if (seats.length) inst(new THREE.BoxGeometry(0.55, 0.5, 0.5), mat(0xb0202c, { emissive: 0x400810 }), seats);
  if (shelves.length) inst(new THREE.BoxGeometry(0.5, 2, 6), mat(0x7a5232, { emissive: 0x20120a }), shelves);
  if (tables.length) inst(new THREE.BoxGeometry(3, 0.08, 1), mat(0xe8e8e8, { emissive: 0x303030 }), tables);
  if (beds.length) inst(new THREE.BoxGeometry(1, 0.45, 2.1), mat(0xdfe8f2, { emissive: 0x1c2a3a }), beds);
  if (racks.length) inst(new THREE.BoxGeometry(0.8, 2.2, 4), mat(0x2b2f3a, { emissive: 0x0c1830 }), racks);
  if (crates.length) inst(new THREE.BoxGeometry(1, 1, 1), mat(0x9c7b4f, { emissive: 0x20160a }), crates);
  if (benches.length) inst(new THREE.BoxGeometry(2.2, 0.12, 0.5), mat(0x6f7c91, { emissive: 0x141a26 }), benches);

  // ---------- access points: generic ceiling-mount, rounded white body, status LED, band light ring, signal pulses ----------
  const aps = model.devices.filter((d) => d.type === 'ap');
  const body = new RoundedBoxGeometry(0.75, 0.13, 0.75, 4, 0.12), bodyMat = mat(0xf4f5f7, { roughness: 0.35, emissive: 0x30343a });
  const ledGeo = new THREE.CircleGeometry(0.05, 16), ringGeo = new THREE.TorusGeometry(0.32, 0.018, 6, 40), pulseGeo = new THREE.RingGeometry(0.96, 1, 64);
  const apObjs = [];
  for (const d of aps) {
    const g = new THREE.Group(); g.position.set(d.pos[0], d.pos[1] + 0.1, d.pos[2]); g.scale.setScalar(2.2); // larger than life so it reads from a flyover
    g.add(new THREE.Mesh(body, bodyMat));
    const band = d.ztp?.radio?.['6'] ? '6' : '5', bc = BAND[band];
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: bc })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.07; g.add(ring);
    const led = new THREE.Mesh(ledGeo, new THREE.MeshBasicMaterial({ color: 0x3dff7a })); led.rotation.x = -Math.PI / 2; led.position.set(0.25, 0.071, 0.25); g.add(led);
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4), mat(0x9aa0aa)); mount.position.y = 0.26; g.add(mount);
    root.add(g);
    const pulses = [0, 1, 2].map((k) => { const p = new THREE.Mesh(pulseGeo, new THREE.MeshBasicMaterial({ color: BAND[['2.4', '5', '6'][k]], transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); p.rotation.x = -Math.PI / 2; p.position.set(d.pos[0], d.pos[1] - 0.2, d.pos[2]); p.userData.k = k; p.userData.b = ['2.4', '5', '6'][k]; root.add(p); return p; });
    const ch = CH6[('ABCDEFGHIJKL'.indexOf(d.group) + 12) % 12];
    apObjs.push({ d, g, pulses, led, ring, band, ch, phase: rnd() });
  }
  // One AP at a time is called out with its radio details, so the labels never pile up.
  const tag = el('div', { class: 'sl', style: 'font-size:15px' }, ''); const tagObj = new CSS2DObject(tag); root.add(tagObj);
  let spot = 0, spotT = 0;
  anim.push((dt) => {
    for (const a of apObjs) {
      for (const p of a.pulses) { const t = (time * 0.5 + a.phase + p.userData.k / 3) % 1, r = 0.5 + t * [12, 9, 6][p.userData.k] * (a.boost || 1); p.scale.set(r, r, r); p.material.opacity = (1 - t) * 0.5; p.visible = bandsOn[p.userData.b] && !a.dead; } // one ring per band: 2.4 GHz reaches furthest, 6 GHz least
      a.led.material.color.setHex(a.dead ? 0xff2d20 : Math.sin(time * 3 + a.phase * 9) > 0.7 ? 0xffffff : 0x3dff7a);
    }
    spotT -= dt; if (spotT <= 0 && apObjs.length) { spotT = 3; spot = (spot + 1 + Math.floor(rnd() * 5)) % apObjs.length; const a = apObjs[spot];
      tag.textContent = plan ? `${a.d.id} · 5 GHz ch ${plan.ch['5'].get(a.d.id) ?? '-'} · 6 GHz ch ${plan.ch['6'].get(a.d.id) ?? '-'} · 2.4 GHz ${plan.ch['2.4'].has(a.d.id) ? `ch ${plan.ch['2.4'].get(a.d.id)}` : 'off'} · ${a.d.room} · planned` : `${a.d.id} · Wi-Fi 7 · ${a.band === '6' ? `6 GHz ch ${a.ch} · ${width} MHz` : '5 GHz · 40 MHz'} · ${a.d.room}`; tagObj.position.set(a.d.pos[0], a.d.pos[1] + 2.4, a.d.pos[2]); }
  });

  // ---------- Wi-Fi 7 multi-link clients: one device, three bands at once ----------
  const clients = [];
  const cls = model.rooms.filter((r) => r.archetype === 'classroom' || r.archetype === 'library' || r.archetype === 'cafeteria');
  for (let i = 0; i < 14 && cls.length; i++) {
    const r = cls[Math.floor(rnd() * cls.length)], [rx, ry, rz, rw, , rd] = r.box;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); root.add(dot);
    const near = apObjs.slice().sort((a, b) => Math.hypot(a.d.pos[0] - rx - rw / 2, a.d.pos[2] - rz - rd / 2) - Math.hypot(b.d.pos[0] - rx - rw / 2, b.d.pos[2] - rz - rd / 2))[0];
    const lines = ['2.4', '5', '6'].map((b, k) => { const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]); const l = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: BAND[b], dashSize: 0.5, gapSize: 0.3, transparent: true, opacity: 0.9 })); l.userData.k = k; root.add(l); return l; });
    clients.push({ dot, lines, ap: near, r: [rx + 1, rz + 1, rw - 2, rd - 2], y: ry + 1.1, ph: rnd() * 10 });
  }
  anim.push(() => {
    for (const c of clients) {
      if (!c.ap) continue; const t = time * 0.15 + c.ph, x = c.r[0] + c.r[2] * (0.5 + 0.45 * Math.sin(t)), z = c.r[1] + c.r[3] * (0.5 + 0.45 * Math.sin(t * 1.3 + 1)); c.dot.position.set(x, c.y, z);
      for (const l of c.lines) { l.visible = bandsOn[['2.4', '5', '6'][l.userData.k]]; const o = (l.userData.k - 1) * 0.25, pos = l.geometry.attributes.position; pos.setXYZ(0, x, c.y, z); pos.setXYZ(1, c.ap.d.pos[0] + o, c.ap.d.pos[1], c.ap.d.pos[2] + o); pos.needsUpdate = true; l.computeLineDistances(); l.material.dashOffset = -time * 2; }
    }
  });

  // ---------- 5G small cell on the tallest roof ----------
  const tall = blds.slice().sort((a, b) => b.y1 - a.y1)[0];
  if (tall) {
    const g = new THREE.Group(); g.position.set(tall.x1 - 3, tall.y1, tall.z0 + 3);
    g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5), mat(0x9aa0aa)), 0, 2.5, 0));
    g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.6, 12), mat(0xe8e8e8, { emissive: 0x303030 })), 0, 5, 0));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(14, 30, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3d8b, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
    cone.rotation.z = Math.PI / 2.4; cone.position.set(15, 3, 0); g.add(cone);
    const lab = new CSS2DObject(el('div', { class: 'sl' }, '5G small cell')); lab.position.set(0, 7, 0); g.add(lab);
    root.add(g); anim.push(() => { cone.material.opacity = 0.06 + 0.04 * Math.sin(time * 2); });
  }

  // ---------- camera flights ----------
  let flight = null;
  const site = new THREE.Box3(); blds.filter((b) => b.ck === blds[0].ck).forEach((b) => { site.expandByPoint(v.set(b.x0, 0, b.z0)); site.expandByPoint(v.set(b.x1, b.y1, b.z1)); });
  const mid = site.getCenter(new THREE.Vector3());
  const roomOf = (arch) => model.rooms.find((r) => r.archetype === arch);
  function shots(name) {
    const r = roomOf(name === 'gym' ? 'gym' : name === 'auditorium' ? 'auditorium' : 'classroom') || model.rooms[0], [rx, ry, rz, rw, rh, rd] = r.box, c = new THREE.Vector3(rx + rw / 2, ry + 1.6, rz + rd / 2);
    const ap = apObjs.find((a) => a.d.room === r.name) || apObjs[0];
    return [
      { pos: mid.clone().add(new THREE.Vector3(-90, 80, 110)), look: mid.clone() },
      { pos: mid.clone().add(new THREE.Vector3(-40, 35, 50)), look: mid.clone() },
      { pos: ap ? new THREE.Vector3(ap.d.pos[0] - 6, ap.d.pos[1] + 6, ap.d.pos[2] + 8) : c.clone().add(new THREE.Vector3(0, 10, 10)), look: ap ? new THREE.Vector3(...ap.d.pos) : c },
      name === 'auditorium' ? { pos: new THREE.Vector3(rx - 4, ry + 17, rz - 7), look: new THREE.Vector3(rx + rw / 2, ry + 1, rz + rd * 0.55) } // from above the stage, over the audience
        : { pos: c.clone().add(new THREE.Vector3(-rw * 0.35, 0.2, rd * 0.35)), look: c.clone().add(new THREE.Vector3(rw * 0.2, 0.4, -rd * 0.2)) },
    ];
  }
  function fly(name = 'classroom', dur = 14) {
    const k = shots(name); k.unshift({ pos: camera.position.clone(), look: controls.target.clone() });
    flight = { pc: new THREE.CatmullRomCurve3(k.map((s) => s.pos)), lc: new THREE.CatmullRomCurve3(k.map((s) => s.look)), t: 0, dur, t0: performance.now() };
    controls.autoRotate = false; if (revealTarget < 1) revealTarget = 1;
  }
  anim.push((dt) => {
    if (!flight) return; flight.t = Math.min(1, (performance.now() - flight.t0) / 1000 / flight.dur); /* wall clock: a slow frame rate must not stretch the take */ const e = flight.t < 0.5 ? 2 * flight.t * flight.t : 1 - Math.pow(-2 * flight.t + 2, 2) / 2;
    camera.position.copy(flight.pc.getPoint(e)); controls.target.copy(flight.lc.getPoint(e)); if (flight.t >= 1) flight = null;
  });

  // ---------- full house: every auditorium seat filled, and what each Wi-Fi technique does about it ----------
  // A teaching model, not a simulation: assignments follow simple rules so the difference between techniques is visible.
  //   legacy   every device sticks to the nearest AP, 40% of them on 2.4 GHz: the front APs drown, the rest idle
  //   steer    band steering moves capable devices off 2.4 GHz onto 5 and 6 GHz
  //   balance  load balancing spreads devices across all the room's APs, weighing distance against load
  //   beam     beamforming: each AP aims narrow beams at its device clusters instead of radiating everywhere
  //   ofdma    OFDMA / MU-MIMO: each AP serves many devices in the same moment (the beams split and pulse together)
  const audR = model.rooms.find((r) => r.archetype === 'auditorium');
  const crowd = { on: false, steer: false, balance: false, beam: false, ofdma: false };
  const cg = new THREE.Group(); cg.visible = false; root.add(cg);
  const roomAps = audR ? apObjs.filter((a) => a.d.room === audR.name) : [];
  const devs = [];
  if (audR && roomAps.length) {
    for (const s of seats) { devs.push({ p: new THREE.Vector3(s[0], s[1] + 0.55, s[2]), cap6: rnd() < 0.7, legacy24: rnd() < 0.4 }); if (rnd() < 0.45) devs.push({ p: new THREE.Vector3(s[0] + 0.2, s[1] + 0.45, s[2] - 0.15), cap6: rnd() < 0.8, legacy24: rnd() < 0.3 }); }
  }
  const dGeo = new THREE.SphereGeometry(0.12, 8, 6), dMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const dMesh = new THREE.InstancedMesh(dGeo, dMat, Math.max(1, devs.length)); dMesh.frustumCulled = false; cg.add(dMesh);
  devs.forEach((d, i) => { dMesh.setMatrixAt(i, m4.compose(d.p, q.identity(), sc.set(1, 1, 1))); dMesh.setColorAt(i, col.set(0xffffff)); });
  const lGeo = new THREE.BufferGeometry(); lGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(devs.length * 6), 3)); lGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(devs.length * 6), 3));
  const links = new THREE.LineSegments(lGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false })); links.frustumCulled = false; cg.add(links);
  // load bar over each AP: height and colour follow the device count
  const bars = roomAps.map((a) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.6), new THREE.MeshBasicMaterial({ color: 0x3dff7a, transparent: true, opacity: 0.85 })); b.position.set(a.d.pos[0], a.d.pos[1] + 1, a.d.pos[2]); cg.add(b);
    const lab = el('div', { class: 'sl' }, ''); const lo = new CSS2DObject(lab); b.add(lo); return { a, b, lab, lo, n: 0, nb: {} }; });
  // beams: a few narrow cones per AP aimed at the centroid of each slice of its devices
  const beamGeo = new THREE.ConeGeometry(0.9, 1, 16, 1, true); beamGeo.translate(0, -0.5, 0); beamGeo.rotateX(Math.PI); // apex at origin, opening along +Y after the flip below
  const beams = []; for (const B of bars) for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: BAND['6'], transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); m.position.set(...B.a.d.pos); cg.add(m); beams.push({ B, k, m, tgt: null }); }
  const crowdTag = el('div', { class: 'sl', style: 'font-size:16px' }, ''); const crowdObj = new CSS2DObject(crowdTag); if (audR) crowdObj.position.set(audR.box[0] + audR.box[3] / 2, audR.box[1] + audR.box[4] + 5, audR.box[2] + audR.box[5] / 2); cg.add(crowdObj);
  const up = new THREE.Vector3(0, 1, 0);
  function assign() {
    if (!audR || !roomAps.length) return;
    for (const B of bars) { B.n = 0; B.nb = { '2.4': 0, '5': 0, '6': 0 }; B.dev = []; }
    const cap = Math.ceil(devs.length / bars.length);
    for (const d of devs) {
      d.band = crowd.steer ? (d.cap6 ? '6' : '5') : (d.legacy24 ? '2.4' : '5');
      if (!bandsOn[d.band]) d.band = ['6', '5', '2.4'].find((b) => bandsOn[b] && (b !== '6' || d.cap6)) || null; // its band is switched off: move if it can
      if (!d.band) { d.ap = null; continue; }
      let best = null, bs = 1e9;
      for (const B of bars) { if (B.a.dead) continue; const dist = Math.hypot(B.a.d.pos[0] - d.p.x, B.a.d.pos[2] - d.p.z); const s = crowd.balance ? dist + (B.n / cap) * 14 : dist; if (s < bs) { bs = s; best = B; } }
      // without balancing, sticky clients pile onto the APs nearest the doors at the back of the room
      if (!crowd.balance) best = bars.filter((B) => !B.a.dead).sort((x, y) => Math.hypot(x.a.d.pos[0] - d.p.x, x.a.d.pos[2] - d.p.z) * (x.a.d.pos[0] < audR.box[0] + 2 ? 0.55 : 1) - Math.hypot(y.a.d.pos[0] - d.p.x, y.a.d.pos[2] - d.p.z) * (y.a.d.pos[0] < audR.box[0] + 2 ? 0.55 : 1))[0];
      if (!best) { d.ap = null; d.band = null; continue; } d.ap = best; best.n++; best.nb[d.band]++; best.dev.push(d);
    }
    const pos = lGeo.attributes.position, cl = lGeo.attributes.color, c = new THREE.Color();
    devs.forEach((d, i) => { const a = d.ap ? d.ap.a.d.pos : [d.p.x, d.p.y, d.p.z]; pos.setXYZ(i * 2, d.p.x, d.p.y, d.p.z); pos.setXYZ(i * 2 + 1, a[0], a[1], a[2]); c.setHex(d.band ? BAND[d.band] : 0x555555); cl.setXYZ(i * 2, c.r, c.g, c.b); cl.setXYZ(i * 2 + 1, c.r, c.g, c.b); dMesh.setColorAt(i, c); });
    pos.needsUpdate = true; cl.needsUpdate = true; dMesh.instanceColor.needsUpdate = true;
    let worst = 0;
    for (const B of bars) { const load = B.n / 60; worst = Math.max(worst, B.n); B.b.scale.y = Math.max(0.2, load * 3); B.b.position.y = B.a.d.pos[1] + 0.6 + B.b.scale.y / 2;
      B.b.material.color.setHSL(Math.max(0, 0.33 - Math.min(1, load / 2.2) * 0.33), 1, 0.5); B.lo.position.set(0, 0.6, 0); B.lab.textContent = `${B.n}`; }
    // beams aim at slice centroids of each AP's devices
    for (const bm of beams) { const ds = bm.B.dev.filter((_, i) => i % 4 === bm.k); if (!ds.length) { bm.tgt = null; continue; } const t = new THREE.Vector3(); ds.forEach((d) => t.add(d.p)); bm.tgt = t.divideScalar(ds.length); }
    const techs = [crowd.steer && 'band steering', crowd.balance && 'load balancing', crowd.beam && 'beamforming', crowd.ofdma && 'OFDMA + MU-MIMO'].filter(Boolean);
    crowdTag.textContent = `${devs.length} devices · busiest AP ${worst} · ${techs.length ? techs.join(' + ') : 'no tricks: sticky clients, 40% on 2.4 GHz'}`;
    upRefresh();
  }
  anim.push(() => {
    if (!crowd.on) return;
    for (const bm of beams) {
      const on = crowd.beam && bm.tgt; const target = on ? (crowd.ofdma ? 0.18 + 0.12 * Math.sin(time * 6) : 0.22) : 0; bm.m.material.opacity += (target - bm.m.material.opacity) * 0.15;
      if (bm.tgt) { const dir = bm.tgt.clone().sub(bm.m.position), len = dir.length(); bm.m.quaternion.setFromUnitVectors(up, dir.normalize()); bm.m.scale.set(crowd.ofdma ? 0.6 : 1, len, crowd.ofdma ? 0.6 : 1); }
    }
    links.material.opacity = crowd.beam ? 0.12 : 0.35 + 0.1 * Math.sin(time * 4);
    for (const B of bars) for (const p of B.a.pulses) p.visible = !crowd.beam && bandsOn[p.userData.b]; // beamforming replaces the everywhere-at-once rings
  });
  function setCrowd(o) {
    if (!audR || !roomAps.length) { say('this design has no auditorium for the full-house scene'); return; }
    Object.assign(crowd, o); if (o.reset) Object.assign(crowd, { steer: false, balance: false, beam: false, ofdma: false });
    cg.visible = crowd.on && devs.length > 0; if (!cg.visible) { for (const B of bars) for (const p of B.a.pulses) p.visible = true; return; }
    assign();
  }

  // ---------- touch control (#ui): free orbit/pinch/pan, plus one-tap buttons for the scripted moments ----------
  // Dragging, pinching or panning takes the camera away from any flight or auto-spin; the buttons put the scripted shots back.
  const home = { p: camera.position.clone(), t: controls.target.clone() };
  controls.addEventListener('start', () => { flight = null; controls.autoRotate = false; });
  Object.assign(controls, { enablePan: true, enableZoom: true, enableRotate: true, screenSpacePanning: true });
  if (/[#&]ui(&|$)/.test(location.hash)) {
    document.head.append(Object.assign(document.createElement('style'), { textContent: '#showbar{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);display:flex;flex-wrap:wrap;gap:8px;justify-content:center;z-index:20;max-width:96vw}#showbar button{font:600 15px system-ui;color:#eef2ff;background:rgba(20,24,40,.82);border:1px solid #4a5480;border-radius:10px;padding:10px 14px;min-height:44px;touch-action:manipulation}#showbar button:active{background:#2f3a6a}' }));
    const bar = document.createElement('div'); bar.id = 'showbar'; document.body.append(bar);
    const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; bar.append(b); return b; };
    btn('Reset view', () => { flight = null; camera.position.copy(home.p); controls.target.copy(home.t); });
    btn('Spin', () => { controls.autoRotate = !controls.autoRotate; });
    let open = false; const rv = btn('Reveal', () => { open = !open; revealTarget = open ? 1 : 0; rv.textContent = open ? 'Rebuild' : 'Reveal'; });
    btn('Signal volume', () => window.hudInput({ ctl: { volume: 'toggle' } }));
    btn('Fly: gym', () => fly('gym')); btn('Fly: auditorium', () => fly('auditorium')); btn('Fly: classroom', () => fly('classroom'));
    let full = false; const fh = btn('Full house', () => { full = !full; setCrowd({ on: full }); fh.textContent = full ? 'Clear house' : 'Full house'; if (full) fly('auditorium'); });
    for (const [label, k] of [['Band steering', 'steer'], ['Load balancing', 'balance'], ['Beamforming', 'beam'], ['MU-MIMO', 'ofdma']]) { const b = btn(label, () => { const on = !crowd[k]; setCrowd({ [k]: on, ...(k === 'ofdma' && on ? { beam: true } : {}) }); b.style.borderColor = on ? '#b46bff' : '#4a5480'; }); }
    for (const b of ['2.4', '5', '6']) { const x = btn(`${b} GHz`, () => { ctl({ bands: { [b]: !bandsOn[b] } }); x.style.opacity = bandsOn[b] ? 1 : 0.4; }); }
    const ws = [20, 40, 80, 160, 320]; const wb = btn('Width: 80', () => { const w = showW ? ws[(ws.indexOf(width) + 1) % ws.length] : width; ctl({ width: w }); wb.textContent = `Width: ${w}`; });
    const us = [0, 1000, 2500, 10000]; const ub = btn('Uplink view', () => { const u = us[(us.indexOf(uplink) + 1) % us.length]; ctl({ uplink: u }); ub.textContent = u ? `Uplink: ${u / 1000}G` : 'Uplink view'; });
    btn('Bluetooth', () => ctl({ bt: !bt.on }));
    btn('Sticky client', () => ctl({ sticky: !st.on })); btn('Roam assist', () => ctl({ assist: !st.assist })); btn('Replay walk', () => ctl({ replay: true })); btn('AP bleed', () => ctl({ bleed: !bleed.on }));
    btn('Asset tracking', () => ctl({ rtls: !rt.on })); btn('Find wheelchair', () => ctl({ find: 'wheelchair' })); btn('QoS', () => ctl({ qos: !qos.on })); btn('Priority on/off', () => ctl({ qosEnforce: !qos.enforce }));
    btn('Kill AP', () => ctl({ kill: true })); btn('Heal', () => ctl({ heal: true })); btn('Revive', () => ctl({ revive: true }));
    btn('No tricks', () => { setCrowd({ reset: true }); bar.querySelectorAll('button').forEach((x) => (x.style.borderColor = '#4a5480')); });
  }

  // ---------- 6 GHz channel width: wider channels are faster on paper, but there are fewer of them ----------
  // Illustrative: channels are dealt out round-robin (not the planner's assignment), and the client numbers use rule-of-thumb
  // SNR thresholds. The channel counts and PHY rates are the real ones for the US 6 GHz band and a 2-stream Wi-Fi 7 client.
  const WIDTHS = { 20: 59, 40: 29, 80: 14, 160: 7, 320: 3 };          // US 6 GHz (5925-7125 MHz) channel counts
  const MULT = { 20: 1, 40: 2, 80: 4.19, 160: 8.38, 320: 16.76 };     // data-tone ratio against 20 MHz
  const RATE20 = [17, 34, 52, 69, 103, 138, 155, 172, 206, 229, 258, 287, 310, 344]; // Mb/s, 2 streams, 0.8 us GI, MCS 0-13
  const SNR_MIN = [5, 8, 11, 14, 17, 21, 23, 25, 29, 31, 34, 37, 40, 43];            // dB needed per MCS (rule of thumb)
  let width = plan?.widths?.['6'] || 80, showW = false, planned = false;
  const coG = new THREE.Group(); root.add(coG);
  const card = el('div', { style: 'position:fixed;left:18px;top:14px;z-index:8;font:600 15px/1.5 system-ui,sans-serif;color:#eef2ff;background:rgba(0,0,0,.66);padding:9px 13px;border-radius:8px;display:none;white-space:pre' }); document.body.append(card);
  function planChannels() {
    let n = WIDTHS[width]; const m = width / 20, sorted = apObjs.slice().sort((a, b) => (a.d.building + a.d.floor + a.d.id).localeCompare(b.d.building + b.d.floor + b.d.id));
    const P = plan && plan.at ? plan.at(width) : null; planned = !!P; // the planner's 6 GHz assignment at this width, when it has a channel table for it
    if (P) { const used = [...new Set(apObjs.map((a) => P.get(a.d.id)).filter((c) => c !== undefined))].sort((x, y) => x - y); n = Math.max(1, used.length); apObjs.forEach((a) => { a.ch = P.get(a.d.id); a.ci = Math.max(0, used.indexOf(a.ch)); }); }
    else sorted.forEach((a, i) => { a.ci = i % n; a.ch = 1 + 4 * m * a.ci + 2 * (m - 1); });
    coG.clear(); const pts = []; let pairs = 0;
    for (let i = 0; i < apObjs.length; i++) for (let j = i + 1; j < apObjs.length; j++) { const A = apObjs[i], B = apObjs[j]; if (A.ci !== B.ci) continue;
      const d = Math.hypot(A.d.pos[0] - B.d.pos[0], A.d.pos[1] - B.d.pos[1], A.d.pos[2] - B.d.pos[2]); if (d > 30) continue; pairs++; pts.push(new THREE.Vector3(...A.d.pos), new THREE.Vector3(...B.d.pos)); }
    for (const a of apObjs) a.ring.material.color.set(showW ? new THREE.Color().setHSL(a.ci / n, 1, 0.55) : BAND[a.band]);
    card.style.display = showW ? '' : 'none'; if (!showW) return;
    if (pts.length) { const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.75 })); l.frustumCulled = false; coG.add(l); }
    const avg = 2 * pairs / apObjs.length, noise = -94 + 10 * Math.log10(m), snr = -60 - noise; let mcs = 0; SNR_MIN.forEach((s, k) => { if (snr >= s) mcs = k; });
    const phy = RATE20[mcs] * MULT[width], est = phy / (1 + avg);
    card.textContent = `CLIENT VIEW · 2-stream Wi-Fi 7 phone at −60 dBm\n6 GHz · ${width} MHz wide · ${n} channels ${planned ? 'used by the planner' : 'available'} for ${apObjs.length} APs${planned ? '' : ' (illustrative plan)'}\nNoise floor ${noise.toFixed(0)} dBm · SNR ${snr.toFixed(0)} dB · MCS ${mcs}\nLink rate ${Math.round(phy)} Mb/s\nShares the air with ${avg.toFixed(1)} same-channel APs nearby\n≈ ${Math.round(est)} Mb/s usable   (illustrative)\nRed lines: same channel within 30 m`;
  }
  planChannels();

  // ---------- uplink bottleneck: what the room asks for against what each AP's cable can carry ----------
  // Teaching model on the full-house auditorium: every device asks for the same rate; the AP forwards what its uplink allows.
  let uplink = 0, demand = 25;                                         // Mb/s per AP uplink (0 = view off), Mb/s per device
  const PK = 16, upG = new THREE.Group(); upG.visible = false; root.add(upG);
  const pk = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, bars.length * PK)); pk.frustumCulled = false; upG.add(pk);
  const queues = bars.map((B) => { const q = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1, 1.1), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85 })); upG.add(q); return q; });
  const upTag = el('div', { class: 'sl', style: 'font-size:16px' }, ''); const upObj = new CSS2DObject(upTag); if (audR) upObj.position.set(audR.box[0] + audR.box[3] / 2, audR.box[1] + audR.box[4] + 8, audR.box[2] + audR.box[5] / 2); upG.add(upObj);
  function upRefresh() {
    upG.visible = uplink > 0 && crowd.on; if (!upG.visible) return; let want = 0, sent = 0;
    bars.forEach((B) => { B.want = B.n * demand; B.flow = Math.min(B.want, uplink); want += B.want; sent += B.flow; B.lab.textContent = `${B.n} · ${(B.want / 1000).toFixed(1)}G wanted`; });
    const lost = want ? Math.round((1 - sent / want) * 100) : 0;
    upTag.textContent = `${uplink / 1000} Gb/s uplink per AP · ${demand} Mb/s per device · ${lost ? lost + '% of the traffic is stuck at the AP' : 'everything gets through'}`;
  }
  anim.push(() => {
    if (!upG.visible) return; const c = new THREE.Color();
    bars.forEach((B, j) => {
      const a = new THREE.Vector3(...B.a.d.pos), sw = meshes.get(B.a.d.closet), b = sw ? sw.position.clone() : a.clone().add(new THREE.Vector3(0, -6, 0));
      const over = B.want > uplink, n = Math.max(1, Math.ceil(PK * Math.min(1, B.flow / 2500))), speed = 0.35;
      for (let i = 0; i < PK; i++) { const f = (time * speed + i / n) % 1, on = i < n; v.lerpVectors(a, b, f); pk.setMatrixAt(j * PK + i, m4.compose(v, q.identity(), sc.setScalar(on ? 1 : 0.0001))); pk.setColorAt(j * PK + i, c.setHex(over ? 0xffb02e : 0x3dff7a)); }
      const h = over ? Math.min(6, (B.want - uplink) / 250) : 0.0001, Q = queues[j]; Q.scale.set(1, h, 1); Q.position.set(a.x, a.y + 0.9 + h / 2 + (0.2 + (B.n / 60) * 3), a.z); Q.visible = over;
    });
    pk.instanceMatrix.needsUpdate = true; if (pk.instanceColor) pk.instanceColor.needsUpdate = true;
  });

  // ---------- Bluetooth against 2.4 GHz Wi-Fi: a spectrum strip ----------
  // 2400-2483.5 MHz. Wi-Fi sits on three 20 MHz channels; Bluetooth hops across 79 one-megahertz channels 1600 times a
  // second (slowed here). Adaptive hopping drops channels it finds busy but must keep at least 20, so it clears the two
  // strong Wi-Fi channels and still crosses the weak one.
  const bt = { on: false, afh: true, hops: [], n: 0, hit: 0 };
  const btCv = Object.assign(document.createElement('canvas'), { width: 760, height: 230 }); btCv.style.cssText = 'position:fixed;left:18px;bottom:64px;z-index:8;display:none;background:rgba(0,0,0,.7);border-radius:8px'; document.body.append(btCv);
  const WIFI = [[2412, 1, 1], [2437, 6, 0.35], [2462, 11, 1]];        // centre MHz, channel, relative strength at this spot
  let btLast = 0;
  anim.push(() => {
    if (!bt.on || time - btLast < 0.05) return; btLast = time;
    const g = btCv.getContext('2d'), W = btCv.width, H = btCv.height, x = (f) => 30 + (f - 2400) / 83.5 * (W - 60), base = H - 52, wifiOn = bandsOn['2.4'];
    let k; for (let tries = 0; tries < 50; tries++) { k = 2402 + Math.floor(Math.random() * 79); if (!(bt.afh && wifiOn && WIFI.some(([c, , s]) => s > 0.5 && Math.abs(k - c) <= 10))) break; }
    const hit = wifiOn && WIFI.some(([c, , s]) => s > 0.5 && Math.abs(k - c) <= 10); bt.n++; if (hit) bt.hit++; bt.hops.push({ f: k, hit, age: 0 }); if (bt.hops.length > 26) bt.hops.shift();
    g.clearRect(0, 0, W, H); g.font = '600 13px system-ui'; g.textBaseline = 'alphabetic';
    if (wifiOn) for (const [c, ch, s] of WIFI) { g.fillStyle = `rgba(255,176,46,${0.25 + 0.4 * s})`; g.beginPath(); g.moveTo(x(c - 11), base); g.lineTo(x(c - 9), base - 110 * s); g.lineTo(x(c + 9), base - 110 * s); g.lineTo(x(c + 11), base); g.closePath(); g.fill(); g.fillStyle = '#ffd58a'; g.textAlign = 'center'; g.fillText(`Wi-Fi ch ${ch}${s < 0.5 ? ' (far away)' : ''}`, x(c), base - 110 * s - 6); }
    bt.hops.forEach((h, i) => { const a = (i + 1) / bt.hops.length; g.fillStyle = h.hit ? `rgba(255,59,48,${a})` : `rgba(64,160,255,${a})`; g.fillRect(x(h.f - 0.5), base - 60 - 60 * a, Math.max(3, x(1) - x(0)), 60 + 60 * a); });
    g.strokeStyle = '#8892b8'; g.beginPath(); g.moveTo(x(2400), base); g.lineTo(x(2483.5), base); g.stroke(); g.fillStyle = '#c9cfe8'; g.textAlign = 'center';
    for (const f of [2400, 2420, 2440, 2460, 2480]) g.fillText(String(f), x(f), base + 16);
    for (const [f, n2] of [[2402, 37], [2426, 38], [2480, 39]]) { g.fillStyle = '#7dffb0'; g.beginPath(); g.moveTo(x(f), base); g.lineTo(x(f) - 5, base + 8); g.lineTo(x(f) + 5, base + 8); g.fill(); g.fillText(`${n2}`, x(f), base + 30); }
    g.textAlign = 'left'; g.fillStyle = '#eef2ff'; g.fillText(`Bluetooth: 79 channels, 1 MHz each, 1600 hops a second (slowed) · adaptive hopping ${bt.afh ? 'ON' : 'OFF'} · ${bt.n ? Math.round(bt.hit / bt.n * 100) : 0}% of hops land on strong Wi-Fi`, 14, 18);
    g.fillStyle = '#7dffb0'; g.fillText('Green marks: Bluetooth LE advertising channels 37, 38, 39, placed in the gaps', 14, H - 6);
  });

  // ---------- sticky client: a phone walking the ground-floor hall of the first building ----------
  // Illustrative link budget (log-distance plus a wall every 8 m). Sticky: holds its AP until the link is nearly dead.
  // Assisted (802.11k/v/r style): moves when a neighbour is clearly stronger.
  const hallB = blds[0], hallAps = hallB ? apObjs.filter((a) => a.d.campus === hallB.ck && a.d.building === hallB.bk && a.d.floor === 1) : [];
  const st = { on: false, assist: false, cur: null, roams: 0, bad: 0, n: 0, t0: 0 };
  const stG = new THREE.Group(); stG.visible = false; root.add(stG);
  const phone = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })); stG.add(phone);
  const phoneTag = el('div', { class: 'sl', style: 'font-size:15px' }, ''); const phoneObj = new CSS2DObject(phoneTag); phoneObj.position.set(0, 1.1, 0); phone.add(phoneObj);
  const stLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x3dff7a })); stLine.frustumCulled = false; stG.add(stLine);
  const stTag = el('div', { class: 'sl', style: 'font-size:16px' }, ''); const stObj = new CSS2DObject(stTag); stG.add(stObj); phoneObj.visible = stObj.visible = false;
  const hallZ = hallAps.length ? hallAps.reduce((s, a) => s + a.d.pos[2], 0) / hallAps.length : 0, hallY = hallAps.length ? hallAps[0].d.pos[1] - 2.4 : 1.3;
  const stRssi = (a, p) => { const d = Math.max(1, Math.hypot(a.d.pos[0] - p.x, a.d.pos[1] - p.y, a.d.pos[2] - p.z)); return 15 - 40 - 35 * Math.log10(d) - 3 * Math.floor(d / 8); };
  anim.push(() => {
    if (!st.on || !hallAps.length) return; if (st.rp) return stReplay();
    const u = ((performance.now() - st.t0) / 14000) % 2, f = u < 1 ? u : 2 - u; phone.position.set(hallB.x0 + 1 + f * (hallB.x1 - hallB.x0 - 2), hallY, hallZ);
    const live = hallAps.filter((a) => !a.dead); if (!live.length) return;
    const best = live.slice().sort((a, b) => stRssi(b, phone.position) - stRssi(a, phone.position))[0];
    if (!st.cur || st.cur.dead) st.cur = best;
    const r = stRssi(st.cur, phone.position), rb = stRssi(best, phone.position);
    if (st.assist ? (rb >= r + 8 && r < -62) : r < -80) { if (st.cur !== best) st.roams++; st.cur = best; }
    st.n++; if (r < -70) st.bad++;
    const pos = stLine.geometry.attributes.position; pos.setXYZ(0, phone.position.x, phone.position.y, phone.position.z); pos.setXYZ(1, ...st.cur.d.pos); pos.needsUpdate = true;
    stLine.material.color.setHSL(Math.max(0, Math.min(1, (r + 85) / 35)) * 0.33, 1, 0.5);
    phoneTag.textContent = `Phone on ${st.cur.d.id}: ${r.toFixed(0)} dBm` + (rb >= r + 8 ? ` · passing an AP ${(rb - r).toFixed(0)} dB stronger` : '');
    stTag.textContent = `${st.assist ? 'Roaming assist ON: moves when a neighbour is clearly stronger' : 'Sticky client: holds its AP until −80 dBm'} · weak link for ${Math.round(st.bad / st.n * 100)}% of the walk · ${st.roams} roams`;
  });

  // ---------- AP bleed: how far one AP is heard through walls and floors ----------
  // Free-space loss at 6 GHz plus the model's default 3.5 dB per wall and 13 dB per floor. Rooms that hear the AP at
  // the co-channel threshold (-82 dBm) or better are tinted. Illustrative: walls are counted by distance, not traced.
  const bleed = { on: false, tx: 17 }; const blG = new THREE.Group(); root.add(blG);
  const blAp = (() => { const c = apObjs.filter((a) => hallB && a.d.building === hallB.bk && a.d.campus === hallB.ck && a.d.floor === Math.min(2, hallB.floors)); return c[Math.floor(c.length / 2)] || apObjs[0]; })();
  const blTag = el('div', { class: 'sl', style: 'font-size:16px' }, ''); const blObj = new CSS2DObject(blTag);
  function bleedDraw() {
    blG.clear(); if (!bleed.on || !blAp) return; let same = 0, other = 0; const p = blAp.d.pos;
    for (const r of model.rooms) { if (r.campus !== blAp.d.campus || r.building !== blAp.d.building) continue;
      const [rx, ry, rz, rw, rh, rd] = r.box, cx = rx + rw / 2, cy = ry + rh / 2, cz = rz + rd / 2, own = r.name === blAp.d.room && r.floor === blAp.d.floor;
      const horiz = Math.hypot(cx - p[0], cz - p[2]), d = Math.max(1, Math.hypot(cx - p[0], cy - p[1], cz - p[2])), floors = Math.abs(r.floor - blAp.d.floor);
      const walls = own ? 0 : floors ? Math.round(horiz / 9) : Math.max(1, Math.round(horiz / 9)), rssi = bleed.tx - (48 + 20 * Math.log10(d)) - walls * 3.5 - floors * 13;
      if (rssi < -82) continue; if (!own) { if (floors) other++; else same++; }
      const t = Math.max(0, Math.min(1, (rssi + 82) / 40)), c = own ? new THREE.Color(0x3dff7a) : new THREE.Color().setHSL(0.02 + 0.1 * (1 - t), 1, 0.5);
      const m = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.5, rh - 0.5, rd - 0.5), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: own ? 0.3 : 0.12 + 0.3 * t, depthWrite: false })); m.position.set(cx, cy, cz); blG.add(m);
      const lab = new CSS2DObject(el('div', { class: 'sl', style: 'font-size:11px;padding:1px 4px' }, `${rssi.toFixed(0)}`)); lab.position.set(cx, cy, cz); blG.add(lab); }
    blTag.textContent = `${blAp.d.id} at ${bleed.tx} dBm is heard (−82 dBm or better) in ${same} other rooms on its floor and ${other} rooms on other floors`;
    blObj.position.set(p[0], p[1] + 14, p[2]); blG.add(blObj);
  }

  // ---------- kill an AP: the hole it leaves, and neighbours covering for it ----------
  const holes = new THREE.Group(); root.add(holes);
  function kill(a) { if (!a || a.dead) return; a.dead = true; const h = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xff2d20, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })); h.rotation.x = -Math.PI / 2; h.position.set(a.d.pos[0], a.d.pos[1] - 3.4, a.d.pos[2]); h.scale.setScalar(8); h.userData.a = a; holes.add(h);
    const lab = new CSS2DObject(el('div', { class: 'sl', style: 'font-size:14px;color:#ff8a80' }, `${a.d.id} DOWN`)); lab.position.set(a.d.pos[0], a.d.pos[1] - 2.2, a.d.pos[2]); holes.add(lab); if (crowd.on) assign(); }
  function heal(on) { for (const a of apObjs) a.boost = 1; for (const h of holes.children) { const a = h.userData.a; if (!a) continue; h.scale.setScalar(on ? 3 : 8); if (!on) continue;
      apObjs.filter((b) => !b.dead && b.d.building === a.d.building && b.d.campus === a.d.campus && b.d.floor === a.d.floor).sort((x, y) => Math.hypot(x.d.pos[0] - a.d.pos[0], x.d.pos[2] - a.d.pos[2]) - Math.hypot(y.d.pos[0] - a.d.pos[0], y.d.pos[2] - a.d.pos[2])).slice(0, 3).forEach((b) => (b.boost = 1.5)); } }
  function revive() { for (const a of apObjs) { a.dead = false; a.boost = 1; } holes.clear(); planChannels(); if (crowd.on) assign(); }
  function flyTo(pos, look, dur = 6) { flight = { pc: new THREE.CatmullRomCurve3([camera.position.clone(), pos]), lc: new THREE.CatmullRomCurve3([controls.target.clone(), look]), t: 0, dur, t0: performance.now() }; controls.autoRotate = false; if (revealTarget < 1) revealTarget = 1; }
  // ---------- sticky client, replayed from a recorded walk ----------
  // The survey app's roaming monitor sends {t, ap, rssi, band, chan, mbps} every 1.2 s. Signal, band, channel, rate and the moment of
  // each roam are as measured. Where the phone was is NOT measured: the walk is laid along the hall by time. APs are numbered, not named.
  const rpG = new THREE.Group(); stG.add(rpG);
  function stLoad(samples) { const walks = [[]]; for (const s of samples.filter((s) => s.t && s.ap !== undefined && s.x === undefined).sort((a, b) => a.t - b.t)) { const w = walks[walks.length - 1]; if (w.length && s.t - w[w.length - 1].t > 30000) walks.push([s]); else w.push(s); }
    const w = walks.reverse().find((x) => x.length >= 5); if (!w || !hallAps.length) return 'no recorded walk yet: run the roaming monitor in the survey app';
    const order = []; for (const s of w) if (!order.includes(s.ap)) order.push(s.ap);
    st.rp = { w, order, aps: hallAps.slice().sort((a, b) => a.d.pos[0] - b.d.pos[0]), dur: Math.max(12, (w[w.length - 1].t - w[0].t) / 8000), i: -1, roams: 0, min: 0, bad: 0 };
    rpG.clear(); st.on = true; st.t0 = performance.now(); stG.visible = phoneObj.visible = stObj.visible = true; stObj.position.set((hallB.x0 + hallB.x1) / 2, hallY + 9, hallZ);
    flyTo(new THREE.Vector3((hallB.x0 + hallB.x1) / 2, hallY + 30, hallZ + 34), new THREE.Vector3((hallB.x0 + hallB.x1) / 2, hallY, hallZ));
    return `replaying a recorded walk: ${w.length} readings, ${order.length} access point${order.length === 1 ? '' : 's'}`; }
  function stReplay() { const R = st.rp, el2 = (performance.now() - st.t0) / 1000, k = Math.min(1, el2 / R.dur), idx = Math.min(R.w.length - 1, Math.floor(k * R.w.length)), s = R.w[idx];
    if (el2 > R.dur + 5) { Object.assign(R, { i: -1, roams: 0, min: 0, bad: 0 }); rpG.clear(); st.t0 = performance.now(); return; }
    phone.position.set(hallB.x0 + 1 + k * (hallB.x1 - hallB.x0 - 2), hallY, hallZ);
    while (R.i < idx) { R.i++; const c = R.w[R.i], p = R.w[R.i - 1]; if (c.rssi < -70) R.bad++; R.min = Math.min(R.min, c.rssi);
      if (p && p.ap !== c.ap) { R.roams++; const late = p.rssi < -78, m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: late ? 0xff453a : 0x3dff7a })); m.position.set(hallB.x0 + 1 + (R.i / R.w.length) * (hallB.x1 - hallB.x0 - 2), hallY, hallZ); rpG.add(m);
        const l = new CSS2DObject(el('div', { class: 'sl', style: `font-size:12px;color:${late ? '#ff8a80' : '#b8ffcf'}` }, `roam at ${p.rssi} dBm${late ? ' · held too long' : ''}`)); l.position.set(m.position.x, m.position.y + 0.9 + (R.roams % 2) * 0.8, m.position.z); rpG.add(l); } }
    const a = R.aps[Math.min(R.aps.length - 1, R.order.indexOf(s.ap))], pos = stLine.geometry.attributes.position; pos.setXYZ(0, phone.position.x, phone.position.y, phone.position.z); pos.setXYZ(1, ...a.d.pos); pos.needsUpdate = true;
    stLine.material.color.setHSL(Math.max(0, Math.min(1, (s.rssi + 85) / 35)) * 0.33, 1, 0.5);
    phoneTag.textContent = `Measured ${s.rssi} dBm · ${s.band || '?'} GHz ch ${s.chan || '?'}${s.mbps ? ` · ${s.mbps} Mbps` : ''} · AP ${R.order.indexOf(s.ap) + 1}`;
    stTag.textContent = `Recorded walk: ${R.w.length} readings over ${Math.round((R.w[R.w.length - 1].t - R.w[0].t) / 1000)} s · ${R.roams} roams · lowest ${R.min} dBm · below −70 dBm for ${Math.round(R.bad / (R.i + 1) * 100)}% · position along the hall is by time, not measured`; }
  window.hudWalk = (samples) => stLoad(samples);
  function stFetch() { const k = new URLSearchParams(location.search).get('k'), app = location.pathname.split('/').pop(); if (!k) { say('no relay key on this page, so no recorded walk'); return; }
    fetch(`/v1/rf/walk?app=${encodeURIComponent(app)}&k=${encodeURIComponent(k)}&since=0`, { cache: 'no-store' }).then((r) => r.json()).then((d) => say(stLoad(d.samples || []))).catch(() => say('could not reach the relay for the recorded walk')); }
  // ---------- asset tracking (RTLS) layer: a generic beacon, tag and gateway architecture ----------
  // Bluetooth beacons in the rooms are heard by tags; each tag reports over a separate long-range link to one gateway per floor; a
  // service works out the room. Pink = beacons, orange = tag uplink, kept apart from the Wi-Fi band colours. Illustrative, not a survey.
  const PINK = 0xff4fd8, ORANGE = 0xff8a1f, rt = { on: false, found: null }; const rtG = new THREE.Group(); rtG.visible = false; root.add(rtG);
  const rtRooms = hallB ? model.rooms.filter((r) => r.campus === hallB.ck && r.building === hallB.bk) : [];
  const beacons = rtRooms.map((r) => { const [x, y, z, w, h, d] = r.box, m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 16), new THREE.MeshBasicMaterial({ color: PINK })); m.position.set(x + w / 2, y + h - 0.3, z + d * 0.3); rtG.add(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40), new THREE.MeshBasicMaterial({ color: PINK, transparent: true, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.set(m.position.x, y + 0.15, m.position.z); rtG.add(ring); return { r, m, ring, ph: Math.random() }; });
  const gws = []; if (hallB) for (let f = 1; f <= hallB.floors; f++) { const g = new THREE.Group(), y = hallB.y0 + f * hallB.floorH - 0.5; g.position.set(f % 2 ? hallB.x0 + 2.5 : hallB.x1 - 2.5, y, (hallB.z0 + hallB.z1) / 2);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.5), new THREE.MeshStandardMaterial({ color: 0x2a2f3a, emissive: ORANGE, emissiveIntensity: 0.5 }))); const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), new THREE.MeshBasicMaterial({ color: ORANGE })); ant.position.set(0.25, -0.45, 0); g.add(ant);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 64), new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = -hallB.floorH + 0.7; g.add(ring);
    const gl = new CSS2DObject(el('div', { class: 'sl', style: 'font-size:12px;color:#ffc27a' }, `Gateway, floor ${f}`)); gl.position.set(0, 0.6, 0); g.add(gl); rtG.add(g); gws.push({ g, ring, f, lab: gl }); }
  const mk = { wheelchair: () => { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x4f6fae, emissive: 0x101a33 }), k = new THREE.MeshStandardMaterial({ color: 0x1b1d22 }); const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), m); seat.position.y = 0.5; const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.06), m); back.position.set(0, 0.8, -0.25); g.add(seat, back);
      for (const s of [-0.29, 0.29]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 20), k); w.rotation.y = Math.PI / 2; w.position.set(s, 0.32, -0.08); g.add(w); const c = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 6, 12), k); c.rotation.y = Math.PI / 2; c.position.set(s * 0.8, 0.1, 0.3); g.add(c); } return g; },
    pump: () => { const g = new THREE.Group(), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0xc9ced8 })); pole.position.y = 0.8; const box = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.16), new THREE.MeshStandardMaterial({ color: 0xe9edf5, emissive: 0x222a33 })); box.position.set(0.1, 1.1, 0); const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 5), new THREE.MeshStandardMaterial({ color: 0x555b66 })); base.position.y = 0.03; g.add(pole, box, base); return g; },
    staff: () => { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x7fd6c2, emissive: 0x0e2b26 }); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.0, 12), m); b.position.y = 0.7; const h = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), m); h.position.y = 1.4; g.add(b, h); return g; } };
  let rs = 11; const rr = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
  const assets = rtRooms.length ? [['wheelchair', 'Wheelchair 1', 'roam'], ['wheelchair', 'Wheelchair 2', 'leave'], ['wheelchair', 'Wheelchair 3'], ['wheelchair', 'Wheelchair 4'], ['wheelchair', 'Wheelchair 5'], ['pump', 'Infusion pump 1'], ['pump', 'Infusion pump 2'], ['pump', 'Infusion pump 3'], ['staff', 'Nurse badge', 'roam'], ['staff', 'Security badge', 'roam'], ['staff', 'Tech badge']].map(([kind, name, mode], i) => {
    const r = rtRooms[Math.floor(rr() * rtRooms.length)], [x, y, z, w, h, d] = r.box, g = mk[kind](); g.position.set(x + 1 + rr() * (w - 2), y, z + 1 + rr() * (d - 2)); rtG.add(g);
    const tag = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: ORANGE })); tag.position.y = kind === 'staff' ? 1.05 : 0.95; g.add(tag);
    const line = (c) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0 })); l.frustumCulled = false; rtG.add(l); return l; };
    const le = el('div', { class: 'sl', style: 'font-size:12px' }, name), lo = new CSS2DObject(le); lo.position.set(0, 1.9, 0); g.add(lo);
    return { kind, name, mode, g, le, lo, up: line(ORANGE), bl: line(PINK), ph: rr(), home: g.position.clone(), from: g.position.clone(), to: g.position.clone(), t0: -99, floorY: y }; }) : [];
  const rtLegend = new CSS2DObject(el('div', { class: 'sl', style: 'font-size:15px' }, 'Asset tracking · pink: Bluetooth beacons in each room (2.4 GHz) · orange: tag reports to a floor gateway on its own long-range band, separate from Wi-Fi')); if (hallB) { rtLegend.position.set((hallB.x0 + hallB.x1) / 2, hallB.y1 + 7, (hallB.z0 + hallB.z1) / 2); rtG.add(rtLegend); }
  const rtVis = (v) => { rtG.visible = v; rtLegend.visible = v; for (const a of assets) a.lo.visible = v; for (const g of gws) g.lab.visible = v; }; rtVis(false);
  const roomAt = (p, fy) => rtRooms.find((r) => Math.abs(r.box[1] - fy) < 0.5 && p.x >= r.box[0] && p.x <= r.box[0] + r.box[3] && p.z >= r.box[2] && p.z <= r.box[2] + r.box[5]);
  anim.push(() => { if (!rt.on) return; const now = performance.now() / 1000;
    for (const b of beacons) { const t = (time * 0.5 + b.ph) % 1, s = 0.3 + t * 3.2; b.ring.scale.set(s, s, s); b.ring.material.opacity = (1 - t) * 0.55; }
    for (const g of gws) { const t = (time * 0.18 + g.f * 0.3) % 1, s = 1 + t * 34; g.ring.scale.set(s, s, s); g.ring.material.opacity = (1 - t) * 0.6; }
    for (const a of assets) {
      if (a.mode === 'roam' && rt.found !== a && now - a.t0 > 9) { const same = rtRooms.filter((r) => Math.abs(r.box[1] - a.floorY) < 0.5), r = same[Math.floor(Math.random() * same.length)]; a.from.copy(a.g.position); a.to.set(r.box[0] + r.box[3] / 2, a.floorY, r.box[2] + r.box[5] / 2); a.t0 = now; }
      if (a.mode === 'leave' && now - a.t0 > 26) { a.from.copy(a.home); a.to.set(hallB.x0 - 14, hallB.y0, a.home.z); a.t0 = now; a.g.position.copy(a.home); }
      if (a.mode) { const k = Math.min(1, (now - a.t0) / (a.mode === 'leave' ? 16 : 6)); a.g.position.lerpVectors(a.from, a.to, k); if (a.mode === 'leave') a.g.position.y = a.from.y + (a.to.y - a.from.y) * Math.min(1, k * 3); }
      const p = a.g.position, room = roomAt(p, a.mode === 'leave' ? rtRooms.reduce((m, r) => Math.abs(r.box[1] - p.y) < Math.abs(m - p.y) ? r.box[1] : m, 1e9) : a.floorY), out = p.x < hallB.x0 - 1 || p.x > hallB.x1 + 1;
      const gw = gws.reduce((m, g) => Math.abs(g.g.position.y - p.y) < Math.abs(m.g.position.y - p.y) ? g : m, gws[0]), bc = room && beacons.find((b) => b.r === room), ph = (time * 0.3 + a.ph) % 1;
      const set = (l, q, on) => { const pos = l.geometry.attributes.position; pos.setXYZ(0, p.x, p.y + 1, p.z); pos.setXYZ(1, q.x, q.y, q.z); pos.needsUpdate = true; l.material.opacity = on; };
      if (bc) set(a.bl, bc.m.position, ph < 0.22 ? 0.9 * (1 - ph / 0.22) : 0); else a.bl.material.opacity = 0;
      set(a.up, gw.g.position, ph > 0.22 && ph < 0.6 ? 0.9 * (1 - (ph - 0.22) / 0.38) : 0);
      a.le.textContent = out ? `${a.name} · LEFT THE BUILDING` : `${a.name} · ${room ? room.name : 'hallway'}`; a.le.style.color = out ? '#ff6b5e' : rt.found === a ? '#ffe27a' : '#eef2ff'; a.le.style.fontSize = rt.found === a || out ? '16px' : '12px'; } });
  function rtCtl(c) { const out = [];
    if (typeof c.rtls === 'boolean') { rt.on = c.rtls; rt.found = null; rtVis(rt.on); if (rt.on && hallB) flyTo(new THREE.Vector3((hallB.x0 + hallB.x1) / 2 - 8, hallB.y1 + 20, hallB.z1 + 34), new THREE.Vector3((hallB.x0 + hallB.x1) / 2, (hallB.y0 + hallB.y1) / 2, (hallB.z0 + hallB.z1) / 2)); out.push(rt.on ? 'asset tracking layer on' : 'asset tracking layer off'); }
    if (c.find && assets.length) { if (!rt.on) out.push(...rtCtl({ rtls: true })); const want = String(c.find).toLowerCase(), list = assets.filter((a) => a.name.toLowerCase().includes(want) || a.kind === want), a = (list.length ? list : assets)[0]; rt.found = a; const p = a.g.position, room = roomAt(p, a.floorY); if (a.mode === 'roam') { a.from.copy(p); a.to.copy(p); }
      flyTo(new THREE.Vector3(p.x - 5, p.y + 6, p.z + 8), new THREE.Vector3(p.x, p.y + 0.8, p.z), 5); out.push(`${a.name} is in ${room ? room.name : 'the hallway'}`); }
    return out; }

  // ---------- QoS: staff devices get priority and their full rate, the guest network is capped ----------
  // Link rate 573 Mbps = Wi-Fi 6, two streams, 40 MHz, best modulation. Throughput figures are illustrative shares of one AP's airtime.
  const qos = { on: false, enforce: true, cap: 5 }, qG = new THREE.Group(); qG.visible = false; root.add(qG);
  const qa = hallAps[Math.min(1, hallAps.length - 1)], qRoom = qa && rtRooms.find((r) => r.name === qa.d.room && r.floor === qa.d.floor), qY = qRoom ? qRoom.box[1] : (qa ? qa.d.pos[1] - 3.4 : 0);
  const qTop = new CSS2DObject(el('div', { class: 'sl', style: 'font-size:16px' }, '')); if (qa) { qTop.position.set(qa.d.pos[0], qa.d.pos[1] + 5, qa.d.pos[2]); qG.add(qTop); }
  const QD = qa ? [['Nurse tablet', 'staff', -2.6, 1.8], ['Voice handset', 'voice', 2.4, 2.2], ['Guest phone 1', 'guest', -2.2, -2.2], ['Guest phone 2', 'guest', 0.4, -2.8], ['Guest laptop', 'guest', 2.8, -1.6]].map(([name, cls, dx, dz]) => {
    const colr = cls === 'guest' ? 0x8b93a5 : cls === 'voice' ? 0x7fb0ff : 0x3dffb0, g = mk.staff(); g.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.color.setHex(colr); } }); g.position.set(qa.d.pos[0] + dx, qY, qa.d.pos[2] + dz); qG.add(g);
    const le = el('div', { class: 'sl', style: 'font-size:13px' }, name), lo = new CSS2DObject(le); lo.position.set(0, 1.9, 0); g.add(lo);
    const pk = Array.from({ length: 8 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: colr })); qG.add(m); return m; });
    return { name, cls, g, le, lo, pk }; }) : [];
  const qVis = (v) => { qG.visible = v; qTop.visible = v; for (const d of QD) d.lo.visible = v; }; qVis(false);
  function qRefresh() { const e = qos.enforce; qTop.element.textContent = e ? `QoS on: voice first, staff next, guest network capped at ${qos.cap} Mbps per device` : 'QoS off: everyone shares the air equally, so the nurse’s upload drops and voice breaks up';
    for (const d of QD) { d.rate = d.cls === 'voice' ? 0.1 : e ? (d.cls === 'staff' ? 370 : qos.cap) : 90; d.le.style.color = !e && d.cls !== 'guest' ? '#ff8a80' : '#eef2ff';
      d.le.textContent = d.cls === 'staff' ? `${d.name} · Staff · 5 GHz, 40 MHz · link 573 Mbps · getting about ${d.rate} Mbps${e ? ' · priority' : ''}` : d.cls === 'voice' ? `${d.name} · ${e ? 'voice queue, always first · clear call' : 'no priority · call breaking up'}` : `${d.name} · Guest · ${e ? `capped at ${qos.cap} Mbps` : 'about 90 Mbps, no cap'}`; } }
  anim.push(() => { if (!qos.on) return; for (const d of QD) { const n = d.cls === 'voice' ? 3 : d.rate >= 200 ? 8 : d.rate >= 50 ? 5 : d.rate >= 10 ? 2 : 1, sp = d.cls === 'voice' ? (qos.enforce ? 1.1 : 0.35) : d.rate >= 200 ? 1 : d.rate >= 50 ? 0.55 : 0.22, sz = d.cls === 'voice' ? 0.07 : d.rate >= 200 ? 0.16 : d.rate >= 50 ? 0.11 : 0.06;
      d.pk.forEach((m, i) => { m.visible = i < n; if (i >= n) return; let t = (time * sp + i / n) % 1; if (d.cls === 'voice' && !qos.enforce) t = Math.floor(t * 5) / 5; m.position.set(d.g.position.x + (qa.d.pos[0] - d.g.position.x) * t, qY + 1.05 + (qa.d.pos[1] - qY - 1.05) * t, d.g.position.z + (qa.d.pos[2] - d.g.position.z) * t); m.scale.setScalar(sz); }); } });
  function qCtl(c) { const out = [];
    if (typeof c.qos === 'boolean') { qos.on = c.qos; qVis(qos.on); qRefresh(); if (qos.on && qa) flyTo(new THREE.Vector3(qa.d.pos[0] - 7, qY + 7, qa.d.pos[2] + 11), new THREE.Vector3(qa.d.pos[0], qY + 1.4, qa.d.pos[2]), 6); out.push(qos.on ? 'QoS view' : 'QoS view off'); }
    if (typeof c.qosEnforce === 'boolean') { qos.enforce = c.qosEnforce; if (!qos.on) out.push(...qCtl({ qos: true })); qRefresh(); out.push(qos.enforce ? 'staff priority on' : 'priority off'); }
    if (typeof c.guestCap === 'number') { qos.cap = Math.max(1, Math.min(100, c.guestCap)); qos.enforce = true; if (!qos.on) out.push(...qCtl({ qos: true })); qRefresh(); out.push(`guests capped at ${qos.cap} Mbps`); }
    return out; }

  function ctl2(c) { const out = rtCtl(c).concat(qCtl(c));
    if (c.replay) { st.rp = null; stFetch(); out.push('loading the recorded walk'); }
    if (typeof c.sticky === 'boolean') { st.rp = null; rpG.clear(); st.on = c.sticky; stG.visible = phoneObj.visible = stObj.visible = st.on; Object.assign(st, { cur: null, roams: 0, bad: 0, n: 0, t0: performance.now() }); if (st.on && hallB) { stObj.position.set((hallB.x0 + hallB.x1) / 2, hallY + 9, hallZ); flyTo(new THREE.Vector3((hallB.x0 + hallB.x1) / 2, hallY + 30, hallZ + 34), new THREE.Vector3((hallB.x0 + hallB.x1) / 2, hallY, hallZ)); } out.push(st.on ? 'sticky client walk' : 'sticky client off'); }
    if (typeof c.assist === 'boolean') { st.assist = c.assist; Object.assign(st, { roams: 0, bad: 0, n: 0 }); if (!st.on) return out.concat(ctl2({ sticky: true })); out.push(st.assist ? 'roaming assist on' : 'roaming assist off'); }
    if (typeof c.bleed === 'boolean') { bleed.on = c.bleed; bleedDraw(); if (bleed.on && blAp) flyTo(new THREE.Vector3(blAp.d.pos[0] - 34, blAp.d.pos[1] + 22, blAp.d.pos[2] + 40), new THREE.Vector3(...blAp.d.pos)); out.push(bleed.on ? 'AP bleed' : 'bleed view off'); }
    if (bleed.on && typeof c.power === 'number') { bleed.tx = Math.max(5, Math.min(23, bleed.tx + c.power)); bleedDraw(); out.push(`that AP at ${bleed.tx} dBm`); }
    if (c.kill) { const busy = crowd.on ? bars.filter((B) => !B.a.dead).sort((x, y) => y.n - x.n)[0] : null, a = busy ? busy.a : apObjs[spot]; kill(a); if (a) { out.push(`${a.d.id} down`); flyTo(new THREE.Vector3(a.d.pos[0] - 16, a.d.pos[1] + 20, a.d.pos[2] + 24), new THREE.Vector3(a.d.pos[0], a.d.pos[1] - 3, a.d.pos[2])); } }
    if (typeof c.heal === 'boolean') { heal(c.heal); out.push(c.heal ? 'neighbours power up to cover' : 'neighbours back to normal'); }
    if (c.revive) { revive(); out.push('all APs back up'); }
    return out; }

  // ---------- one entry point for the new controls (voice, relay, buttons) ----------
  function ctl(c) { const out = [];
    if (c.bands && typeof c.bands === 'object') { for (const b of ['2.4', '5', '6']) if (typeof c.bands[b] === 'boolean') bandsOn[b] = c.bands[b]; if (c.bands.all) bandsOn['2.4'] = bandsOn['5'] = bandsOn['6'] = true; if (crowd.on) assign(); bt.n = bt.hit = 0; out.push('bands on: ' + (['2.4', '5', '6'].filter((b) => bandsOn[b]).map((b) => b + ' GHz').join(' + ') || 'none')); }
    if (WIDTHS[c.width]) { width = c.width; showW = true; planChannels(); out.push(`${width} MHz channels`); }
    if (c.width === 0) { showW = false; planChannels(); out.push('channel view off'); }
    if (typeof c.uplink === 'number') { uplink = c.uplink; if (uplink && !crowd.on) setCrowd({ on: true }); upRefresh(); out.push(uplink ? `${uplink / 1000} Gb/s uplinks` : 'uplink view off'); }
    if (typeof c.demand === 'number') { demand = Math.max(1, Math.min(100, c.demand)); upRefresh(); out.push(`${demand} Mb/s per device`); }
    if (typeof c.bt === 'boolean') { bt.on = c.bt; bt.n = bt.hit = 0; btCv.style.display = bt.on ? '' : 'none'; out.push(bt.on ? 'Bluetooth against 2.4 GHz' : 'Bluetooth view off'); }
    if (typeof c.afh === 'boolean') { bt.afh = c.afh; bt.n = bt.hit = 0; out.push(bt.afh ? 'adaptive hopping on' : 'adaptive hopping off'); }
    return out.concat(ctl2(c)); }

  function hideStockAps() { for (const d of aps) { const m = meshes.get(d.id); if (m) m.visible = false; } }

  return {
    update(dt) { time += dt; hideStockAps(); if (reveal !== revealTarget) { const s = dt / 3.5; reveal += Math.sign(revealTarget - reveal) * s; if (Math.abs(revealTarget - reveal) < s) reveal = revealTarget; paintShell(); } for (const f of anim) f(dt); },
    reveal(on = true) { revealTarget = on ? 1 : 0; },
    fly,
    crowd: setCrowd,
    ctl,
    get flying() { return !!flight; },
  };
}
