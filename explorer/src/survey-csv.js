// One reader for both survey imports: quoted cells, commas, semicolons or tabs, CRLF, a byte-order mark, comments and blank lines.
// Pure, no DOM. Rows keep the line they start on in the file, so a message can name the line a person sees.
const SEPARATORS = [',', ';', '\t'];
function separatorOf(text) { // the one used most, outside quotes, on the first line that holds data
  const head = text.split(/\r\n|\r|\n/).find((l) => l.trim() && !/^\s*"?#/.test(l)) ?? '', bare = head.replace(/"[^"]*"/g, '');
  return SEPARATORS.reduce((best, c) => (bare.split(c).length > bare.split(best).length ? c : best));
}
function cellsOf(src, sep) {
  const rows = []; let row = [], cell = '', quoted = false, line = 1, at = 1;
  const end = () => { row.push(cell.trim()); if (row.some((v) => v !== '') && !row[0].startsWith('#')) rows.push({ line: at, cells: row }); row = []; cell = ''; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i], eol = c === '\n' || c === '\r';
    if (eol) { if (c === '\r' && src[i + 1] === '\n') i++; line++; }
    if (quoted) { if (c !== '"') cell += eol ? '\n' : c; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (eol) { end(); at = line; }
    else if (c === '"' && cell.trim() === '' && !row[0]?.startsWith('#')) { quoted = true; cell = ''; } // a quote inside a comment opens nothing
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else cell += c;
  }
  if (quoted) throw new Error('the CSV has an unclosed quoted field');
  end(); return rows;
}
// { headers, rows: [{ line, values }] }. Column names are matched in lower case. what: how the messages name the file.
export function readSurveyCsv(text, required, what) {
  const src = String(text ?? '').replace(/^\uFEFF/, ''), sep = separatorOf(src), rows = cellsOf(src, sep);
  if (!rows.length) throw new Error(`the ${what} is empty`);
  const headers = rows.shift().cells.map((h) => h.toLowerCase()), named = headers.filter(Boolean);
  for (const name of required) if (!headers.includes(name)) throw new Error(`${what} needs a "${name}" column`);
  if (new Set(named).size !== named.length) throw new Error('the CSV has duplicate column names');
  const plain = (v) => (sep !== ',' && /^[+-]?\d+,\d+$/.test(v) ? v.replace(',', '.') : v); // files split by semicolons or tabs may write 61,5 for 61.5
  return { headers: named, rows: rows.map(({ line, cells }) => ({ line, values: Object.fromEntries(headers.flatMap((h, j) => (h ? [[h, plain(cells[j] ?? '')]] : []))) })) };
}
export const numberIn = (v) => (v == null || v === '' ? NaN : Number(v)); // an empty cell is missing, not 0
// The floor a reading was taken on: the access point's own when the file does not say, null when that building has no such floor.
export function floorIn(v, ap, rooms = []) {
  const floor = v == null || v === '' ? ap.floor ?? 1 : Number(v), mine = rooms.filter((r) => (r.campus == null || r.campus === ap.campus) && (r.building == null || r.building === ap.building));
  return Number.isFinite(floor) && (!mine.length || mine.some((r) => (r.floor ?? 1) === floor)) ? floor : null;
}
