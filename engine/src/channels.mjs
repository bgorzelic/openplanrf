// US channel tables (FCC) and a channel assigner. Centre-channel numbers. DFS flags for UNII-2A and 2C.
// `extra` channels are legal but never planned unless asked for: U-NII-4 (5850-5895 MHz, indoor access points only, 47 CFR 15.407(a)(3)) needs
// clients that know it, 6 GHz channel 2 sits alone at 5935 MHz, and the second 320 MHz set (63, 127, 191) overlaps the first.
const range = (a, b, step) => { const o = []; for (let c = a; c <= b; c += step) o.push(c); return o; };
export const US = {
  '2.4': { 20: { std: [1, 6, 11], dfs: [] } },
  '5': {
    20: { std: [36, 40, 44, 48, 149, 153, 157, 161, 165], dfs: [...range(52, 64, 4), ...range(100, 144, 4)], extra: [169, 173, 177] },
    40: { std: [38, 46, 151, 159], dfs: [54, 62, 102, 110, 118, 126, 134, 142], extra: [167, 175] },
    80: { std: [42, 155], dfs: [58, 106, 122, 138], extra: [171] },
    160: { std: [], dfs: [50, 114], extra: [163] }, // 36-64 and 100-128 both include DFS
  },
  '6': { // 5925 to 7125 MHz, no DFS. LPI indoor only (no AFC).
    20: { std: range(1, 233, 4), dfs: [], extra: [2] }, 40: { std: range(3, 227, 8), dfs: [] }, 80: { std: range(7, 215, 16), dfs: [] },
    160: { std: range(15, 207, 32), dfs: [] }, 320: { std: [31, 95, 159], dfs: [], extra: [63, 127, 191] },
  },
};
export function channelsFor(band, width, { dfs = true, extra = false } = {}) { const t = US[band]?.[width]; if (!t) return []; return [...t.std, ...(dfs ? t.dfs : []), ...(extra ? t.extra ?? [] : [])]; }

// Centre frequency (MHz) and separation in channel widths: 0 co-channel, 1 adjacent, 2+ non-adjacent. 5 GHz 144/149 (25 MHz apart) counts as adjacent.
// 6 GHz channel 2 is the one exception to 5950 + 5n: it is centred on 5935 MHz. Centres closer than one width overlap, so they count as co-channel.
export const centreMHz = (band, ch) => (band === '6' ? (ch === 2 ? 5925 : 5950) : band === '2.4' ? 2407 : 5000) + 5 * ch;
export const stepsApart = (band, width, a, b) => { const d = Math.abs(centreMHz(band, a) - centreMHz(band, b)); return d < width ? 0 : Math.round(d / width); };

