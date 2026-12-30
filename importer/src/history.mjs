// Snapshot undo/redo. Callers pass the current state snapshot before a change (record) and when stepping (undo/redo).
export function createHistory(limit = 100) {
  const undoStack = [], redoStack = [];
  return {
    record(snapshot) { undoStack.push(snapshot); if (undoStack.length > limit) undoStack.shift(); redoStack.length = 0; },
    undo(current) { if (!undoStack.length) return null; redoStack.push(current); return undoStack.pop(); },
    redo(current) { if (!redoStack.length) return null; undoStack.push(current); return redoStack.pop(); },
    clear() { undoStack.length = 0; redoStack.length = 0; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get depth() { return undoStack.length; },
  };
}
