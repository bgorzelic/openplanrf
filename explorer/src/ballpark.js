// A ballpark's own shapes: the infield, a roof on posts over the stands, light towers. Points only, no drawing library, so the plan, the 3D view and
// the tests share them. No calculation reads the roof or the towers: the access points hang under the roof, so it is in nobody's way.
// diamond = { home, left, right }: home plate and the far ends of the two foul lines, in plan metres.
// roof    = { front: [[x, z], ...], back: [[x, z], ...], eaveM, ridgeM, postM }: one bay between each pair of points. lights = [{ at, base, top, face }].
const FT = 0.3048, on = (a, b, t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];

// Official Baseball Rules, section 2: bases 90 ft apart, the pitcher's plate 60 ft 6 in from home, the grass line a 95 ft arc about it, an 18 ft mound and a 26 ft circle at home.
export function infield({ home, left, right }) {
  const unit = (p) => { const d = Math.hypot(p[0] - home[0], p[1] - home[1]); return [(p[0] - home[0]) / d, (p[1] - home[1]) / d]; }, L = unit(left), R = unit(right), at = (l, r) => [home[0] + (L[0] * l + R[0] * r) * FT, home[1] + (L[1] * l + R[1] * r) * FT], k = 60.5 / Math.hypot(L[0] + R[0], L[1] + R[1]);
  const circle = (c, r, n = 32) => Array.from({ length: n }, (_, i) => [c[0] + r * FT * Math.cos((i / n) * 2 * Math.PI), c[1] + r * FT * Math.sin((i / n) * 2 * Math.PI)]), mound = at(k, k), arc = [];
  for (let i = 0; i <= 90; i++) { const a = -0.8 + (i / 90) * (Math.PI / 2 + 1.6), l = k + 95 * Math.cos(a), r = k + 95 * Math.sin(a); if (l >= -3 && r >= -3) arc.push(at(l, r)); } // 3 ft of dirt outside each foul line
  return { bases: [at(0, 0), at(90, 0), at(90, 90), at(0, 90)], mound, dirt: [at(-3, -3), ...arc], grass: [at(4, 4), at(86, 4), at(86, 86), at(4, 86)], moundRing: circle(mound, 9), homeRing: circle(at(0, 0), 13) };
}

// The roof as triangles, x y z for each corner: from the eave up to the ridge and down again.
export function roofPanels({ front, back, eaveM: e, ridgeM: r }) {
  const out = [], tri = (...p) => p.forEach(([[x, z], y]) => out.push(x, y, z));
  for (let i = 0; i + 1 < front.length; i++) { const [a, b, c, d] = [front[i], front[i + 1], back[i + 1], back[i]], m = on(a, d, 0.5), n = on(b, c, 0.5); tri([a, e], [b, e], [n, r]); tri([a, e], [n, r], [m, r]); tri([m, r], [n, r], [c, e]); tri([m, r], [c, e], [d, e]); }
  return out;
}
// Posts in two rows, at the front of the seats and behind them, as the blocks scene3d.js draws: [x, z, width, depth, y, height].
export function roofPosts({ front, back, eaveM, postM = 8.8, rows = [0.17, 0.88] }) {
  const out = []; for (const t of rows) for (let i = 0; i + 1 < front.length; i++) { const a = on(front[i], back[i], t), b = on(front[i + 1], back[i + 1], t), n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / postM)); for (let k = 0; k < n + (i + 2 === front.length ? 1 : 0); k++) { const p = on(a, b, k / n); out.push([p[0], p[1], 0.3, 0.3, 0, eaveM + 0.1]); } }
  return out;
}
// Light towers: two legs, cross bars, and three banks of lamps that face the way `face` (radians, 0 along x) points.
export function lightTowers(list) {
  const frame = [], lamps = [];
  for (const { at: [x, z], base, top, face } of list) {
    const c = Math.cos(face), s = Math.sin(face), side = (u, f = 0) => [x - s * u + c * f, z + c * u + s * f], h = top - base; // u: across the tower
    for (const u of [-2.2, 2.2]) frame.push([...side(u), 0.28, 0.28, base, h, face]);
    for (let y = base + 1.5; y < top - 5; y += 3) frame.push([...side(0), 0.14, 4.4, y, 0.14, face]);
    for (const k of [0, 1, 2]) { const y = top - 0.6 - k * 1.7; frame.push([...side(0, 0.1), 0.18, 6, y, 0.16, face]); for (let i = 0; i < 8 - k; i++) lamps.push([...side((i - (7 - k) / 2) * 0.78, 0.45), 0.3, 0.56, y + 0.05, 0.56, face]); }
  }
  return { frame, lamps };
}
