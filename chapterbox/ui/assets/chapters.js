// The chapter list beside the player: cards with the lecture's thumbnail, number, length, difficulty, ✓ done and ⭐ revise.
// Filters (All / To do / Revise) work right here without asking Python.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOT = ['cbl-easy', 'cbl-mid', 'cbl-hard'];

function render(S) {
  const d = S.data, items = d.items || [];
  const shown = items.filter((x) => S.filter === 'all' || (S.filter === 'todo' && !x.done) || (S.filter === 'rev' && x.star));
  const pct = d.total ? (100 * d.watched) / d.total : 0;
  const chip = (f, label) => `<button class="cbl-chip${S.filter === f ? ' cbl-chip-on' : ''}" data-filter="${f}">${label}</button>`;
  const rows = shown.map((x) =>
    `<div class="cbl-item${x.key === d.current ? ' cbl-cur' : ''}${x.done ? ' cbl-done' : ''}" data-act="pick" data-key="${esc(x.key)}">` +
    `<div class="cbl-num">${x.key === d.current ? '▶' : x.n}</div>` +
    `<div class="cbl-thumb" style="background-image:url('${esc(d.thumb)}')"><span class="cbl-badge">${x.n}</span><span class="cbl-len">${esc(x.len)}</span></div>` +
    `<div class="cbl-body"><div class="cbl-title">${esc(x.title)}</div>` +
    `<div class="cbl-meta"><span class="cbl-dot ${DOT[x.diff] || DOT[1]}"></span>Part ${x.n} of ${items.length}${x.note ? ' · 📝' : ''}${x.q ? ' · ❓' : ''}</div></div>` +
    `<div class="cbl-side"><button class="cbl-star${x.star ? ' cbl-star-on' : ''}" data-act="star" data-key="${esc(x.key)}" title="${x.star ? 'In your revise list' : 'Revise later'}">${x.star ? '★' : '☆'}</button>` +
    `<button class="cbl-tick${x.done ? ' cbl-tick-on' : ''}" data-act="done" data-key="${esc(x.key)}" title="${x.done ? 'Done (click to undo)' : 'Mark done'}">${x.done ? '✓' : ''}</button></div>` +
    `</div>`).join('');
  S.el.innerHTML =
    `<div class="cbl-head"><div class="cbl-h"><b>Chapters</b> · ${d.watched}/${d.total} watched</div>` +
    `<div class="cbl-prog"><div style="width:${pct}%"></div></div>` +
    `<div class="cbl-chips">${chip('all', 'All')}${chip('todo', 'To do')}${chip('rev', '⭐ Revise')}</div></div>` +
    `<div class="cbl-list">${rows || '<div class="cbl-empty">Nothing here.</div>'}</div>`;
  const list = S.el.querySelector('.cbl-list');
  if (S.scroll != null) list.scrollTop = S.scroll;
  if (S.lastCur !== d.current) {                                   // bring the playing chapter into view
    S.lastCur = d.current;
    const cur = list.querySelector('.cbl-cur');
    if (cur) list.scrollTop = Math.max(0, cur.offsetTop - list.offsetTop - 60);
  }
  list.addEventListener('scroll', () => { S.scroll = list.scrollTop; });
}

export default function (component) {
  const { data, parentElement, setTriggerValue } = component;
  const root = parentElement;
  let S = root.__cbl;
  if (!S || !document.body.contains(S.el)) {
    S = root.__cbl = { filter: 'all', lastCur: null, scroll: null };
    S.el = document.createElement('div');
    S.el.className = 'cbl';
    root.appendChild(S.el);
    S.el.addEventListener('click', (e) => {
      const f = e.target.closest('[data-filter]');
      if (f) { S.filter = f.dataset.filter; S.scroll = 0; S.lastCur = null; render(S); return; }
      const a = e.target.closest('[data-act]');
      if (!a) return;
      e.stopPropagation();
      S.trig(a.dataset.act, { key: a.dataset.key, ts: Date.now() });
    });
  }
  S.data = data;
  S.trig = setTriggerValue;
  render(S);
  return () => { if (S.el && S.el.parentNode) S.el.parentNode.removeChild(S.el); delete root.__cbl; };
}
