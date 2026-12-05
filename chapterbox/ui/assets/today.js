// 🏠 Home in the style of YPT (the study-timer app): today's study time big and ticking, your subjects with a ▶ and
// their time today, today's tasks, D-days and the study calendar. Taps go back to Python as act = {t: …}; the clocks
// tick here, from the elapsed time Python sent plus the time since it arrived (so the phone's own clock doesn't matter).
const OTHER = '__other';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LV = [60, 3600, 7200, 14400, 21600];          // calendar colours start at 1 minute, 1 h, 2 h, 4 h and 6 h (the website's)
const LV_NAME = ['under 1h', '1–2h', '2–4h', '4–6h', '6h+'];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hms = (sec) => { sec = Math.max(0, Math.floor(sec || 0)); return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`; };
const short = (sec) => { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`; };
const level = (s) => LV.reduce((n, t) => n + (s >= t ? 1 : 0), 0);
const parseDay = (k) => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d); };
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function live(S) {
  const r = S.data && S.data.run;
  return r ? r.elapsed + (performance.now() - S.recv) / 1000 : 0;
}

function put(S, name, text) {
  S.el.querySelectorAll(`[data-live="${name}"]`).forEach((e) => { if (e.textContent !== text) e.textContent = text; });
}

function tick(S) {
  const d = S.data;
  if (!d) return;
  const l = live(S), tot = d.total + l;
  put(S, 'total', hms(tot));
  if (d.goal) {
    const p = Math.min(1, tot / d.goal);
    S.el.querySelectorAll('[data-live="bar"]').forEach((e) => { e.style.width = (p * 100).toFixed(1) + '%'; e.parentNode.classList.toggle('ok', p >= 1); });
    put(S, 'goal', p >= 1 ? `Goal reached ✓ (${short(d.goal)})` : `${Math.floor(p * 100)}% of today's ${short(d.goal)}`);
  }
  if (d.run) {
    put(S, 'run', hms(l));
    put(S, 'sub', hms(S.runBase + l));
    if (d.run.goal) put(S, 'seed', l >= d.run.goal ? '🌱 Done! Stop here or keep going: both count.' : `🌱 ${Math.max(1, Math.ceil((d.run.goal - l) / 60))} min to go, that's all you promised.`);
    put(S, 'ftotal', `Today ${hms(tot)}`);
  }
}

// ---------------- the parts ----------------
function topHtml(d) {
  const dd = (d.ddays || []).slice(0, 3).map((x) =>
    `<span class="cbt-dd${x.mine ? ' mine' : ''}" title="${esc(x.t)} · ${esc(x.date)}"><b>${x.n ? 'D-' + x.n : 'D-day'}</b>${esc(x.t)}</span>`).join('');
  return `<div class="cbt-hello">${esc(d.hello)}<span>${esc(d.date)}</span></div>` +
    `<div class="cbt-ddays">${dd}<button class="cbt-icon" data-act="ddform" title="Add a D-day: an exam or a goal date to count down to">🎯${dd ? '' : ' Add a D-day'}</button></div>`;
}

function clockHtml(d) {
  const goal = d.goal ? `<div class="cbt-bar"><i data-live="bar"></i></div><span data-live="goal"></span>` : '<span>Rest day 🌿</span>';
  return `<div class="cbt-label">${d.run ? 'Studied today, this session included' : 'Studied today'}</div>` +
    `<div class="cbt-total" data-live="total">${hms(d.total)}</div><div class="cbt-goal">${goal}<span class="cbt-streak">🔥 ${d.streak ? `${d.streak} day${d.streak === 1 ? '' : 's'} in a row` : 'Study today to start a streak'}</span></div>`;
}

