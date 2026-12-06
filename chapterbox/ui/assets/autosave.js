// 📝 Notes save while you type. A Streamlit text box only sends what you wrote when you click outside it (or press
// Ctrl+Enter), so closing the tab right after typing used to lose the notes. This watches the note boxes (inside a
// container whose key starts with "cbnote") and, a moment after you stop typing, hands the text to Streamlit the same
// way clicking outside does, then puts your cursor back where it was. Hiding or closing the tab does it at once.
const WAIT = 1200;                                   // ms without typing before the notes are saved

function commit(el) {
  if (!el || document.activeElement !== el) return;  // already saved by clicking outside
  const a = el.selectionStart, b = el.selectionEnd, dir = el.selectionDirection, top = el.scrollTop;
  el.blur();                                         // what Streamlit listens for
  el.focus({ preventScroll: true });
  try { el.setSelectionRange(a, b, dir || 'none'); } catch (e) { /* the box changed under us */ }
  el.scrollTop = top;
}

export default function ({ parentElement }) {
  const box = parentElement && parentElement.closest && parentElement.closest('[data-testid="stElementContainer"]');
  if (box) box.style.display = 'none';               // nothing to show: don't leave an empty gap on the page
  if (window.__cbAutosave) return;                   // one listener for the whole page, however often it reruns
  window.__cbAutosave = true;
  let timer = null, last = null;
  const ours = (el) => (el && el.tagName === 'TEXTAREA' && el.closest('[class*="st-key-cbnote"]') ? el : null);
  document.addEventListener('input', (e) => {
    const el = ours(e.target);
    if (!el) return;
    last = el;
    clearTimeout(timer);
    timer = setTimeout(() => commit(el), WAIT);
  }, true);
  const now = () => {
    clearTimeout(timer);
    if (last && document.activeElement === last) last.blur();
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') now(); });
  window.addEventListener('pagehide', now);
}
