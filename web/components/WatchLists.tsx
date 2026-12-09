'use client';
// The two lists beside the player, like the old ChapterBox website: the lecture's chapters (each with the lecture's
// thumbnail, its number and length, how hard it is, ✓ done and ⭐ revise; filters All / To do / ⭐ Revise) and your
// playlists with their lectures. Ported from chapterbox/ui/assets/chapters.js and lectures.js.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ChapterItem, LectureGroup } from '@/lib/watch';

const DOT = ['cbl-easy', 'cbl-mid', 'cbl-hard'];
const DIFF = ['Easy', 'Medium', 'Hard'];
const enter = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
};

export function ChapterList({ items, current, thumb, onPick, onDone, onStar }: {
  items: ChapterItem[]; current: string; thumb: string; onPick: (key: string) => void; onDone: (key: string) => void; onStar: (key: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'todo' | 'rev'>('all');
  const list = useRef<HTMLDivElement>(null);
  const watched = items.filter((x) => x.done).length;
  const shown = items.filter((x) => filter === 'all' || (filter === 'todo' && (!x.done || x.key === current)) || (filter === 'rev' && x.star));
  // bring the playing chapter into view (when it changes, not on every tick)
  useEffect(() => {
    const box = list.current, cur = box?.querySelector<HTMLElement>('.cbl-cur');
    if (box && cur) box.scrollTop = Math.max(0, cur.offsetTop - 60);
  }, [current, filter]);
  const chip = (f: typeof filter, label: string) => (
    <button className={`cbl-chip${filter === f ? ' cbl-chip-on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{label}</button>
  );
  return (
    <div className="cbl">
      <div className="cbl-head">
        <div className="cbl-h"><b>Chapters</b> · {watched}/{items.length} watched</div>
        <div className="cbl-prog"><div style={{ width: `${items.length ? (100 * watched) / items.length : 0}%` }} /></div>
        <div className="cbl-chips">{chip('all', 'All')}{chip('todo', 'To do')}{chip('rev', '⭐ Revise')}</div>
      </div>
      <div className="cbl-list" ref={list}>
        {shown.map((x) => {
          const cur = x.key === current;
          return (
            <div key={x.key} className={`cbl-item${cur ? ' cbl-cur' : ''}${x.done ? ' cbl-done' : ''}`} role="button" tabIndex={0}
              aria-current={cur || undefined} onClick={() => onPick(x.key)} onKeyDown={enter(() => onPick(x.key))}>
              <div className="cbl-num">{cur ? '▶' : x.n}</div>
              <div className="cbl-thumb" style={{ backgroundImage: `url('${thumb}')` }}>
                <span className="cbl-badge">{x.n}</span>
                {x.len && <span className="cbl-len">{x.len}</span>}
              </div>
              <div className="cbl-body">
                <div className="cbl-title">{x.title}</div>
                <div className="cbl-meta">
                  <span className={`cbl-dot ${DOT[x.diff] ?? DOT[1]}`} title={DIFF[x.diff]} />
                  Part {x.n} of {items.length}{x.note ? ' · 📝' : ''}{x.q ? ' · ❓' : ''}{x.prac ? <span className="cbl-prac" title="Watched: solve its practice task to finish it"> · 🧩 to solve</span> : ''}
                </div>
              </div>
              <div className="cbl-side">
                <button className={`cbl-star${x.star ? ' cbl-star-on' : ''}`} title={x.star ? 'In your revise list' : 'Revise later'}
                  aria-label={(x.star ? 'Take off the revise list: ' : 'Revise later: ') + x.title}
                  onClick={(e) => { e.stopPropagation(); onStar(x.key); }}>{x.star ? '★' : '☆'}</button>
                <button className={`cbl-tick${x.done ? ' cbl-tick-on' : ''}`} title={x.done ? 'Done (click to undo)' : 'Mark done'}
                  aria-label={(x.done ? 'Not done: ' : 'Done: ') + x.title}
                  onClick={(e) => { e.stopPropagation(); onDone(x.key); }}>{x.done ? '✓' : ''}</button>
              </div>
            </div>
          );
        })}
        {!shown.length && <div className="cbl-empty">Nothing here.</div>}
      </div>
    </div>
  );
}

export function LectureList({ groups, current, currentGroup, onLecture }: {
  groups: LectureGroup[]; current: string; currentGroup: string; onLecture: (id: string) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <div className="cbv">
      <div className="cbv-h">PLAYLISTS ({groups.length})</div>
      {groups.map((g) => {
        const isOpen = open[g.key] ?? g.key === currentGroup;
        return (
          <div key={g.key} className={`cbv-group${g.key === currentGroup ? ' cbv-gcur' : ''}`}>
            <div className="cbv-ghead" role="button" tabIndex={0} aria-expanded={isOpen}
              onClick={() => setOpen({ ...open, [g.key]: !isOpen })} onKeyDown={enter(() => setOpen({ ...open, [g.key]: !isOpen }))}>
              <span className="cbv-caret" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
              <div>
                <div className="cbv-gtitle">{g.title}</div>
                <div className="cbv-sub">{g.info}</div>
                <div className="cbv-bar"><div style={{ width: `${g.pct}%` }} /></div>
              </div>
            </div>
            {isOpen && g.items.map((x) => {
              const full = x.total > 0 && x.done >= x.total;
              return (
                <div key={x.id} className={`cbv-lec${x.id === current ? ' cbv-cur' : ''}`} role="button" tabIndex={0} aria-current={x.id === current || undefined}
                  onClick={() => onLecture(x.id)} onKeyDown={enter(() => onLecture(x.id))}>
                  <div className="cbv-thumb" style={{ backgroundImage: `url('${x.thumb}')` }} />
                  <div className="cbv-body">
                    <div className="cbv-title">{x.n ? <span className="cbv-l">L{x.n} </span> : null}{x.title}</div>
                    <div className="cbv-sub">{x.done}/{x.total} chapters{full ? ' ✅' : ''}</div>
                    <div className="cbv-bar"><div className={full ? 'cbv-full' : ''} style={{ width: `${x.total ? (100 * x.done) / x.total : 0}%` }} /></div>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
