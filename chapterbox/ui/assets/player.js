// ChapterBox chapter player: a YouTube player that plays one chapter and shows only that chapter's time.
// Streamlit may call this function again on every rerun, so everything is kept on the root element and a
// chapter change only seeks (the video keeps playing; nothing is rebuilt). YouTube's time lags behind a seek, so
// nothing ends or counts a chapter until it has caught up (see settled()).
const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];

function ytReady() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (!window.__cbYT) {
    window.__cbYT = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(window.YT); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
  }
  return window.__cbYT;
}

function send(S, name, extra) {
  const d = S.data || {};
  if (name === 'pos' || name === 'ended') {                       // the clock time the video really played since the last one
    clockPlay(S);
    const secs = Math.floor((S.playMs || 0) / 1000);
    S.playMs = (S.playMs || 0) - secs * 1000;
    extra = Object.assign({ played: secs }, extra || {});
  }
  try { S.trig(name, Object.assign({ vid: d.id, key: d.key, n: d.n, ts: Date.now() }, extra || {})); } catch (e) { /* Streamlit is busy */ }
}

function seg(S) {
  const d = S.data, p = S.player;
  let b = d.b;
  if (b == null && p && p.getDuration) b = p.getDuration() || null;
  return [d.a || 0, b == null ? (d.a || 0) + 1 : b];
}

function now(S) { try { return S.player.getCurrentTime() || 0; } catch (e) { return 0; } }
function ytState(S) { try { return S.player.getPlayerState(); } catch (e) { return -9; } }   // 1 playing, 2 paused, 0 the video ended
function playing(S) { return ytState(S) === 1; }
function rate(S) { try { return S.player.getPlaybackRate() || 1; } catch (e) { return 1; } }   // the speed YouTube says it plays at
// how long ago (ms) you last touched the page: auto-play doesn't go on by itself for someone who has gone away
function idle() { return Date.now() - (window.__cbpInput || 0); }

function toggle(S) {
  if (!S.ready) return;
  if (playing(S)) { S.player.pauseVideo(); return; }
  const [a, b] = seg(S), t = now(S);
  if (settled(S) && (t >= b - 0.5 || t < a - 1)) seek(S, a);     // at the end of the chapter: play it again
  S.endedFor = null;
  S.player.playVideo();
}

function seekRel(S, d) {
  if (!S.ready) return;
  const [a, b] = seg(S), from = settled(S) ? now(S) : S.settle.t;
  seek(S, Math.min(Math.max(from + d, a), b - 0.3));
}

function loadedId(S) {
  try { const v = S.player.getVideoData(); return (v && v.video_id) || null; } catch (e) { return null; }
}

// After a seek or a new video, YouTube keeps reporting the old time (and the old video) for a moment. Until it has
// caught up, nothing may end the chapter or count how far you got: the old position would finish the chapter you just
// opened (and the next one, and the next…). 'olds': where it may still say it is; 'cross': a new video is loading.
function seek(S, t, load) {
  const p = S.settle;
  S.settle = { t: t, olds: p ? [p.t].concat(p.olds) : [S.ready ? now(S) : 0], since: Date.now(), cross: !!load || !!(p && p.cross) };
  S.from = t;                                                      // playing from here on is a new stretch
  S.lastT = null;
  if (load) load(); else S.player.seekTo(t, true);
}

function settled(S) {
  const x = S.settle;
  if (!x) return true;
  const age = Date.now() - x.since;
  if (age > (x.cross ? 8000 : 5000)) { S.settle = null; return true; }
  if (x.cross) {
    const id = loadedId(S);
    if (id ? id !== S.data.yt : age < 1500) return false;                 // still the old video
  }
  // caught up once the time is nearer to where we went than to where we were (a new video also starts out at 0:00)
  const r = now(S), e = playing(S) ? (age / 1000) * (S.speed || 1) : 0, off = (ref) => Math.abs(r - (ref + e));
  if (off(x.t) <= Math.min(...x.olds.map(off), x.cross ? off(0) : Infinity)) { S.settle = null; return true; }
  return false;
}

