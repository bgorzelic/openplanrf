// Keyboard rules that need no page. Undo is Ctrl+Z, or Cmd+Z on a Mac; in a text field the browser's own undo keeps the key.
const TYPED = new Set(['', 'text', 'search', 'number', 'email', 'url', 'tel', 'password', 'date', 'time']);
export const isTextField = (t) => t?.tagName === 'TEXTAREA' || !!t?.isContentEditable || (t?.tagName === 'INPUT' && TYPED.has(String(t.type ?? '').toLowerCase()));
export const isUndoKey = (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'z' && !isTextField(e.target);