// Weighted channel plan: give each unit (a reuse group, or one AP) the channel from `pool` that adds the least coupling to units already placed,
// where coupling(i, j) is linear power between them (mW) and an adjacent or non-adjacent channel counts at its rejection (dB, from phy.mjs).
// Units with the most coupling go first (DSATUR-like). Ties keep pool order, so non-DFS channels listed first win when nothing else differs.
// riskDb(unit, channel) makes a channel dearer: it is taken only when the others are worse by that much, with `conflictMw` as the level below which coupling hardly matters.
// settle: how many moves to try once all are placed, to undo what the order of placing got wrong (see search). It weighs coupling only, not riskDb.
// allowed(unit, channel) rules channels out; a unit with none left gets null.
// When units outnumber channels, the cheapest reuse is chosen instead of throwing; `conflicts` lists the co-channel unit pairs that result.
export function planChannels(units, coupling, pool, { band = '5', width = 20, rejectDb = (k) => (k <= 0 ? 0 : k === 1 ? 25 : 41), conflictMw = 0, riskDb = null, allowed = null, settle = 0 } = {}) {
  const n = units.length, w = units.map((_, i) => units.map((__, j) => (i === j ? 0 : coupling(i, j)))), tot = w.map((r) => r.reduce((x, y) => x + y, 0));
  const fac = (a, b) => 10 ** (-rejectDb(stepsApart(band, width, a, b)) / 10), ch = new Array(n).fill(null), done = new Set();
  while (done.size < n) {
    let pick = -1, best = -1; // most coupling to already-placed units, then most total coupling
    for (let i = 0; i < n; i++) if (!done.has(i)) { const sat = [...done].reduce((x, j) => x + w[i][j], 0) * 1e6 + tot[i]; if (sat > best) { best = sat; pick = i; } }
    const mine = allowed ? pool.filter((c) => allowed(units[pick], c)) : pool; let bc = mine[0] ?? null, cost = Infinity;
    for (const c of mine) { let k = [...done].reduce((x, j) => (ch[j] == null ? x : x + w[pick][j] * fac(c, ch[j])), 0); if (riskDb) k = (k + conflictMw) * 10 ** (riskDb(units[pick], c) / 10); if (k < cost - 1e-15) { cost = k; bc = c; } }
    ch[pick] = bc; done.add(pick);
  }
  if (settle && pool.length > 1) search(ch, w, pool.map((a) => pool.map((b) => fac(a, b))), pool, settle, allowed ? units.map((u) => pool.map((c) => allowed(u, c))) : null);
  const conflicts = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (ch[i] != null && ch[i] === ch[j] && w[i][j] > conflictMw) conflicts.push([units[i], units[j]]);
  return { channels: new Map(units.map((u, i) => [u, ch[i]])), conflicts };
}

// Tabu search: at every step the move that lowers the total coupling most, or raises it least, except that a unit just moved rests a while, so the search climbs
// out of a plan no single move improves. Keeps the best plan seen in `ch`. No chance in it: the same input gives the same plan.
function search(ch, w, F, pool, steps, ok) {
  const n = ch.length, C = pool.length, at = ch.map((c) => pool.indexOf(c)), free = at.map((c, i) => i).filter((i) => at[i] >= 0), rest = new Int32Array(n), cost = Array.from({ length: n }, () => new Float64Array(C));
  for (const i of free) for (const j of free) if (i !== j) for (let c = 0; c < C; c++) cost[i][c] += w[i][j] * F[c][at[j]];
  let total = 0, best = 0, keep = [...at];
  for (let s = 1; s <= steps; s++) {
    let bi = -1, bc = -1, bd = Infinity;
    for (const i of free) { const now = cost[i][at[i]]; for (let c = 0; c < C; c++) { if (c === at[i] || (ok && !ok[i][c])) continue; const d = cost[i][c] - now; if (d < bd && (rest[i] <= s || total + d < best - 1e-18)) { bd = d; bi = i; bc = c; } } }
    if (bi < 0) break;
    const was = at[bi]; at[bi] = bc; total += bd; rest[bi] = s + 7 + (s % 5);
    for (const j of free) if (j !== bi) for (let c = 0; c < C; c++) cost[j][c] += w[j][bi] * (F[c][bc] - F[c][was]);
    if (total < best - 1e-18) { best = total; keep = [...at]; }
  }
  for (const i of free) ch[i] = pool[keep[i]];
}

// Give every reuse group its own channel, preferring non-DFS channels. Throws if there are fewer channels than groups.
export function assignChannels(groups, band, width, { dfs = true } = {}) {
  const t = US[band]?.[width]; if (!t) throw new Error(`no ${width} MHz channels on ${band} GHz`);
  const pool = dfs ? [...t.std, ...t.dfs] : [...t.std];
  if (pool.length < groups.length) throw new Error(`${groups.length} reuse groups need more than the ${pool.length} channels at ${width} MHz on ${band} GHz${dfs ? '' : ' without DFS'}`);
  return Object.fromEntries(groups.map((g, i) => [g, { channel: pool[i], dfs: t.dfs.includes(pool[i]) }]));
}
