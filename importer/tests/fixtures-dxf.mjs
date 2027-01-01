// Builds a small ASCII DXF (millimetres) for tests: two rooms, paired interior wall lines, a wide exterior polyline,
// glazing, a door block (nested block, layer-0 entities), room outlines and room-name TEXT/MTEXT.
const g = (...kv) => { const out = []; for (let i = 0; i < kv.length; i += 2) out.push(String(kv[i]), String(kv[i + 1])); return out; };
const line = (layer, x1, y1, x2, y2) => g(0, 'LINE', 8, layer, 10, x1, 20, y1, 11, x2, 21, y2);
const lw = (layer, pts, closed, width) => g(0, 'LWPOLYLINE', 8, layer, 90, pts.length, 70, closed ? 1 : 0, ...(width ? [43, width] : []), ...pts.flatMap(([x, y]) => [10, x, 20, y]));
export function sampleDxf({ insunits = 4 } = {}) {
  const layers = [['A-WALL', 7], ['A-WALL-EXTR', 1], ['A-GLAZ', 4], ['A-DOOR', 3], ['A-AREA', 6], ['A-AREA-IDEN', 2], ['A-FLOR', -8]];
  return [
    ...g(999, 'test fixture', 0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, insunits, 9, '$MEASUREMENT', 70, 1, 0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length), ...layers.flatMap(([n, c]) => g(0, 'LAYER', 2, n, 70, n === 'A-FLOR' ? 1 : 0, 62, c, 6, 'CONTINUOUS')), ...g(0, 'ENDTAB', 0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'BLOCKS'),
    ...g(0, 'BLOCK', 8, '0', 2, 'LEAF', 70, 0, 10, 0, 20, 0), ...line('0', 0, 0, 900, 0), ...g(0, 'ENDBLK'),
    ...g(0, 'BLOCK', 8, '0', 2, 'DOOR90', 70, 0, 10, 0, 20, 0), ...g(0, 'ARC', 8, '0', 10, 0, 20, 0, 40, 900, 50, 0, 51, 90), ...g(0, 'INSERT', 8, '0', 2, 'LEAF', 10, 0, 20, 0), ...g(0, 'ENDBLK'),
    ...g(0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'ENTITIES'),
    ...lw('A-WALL-EXTR', [[0, 0], [12000, 0], [12000, 4000], [0, 4000]], true, 300),
    ...line('A-WALL', 5950, 150, 5950, 3850), ...line('A-WALL', 6050, 150, 6050, 3850),
    ...g(0, 'POLYLINE', 8, 'A-WALL', 66, 1, 70, 0, 0, 'VERTEX', 8, 'A-WALL', 10, 1000, 20, 2000, 0, 'VERTEX', 8, 'A-WALL', 10, 2500, 20, 2000, 0, 'SEQEND'),
    ...line('A-GLAZ', 8000, 4000, 10000, 4000),
    ...g(0, 'INSERT', 8, 'A-DOOR', 2, 'DOOR90', 10, 3000, 20, 0, 41, 1, 42, 1, 50, 90),
    ...lw('A-AREA', [[150, 150], [5950, 150], [5950, 3850], [150, 3850]], true), ...lw('A-AREA', [[6050, 150], [11850, 150], [11850, 3850], [6050, 3850]], true),
    ...g(0, 'TEXT', 8, 'A-AREA-IDEN', 10, 2000, 20, 2500, 40, 250, 1, 'Classroom 101'),
    ...g(0, 'MTEXT', 8, 'A-AREA-IDEN', 10, 9000, 20, 2500, 40, 250, 71, 5, 1, '{\\fArial|b1|i0;Band}\\PRoom 102'),
    ...line('A-FLOR', 0, 0, 100, 100),
    ...g(0, 'ENDSEC', 0, 'EOF'),
  ].join('\r\n');
}
// The least a DXF needs around some entities and blocks, all given as flat [code, value, ...] lists.
export function tinyDxf(entities, { blocks = [], insunits = 4, eof = true } = {}) {
  return [...g(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, insunits, 0, 'ENDSEC'), ...g(0, 'SECTION', 2, 'BLOCKS', ...blocks, 0, 'ENDSEC'), ...g(0, 'SECTION', 2, 'ENTITIES', ...entities, 0, 'ENDSEC'), ...(eof ? g(0, 'EOF') : [])].join('\r\n');
}