function runHtml(d) {
  const r = d.run;
  if (!r) return '';
  const open = r.page === 'watch' ? '▶ Player' : r.page === 'self' ? '🃏 Open reviews' : '';
  return `<div class="cbt-run" style="--c:${esc(r.color)}">` +
    `<div class="cbt-run-l"><span class="cbt-pulse"></span><div class="cbt-run-b"><div class="cbt-run-t">${esc(r.title)}</div>` +
    `${r.what ? `<div class="cbt-run-w">${esc(r.what)}</div>` : ''}${r.goal ? '<div class="cbt-seed" data-live="seed"></div>' : ''}</div></div>` +
    `<div class="cbt-run-time" data-live="run">${hms(r.elapsed)}</div>` +
    `<div class="cbt-run-btns"><button class="cbt-btn cbt-stop" data-act="stop">■ Stop</button>` +
    `${open ? `<button class="cbt-btn" data-act="open">${open}</button>` : ''}` +
    `<button class="cbt-btn" data-act="focus" title="A full-screen timer, like YPT's">⛶ Focus</button>` +
    `<button class="cbt-btn cbt-ghost" data-act="cancel" title="Cancel: this session won't count">✕</button></div></div>`;
}

function subsHtml(S) {
  const d = S.data, r = d.run, all = d.subjects || [];
  const list = all.filter((x) => x.key !== OTHER), other = all.filter((x) => x.key === OTHER);
  const shown = S.allSubs ? list : list.filter((x, i) => i < d.shown || (r && r.s === x.key));
  S.runBase = 0;
  const rows = shown.concat(other).map((x) => {
    const on = !!(r && r.s === x.key);
    if (on) S.runBase = x.secs;
    return `<div class="cbt-sub${on ? ' on' : ''}" style="--c:${esc(x.color)}">` +
      `<button class="cbt-play" data-act="${on ? 'stop' : 'start'}" data-key="${esc(x.key)}"${r && !on ? ' disabled' : ''} ` +
      `title="${esc(on ? 'Stop' : r ? 'Stop the timer first' : 'Start: ' + x.title)}" aria-label="${esc((on ? 'Stop ' : 'Start ') + x.title)}"><i class="${on ? 'sq' : 'tri'}"></i></button>` +
      `<div class="cbt-sub-b"><div class="cbt-sub-t">${esc(x.title)}</div>${x.sub ? `<div class="cbt-sub-s">${esc(x.sub)}</div>` : ''}</div>` +
      `<div class="cbt-sub-time${x.secs >= 1 || on ? '' : ' zero'}"${on ? ' data-live="sub"' : ''}>${hms(x.secs)}</div></div>`;
  }).join('');
  const more = list.length > d.shown ? `<button class="cbt-more" data-act="more">${S.allSubs ? 'Show fewer' : `Show all ${list.length} subjects`}</button>` : '';
  return `<div class="cbt-h"><span>SUBJECTS</span><span class="cbt-hint">${r ? 'studying…' : 'tap ▶ to start'}</span></div>${rows}${more}`;
}

function tasksHtml(d) {
  const ts = d.tasks || [], real = ts.filter((x) => x.kind !== 'link'), done = real.filter((x) => x.state === 'done').length;
  const rows = ts.map((x) => {
    const mark = { done: '✓', missed: '!', now: '●' }[x.state] || '';
    const chk = x.kind === 'todo'
      ? `<button class="cbt-chk" data-act="todo_tick" data-id="${esc(x.id)}" title="${x.state === 'done' ? 'Not done after all' : 'Done'}" aria-label="${esc((x.state === 'done' ? 'Not done: ' : 'Done: ') + x.title)}">${x.state === 'done' ? '✓' : ''}</button>`
      : `<span class="cbt-chk">${x.kind === 'link' ? '' : mark}</span>`;
    let right = '';
    if (x.kind === 'plan' && x.on) right = '<span class="cbt-now">⏱ now</span>';
    else if (x.kind === 'plan' && x.state !== 'done' && !d.run) right = `<button class="cbt-go${x.hl ? ' hl' : ''}" data-act="task" data-id="${esc(x.id)}">▶ Start</button>`;
    else if (x.kind === 'todo') right = `<button class="cbt-x" data-act="todo_del" data-id="${esc(x.id)}" title="Remove" aria-label="${esc('Remove ' + x.title)}">✕</button>`;
    else if (x.kind === 'link') right = `<button class="cbt-go" data-act="page" data-page="${esc(x.page)}">Open</button>`;
    return `<div class="cbt-task ${esc(x.state)}${x.hl ? ' hl' : ''}" style="--c:${esc(x.color || '#8a8a8a')}">${chk}` +
      `<div class="cbt-task-b"><div class="cbt-task-t">${x.color ? '<i></i>' : ''}${esc(x.title)}</div>${x.sub ? `<div class="cbt-task-s">${esc(x.sub)}</div>` : ''}</div>${right}</div>`;
  }).join('');
  const empty = ts.length ? '' : `<div class="cbt-empty">${d.coach ? 'Nothing planned for today.' : 'No tasks yet.'} Add one below${d.coach ? '' : ', or <a data-act="setup">let the coach plan your days</a>'}.</div>`;
  return `<div class="cbt-h"><span>TODAY'S TASKS</span><span class="cbt-hint">${real.length ? `${done}/${real.length} done` : ''}</span></div>${rows}${empty}`;
}

