// Your playlists and their lectures (the website's left column): thumbnail, "L3 …", "29/49 chapters" and a progress bar.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(S) {
  const d = S.data, groups = d.groups || [];
  S.el.innerHTML = `<div class="cbv-h">PLAYLISTS (${groups.length})</div>` + groups.map((g) => {
    const open = S.open[g.key] != null ? S.open[g.key] : g.key === d.current_group;
    const lecs = !open ? '' : g.items.map((x) =>
      `<div class="cbv-lec${x.id === d.current ? ' cbv-cur' : ''}" data-id="${esc(x.id)}">` +
      `<div class="cbv-thumb" style="background-image:url('${esc(x.thumb)}')"></div>` +
      `<div class="cbv-body"><div class="cbv-title">${x.n ? `<span class="cbv-l">L${x.n}</span> ` : ''}${esc(x.title)}</div>` +
      `<div class="cbv-sub">${x.done}/${x.total} chapters${x.done >= x.total && x.total ? ' ✅' : ''}</div>` +
      `<div class="cbv-bar"><div class="${x.done >= x.total && x.total ? 'cbv-full' : ''}" style="width:${x.total ? (100 * x.done) / x.total : 0}%"></div></div></div></div>`).join('');
    return `<div class="cbv-group${g.key === d.current_group ? ' cbv-gcur' : ''}">` +
      `<div class="cbv-ghead" data-group="${esc(g.key)}"><span class="cbv-caret">${open ? '▾' : '▸'}</span>` +
      `<div><div class="cbv-gtitle">${esc(g.title)}</div><div class="cbv-sub">${esc(g.info)}</div>` +
      `<div class="cbv-bar"><div style="width:${g.pct}%"></div></div></div></div>${lecs}</div>`;
  }).join('');
}

export default function (component) {
  const { data, parentElement, setTriggerValue } = component;
  const root = parentElement;
  let S = root.__cbv;
  if (!S || !document.body.contains(S.el)) {
    S = root.__cbv = { open: {} };
    S.el = document.createElement('div');
    S.el.className = 'cbv';
    root.appendChild(S.el);
    S.el.addEventListener('click', (e) => {
      const g = e.target.closest('[data-group]');
      if (g) {
        const k = g.dataset.group, d = S.data;
        const open = S.open[k] != null ? S.open[k] : k === d.current_group;
        S.open[k] = !open;
        render(S);
        return;
      }
      const l = e.target.closest('[data-id]');
      if (l) S.trig('lecture', { id: l.dataset.id, ts: Date.now() });
    });
  }
  S.data = data;
  S.trig = setTriggerValue;
  render(S);
  return () => { if (S.el && S.el.parentNode) S.el.parentNode.removeChild(S.el); delete root.__cbv; };
}