function apply(S) {
  const d = S.data;
  if (!S.ready || S.applied === d.n) return;
  const at = d.at != null ? d.at : d.a;
  S.applied = d.n;
  S.endedFor = null;
  if (S.vid !== d.yt) {
    S.vid = d.yt;
    seek(S, at, () => {
      if (d.play) S.player.loadVideoById({ videoId: d.yt, startSeconds: at });
      else S.player.cueVideoById({ videoId: d.yt, startSeconds: at });
    });
  } else {
    seek(S, at);
    if (d.play) S.player.playVideo(); else if (playing(S)) S.player.pauseVideo();
  }
  try { S.player.setPlaybackRate(S.speed); } catch (e) { /* not ready */ }
}

// Study time is the time the video really played (paused time isn't in it; at 2x a minute of playing is a minute), not
// how far it got. A gap over 90 s (a computer that slept) isn't counted; a background tab is still looked at once a minute.
function clockPlay(S) {
  const t = Date.now();
  if (S.playAt && t - S.playAt <= 90000) S.playMs = (S.playMs || 0) + (t - S.playAt);
  S.playAt = S.ready && playing(S) ? t : 0;
}

// Where the current stretch of playing started ('from'): a position further on than playing could have got it since the
// last look (or back, or moved while paused) is a jump, and the stretch starts again there. Only a stretch that starts
// at (or just past) what you had watched counts as watching on (jumps made here go through seek()).
function follow(S, t, on) {
  const at = Date.now();
  if (S.lastT == null) { if (Math.abs(t - S.from) > 3) S.from = t; }              // it landed somewhere else than asked
  else if (on ? t > S.lastT + ((at - S.lastAt) / 1000) * Math.max(1, S.speed || 1, rate(S)) * 1.25 + 3 || t < S.lastT - 2 : Math.abs(t - S.lastT) > 2) S.from = t;
  S.lastT = t;
  S.lastAt = at;
}

function tick(S) {
  if (!S.ready) return;
  clockPlay(S);
  const st = ytState(S), was = S.lastSt, [a, b] = seg(S), len = Math.max(1, b - a), on = st === 1, ok = settled(S);
  S.lastSt = st;
  const t = ok ? now(S) : S.settle.t;                              // while YouTube catches up, show where you're going
  const rel = Math.min(Math.max(t - a, 0), len);
  if (!S.dragging) {
    S.el.time.textContent = `${fmt(rel)} / ${fmt(len)}`;
    const pct = (rel / len) * 100;
    S.el.fill.style.width = pct + '%';
    S.el.knob.style.left = pct + '%';
  }
  S.wrap.classList.toggle('cbp-on', on);
  S.el.play.textContent = on ? '⏸' : '▶';
  if (!ok) return;
  follow(S, t, on || st === 0);                                   // a video that just ended got there by playing
  if (on && t < a - 1) seek(S, a);                                 // never play before the chapter
  // the chapter is over: it played to its end, or the whole video ended while playing it (its real end can come a moment
  // before the length YouTube listed, and a tab in the background is looked at only now and then). An 'ended' left over
  // from before you picked another chapter isn't the end of the new one.
  if (((on && t >= b - 0.25) || (st === 0 && (was === 1 || t >= b - 5))) && S.endedFor !== S.applied) {
    S.endedFor = S.applied;
    if (on) S.player.pauseVideo();
    send(S, 'ended', { t: b, rel: len, from: S.from, idle: idle() });
    return;
  }
  if (on && Date.now() - (S.lastPos || 0) > 30000) {               // remember how far you got
    S.lastPos = Date.now();
    send(S, 'pos', { t, rel, from: S.from });
  }
}

