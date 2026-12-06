'use client';
// A YouTube player that plays one chapter: from its start to its end, then says so (onEnd).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useLayoutEffect, useRef } from 'react';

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

/** After a new chapter is loaded, the player can report the old one's time for a moment: wait this long first. */
const SETTLE_MS = 1500;

/** What the page can ask the player: where it is now (null until the chapter is really playing), and to jump. */
export type PlayerControl = { now: () => number | null; seek: (secs: number) => void };

type Props = {
  ytId: string;
  start: number;
  end: number | null;
  /** changes every time a chapter is picked, so picking the same one again restarts it */
  nonce: number;
  autoplay: boolean;
  /** seconds into the chapter, about every second while it plays */
  onTime: (secs: number) => void;
  onEnd: () => void;
  control?: { current: PlayerControl | null };
};

export default function Player({ ytId, start, end, nonce, autoplay, onTime, onEnd, control }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const cur = useRef({ ytId, start, end, at: 0 });
  const ended = useRef(false);
  const cb = useRef({ onTime, onEnd });
  // updated while React commits (before any timer can run), so the timer never pairs one chapter's time with another
  useLayoutEffect(() => {
    cb.current = { onTime, onEnd };
  });

  /** Is the player really on the chapter we asked for (and not still showing the previous one)? */
  const settled = (p: any, t: number) => {
    const c = cur.current;
    if (Date.now() - c.at < SETTLE_MS) return false;
    if (t < c.start - 2 || (c.end != null && t > c.end + 2)) return false;
    const url = typeof p.getVideoUrl === 'function' ? String(p.getVideoUrl() || '') : '';
    return !url || url.includes(c.ytId);
  };

  // make the player once
  useEffect(() => {
    let dead = false;
    loadApi().then((YT) => {
      if (dead || !box.current) return;
      const el = document.createElement('div');
      box.current.appendChild(el);
      cur.current.at = Date.now();
      player.current = new YT.Player(el, {
        host: 'https://www.youtube-nocookie.com',
        videoId: cur.current.ytId,
        playerVars: {
          start: Math.floor(cur.current.start), ...(cur.current.end ? { end: Math.ceil(cur.current.end) } : {}),
          autoplay: autoplay ? 1 : 0, rel: 0, playsinline: 1, modestbranding: 1,
        },
        events: {
          onStateChange: (e: any) => {
            const p = player.current;
            if (e.data !== 0 || ended.current || !p) return;
            const t = p.getCurrentTime?.() ?? 0;
            if (!settled(p, t)) return;
            ended.current = true;
            cb.current.onEnd();
          },
        },
      });
    });
    const tick = setInterval(() => {
      const p = player.current;
      if (!p?.getPlayerState || p.getPlayerState() !== 1) return;
      const t = p.getCurrentTime() as number;
      if (!settled(p, t)) return;
      const { start: a, end: b } = cur.current;
      cb.current.onTime(Math.max(0, t - a));
      if (b && t >= b - 0.3 && !ended.current) {
        ended.current = true;
        p.pauseVideo();
        cb.current.onEnd();
      }
    }, 1000);
    if (control)
      control.current = {
        now: () => {
          const p = player.current;
          if (!p?.getCurrentTime) return null;
          const t = p.getCurrentTime() as number;
          return settled(p, t) ? t : null;
        },
        seek: (secs: number) => {
          const p = player.current;
          if (!p?.seekTo) return;
          ended.current = false; // back inside the chapter: its end counts again
          p.seekTo(secs, true);
          p.playVideo?.();
        },
      };
    return () => {
      dead = true;
      clearInterval(tick);
      if (control) control.current = null;
      player.current?.destroy?.();
      player.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // a new chapter (or the same one again)
  const first = useRef(true);
  useLayoutEffect(() => {
    cur.current = { ytId, start, end, at: Date.now() };
    ended.current = false;
    if (first.current) {
      first.current = false;
      return;
    }
    const p = player.current;
    if (!p?.loadVideoById) return;
    const opts = { videoId: ytId, startSeconds: start, ...(end ? { endSeconds: end } : {}) };
    if (autoplay) p.loadVideoById(opts);
    else p.cueVideoById(opts);
  }, [ytId, start, end, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="player" ref={box} />;
}
