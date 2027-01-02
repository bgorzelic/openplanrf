// Signal readings in, answers out. A reading is a room name and a level in dBm.
// dBm is negative, and closer to zero is stronger: -50 is strong, -80 is weak.

/** Read lines of "room,level". An empty level means nobody measured that room. */
export function parseReadings(text) {
  return text.trim().split('\n').slice(1).map((line) => {
    const [room, level] = line.split(',').map((s) => s.trim());
    return { room, dbm: level === '' || level === undefined ? null : Number(level) };
  });
}