function build(S, root) {
  const w = document.createElement('div');
  w.className = 'cbp';
  w.innerHTML =
    '<div class="cbp-video"><div class="cbp-slot"></div><div class="cbp-shield" title="Click: play / pause · double-click: full screen"></div>' +
    '<div class="cbp-big">▶</div><div class="cbp-load">Loading the video…</div></div>' +
    '<div class="cbp-bar">' +
    '<button class="cbp-play" title="Play / pause (Space)">▶</button>' +
    '<span class="cbp-time">0:00 / 0:00</span>' +
    '<div class="cbp-track" title="Jump to a moment in this chapter"><div class="cbp-fill"></div><div class="cbp-knob"></div></div>' +
    '<button class="cbp-q" title="Confused here? Mark this moment">❓</button>' +
    '<button class="cbp-speed" title="Speed">1×</button>' +
    '<button class="cbp-mute" title="Mute">🔊</button>' +
    '<button class="cbp-fs" title="Full screen">⛶</button>' +
    '</div>';
  root.appendChild(w);
  S.wrap = w;
  const q = (c) => w.querySelector(c);
  S.el = { slot: q('.cbp-slot'), time: q('.cbp-time'), fill: q('.cbp-fill'), knob: q('.cbp-knob'), play: q('.cbp-play'),
           speed: q('.cbp-speed'), mute: q('.cbp-mute'), track: q('.cbp-track'), load: q('.cbp-load') };
  q('.cbp-shield').addEventListener('click', () => toggle(S));
  q('.cbp-shield').addEventListener('dblclick', () => fullscreen(S));
  S.el.play.addEventListener('click', () => toggle(S));
  q('.cbp-fs').addEventListener('click', () => fullscreen(S));
  q('.cbp-q').addEventListener('click', () => { if (S.ready) { send(S, 'confused', { t: now(S) }); q('.cbp-q').classList.add('cbp-flash'); setTimeout(() => q('.cbp-q').classList.remove('cbp-flash'), 600); } });
  S.el.speed.addEventListener('click', () => {
    S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length];
    try { localStorage.setItem('cb.speed', String(S.speed)); } catch (e) { /* private mode */ }
    S.el.speed.textContent = S.speed + '×';
    if (S.ready) S.player.setPlaybackRate(S.speed);
  });
  S.el.mute.addEventListener('click', () => {
    if (!S.ready) return;
    if (S.player.isMuted()) { S.player.unMute(); S.el.mute.textContent = '🔊'; } else { S.player.mute(); S.el.mute.textContent = '🔇'; }
  });
  const seekTo = (ev) => {
    const r = S.el.track.getBoundingClientRect();
    const f = Math.min(Math.max((ev.clientX - r.left) / r.width, 0), 1);
    const [a, b] = seg(S);
    S.el.fill.style.width = f * 100 + '%';
    S.el.knob.style.left = f * 100 + '%';
    if (S.ready) { seek(S, a + f * (b - a - 0.3)); S.endedFor = null; }
  };
  const stop = () => { S.dragging = false; };
  S.el.track.addEventListener('pointerdown', (ev) => { S.dragging = true; try { S.el.track.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ } seekTo(ev); });
  S.el.track.addEventListener('pointermove', (ev) => { if (S.dragging) seekTo(ev); });
  // a touch the phone takes back (it scrolled instead) ends with pointercancel, not pointerup: stop dragging either way
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((n) => S.el.track.addEventListener(n, stop));
  try { S.speed = parseFloat(localStorage.getItem('cb.speed')) || 1; } catch (e) { S.speed = 1; }
  if (!SPEEDS.includes(S.speed)) S.speed = 1;
  S.el.speed.textContent = S.speed + '×';
}

function fullscreen(S) {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (S.wrap.requestFullscreen) S.wrap.requestFullscreen();
}

// Buttons, tabs, sliders… you reached with the keyboard (Tab) keep their own Space and arrow keys. A button you clicked
// with the mouse doesn't: then Space still plays and pauses (it would otherwise press that button again).
const CONTROLS = 'button, a[href], summary, [role="button"], [role="tab"], [role="slider"], [role="radio"], [role="checkbox"], [role="switch"], ' +
  '[role="option"], [role="menuitem"], [role="spinbutton"], [role="combobox"]';