function calHtml(S) {
  const c = S.data.cal;
  if (!c) return '';
  const open = S.hmOpen != null ? S.hmOpen : c.open, today = parseDay(c.today);
  const cur = S.month || { y: today.getFullYear(), m: today.getMonth() }, first = new Date(cur.y, cur.m, 1);
  const firstStudy = Object.keys(c.days || {}).sort()[0] || c.today, fs = parseDay(firstStudy);
  const canBack = first > new Date(fs.getFullYear(), fs.getMonth(), 1), isNow = cur.y === today.getFullYear() && cur.m === today.getMonth();
  const mLong = first.toLocaleDateString('en-IN', { month: 'long' }), mShort = first.toLocaleDateString('en-IN', { month: 'short' });
  const n = new Date(cur.y, cur.m + 1, 0).getDate(), rows = [];
  for (let i = 1; i <= n; i++) { const k = dayKey(new Date(cur.y, cur.m, i)); rows.push({ d: i, k, s: (c.days || {})[k] || 0, fut: k > c.today }); }
  const total = rows.reduce((a, r) => a + r.s, 0), studied = rows.filter((r) => r.s >= 60), past = Math.max(1, rows.filter((r) => !r.fut).length);
  const best = studied.reduce((b, r) => (!b || r.s > b.s ? r : b), null), off = new Set(c.off || []);
  const head = `<div class="cbt-h cbt-cal-h"><span>📆 STUDY CALENDAR</span><span class="cbt-cal-nav">` +
    (open ? `<button data-act="hmprev" title="Month before"${canBack ? '' : ' disabled'}>◀</button><b>${esc(mLong)} ${cur.y}</b>` +
      `<button data-act="hmnext" title="Month after"${isNow ? ' disabled' : ''}>▶</button>${isNow ? '' : '<button data-act="hmnow">This month</button>'}`
      : `<span class="cbt-hint">${esc(mLong)}: ${short(total)}</span>`) +
    `<button data-act="hmtog">${open ? '▾ Hide' : '▸ Show'}</button></span></div>`;
  if (!open) return head;
  const chips = `<div class="cbt-sum"><div class="cbt-chip"><b>${short(total)}</b><span>studied in ${esc(mLong)}</span></div>` +
    `<div class="cbt-chip"><b>${short(total / past)}</b><span>average a day</span></div>` +
    `<div class="cbt-chip"><b>${studied.length}<small> of ${past}</small></b><span>days you studied</span></div>` +
    `<div class="cbt-chip"><b>${best ? short(best.s) : '–'}</b><span>${best ? `best day, ${best.d} ${esc(mShort)}` : 'best day'}</span></div></div>`;
  const cells = '<i></i>'.repeat(first.getDay()) + rows.map((r) => {
    const lv = level(r.s), goal = (c.goals || {})[r.k] || 0, hit = lv && goal && r.s >= goal;
    const tip = parseDay(r.k).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }) +
      (r.fut ? '' : ': ' + (lv ? short(r.s) + ' studied' : off.has(r.k) ? 'day off' : 'nothing studied') + (hit ? ', goal reached' : ''));
    return `<div class="cbt-d lv${lv}${r.k === c.today ? ' today' : ''}${r.fut ? ' fut' : ''}" title="${esc(tip)}" aria-label="${esc(tip)}">` +
      `<span class="cbt-dn">${r.d}</span><span class="cbt-dh">${lv ? short(r.s) : off.has(r.k) && !r.fut ? '🏖' : ''}</span>${hit ? '<span class="cbt-dk">✓</span>' : ''}</div>`;
  }).join('');
  const leg = `<div class="cbt-leg"><span><i class="lv0"></i>none</span>${LV_NAME.map((t, i) => `<span><i class="lv${i + 1}"></i>${t}</span>`).join('')}<span>✓ goal reached</span></div>`;
  return head + chips + `<div class="cbt-w">${DAYS.map((x) => `<span>${x}</span>`).join('')}</div><div class="cbt-g">${cells}</div>${leg}`;
}

