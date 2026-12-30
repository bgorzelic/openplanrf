import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { furnish, SIZE } from '../src/furnish.js';
import { KIT } from '../src/kit-data.js';
import { SCENARIOS, createProject } from '../src/projects.js';
import { levelSurface, kitGeometry, detailFor, softwareDrawn } from '../src/scene3d.js';

const models = [['demo', JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'))], ...SCENARIOS.map((s) => [s.id, createProject({ name: 'x', scenario: s.id, floors: 1, now: 1, id: 'x' }).model])];

test('every sample room is furnished from models the kit has, inside its own walls', () => {
  let n = 0;
  for (const [id, m] of models) for (const r of m.rooms) for (const i of furnish(r)) {
    n++; assert.ok(SIZE[i.model], `${id}: ${i.model} has a size`); assert.ok(i.model === 'netrack' || KIT[i.model], `${id}: ${i.model} is in the kit`);
    assert.ok([i.x, i.z, i.turn, i.sx, i.sy, i.sz].every(Number.isFinite) && i.sx > 0 && i.sy > 0 && i.sz > 0, `${id} ${r.name}: ${i.model} is placed`);
    const [x, , z, w, , d] = r.box; assert.ok(i.x > x - 0.01 && i.x < x + w + 0.01 && i.z > z - 0.01 && i.z < z + d + 0.01, `${id} ${r.name}: ${i.model} at ${i.x}, ${i.z} is outside the room`);
  }
  assert.ok(n > 1000);
});
test('kit geometry decodes to finite points and valid indices', () => {
  for (const name of Object.keys(KIT)) { const g = kitGeometry(name), p = g.attributes.position; assert.ok(p.array.every(Number.isFinite), name); assert.ok(g.index.count % 3 === 0 && g.index.array.every((i) => i < p.count), name); }
});
test('a level surface lies where the field has that level', () => {
  const grid = { nx: 21, nz: 21, x0: 0, z0: 0, cell: 1 }, H = Array.from({ length: 21 }, (_, i) => i), at = (x, y, z) => -40 - 2 * Math.hypot(x - 10.5, y - 10, z - 10.5), V = new Float32Array(21 ** 3);
  for (let k = 0; k < 21; k++) for (let j = 0; j < 21; j++) for (let i = 0; i < 21; i++) V[(k * 21 + j) * 21 + i] = at(i + 0.5, k, j + 0.5);
  const p = levelSurface(grid, H, V, -52); assert.ok(p.length > 900 && p.length % 9 === 0); // a ball of 6 m
  for (let i = 0; i < p.length; i += 3) { const r = Math.hypot(p[i] - 10.5, p[i + 1] - 10, p[i + 2] - 10.5); assert.ok(Math.abs(r - 6) < 0.12, `radius ${r}`); }
  assert.equal(levelSurface(grid, H, V.map(() => NaN), -52).length, 0);
});

test('software renderers are told apart from graphics cards', () => {
  for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)']) assert.equal(softwareDrawn(n), true, n);
  for (const n of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)', 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620)']) assert.equal(softwareDrawn(n), false, n);
});
test('a smaller furniture budget keeps only the nearest floor', () => {
  const f = (y) => ({ position: { y: 0 }, userData: { detail: { group: { visible: true }, tris: 9e4, x: 0, y, z: 0 } } }), floors = [f(0), f(10)];
  detailFor(floors, { x: 0, y: 30, z: 0 }, 1e5); assert.deepEqual(floors.map((g) => g.userData.detail.group.visible), [false, true]);
});