function keys() {
  if (window.__cbpKeys) return;
  window.__cbpKeys = true;
  window.__cbpInput = Date.now();
  const touched = () => { window.__cbpInput = Date.now(); };
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach((n) => document.addEventListener(n, touched, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touched(); });
  let lastPointer = 0, kbFocus = null;
  document.addEventListener('pointerdown', () => { lastPointer = Date.now(); }, true);
  document.addEventListener('focusin', (e) => { kbFocus = Date.now() - lastPointer > 800 ? e.target : null; }, true);
  document.addEventListener('keydown', (e) => {
    const S = window.__cbpActive;
    if (!S || !S.ready || !document.body.contains(S.wrap)) return;
    const t = e.target, tag = ((t && t.tagName) || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable) || e.ctrlKey || e.metaKey || e.altKey) return;
    const ctl = t && t.closest && t.closest(CONTROLS);
    if (ctl && kbFocus && (kbFocus === t || ctl.contains(kbFocus) || kbFocus.contains(ctl)) && (e.code === 'Space' || e.key.startsWith('Arrow'))) return;
    if (e.code === 'Space' && !e.shiftKey) { e.preventDefault(); toggle(S); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); seekRel(S, -5); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); seekRel(S, 5); }
    else if (e.shiftKey && (e.key === 'N' || e.key === 'n')) { e.preventDefault(); send(S, 'nav', { go: 'next' }); }
    else if (e.shiftKey && (e.key === 'P' || e.key === 'p')) { e.preventDefault(); send(S, 'nav', { go: 'prev' }); }
    else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); fullscreen(S); }
  }, true);
}

export default function (component) {
  const { data, parentElement, setTriggerValue } = component;
  const root = parentElement;
  let S = root.__cbp;
  if (!S || !document.body.contains(S.wrap)) {
    S = root.__cbp = { applied: null, ready: false, from: data.at != null ? data.at : data.a, lastT: null, lastAt: 0, lastSt: -9 };
    build(S, root);
    keys();
    S.data = data;
    S.trig = setTriggerValue;
    const first = data;
    ytReady().then((YT) => {
      const at = first.at != null ? first.at : first.a;
      S.player = new YT.Player(S.el.slot, {
        videoId: first.yt,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { start: Math.floor(at || 0), controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, modestbranding: 1 },
        events: {
          onReady: () => {
            S.settle = { t: at, olds: [0], since: Date.now(), cross: false };     // a new player says 0:00 until the video is in
            S.ready = true;
            S.vid = first.yt;
            S.applied = first.n;
            S.el.load.remove();
            try { S.player.setPlaybackRate(S.speed); } catch (e) { /* fine */ }
            if (first.play) S.player.playVideo();
            apply(S);                                               // a newer chapter may have come in meanwhile
          },
          onStateChange: (e) => {
            if (e.data === 2 && settled(S)) {
              const t = now(S);
              follow(S, t, false);
              S.lastPos = Date.now();
              send(S, 'pos', { t, rel: t - seg(S)[0], from: S.from });
            } else if (e.data === 0) tick(S);                       // the video ended: its chapter is over now
          },
          onError: () => { S.el.load.textContent = "YouTube won't play this video here. Use Open on YouTube below."; },
        },
      });
    });
    S.timer = setInterval(() => tick(S), 250);
  }
  S.data = data;
  S.trig = setTriggerValue;
  window.__cbpActive = S;
  apply(S);
  return () => {
    clearInterval(S.timer);
    try { if (S.player && S.player.destroy) S.player.destroy(); } catch (e) { /* gone */ }
    if (window.__cbpActive === S) window.__cbpActive = null;
    if (S.wrap && S.wrap.parentNode) S.wrap.parentNode.removeChild(S.wrap);
    delete root.__cbp;
  };
}
