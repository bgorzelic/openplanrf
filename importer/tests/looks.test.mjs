// The importer's two looks: one set of named values, the planner's, with no colour written anywhere else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOOKS, SCAN, SHEET, THEME_KEY, lookCss, onPage, rgba, over, contrast } from '../src/looks.mjs';
import { THEME_KEY as PLANNER_KEY } from '../../explorer/src/theme.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const app = read('../src/app.js'), template = read('../template.html'), planner = read('../../explorer/template.html');

// Lines of source that carry a colour code: a hex or functional colour, a quoted colour name, a quoted value handed straight to a canvas colour
// property, or a number written into a pixel's red, green or blue channel.
const NAMED = /(['"`])(white|black|red|green|blue|orange|yellow|gray|grey|silver|navy|teal|purple|pink|transparent)\1/i;
const CODE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|oklch|color-mix)\(/i;
const DIRECT = /\b(?:fillStyle|strokeStyle|shadowColor)\s*=\s*['"`]|addColorStop\([^,]+,\s*['"`]/;
const CHANNEL = /\.data\[[^\]]*\]\s*=(?!=)/; // alpha (index + 3) is the only channel that may be set by hand
export function colourCodes(source) {
  return source.split('\n').map((line, i) => [i + 1, line]).filter(([, line]) => {
    if (CODE.test(line) || NAMED.test(line) || DIRECT.test(line)) return true;
    return line.split(';').some((part) => CHANNEL.test(part) && !/\.data\[[^\]]*\+ 3\]\s*=\s*\d+\s*$/.test(part.trim()));
  }).map(([n, line]) => `${n}: ${line.trim().slice(0, 90)}`);
}

test('the checker catches a colour code in a drawing call', () => {
  for (const bad of [
    "g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);", "g.strokeStyle = sel ? '#0F6E8C' : 'rgba(15,110,140,.75)';", "ctx.fillStyle = 'white';", 'g.fillStyle = `hsl(${h} 50% 50%)`;',
    "line(a, b, '#1C1E26');", 'id.data[i * 4] = 84; id.data[i * 4 + 1] = 97;', 'id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255;', "g.fillStyle = 'tomato';",
  ]) assert.equal(colourCodes(bad).length, 1, bad);
  for (const good of ['g.fillStyle = SCAN.paper; g.fillRect(0, 0, w, h);', 'id.data.set(SHEET.maskRgba, i * 4);', 'id.data.set(SCAN.paperRgb, i * 4); id.data[i * 4 + 3] = 255;', "g.textAlign = 'center'; el.textContent = `#${n}`;", "if (S.tool === 'select') return;"]) assert.deepEqual(colourCodes(good), [], good);
});

test('no drawing call in app.js contains a colour code', () => {
  assert.deepEqual(colourCodes(app), []);
  assert.match(app, /from '\.\/looks\.mjs'/);
});

test('the page takes its colours from the same named values', () => {
  const css = template.slice(template.indexOf('<style>'), template.indexOf('</style>')), body = template.slice(template.indexOf('<body>')).replace(/<svg class="mark"[\s\S]*?<\/svg>/, '').replace(/<script>\/\*__BUNDLE__\*\/<\/script>/, '');
  assert.ok(css.includes('/*__LOOK__*/'), 'build.mjs writes the values where the template says /*__LOOK__*/');
  const codes = (text) => text.split('\n').filter((line) => CODE.test(line)).map((line) => line.trim().slice(0, 90));
  assert.deepEqual(codes(css.replace('/*__LOOK__*/', '')), []);
  assert.deepEqual(codes(body), []);
  const used = new Set([...template.matchAll(/var\(--([a-z0-9]+)\)/g)].map((m) => m[1])), own = new Set(['r', 'mono', 'sans', 'display']);
  for (const name of used) if (!own.has(name)) assert.ok((name in LOOKS.light && name in LOOKS.dark) || name in onPage(), `--${name} is used on the page and has no value`);
  const out = lookCss();
  for (const [id, sel] of [['light', ':root{color-scheme:light;'], ['dark', ':root[data-theme=dark]{color-scheme:dark;']]) { assert.ok(out.includes(sel)); for (const [k, v] of Object.entries(LOOKS[id])) assert.ok(out.includes(`--${k}:${v}`), `${id} --${k}`); }
});

test('both looks have the planner\'s values, name by name', () => {
  const block = (re) => Object.fromEntries([...planner.match(re)[1].matchAll(/--([a-z0-9]+):([^;}]+)/g)].map((m) => [m[1], m[2]]));
  const theirs = { light: block(/\n:root\{([^}]*)\}/), dark: block(/\n:root\[data-theme=dark\]\{([^}]*)\}/) };
  assert.deepEqual(Object.keys(LOOKS.light), Object.keys(LOOKS.dark));
  for (const id of ['light', 'dark']) for (const [k, v] of Object.entries(LOOKS[id])) assert.equal(v.toUpperCase(), theirs[id][k]?.toUpperCase(), `${id} --${k}`);
});

