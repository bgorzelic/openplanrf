// Long work split into turns, so the page can draw and answer clicks between them. No DOM.
// Calls each(item, i) for one item per turn, then done(). Returns a function that stops the rest. `later` queues a turn; tests pass their own.
export function inTurns(items, each, done = () => {}, later = (f) => setTimeout(f, 0)) {
  let i = 0, live = true;
  const turn = () => { if (!live) return; if (i >= items.length) { live = false; done(); return; } each(items[i], i); i++; later(turn); };
  later(turn); return () => { live = false; };
}
