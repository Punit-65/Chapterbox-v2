'use client';
// A YouTube player that plays one chapter: from its start to its end, then says so (onEnd).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef } from 'react';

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
};

export default function Player({ ytId, start, end, nonce, autoplay, onTime, onEnd }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const cur = useRef({ ytId, start, end });
  const ended = useRef(false);
  const cb = useRef({ onTime, onEnd });
  cb.current = { onTime, onEnd };

  // make the player once
  useEffect(() => {
    let dead = false;
    loadApi().then((YT) => {
      if (dead || !box.current) return;
      const el = document.createElement('div');
      box.current.appendChild(el);
      player.current = new YT.Player(el, {
        host: 'https://www.youtube-nocookie.com',
        videoId: cur.current.ytId,
        playerVars: {
          start: Math.floor(cur.current.start), ...(cur.current.end ? { end: Math.ceil(cur.current.end) } : {}),
          autoplay: autoplay ? 1 : 0, rel: 0, playsinline: 1, modestbranding: 1,
        },
        events: {
          onStateChange: (e: any) => {
            if (e.data === 0 && !ended.current) {
              ended.current = true;
              cb.current.onEnd();
            }
          },
        },
      });
    });
    const tick = setInterval(() => {
      const p = player.current;
      if (!p?.getPlayerState || p.getPlayerState() !== 1) return;
      const t = p.getCurrentTime() as number;
      const { start: a, end: b } = cur.current;
      cb.current.onTime(Math.max(0, t - a));
      if (b && t >= b - 0.3 && !ended.current) {
        ended.current = true;
        p.pauseVideo();
        cb.current.onEnd();
      }
    }, 1000);
    return () => {
      dead = true;
      clearInterval(tick);
      player.current?.destroy?.();
      player.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // a new chapter (or the same one again)
  const first = useRef(true);
  useEffect(() => {
    cur.current = { ytId, start, end };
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