test('the importer follows the planner\'s saved setting and has its switch', () => {
  assert.equal(THEME_KEY, PLANNER_KEY);
  const head = template.slice(0, template.indexOf('<style>'));
  assert.ok(head.includes(`localStorage.getItem('${THEME_KEY}')`), 'the look is set before the first paint');
  assert.equal(head.match(/<script>\n([^\n]*)\n<\/script>/)[1], planner.match(/\n(\(function \(\) \{ var t = null;[^\n]*)\n/)[1], 'the same first-paint script as the planner');
  assert.match(template, /<button[^>]*data-theme-switch/);
  for (const id of ['i-sun', 'i-moon']) assert.ok(template.includes(`<symbol id="${id}"`));
  assert.match(app, /initTheme\(\); onTheme\(draw\)/);
});

test('the scanned page and the marks on it are the same in both looks', () => {
  assert.deepEqual(SCAN, { paper: '#FFFFFF', paperRgb: [255, 255, 255], ink: '#1C1E26' }); // what the wall detector and OCR are given
  assert.ok(Object.isFrozen(SCAN) && Object.isFrozen(SHEET));
  for (const k of ['wall', 'measure', 'select', 'lowConfidence', 'textMark', 'erase']) assert.ok(contrast(rgba(SHEET[k]), rgba(SCAN.paper)) >= 4.5, `${k} on the page`);
});

test('text reaches 4.5 to 1 on every background it sits on, in both looks', () => {
  for (const [id, P] of Object.entries(LOOKS)) {
    // text, background, where
    const pairs = [
      ['ink', 'bg', 'stage'], ['ink', 'panel', 'header and inspector'], ['ink', 'sub', 'buttons, selects and inputs'], ['ink', 'hover', 'hovered rows and buttons'],
      ['mute', 'bg', 'empty state'], ['mute', 'panel', 'notes, labels and footer'], ['mute', 'sub', 'attenuation box heading'],
      ['sig', 'sigt', 'pressed tool or button'], ['sig', 'panel', 'material tag on the canvas'], ['on', 'acc', 'primary button'], ['on', 'bad', 'error toast'], ['bg', 'ink', 'toast'],
      ['warn', 'panel', 'unscaled badge and guess'], ['ok', 'panel', 'scale badge and confirmed'], ['mute', 'panel', 'no-plan badge'],
    ];
    for (const [text, back, where] of pairs) { const c = contrast(rgba(P[text]), rgba(P[back])); assert.ok(c >= 4.5, `${id}: --${text} on --${back} (${where}) is ${c.toFixed(2)} to 1`); }
    // floating boxes are slightly see-through: measured over the stage and over the white page
    for (const under of [P.bg, SCAN.paper]) for (const text of ['ink', 'mute', 'sig', 'warn', 'ok']) { const c = contrast(rgba(P[text]), over(P.float, under)); assert.ok(c >= 4.5, `${id}: --${text} on a floating box over ${under} is ${c.toFixed(2)} to 1`); }
    // key hints are dimmed: the text is blended into its background by the opacity the template gives it before measuring
    const dim = Number(template.match(/\nkbd\{[^}]*opacity:([\d.]+)/)[1]), footDim = Number(template.match(/footer kbd\{opacity:([\d.]+)/)[1]);
    assert.match(template, /\.tool\[aria-pressed=true\] kbd\{opacity:1\}/);
    const hints = [['ink', P.panel, dim, 'tool'], ['ink', P.sub, dim, 'hovered tool'], ['sig', P.sigt, 1, 'pressed tool'], ['ink', over(P.float, P.bg), dim, 'zoom buttons'], ['ink', P.hover, dim, 'hovered zoom button'], ['mute', P.panel, footDim, 'footer']];
    for (const [text, back, opacity, where] of hints) { const under = typeof back === 'string' ? rgba(back) : back, [r, g, b] = rgba(P[text]), c = contrast(over(`rgba(${r},${g},${b},${opacity})`, `rgba(${under.slice(0, 3).join(',')},1)`), under); assert.ok(c >= 4.5, `${id}: key hint in --${text} at ${opacity} (${where}) is ${c.toFixed(2)} to 1`); }
  }
  assert.ok(contrast(rgba(SCAN.ink), rgba(SCAN.paper)) >= 4.5, 'footer of an exported sheet');
});