function ddList(S) {
  const mine = S.data.mine || [];
  S.p.ddl.innerHTML = mine.map((x) => `<div class="cbt-ddrow"><b>${x.n > 0 ? 'D-' + x.n : x.n === 0 ? 'D-day' : 'D+' + -x.n}</b>` +
    `<span>${esc(x.t)} · ${esc(x.date)}</span><button class="cbt-x" data-act="dday_del" data-id="${esc(x.id)}" title="Remove" aria-label="${esc('Remove ' + x.t)}">✕</button></div>`).join('');
}

function pickOptions(S) {
  const sel = S.p.pick, want = JSON.stringify(S.data.pick || []);
  if (sel.dataset.v === want || document.activeElement === sel) return;
  const keep = sel.value;
  sel.innerHTML = '<option value="">No subject</option>' + (S.data.pick || []).map((x) => `<option value="${esc(x.key)}">${esc(x.title)}</option>`).join('');
  sel.value = (S.data.pick || []).some((x) => x.key === keep) ? keep : '';
  sel.dataset.v = want;
}

// ---------------- ⛶ focus: a full-screen timer (true full screen where the browser allows it, and the screen stays on) ----------------
function focusHtml(S) {
  const r = S.data.run;
  if (!r) return;
  S.p.fx.style.setProperty('--c', r.color);
  S.p.fx.innerHTML = `<div class="cbt-fx-sub"><i></i>${esc(r.title)}</div>${r.what ? `<div class="cbt-fx-what">${esc(r.what)}</div>` : ''}` +
    `<div class="cbt-fx-time" data-live="run">${hms(live(S))}</div><div class="cbt-fx-total" data-live="ftotal"></div>` +
    `${r.goal ? '<div class="cbt-seed" data-live="seed"></div>' : ''}` +
    `<div class="cbt-fx-btns"><button class="cbt-btn cbt-stop" data-act="stop">■ Stop</button><button class="cbt-btn" data-act="unfocus">Exit focus</button></div>`;
}

function focusOn(S) {
  if (!S.data.run) return;
  S.focus = true;
  focusHtml(S);
  S.p.fx.hidden = false;
  tick(S);
  try { if (S.p.fx.requestFullscreen && !document.fullscreenElement) S.p.fx.requestFullscreen().catch(() => {}); } catch (e) { /* the overlay covers the page anyway */ }
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { S.lock = l; }).catch(() => {}); } catch (e) { /* no wake lock here */ }
}

function focusOff(S) {
  if (!S.focus) return;
  S.focus = false;
  S.p.fx.hidden = true;
  try { if (document.fullscreenElement === S.p.fx) document.exitFullscreen().catch(() => {}); } catch (e) { /* already out */ }
  if (S.lock) { S.lock.release().catch(() => {}); S.lock = null; }
}

function render(S) {
  const d = S.data;
  S.p.top.innerHTML = topHtml(d);
  S.p.clock.innerHTML = clockHtml(d);
  S.p.run.innerHTML = runHtml(d);
  S.p.subs.innerHTML = subsHtml(S);
  S.p.tasks.innerHTML = tasksHtml(d);
  S.p.cal.innerHTML = calHtml(S);
  ddList(S);
  pickOptions(S);
  if (!d.run) focusOff(S);
  else if (S.focus) focusHtml(S);
  tick(S);
}

