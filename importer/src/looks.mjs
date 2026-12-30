// Every colour the importer uses, in one place. Pure and DOM-free: build.mjs writes the page's CSS values from it and app.js draws with it.
// The page values are the planner's two looks (explorer/template.html, DESIGN.md "Colors"); tests/looks.test.mjs compares them name by name.
export const THEME_KEY = 'openplan.theme'; // the planner's saved setting (explorer/src/theme.js), so one switch moves both apps on the same origin

// The scanned or rendered page itself: white paper and dark ink in both looks. The wall detector and OCR read these pixels, so they never follow the look.
export const SCAN = Object.freeze({ paper: '#FFFFFF', paperRgb: [255, 255, 255], ink: '#1C1E26' });

// Marks drawn on top of the page. The page stays white in the dark look, so these are chosen for white paper and are the same in both looks.
export const SHEET = Object.freeze({
  wall: '#1C1E26', measure: '#1C1E26', select: '#0F6078', halo: '#FFFFFF', knob: '#FFFFFF',
  roomFill: 'rgba(15,96,120,.08)', roomFillSelected: 'rgba(15,96,120,.22)', roomEdge: 'rgba(15,96,120,.75)', draftWall: 'rgba(15,96,120,.85)',
  maskRgba: [15, 96, 120, 105], rasterWallRgba: [86, 90, 102, 235],
  lowConfidence: '#8A5A00', textMark: '#1E7A46', erase: '#B3261E', cropShade: 'rgba(28,30,38,.35)',
});

export const LOOKS = {
  light: {
    bg: '#FFFFFF', panel: '#FFFFFF', sub: '#EEF4F6', line: '#D5DADF', edge: '#8A919B', ink: '#1C1E26', mute: '#565A66', acc: '#0F6078', acc2: '#0B4A5D', on: '#FFFFFF',
    sig: '#0F6078', sigt: '#DCEAEF', hover: '#E4EDF0', float: 'rgba(255,255,255,.94)', short: '#A8380A', shortt: '#FBE3D6', bad: '#B3261E', warn: '#8A5A00', warnt: '#FFF8E6',
    ok: '#1E7A46', logo: '#1C1E26', shade: 'rgba(28,30,38,.35)' },
  dark: {
    bg: '#101412', panel: '#191F1B', sub: '#232B26', line: '#36403A', edge: '#6C7A71', ink: '#F3F5F0', mute: '#AEB9B1', acc: '#8CC3D4', acc2: '#B3DAE6', on: '#0C1517',
    sig: '#8CC3D4', sigt: '#22343A', hover: '#2C352F', float: 'rgba(25,31,27,.94)', short: '#FF9466', shortt: '#4A2418', bad: '#FF8F85', warn: '#F2C260', warnt: '#36301F',
    ok: '#84D3A2', logo: '#2A332D', shade: 'rgba(0,0,0,.6)' },
};
export const lookOf = (id) => LOOKS[id] ?? LOOKS.light;

// The page values as CSS custom properties: light on :root, dark under the attribute the switch sets. The Layers list shows the marks as they are
// on the page, so the paper and those marks are written once, for both looks.
const vars = (page) => Object.entries(page).map(([k, v]) => `--${k}:${v}`).join(';');
const css = ([r, g, b, a]) => `rgba(${r},${g},${b},${(a / 255).toFixed(2)})`;
export const onPage = () => ({ paper: SCAN.paper, 'sheet-wall': SHEET.wall, 'sheet-mask': css(SHEET.maskRgba), 'sheet-raster': css(SHEET.rasterWallRgba) });
export const lookCss = () => `:root{color-scheme:light;${vars(LOOKS.light)};${vars(onPage())}}\n:root[data-theme=dark]{color-scheme:dark;${vars(LOOKS.dark)}}`;

// WCAG 2 contrast, used by the tests. A colour is '#RRGGBB' or 'rgba(r,g,b,a)'; over() lays a see-through colour on an opaque one.
export function rgba(c) {
  if (c[0] === '#') return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1);
  const n = c.slice(c.indexOf('(') + 1, -1).split(',').map(Number); return [n[0], n[1], n[2], n[3] ?? 1];
}
export function over(top, under) { const [r, g, b, a] = rgba(top), u = rgba(under); return [r, g, b].map((v, i) => v * a + u[i] * (1 - a)); }
const luminance = (rgb) => rgb.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
