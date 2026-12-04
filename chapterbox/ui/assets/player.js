// ChapterBox chapter player: a YouTube player that plays one chapter and shows only that chapter's time.
// Streamlit may call this function again on every rerun, so everything is kept on the root element and a
// chapter change only seeks (the video keeps playing; nothing is rebuilt).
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
  try { S.trig(name, Object.assign({ vid: d.id, key: d.key, n: d.n, ts: Date.now() }, extra || {})); } catch (e) { /* Streamlit is busy */ }
}

function seg(S) {
  const d = S.data, p = S.player;
  let b = d.b;
  if (b == null && p && p.getDuration) b = p.getDuration() || null;
  return [d.a || 0, b == null ? (d.a || 0) + 1 : b];
}

function now(S) { try { return S.player.getCurrentTime() || 0; } catch (e) { return 0; } }
function playing(S) { try { return S.player.getPlayerState() === 1; } catch (e) { return false; } }

function toggle(S) {
  if (!S.ready) return;
  if (playing(S)) { S.player.pauseVideo(); return; }
  const [a, b] = seg(S), t = now(S);
  if (t >= b - 0.5 || t < a - 1) S.player.seekTo(a, true);       // at the end of the chapter: play it again
  S.endedFor = null;
  S.player.playVideo();
}

function seekRel(S, d) {
  if (!S.ready) return;
  const [a, b] = seg(S);
  S.player.seekTo(Math.min(Math.max(now(S) + d, a), b - 0.3), true);
}

function apply(S) {
  const d = S.data;
  if (!S.ready || S.applied === d.n) return;
  const at = d.at != null ? d.at : d.a;
  S.applied = d.n;
  S.endedFor = null;
  if (S.vid !== d.yt) {
    S.vid = d.yt;
    if (d.play) S.player.loadVideoById({ videoId: d.yt, startSeconds: at });
    else S.player.cueVideoById({ videoId: d.yt, startSeconds: at });
  } else {
    S.player.seekTo(at, true);
    if (d.play) S.player.playVideo(); else if (playing(S)) S.player.pauseVideo();
  }
  try { S.player.setPlaybackRate(S.speed); } catch (e) { /* not ready */ }
}

function tick(S) {
  if (!S.ready) return;
  const [a, b] = seg(S), len = Math.max(1, b - a), t = now(S), on = playing(S);
  const rel = Math.min(Math.max(t - a, 0), len);
  if (!S.dragging) {
    S.el.time.textContent = `${fmt(rel)} / ${fmt(len)}`;
    const pct = (rel / len) * 100;
    S.el.fill.style.width = pct + '%';
    S.el.knob.style.left = pct + '%';
  }
  S.wrap.classList.toggle('cbp-on', on);
  S.el.play.textContent = on ? '⏸' : '▶';
  if (on && t < a - 1) S.player.seekTo(a, true);                   // never play before the chapter
  if (on && t >= b - 0.25 && S.endedFor !== S.applied) {           // the chapter is over
    S.endedFor = S.applied;
    S.player.pauseVideo();
    send(S, 'ended', { t: b, rel: len });
  }
  if (on && Date.now() - (S.lastPos || 0) > 30000) {               // remember how far you got
    S.lastPos = Date.now();
    send(S, 'pos', { t, rel });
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
    if (S.ready) { S.player.seekTo(a + f * (b - a - 0.3), true); S.endedFor = null; }
  };
  S.el.track.addEventListener('pointerdown', (ev) => { S.dragging = true; S.el.track.setPointerCapture(ev.pointerId); seekTo(ev); });
  S.el.track.addEventListener('pointermove', (ev) => { if (S.dragging) seekTo(ev); });
  S.el.track.addEventListener('pointerup', () => { S.dragging = false; });
  try { S.speed = parseFloat(localStorage.getItem('cb.speed')) || 1; } catch (e) { S.speed = 1; }
  if (!SPEEDS.includes(S.speed)) S.speed = 1;
  S.el.speed.textContent = S.speed + '×';
}

function fullscreen(S) {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (S.wrap.requestFullscreen) S.wrap.requestFullscreen();
}

function keys() {
  if (window.__cbpKeys) return;
  window.__cbpKeys = true;
  document.addEventListener('keydown', (e) => {
    const S = window.__cbpActive;
    if (!S || !S.ready || !document.body.contains(S.wrap)) return;
    const t = e.target, tag = ((t && t.tagName) || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable) || e.ctrlKey || e.metaKey || e.altKey) return;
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
    S = root.__cbp = { applied: null, ready: false };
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
            S.ready = true;
            S.vid = first.yt;
            S.applied = first.n;
            S.el.load.remove();
            try { S.player.setPlaybackRate(S.speed); } catch (e) { /* fine */ }
            if (first.play) S.player.playVideo();
            apply(S);                                               // a newer chapter may have come in meanwhile
          },
          onStateChange: (e) => { if (e.data === 2) { S.lastPos = Date.now(); send(S, 'pos', { t: now(S), rel: now(S) - seg(S)[0] }); } },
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