function build(S, root) {
  const el = document.createElement('div');
  el.className = 'cbt';
  el.innerHTML = `<div class="cbt-top" data-p="top"></div>` +
    `<div class="cbt-ddf" data-p="ddf" hidden><div data-p="ddl"></div>` +
    `<form class="cbt-ddf-form" data-p="ddform"><input name="t" maxlength="40" placeholder="What is it? (e.g. Finals)" autocomplete="off">` +
    `<input name="d" type="date" required><button type="submit">Add D-day</button></form>` +
    `<div class="cbt-note">Deadlines you gave subjects in the coach show up here by themselves.</div></div>` +
    `<div class="cbt-clock" data-p="clock"></div><div data-p="run"></div>` +
    `<div class="cbt-cols"><section class="cbt-card" data-p="subs"></section>` +
    `<section class="cbt-card"><div data-p="tasks"></div><form class="cbt-add" data-p="add">` +
    `<input name="t" maxlength="140" placeholder="＋ Add a task" autocomplete="off" enterkeyhint="done">` +
    `<select name="s" data-p="pick" aria-label="Subject"></select><button type="submit">Add</button></form></section></div>` +
    `<section class="cbt-card cbt-cal" data-p="cal"></section><div class="cbt-fx" data-p="fx" hidden></div>`;
  root.appendChild(el);
  S.el = el;
  S.p = {};
  el.querySelectorAll('[data-p]').forEach((x) => { S.p[x.dataset.p] = x; });
  const send = (a) => S.trig('act', Object.assign(a, { ts: Date.now() }));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (a === 'ddform') { S.p.ddf.hidden = !S.p.ddf.hidden; if (!S.p.ddf.hidden) S.p.ddform.elements.t.focus(); return; }
    if (a === 'more') { S.allSubs = !S.allSubs; S.p.subs.innerHTML = subsHtml(S); tick(S); return; }
    if (a === 'focus') { focusOn(S); return; }
    if (a === 'unfocus') { focusOff(S); return; }
    if (a === 'hmprev' || a === 'hmnext' || a === 'hmnow') {
      const t = parseDay(S.data.cal.today), cur = S.month || { y: t.getFullYear(), m: t.getMonth() };
      const d = a === 'hmnow' ? t : new Date(cur.y, cur.m + (a === 'hmprev' ? -1 : 1), 1);
      S.month = d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() ? null : { y: d.getFullYear(), m: d.getMonth() };
      S.p.cal.innerHTML = calHtml(S);
      return;
    }
    if (a === 'hmtog') {
      S.hmOpen = !(S.hmOpen != null ? S.hmOpen : S.data.cal.open);
      S.p.cal.innerHTML = calHtml(S);
      send({ t: 'hm', open: S.hmOpen });
      return;
    }
    if (a === 'cancel' && !b.classList.contains('sure')) {      // a session can be long: cancelling takes a second tap
      b.classList.add('sure');
      b.textContent = 'Cancel it? Tap again';
      setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = '✕'; } }, 3000);
      return;
    }
    if (a === 'stop' || a === 'cancel') focusOff(S);
    send({ t: a, key: b.dataset.key || null, id: b.dataset.id || null, p: b.dataset.page || null });
  });
  S.p.add.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = S.p.add.elements, text = f.t.value.trim();
    if (!text) return;
    send({ t: 'todo_add', text, key: f.s.value || null });
    f.t.value = '';
  });
  S.p.ddform.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = S.p.ddform.elements;
    if (!f.d.value) return;
    send({ t: 'dday_add', text: f.t.value.trim(), date: f.d.value });
    f.t.value = '';
    f.d.value = '';
  });
  S.onFs = () => { if (S.focus && !document.fullscreenElement && S.wasFs) focusOff(S); S.wasFs = !!document.fullscreenElement; };
  document.addEventListener('fullscreenchange', S.onFs);
  S.onKey = (e) => { if (S.focus && e.key === 'Escape') focusOff(S); };
  document.addEventListener('keydown', S.onKey);
}

export default function (component) {
  const { data, parentElement, setTriggerValue } = component;
  const root = parentElement;
  let S = root.__cbt;
  if (!S || !S.el || !document.body.contains(S.el)) {
    if (S && S.timer) clearInterval(S.timer);
    S = root.__cbt = { allSubs: false, month: null, hmOpen: null, focus: false, runBase: 0 };
    build(S, root);
  }
  S.trig = setTriggerValue;
  S.recv = performance.now();
  S.data = data || {};
  render(S);
  if (!S.timer) S.timer = setInterval(() => tick(S), 1000);
  return () => {
    clearInterval(S.timer);
    S.timer = null;
    focusOff(S);
    document.removeEventListener('fullscreenchange', S.onFs);
    document.removeEventListener('keydown', S.onKey);
    if (S.el && S.el.parentNode) S.el.parentNode.removeChild(S.el);
    delete root.__cbt;
  };
}
