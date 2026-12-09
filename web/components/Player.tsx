'use client';
// ▶ The chapter player, like the old ChapterBox website: YouTube plays one chapter as its own clip (its own 0:00 → end
// and its own progress bar), with our own controls: play / pause, the chapter's time, a bar to jump within the chapter,
// ❓ to mark a confusing moment, speed, mute and full screen. Keys: Space, ← →, Shift+N / Shift+P, F.
// Ported from chapterbox/ui/assets/player.js (the Streamlit app's copy of the website's player). The time and the bar
// are drawn straight into the page four times a second (not through React).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { beforeLeave } from '@/lib/leave';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiReady: Promise<any> | null = null;
function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiReady ??= new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return apiReady;
}

/** 0:07, 3:07, 1:02:03 */
export const clock = (secs: number) => {
  const s = Math.max(0, Math.floor(secs || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];

/** What the page can ask the player: where it is now (seconds into the video; null until it has really got to the
 *  chapter), and to jump somewhere (and play). */
export type PlayerControl = { now: () => number | null; seek: (secs: number) => void };

type Props = {
  ytId: string;
  /** the clip: from a to b, seconds into the video (b null: to the video's end) */
  a: number;
  b: number | null;
  /** where to start playing (seconds into the video) */
  at: number;
  /** changes every time a chapter is opened, so opening the same one again starts it again */
  nonce: number;
  play: boolean;
  /** how far it got (seconds into the video) and where this stretch of playing started (from: after opening the clip, a
   *  jump or a pause; a jump ahead isn't watching what it skipped): every few seconds while it plays, and when paused */
  onPos: (t: number, from: number) => void;
  /** the clip played to its end: from where (as in onPos), where it stopped (at) and how long ago (ms) you last touched
   *  the page (idle: auto-play doesn't go on by itself for someone who has gone away) */
  onEnd: (end: { from: number; at: number; idle: number }) => void;
  /** the video really played for secs seconds of clock time (paused time is not in it; 2× speed counts as it really
   *  took): told every 15 seconds or so while it plays (tellEvery), when it stops, and when you leave the page */
  onPlayed?: (secs: number) => void;
  /** how often to tell onPlayed while it plays, in ms (default 15 s; Watch asks for less while you are new, so your
   *  first minutes move along as you watch) */
  tellEvery?: number;
  onNav?: (go: 'next' | 'prev') => void;
  /** how long the video is (seconds), told once YouTube knows it */
  onDuration?: (secs: number) => void;
  /** ❓ pressed, t seconds into the video */
  onConfused?: (t: number) => void;
  control?: { current: PlayerControl | null };
};

type Settle = { t: number; olds: number[]; since: number; cross: boolean };
type State = {
  player: any; ready: boolean; vid: string | null; applied: number | null; endedFor: number | null; settle: Settle | null;
  speed: number; dragging: boolean; lastPos: number; data: Props;
  /** clock time the video played: when it was last seen playing (ms, 0 = not playing) and the milliseconds not told yet */
  playAt: number; playMs: number;
  /** where the current stretch of playing started (seconds into the video), the position last seen (null: not since a
   *  jump) and when (ms), and when you last touched the page (ms) */
  from: number; lastT: number | null; lastAt: number; input: number;
  /** YouTube's player state at the last look (1 playing, 0 the video ended) */
  lastSt: number;
  /** the video whose length was told */
  durFor: string | null;
};

// Buttons, tabs, sliders… reached with the keyboard (Tab) keep their own Space and arrow keys. A button you clicked with
// the mouse doesn't: then Space still plays and pauses (it would otherwise press that button again).
const CONTROLS = 'button, a[href], summary, [role="button"], [role="tab"], [role="slider"], [role="radio"], [role="checkbox"], [role="switch"], ' +
  '[role="option"], [role="menuitem"], [role="spinbutton"], [role="combobox"]';

export default function Player(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const timeEl = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const S = useRef<State>({
    player: null, ready: false, vid: null, applied: null, endedFor: null, settle: null, speed: 1, dragging: false, lastPos: 0, data: props, playAt: 0, playMs: 0,
    from: props.at, lastT: null, lastAt: 0, input: Date.now(), lastSt: -9, durFor: null,
  }).current;
  const [on, setOn] = useState(false); // playing
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [load, setLoad] = useState<string | null>('Loading the video…');
  const [flash, setFlash] = useState(false);

  // ---- talking to YouTube ----
  const now = () => {
    try {
      return S.player.getCurrentTime() || 0;
    } catch {
      return 0;
    }
  };
  /** YouTube's state: 1 playing, 2 paused, 0 the video ended, … (-9: no player) */
  const ytState = (): number => {
    try {
      return S.player.getPlayerState();
    } catch {
      return -9;
    }
  };
  const playing = () => ytState() === 1;
  const loadedId = () => {
    try {
      return S.player.getVideoData?.()?.video_id || null;
    } catch {
      return null;
    }
  };
  /** the clip, [a, b] in seconds into the video */
  const seg = (): [number, number] => {
    const d = S.data;
    let b = d.b;
    if (b == null) {
      try {
        b = S.player?.getDuration?.() || null;
      } catch {
        b = null;
      }
    }
    return [d.a || 0, b == null ? (d.a || 0) + 1 : b];
  };
  // After a seek or a new video, YouTube keeps reporting the old time (and the old video) for a moment. Until it has
  // caught up, nothing may end the chapter or count how far you got: the old position would finish the chapter you just
  // opened (and the next one, and the next…). olds: where it may still say it is; cross: a new video is loading.
  const seek = (t: number, loadFn?: () => void) => {
    const p = S.settle;
    S.settle = { t, olds: (p ? [p.t, ...p.olds] : [S.ready ? now() : 0]).slice(0, 8), since: Date.now(), cross: !!loadFn || !!p?.cross };
    S.from = t; // playing from here on is a new stretch
    S.lastT = null;
    if (loadFn) loadFn();
    else S.player.seekTo(t, true);
  };
  const settled = () => {
    const x = S.settle;
    if (!x) return true;
    const age = Date.now() - x.since;
    if (age > (x.cross ? 8000 : 5000)) {
      S.settle = null;
      return true;
    }
    if (x.cross) {
      const id = loadedId();
      if (id ? id !== S.data.ytId : age < 1500) return false; // still the old video
    }
    // caught up once the time is nearer to where we went than to where we were (a new video also starts out at 0:00)
    const r = now(), e = playing() ? (age / 1000) * (S.speed || 1) : 0, off = (ref: number) => Math.abs(r - (ref + e));
    if (off(x.t) <= Math.min(...x.olds.map(off), x.cross ? off(0) : Infinity)) {
      S.settle = null;
      return true;
    }
    return false;
  };

  const toggle = () => {
    if (!S.ready) return;
    if (playing()) return void S.player.pauseVideo();
    const [a, b] = seg(), t = now();
    if (settled() && (t >= b - 0.5 || t < a - 1)) seek(a); // at the end of the chapter: play it again
    S.endedFor = null;
    S.player.playVideo();
  };
  const seekRel = (d: number) => {
    if (!S.ready) return;
    const [a, b] = seg(), from = settled() ? now() : S.settle!.t;
    seek(Math.min(Math.max(from + d, a), b - 0.3));
    S.endedFor = null;
  };
  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else wrap.current?.requestFullscreen?.().catch(() => {});
  };

  /** open what the page asks for: another video (loaded), or another place in this one (a seek) */
  const apply = () => {
    const d = S.data;
    if (!S.ready || S.applied === d.nonce) return;
    S.applied = d.nonce;
    S.endedFor = null;
    if (S.vid !== d.ytId) {
      S.vid = d.ytId;
      seek(d.at, () => {
        if (d.play) S.player.loadVideoById({ videoId: d.ytId, startSeconds: d.at });
        else S.player.cueVideoById({ videoId: d.ytId, startSeconds: d.at });
      });
    } else {
      seek(d.at);
      if (d.play) S.player.playVideo();
      else if (playing()) S.player.pauseVideo();
    }
    try {
      S.player.setPlaybackRate(S.speed);
    } catch {
      /* not ready */
    }
  };

  const draw = (rel: number, len: number) => {
    if (timeEl.current) timeEl.current.textContent = `${clock(rel)} / ${clock(len)}`;
    const pct = (Math.min(Math.max(rel / len, 0), 1) * 100).toFixed(2) + '%';
    if (fill.current) fill.current.style.width = pct;
    if (knob.current) knob.current.style.left = pct;
    if (track.current) {
      track.current.setAttribute('aria-valuenow', pct.slice(0, -1));
      track.current.setAttribute('aria-valuetext', `${clock(rel)} of ${clock(len)}`);
    }
  };

  /** count the clock time it has been playing since the last look (a gap over 90 s, like a computer that slept, isn't
   *  counted: a tab in the background is still looked at about once a minute) */
  const clockPlay = (isOn: boolean) => {
    const t = Date.now();
    if (S.playAt && t - S.playAt <= 90_000) S.playMs += t - S.playAt;
    S.playAt = isOn ? t : 0;
  };
  /** tell the page the time played so far (once there are a few seconds of it, or now when it stopped) */
  const tellPlayed = (all = false) => {
    if (S.playMs >= (all ? 1000 : Math.max(1000, S.data.tellEvery ?? 15_000))) {
      const secs = Math.round(S.playMs / 1000);
      S.playMs -= secs * 1000;
      S.data.onPlayed?.(secs);
    }
  };

  /** the speed YouTube says it plays at */
  const rate = (): number => {
    try {
      return S.player.getPlaybackRate?.() || 1;
    } catch {
      return 1;
    }
  };
  /** Follow where it plays: a position further on than playing could have got it since the last look (or back, or moved
   *  while paused) is a jump, and the stretch of playing starts again there. (Jumps made here go through seek().) */
  const follow = (t: number, isOn: boolean) => {
    const at = Date.now();
    if (S.lastT === null) {
      if (Math.abs(t - S.from) > 3) S.from = t; // it landed somewhere else than asked
    } else if (isOn ? t > S.lastT + ((at - S.lastAt) / 1000) * Math.max(1, S.speed, rate()) * 1.25 + 3 || t < S.lastT - 2 : Math.abs(t - S.lastT) > 2) S.from = t;
    S.lastT = t;
    S.lastAt = at;
  };

  const tick = () => {
    if (!S.ready) return;
    const st = ytState(), isOn = st === 1, was = S.lastSt;
    S.lastSt = st;
    clockPlay(isOn);
    tellPlayed(!isOn);
    if (S.applied !== S.data.nonce) return;
    const [a, b] = seg(), len = Math.max(1, b - a), ok = settled();
    const t = ok ? now() : S.settle!.t; // while YouTube catches up, show where you're going
    if (!S.dragging) draw(Math.min(Math.max(t - a, 0), len), len);
    setOn(isOn);
    if (!ok) return;
    follow(t, isOn || st === 0); // a video that just ended got there by playing (in a background tab the last look can be a while ago)
    if (S.data.onDuration && S.durFor !== S.data.ytId && loadedId() === S.data.ytId) {
      let d = 0;
      try {
        d = S.player.getDuration?.() || 0;
      } catch {
        /* not known yet */
      }
      if (d > 0) {
        S.durFor = S.data.ytId;
        S.data.onDuration(d);
      }
    }
    if (isOn && t < a - 1) seek(a); // never play before the chapter
    // the chapter is over: it played to its end, or the whole video ended while playing it (its real end can come a
    // moment before the length YouTube listed, and a tab in the background is looked at only now and then). An 'ended'
    // left over from before you picked another chapter isn't the end of the new one.
    if (((isOn && t >= b - 0.25) || (st === 0 && (was === 1 || t >= b - 5))) && S.endedFor !== S.applied) {
      S.endedFor = S.applied;
      if (isOn) S.player.pauseVideo();
      S.data.onEnd({ from: S.from, at: Math.min(t, b), idle: Date.now() - S.input });
      return;
    }
    if (isOn && Date.now() - S.lastPos > 2000) {
      // remember how far you got
      S.lastPos = Date.now();
      S.data.onPos(t, S.from);
    }
  };

  // ---- the player, made once ----
  useEffect(() => {
    let dead = false;
    try {
      const sp = parseFloat(localStorage.getItem('cb.speed') || '');
      S.speed = SPEEDS.includes(sp) ? sp : 1;
    } catch {
      S.speed = 1;
    }
    setSpeed(S.speed);
    loadApi().then((YT) => {
      if (dead || !slot.current) return;
      const el = document.createElement('div');
      slot.current.appendChild(el);
      const first = S.data;
      S.player = new YT.Player(el, {
        videoId: first.ytId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { start: Math.floor(first.at || 0), controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, modestbranding: 1 },
        events: {
          onReady: () => {
            if (dead) return;
            S.settle = { t: first.at, olds: [0], since: Date.now(), cross: false }; // a new player says 0:00 until the video is in
            S.ready = true;
            S.vid = first.ytId;
            S.applied = first.nonce;
            setLoad(null);
            try {
              S.player.setPlaybackRate(S.speed);
            } catch {
              /* fine */
            }
            if (first.play) S.player.playVideo();
            apply(); // a newer chapter may have come in meanwhile
          },
          onStateChange: (e: any) => {
            if (e.data === 2 && settled() && S.applied === S.data.nonce) {
              const t = now();
              follow(t, false);
              S.lastPos = Date.now();
              S.data.onPos(t, S.from);
            } else if (e.data === 0) tick(); // the video ended: its chapter is over now
          },
          onError: () => setLoad("YouTube won't play this video here. Use Open on YouTube below."),
        },
      });
    });
    const timer = setInterval(tick, 250);
    if (props.control)
      props.control.current = {
        now: () => (S.ready && settled() ? now() : null),
        seek: (secs: number) => {
          if (!S.ready) return;
          S.endedFor = null; // back inside the chapter: its end counts again
          seek(secs);
          S.player.playVideo();
        },
      };

    // you, touching the page (auto-play stops going on by itself after a long while without that)
    const onInput = () => void (S.input = Date.now());
    const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    for (const ev of INPUT) document.addEventListener(ev, onInput, { capture: true, passive: true });
    // keys, for the whole page
    let lastPointer = 0, kbFocus: EventTarget | null = null;
    const onPointer = () => void (lastPointer = Date.now());
    const onFocus = (e: FocusEvent) => void (kbFocus = Date.now() - lastPointer > 800 ? e.target : null);
    const onKey = (e: KeyboardEvent) => {
      if (!S.ready || !wrap.current || !document.body.contains(wrap.current)) return;
      const t = e.target as HTMLElement | null, tag = (t?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      const ctl = t?.closest?.(CONTROLS);
      const kb = kbFocus as Node | null;
      if (ctl && kb && (kb === t || ctl.contains(kb) || kb.contains(ctl)) && (e.code === 'Space' || e.key.startsWith('Arrow'))) return;
      if (e.code === 'Space' && !e.shiftKey) {
        e.preventDefault();
        toggle();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekRel(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekRel(5);
      } else if (e.shiftKey && (e.key === 'N' || e.key === 'n')) {
        e.preventDefault();
        S.data.onNav?.('next');
      } else if (e.shiftKey && (e.key === 'P' || e.key === 'p')) {
        e.preventDefault();
        S.data.onNav?.('prev');
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        fullscreen();
      }
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('focusin', onFocus, true);
    document.addEventListener('keydown', onKey, true);
    // leaving the page, or the tab going away: count what played up to now
    const flush = () => {
      if (!S.ready) return;
      clockPlay(playing());
      tellPlayed(true);
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
      else onInput(); // back on the page
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    const stopLeave = beforeLeave(flush); // and before the page's data is saved on leaving (lib/leave.ts)
    return () => {
      dead = true;
      flush();
      stopLeave();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      for (const ev of INPUT) document.removeEventListener(ev, onInput, { capture: true });
      clearInterval(timer);
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('focusin', onFocus, true);
      document.removeEventListener('keydown', onKey, true);
      if (props.control) props.control.current = null;
      try {
        S.player?.destroy?.();
      } catch {
        /* gone */
      }
      S.player = null;
      S.ready = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- another chapter (or the same one again) ----
  // The newest chapter and callbacks, and the jump to it, in one go while React commits: a timer running in between would
  // pair the new chapter with the old position (and could end the chapter you just opened).
  useLayoutEffect(() => {
    if (S.ready && S.data.nonce !== props.nonce) {
      // what played until now belongs to the chapter you were on
      clockPlay(playing());
      tellPlayed(true);
    }
    S.data = props;
    if (!S.ready && props.b != null) draw(Math.min(Math.max(props.at - props.a, 0), props.b - props.a), Math.max(1, props.b - props.a));
    apply();
  });

  // ---- the bar: drag or click to jump within the chapter ----
  const seekTo = (ev: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    const f = Math.min(Math.max((ev.clientX - r.left) / r.width, 0), 1);
    const [a, b] = seg();
    draw(f * (b - a), b - a);
    if (S.ready) {
      seek(a + f * (b - a - 0.3));
      S.endedFor = null;
    }
  };
  const stopDrag = () => void (S.dragging = false);

  const confused = () => {
    if (!S.ready) return;
    S.data.onConfused?.(now());
    setFlash(true);
    setTimeout(() => setFlash(false), 600);
  };
  const nextSpeed = () => {
    S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length];
    try {
      localStorage.setItem('cb.speed', String(S.speed));
    } catch {
      /* private mode */
    }
    setSpeed(S.speed);
    if (S.ready) S.player.setPlaybackRate(S.speed);
  };
  const toggleMute = () => {
    if (!S.ready) return;
    if (S.player.isMuted()) S.player.unMute();
    else S.player.mute();
    setMuted(!muted);
  };

  return (
    <div className={`cbp${on ? ' cbp-on' : ''}`} ref={wrap}>
      <div className="cbp-video">
        <div className="cbp-slot" ref={slot} />
        <div className="cbp-shield" title="Click: play / pause · double-click: full screen" onClick={toggle} onDoubleClick={fullscreen} />
        <div className="cbp-big" aria-hidden="true">▶</div>
        {load && <div className="cbp-load">{load}</div>}
      </div>
      <div className="cbp-bar">
        <button className="cbp-play" onClick={toggle} title="Play / pause (Space)" aria-label={on ? 'Pause' : 'Play'}>{on ? '⏸' : '▶'}</button>
        <span className="cbp-time" ref={timeEl} />
        <div className="cbp-track" ref={track} title="Jump to a moment in this chapter" role="slider" aria-label="Where in this chapter"
          aria-valuemin={0} aria-valuemax={100}
          onPointerDown={(ev) => {
            S.dragging = true;
            try {
              track.current!.setPointerCapture(ev.pointerId);
            } catch {
              /* fine */
            }
            seekTo(ev);
          }}
          onPointerMove={(ev) => S.dragging && seekTo(ev)}
          // a touch the phone takes back (it scrolled instead) ends with pointercancel, not pointerup: stop dragging either way
          onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}>
          <div className="cbp-fill" ref={fill} />
          <div className="cbp-knob" ref={knob} />
        </div>
        <button className={`cbp-q${flash ? ' cbp-flash' : ''}`} onClick={confused} title="Confused here? Mark this moment and come back to it"
          aria-label="❓ Confused">❓</button>
        <button className="cbp-speed" onClick={nextSpeed} title="Speed">{speed}×</button>
        <button className="cbp-mute" onClick={toggleMute} title={muted ? 'Sound on' : 'Mute'}>{muted ? '🔇' : '🔊'}</button>
        <button className="cbp-fs" onClick={fullscreen} title="Full screen (F)" aria-label="Full screen">⛶</button>
      </div>
    </div>
  );
}
