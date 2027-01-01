// Snapshot undo/redo. Callers pass the current state snapshot before a change (record) and when stepping (undo/redo).
export function createHistory(limit = 100) {
  const undoStack = [], redoStack = [];
  let unsaved = false; // work that no file holds yet
  return {
    record(snapshot) { undoStack.push(snapshot); if (undoStack.length > limit) undoStack.shift(); redoStack.length = 0; unsaved = true; },
    undo(current) { if (!undoStack.length) return null; unsaved = true; redoStack.push(current); return undoStack.pop(); },
    redo(current) { if (!redoStack.length) return null; unsaved = true; undoStack.push(current); return redoStack.pop(); },
    clear() { undoStack.length = 0; redoStack.length = 0; },
    saved() { unsaved = false; },
    get unsaved() { return unsaved; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get depth() { return undoStack.length; },
  };
}
