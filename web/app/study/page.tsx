'use client';
import Link from 'next/link';
import { useState } from 'react';
import CardReview from '@/components/CardReview';
import CardsPanel from '@/components/CardsPanel';
import Files, { PickFiles, removeAll, useAddFiles, useShelf } from '@/components/Files';
import Page from '@/components/Page';
import { DailyBox, IdeasBox, TodayBox } from '@/components/StudyCoach';
import { coachOn } from '@/lib/coach/schedule';
import { colorOf, deleteOwner, replanIfOn } from '@/lib/coach/session';
import { brainOf } from '@/lib/ml';
import { useStore } from '@/components/StoreProvider';
import { allCards, cardsCsv, cardsFor, dueCards, type Card } from '@/lib/cards';
import { filesOf, size } from '@/lib/files';
import {
  addDays, courseVideos, dueReviews, fmtDur, isSelf, ownerKey, ownerOf, partLen, parts, progress, reachOf, reviewed, setDone,
  today, tzOf, type Course, type Store, type Video,
} from '@/lib/model';
import {
  deleteLog, KINDS, logSelf, MATERIAL_TYPES, materials, newMaterial, nextTopic, parseTopics, running, selfLog, startSelf,
  subjectName, subjects, updateMaterial, type TopicRow,
} from '@/lib/selfstudy';

const EXAMPLE = `Ch 1 · Units and measurement — 45m
Ch 2 · Motion in a straight line (1h 30m)
Ch 3 · Motion in a plane p. 52-80
Exercise 3.1 questions, 1:15`;

type Tab = 'now' | 'material' | 'cards' | 'log';
/** "📖 Reading" → "Reading": the words without the picture in front. */
const plain = (label: string) => label.replace(/^[^\p{L}\p{N}]+/u, '');
const TABS: Tab[] = ['now', 'material', 'cards', 'log'];
type Review = (ids: string[]) => void;

export default function StudyPage() {
  const { store } = useStore();
  const [tab, setTab] = useState<Tab>(() => {
    const t = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('tab') : null;
    return TABS.includes(t as Tab) ? (t as Tab) : 'now';
  });
  const [deck, setDeck] = useState<string[] | null>(null); // flashcards being reviewed
  return (
    <Page>
      <h1>Self study</h1>
      <p className="lead">Books, notes, questions and flashcards: it all counts towards your study time and streak.</p>
      {deck ? (
        <CardReview ids={deck} onClose={() => setDeck(null)} />
      ) : (
        <>
          <div className="tabs">
            <button className={tab === 'now' ? 'on' : ''} onClick={() => setTab('now')}>Study now</button>
            <button className={tab === 'material' ? 'on' : ''} onClick={() => setTab('material')}>
              My material{' '}<span className="n">{materials(store).length}</span>
            </button>
            <button className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>
              Flashcards{' '}<span className="n">{dueCards(store, today(store)).length} due</span>
            </button>
            <button className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>Log</button>
          </div>
          {tab === 'now' && <NowTab onReview={setDeck} />}
          {tab === 'material' && <MaterialTab />}
          {tab === 'cards' && <CardsTab onReview={setDeck} />}
          {tab === 'log' && <LogTab />}
        </>
      )}
    </Page>
  );
}

// ---------------- ⏱ study now ----------------
function NowTab({ onReview }: { onReview: Review }) {
  const { store } = useStore();
  const k = today(store);
  const sd = store.stats[k] || {};
  const week = Array.from({ length: 7 }, (_, i) => store.stats[addDays(k, -i)]?.ss || 0).reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="card">
        <div className="stats">
          <div><div className="n">{fmtDur(sd.ss || 0)}</div><div className="muted small">self study today</div></div>
          <div><div className="n">{fmtDur(week)}</div><div className="muted small">last 7 days</div></div>
          <div><div className="n">{dueCards(store, k).length}</div><div className="muted small">flashcards due</div></div>
        </div>
      </div>
      {!running(store) && <TimerBox />}
      <AddTime />
      <TodayBox />
      <IdeasBox onReview={onReview} />
      <DueBox onReview={onReview} />
      <DailyBox />
    </>
  );
}

/** 🔁 Spaced reviews that are due (did you still remember it?) and flashcards that are due. */
function DueBox({ onReview }: { onReview: Review }) {
  const { store, update } = useStore();
  const k = today(store);
  const due = dueReviews(store, k);
  const cards = dueCards(store, k);
  if (!due.length && !cards.length) return null;
  const answer = (vid: string, key: string, ok: boolean) => {
    let res = '';
    update((s) => {
      const v = s.videos.find((x) => x.id === vid);
      if (v?.rev?.[key]) res = reviewed(v, key, ok, today(s));
    });
    return res;
  };
  return (
    <div className="card" id="due">
      <div className="bh">Due today</div>
      {cards.length > 0 && (
        <div className="li">
          <span className="grow t">{cards.length} flashcard{cards.length > 1 ? 's' : ''}</span>
          <button className="primary" onClick={() => onReview(cards.map((x) => x.id))}>▶ Review them</button>
        </div>
      )}
      {due.length > 0 && (
        <>
          <p className="li" style={{ display: 'block' }}>
            <b>{due.length} review{due.length > 1 ? 's' : ''}</b> <span className="muted">· read your notes on it, or skim it at 2×. Did you remember it?</span>
          </p>
          {due.slice(0, 15).map(({ v, p }) => {
            const o = ownerOf(store, v);
            const note = v.notes?.[p.key] || '';
            const title = parts(store, v).length > 1 ? p.title : v.title;
            return (
              <div className="topic row" key={`${v.id}|${p.key}`}>
                <div className="grow">
                  <b>{title}</b> · <span className="muted">{o.title}</span>
                  {note && <div className="muted small pre">📝 {note.slice(0, 120)}</div>}
                </div>
                {!isSelf(v) && <Link className="btn" href={`/watch?v=${encodeURIComponent(v.id)}&p=${p.idx}`} title="Open it on ▶ Watch">▶</Link>}
                <ReviewButtons onAnswer={(ok) => answer(v.id, p.key, ok)} />
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function ReviewButtons({ onAnswer }: { onAnswer: (ok: boolean) => string }) {
  const { toast } = useStore();
  return (
    <>
      <button title="Remembered: it comes back later" onClick={() => {
        const res = onAnswer(true);
        toast(res === 'done' ? '🏆 Learned for good' : `✓ Next review in ${res} days`);
      }}>✓ Yes</button>
      <button title="Didn't remember: it comes back tomorrow" onClick={() => {
        onAnswer(false);
        toast('↺ It comes back tomorrow');
      }}>↺ Again</button>
    </>
  );
}

function TimerBox() {
  const { store, update } = useStore();
  const opts = subjects(store);
  const [key, setKey] = useState<string>('');
  const o = key ? opts.find((x) => ownerKey(x) === key) : undefined;
  const left = o && o.kind === 'self' ? courseVideos(store, o as Course).filter((v) => !v.done['0']) : [];
  const [vid, setVid] = useState<string>('');
  const topic = left.find((v) => v.id === vid) ? vid : left[0]?.id || '';
  const [kind, setKind] = useState<string>('');
  const k = kind || (o?.kind === 'self' || !key ? 'read' : 'questions');
  const start = (goal = 0) =>
    update((s) => void startSelf(s, key || null, k, today(s), { goal, vid: topic || null }), {
      toast: goal ? '🌱 Just 5 minutes. Starting is the hardest part' : '⏱ Timer on. Good luck!',
    });
  return (
    <div className="card">
      <div className="bh">Study on my own</div>
      <div className="row">
        <label className="grow">
          Subject
          <select value={key} onChange={(e) => { setKey(e.target.value); setVid(''); setKind(''); }}>
            <option value="">Nothing in particular</option>
            {opts.map((x) => <option key={ownerKey(x)} value={ownerKey(x)}>{subjectName(store, ownerKey(x))}</option>)}
          </select>
        </label>
        {left.length > 0 && (
          <label className="grow">
            Topic
            <select value={topic} onChange={(e) => setVid(e.target.value)}>
              {left.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
              <option value="">Just the subject</option>
            </select>
          </label>
        )}
      </div>
      <label>What</label>
      <div className="pills" role="group" aria-label="What">
        {Object.entries(KINDS).map(([kk, label]) => (
          <button key={kk} aria-pressed={k === kk} className={k === kk ? 'on' : ''} onClick={() => setKind(kk)}>{plain(label)}</button>
        ))}
      </div>
      <div className="row" style={{ marginTop: '.8rem' }}>
        <button className="primary" onClick={() => start()}>▶ Start</button>
        <button onClick={() => start(300)} title="Can't get going? Promise yourself only 5 minutes. Most of the time you'll keep going.">Just 5 minutes</button>
      </div>
    </div>
  );
}

function AddTime() {
  const { store, update } = useStore();
  const k = today(store);
  const [day, setDay] = useState(k);
  const [mins, setMins] = useState(30);
  const [key, setKey] = useState('');
  const [kind, setKind] = useState('read');
  const [note, setNote] = useState('');
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, -i));
  return (
    <details className="card">
      <summary>Add time you already studied</summary>
      <div className="row">
        <label className="grow">
          Day
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            {days.map((d, i) => <option key={d} value={d}>{i === 0 ? 'Today' : i === 1 ? 'Yesterday' : d}</option>)}
          </select>
        </label>
        <label className="grow">
          Minutes
          <input type="number" min={5} max={600} step={5} value={mins} onChange={(e) => setMins(Math.max(5, Math.min(600, +e.target.value || 5)))} />
        </label>
      </div>
      <div className="row">
        <label className="grow">
          Subject
          <select value={key} onChange={(e) => setKey(e.target.value)}>
            <option value="">Nothing in particular</option>
            {subjects(store).map((x) => <option key={ownerKey(x)} value={ownerKey(x)}>{subjectName(store, ownerKey(x))}</option>)}
          </select>
        </label>
        <label className="grow">
          What you did
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KINDS).map(([kk, label]) => <option key={kk} value={kk}>{plain(label)}</option>)}
          </select>
        </label>
      </div>
      <label>
        Note (optional)
        <input type="text" value={note} maxLength={300} placeholder="e.g. read chapter 4, made a summary" onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="primary" style={{ marginTop: '.6rem' }} onClick={() => {
        update((s) => void logSelf(s, day, mins, key || null, kind, note), { toast: `✓ Added ${fmtDur(mins * 60)} of self study` });
        setNote('');
      }}>Add it</button>
    </details>
  );
}

// ---------------- 📚 your own material ----------------
function MaterialTab() {
  const { store } = useStore();
  const mats = materials(store);
  return (
    <>
      {mats.length > 0 && (
        <div className="card hboard mats">
          <div className="bh"><span>My material</span><span className="hint">{running(store) ? 'studying…' : 'tap ▶ to study the next topic'}</span></div>
          {mats.map((c) => <MaterialBox key={c.id} c={c} />)}
        </div>
      )}
      <AddMaterial open={!mats.length} />
    </>
  );
}

function AddMaterial({ open }: { open: boolean }) {
  const { store, update } = useStore();
  const [title, setTitle] = useState('');
  const [mtype, setMtype] = useState('book');
  const [text, setText] = useState('');
  const [dflt, setDflt] = useState(45);
  const [perPage, setPerPage] = useState(4);
  const [due, setDue] = useState('');
  const [picked, setPicked] = useState<File[]>([]);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const addFiles = useAddFiles();
  const shelf = useShelf();
  const topics = parseTopics(text, dflt, perPage || null);
  const on = coachOn(store);
  const add = async () => {
    const name = title.trim();
    // only files: the material is one topic to study, named after it
    const list = topics.length ? topics : [{ title: name, min: dflt, pages: '' }];
    let cid = '';
    update((s) => {
      const o = newMaterial(s, name, mtype, list, Date.now());
      cid = o.id;
      if (due) {
        const subs = ((s.settings.coach ??= {}).subjects ??= {});
        subs[ownerKey(o)] = { ...(subs[ownerKey(o)] || {}), due };
      }
      replanIfOn(s, new Date(), brainOf(s));
    }, { toast: `📖 Added ${name}` + (on ? ': the coach plans it from now' : '') });
    setTitle('');
    setText('');
    setDue('');
    const files = picked;
    setPicked([]);
    setNote('');
    if (cid && files.length) {
      const r = await addFiles(cid, files, setBusy);
      if (r.problems.length) setNote(`“${name}” was added${r.added ? ` with ${r.added} of its files` : ''}. ${r.problems.map((p) => p.replace(/\.?$/, '.')).join(' ')}`);
    }
  };
  return (
    <>
      <details className="card" open={open}>
        <summary>Add material: a book, notes, a question bank or a list of topics</summary>
        <p className="muted small">
          One topic per line. Add how long it takes you if you know (45m, 1h 30m, 1:15), or the pages (p. 12-40).
        </p>
        <div className="row">
          <label className="grow">
            Name
            <input type="text" value={title} maxLength={120} placeholder="e.g. NCERT Physics Part 1" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Type
            <select value={mtype} onChange={(e) => { setMtype(e.target.value); setPerPage(e.target.value === 'book' ? 4 : 0); }}>
              {Object.entries(MATERIAL_TYPES).map(([k, label]) => <option key={k} value={k}>{plain(label)}</option>)}
            </select>
          </label>
        </div>
        <label>
          Topics, one per line
          <textarea value={text} placeholder={EXAMPLE} rows={6} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="row fields">
          <label className="grow">
            Minutes for a topic without a time
            <input type="number" min={5} max={600} step={5} value={dflt} onChange={(e) => setDflt(Math.max(5, Math.min(600, +e.target.value || 45)))} />
          </label>
          <label className="grow">
            Minutes per page (for lines with pages)
            <input type="number" min={0} max={30} step={0.5} value={perPage} onChange={(e) => setPerPage(Math.max(0, Math.min(30, +e.target.value || 0)))} />
          </label>
          <label className="grow">
            Finish by (optional)
            <input type="date" className="date" value={due} min={today(store)} onChange={(e) => setDue(e.target.value)} />
          </label>
        </div>
        <div className="row" style={{ margin: '.6rem 0' }}>
          {shelf && <PickFiles label={picked.length ? '＋ More files' : '＋ PDFs or pictures (optional)'} onPick={(f) => setPicked([...picked, ...f])} disabled={!!busy} />}
          {picked.map((f, i) => (
            <span key={i} className="chip">
              {f.name} <span className="muted">{size(f.size)}</span>
              <button className="x" aria-label={`Leave out ${f.name}`} onClick={() => setPicked(picked.filter((_, j) => j !== i))}>✕</button>
            </span>
          ))}
        </div>
        {topics.length > 0 && (
          <div className="small" style={{ margin: '.6rem 0' }}>
            <div className="muted">{topics.length} topic{topics.length > 1 ? 's' : ''} · about {fmtDur(topics.reduce((a, t) => a + t.min, 0) * 60)} in all</div>
            <table className="topics">
              <tbody>
                {topics.slice(0, 50).map((t, i) => <tr key={i}><td>{t.title}</td><td>{t.min} min</td><td>{t.pages}</td></tr>)}
              </tbody>
            </table>
          </div>
        )}
        {!topics.length && picked.length > 0 && <p className="muted small">No topics: it will be one topic to study, “{title.trim() || 'its name'}”.</p>}
        <button className="primary" disabled={!title.trim() || (!topics.length && !picked.length) || !!busy} onClick={add}>Add it</button>
      </details>
      {busy && <div className="info small">{busy}</div>}
      {note && <div className="info bad small">{note}</div>}
    </>
  );
}

function MaterialBox({ c }: { c: Course }) {
  const { store, update } = useStore();
  const vids = courseVideos(store, c);
  const pr = progress(store, c);
  const left = vids.reduce((a, v) => a + (v.done['0'] ? 0 : Math.max(0, partLen(v, parts(store, v)[0]) - reachOf(v, parts(store, v)[0]))), 0);
  const nxt = nextTopic(store, c);
  const busy = !!running(store);
  const [open, setOpen] = useState<'' | 'topics' | 'files' | 'edit'>('');
  const nFiles = filesOf(c).length;
  const show = (what: typeof open) => setOpen(open === what ? '' : what);
  return (
    <div className="mat">
      <div className="sub" style={{ ['--c' as string]: colorOf(store, ownerKey(c)) }}>
        <button className="play" disabled={!nxt || busy} title={nxt ? `Study next: ${nxt.title}` : 'Every topic is done'} aria-label={`Study next: ${nxt?.title || 'nothing left'}`}
          onClick={() => nxt && update((s) => void startSelf(s, ownerKey(c), 'read', today(s), { vid: nxt.id }), { toast: '⏱ Timer on. Good luck!' })}>
          <i className="tri" />
        </button>
        <div className="sb">
          <div className="st">{c.title}</div>
          <div className="ss">
            {plain(MATERIAL_TYPES[c.type] || 'Material')} · {pr.done}/{pr.total} topics · {fmtDur(left)} left{nFiles ? ` · ${nFiles} file${nFiles > 1 ? 's' : ''}` : ''}
          </div>
          <div className="bar thin"><i style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%` }} /></div>
        </div>
      </div>
      <div className="mlinks small">
        <button className={`link${open === 'topics' ? ' on' : ''}`} onClick={() => show('topics')}>Topics</button>
        <button className={`link${open === 'files' ? ' on' : ''}`} onClick={() => show('files')}>Files{nFiles ? ` (${nFiles})` : ''}</button>
        <button className={`link${open === 'edit' ? ' on' : ''}`} onClick={() => show('edit')}>Edit</button>
      </div>
      {open === 'files' && <Files c={c} />}
      {open === 'topics' && <div className="topics">{vids.map((v) => <TopicRowView key={v.id} c={c} v={v} busy={busy} />)}</div>}
      {open === 'edit' && <EditMaterial c={c} vids={vids} onDone={() => setOpen('')} />}
    </div>
  );
}

function TopicRowView({ c, v, busy }: { c: Course; v: Video; busy: boolean }) {
  const { store, update } = useStore();
  const p = parts(store, v)[0];
  const done = !!v.done['0'];
  const part = reachOf(v, p);
  const [notes, setNotes] = useState(false);
  const [text, setText] = useState(v.notes?.['0'] || '');
  const nCards = cardsFor(store, v, '0').length;
  return (
    <div className="topic">
      <div className="row">
        <button className={`tick${done ? ' on' : ''}`} aria-label={done ? 'Not done after all' : 'Mark done'}
          onClick={() => update((s) => {
            const vv = s.videos.find((x) => x.id === v.id); // the store's copy now, found again by its id
            if (vv) setDone(s, vv, p, !done, today(s), (x, y) => brainOf(s).difficulty(s, x, y));
          }, { toast: done ? 'Unticked' : `✓ ${v.title}. Only timed or logged time counts as study` })}>
          {done ? '✓' : ''}
        </button>
        <div className="grow">
          <span className={done ? 'muted' : ''} style={done ? { textDecoration: 'line-through' } : undefined}>{v.title}</span>
          <div className="muted small">
            {fmtDur(v.duration || 0)}{v.pages ? ` · ${v.pages}` : ''}{part && !done ? ` · ${Math.round((100 * part) / Math.max(1, partLen(v, p)))}% done` : ''}
            {v.notes?.['0'] ? ' · 📝' : ''}{nCards ? ` · 🃏 ${nCards}` : ''}
          </div>
        </div>
        {!done && !busy && (
          <button title="Study it now (timer)" onClick={() => update((s) => void startSelf(s, ownerKey(c), 'read', today(s), { vid: v.id }), { toast: '⏱ Timer on. Good luck!' })}>⏱</button>
        )}
        <button title="Notes and flashcards" onClick={() => setNotes(!notes)}>📝</button>
      </div>
      {notes && (
        <>
          <textarea value={text} placeholder={'Your notes, saved as you type. Lines like "Q: …" then "A: …", or "term :: meaning", can become flashcards.'}
            onChange={(e) => {
              const t = e.target.value;
              setText(t);
              update((s) => {
                const vv = s.videos.find((x) => x.id === v.id);
                if (!vv) return;
                vv.notes ||= {};
                if (t.trim()) vv.notes['0'] = t;
                else delete vv.notes['0'];
              }, { delay: 1500 });
            }} />
          <div className="small" style={{ margin: '.6rem 0 .2rem' }}><b>🃏 Flashcards</b></div>
          <CardsPanel v={v} p={p} />
        </>
      )}
    </div>
  );
}

function EditMaterial({ c, vids, onDone }: { c: Course; vids: Video[]; onDone: () => void }) {
  const { update, toast } = useStore();
  const shelf = useShelf();
  const [deleting, setDeleting] = useState('');
  const nFiles = filesOf(c).length;
  const deleteIt = async () => {
    setDeleting('Deleting…');
    try {
      await removeAll(shelf, c);
    } catch (e) {
      setDeleting(`Its files couldn't be deleted, so it's still here: ${(e as Error).message}`);
      return;
    }
    update((s) => deleteOwner(s, c, new Date(), brainOf(s)), { toast: '🗑 Deleted' });
  };
  const [title, setTitle] = useState(c.title);
  const [mtype, setMtype] = useState(c.type in MATERIAL_TYPES ? c.type : 'topics');
  const [rows, setRows] = useState<TopicRow[]>(() =>
    vids.map((v) => ({ id: v.id, title: v.title, min: Math.trunc((v.duration || 0) / 60), pages: v.pages || '', done: !!v.done['0'] })),
  );
  const [sure, setSure] = useState(false);
  const set = (i: number, patch: Partial<TopicRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = () => {
    const res = { added: 0, removed: 0 };
    update((s: Store) => {
      const cc = s.courses.find((x) => x.id === c.id);
      if (!cc) return;
      cc.title = (title.trim() || cc.title).slice(0, 120);
      cc.type = mtype;
      Object.assign(res, updateMaterial(s, cc, rows, Date.now()));
      replanIfOn(s, new Date(), brainOf(s));
    });
    toast('💾 Saved' + (res.added ? ` · ${res.added} added` : '') + (res.removed ? ` · ${res.removed} removed` : ''));
    onDone();
  };
  return (
    <div className="edit">
      <div className="row">
        <label className="grow">
          Name
          <input type="text" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Type
          <select value={mtype} onChange={(e) => setMtype(e.target.value)}>
            {Object.entries(MATERIAL_TYPES).map(([k, label]) => <option key={k} value={k}>{plain(label)}</option>)}
          </select>
        </label>
      </div>
      <table className="topics edit">
        <thead><tr><th>✓</th><th>Topic</th><th>Minutes</th><th>Pages</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id || `new${i}`}>
              <td><input type="checkbox" checked={!!r.done} onChange={(e) => set(i, { done: e.target.checked })} /></td>
              <td><input type="text" value={r.title} maxLength={200} onChange={(e) => set(i, { title: e.target.value })} /></td>
              <td><input type="number" min={5} max={600} step={5} value={r.min} onChange={(e) => set(i, { min: +e.target.value || 45 })} /></td>
              <td><input type="text" value={r.pages || ''} maxLength={40} onChange={(e) => set(i, { pages: e.target.value })} /></td>
              <td><button className="link" title="Remove this topic" onClick={() => setRows(rows.filter((_, j) => j !== i))}>🗑</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row" style={{ marginTop: '.5rem' }}>
        <button onClick={() => setRows([...rows, { id: null, title: '', min: 45, pages: '', done: false }])}>Add a topic</button>
        <button className="primary" onClick={save}>Save changes</button>
        <button onClick={onDone}>Cancel</button>
        <span className="grow" />
        {!sure ? (
          <button className="link" onClick={() => setSure(true)}>Delete this material…</button>
        ) : (
          <>
            <span className="small">
              Delete “{c.title}”, its topics{nFiles ? ` and its ${nFiles} file${nFiles > 1 ? 's' : ''}` : ''}? Your study time stays in your history.
            </span>
            <button className="danger" disabled={deleting === 'Deleting…'} onClick={deleteIt}>Yes, delete it</button>
            <button onClick={() => { setSure(false); setDeleting(''); }}>Keep it</button>
          </>
        )}
        {deleting && <span className={`small${deleting === 'Deleting…' ? ' muted' : ' error'}`} style={{ flexBasis: '100%' }}>{deleting}</span>}
      </div>
    </div>
  );
}

// ---------------- 🃏 flashcards ----------------
function CardsTab({ onReview }: { onReview: Review }) {
  const { store } = useStore();
  const k = today(store);
  const ids = new Set(store.videos.map((v) => v.id));
  const all = allCards(store).filter((x) => ids.has(x.v));
  const due = dueCards(store, k);
  const by = new Map<string, { title: string; cards: Card[] }>();
  for (const x of all) {
    const v = store.videos.find((y) => y.id === x.v)!;
    const o = ownerOf(store, v);
    const g = by.get(ownerKey(o)) ?? { title: o.title, cards: [] };
    g.cards.push(x);
    by.set(ownerKey(o), g);
  }
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([cardsCsv(store)], { type: 'text/csv' }));
    a.download = 'chapterbox-flashcards.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000); // not at once: Safari may not have started the download yet
  };
  return (
    <div className="card">
      <div className="bh"><span>Flashcards</span><span className="hint">{all.length} in all</span></div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Answer from memory: good answers come back later and later, missed ones tomorrow (the same schedule as the ChapterBox app).
      </p>
      <div className="row">
        <button className="primary" disabled={!due.length} onClick={() => onReview(due.map((x) => x.id))}>▶ Review {due.length} due</button>
        <button disabled={!all.length} onClick={() => onReview(all.map((x) => x.id))}>Practise all ({all.length})</button>
        <button disabled={!all.length} onClick={download} title="Anki: File → Import">For Anki (CSV)</button>
      </div>
      {!all.length ? (
        <p className="muted small">
          No flashcards yet. Make them under any chapter on Watch or any topic of your material (📝): write &quot;Q: …&quot; and
          &quot;A: …&quot; lines, or &quot;term :: meaning&quot;, in your notes and turn them into cards in one click.
        </p>
      ) : (
        <table className="topics" style={{ marginTop: '1rem' }}>
          <thead><tr><th>Subject</th><th>Cards</th><th>Due</th><th>Next due</th></tr></thead>
          <tbody>
            {[...by.entries()].map(([key, g]) => (
              <tr key={key}>
                <td>{g.title}</td>
                <td>{g.cards.length}</td>
                <td>{g.cards.filter((x) => (x.due || '') <= k).length}</td>
                <td>{g.cards.map((x) => x.due || k).sort()[0]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------- 🗒 log ----------------
function LogTab() {
  const { store, update } = useStore();
  const k = today(store);
  const recs = selfLog(store, addDays(k, -13));
  const kinds: Record<string, number> = {};
  for (let i = 0; i < 7; i++) for (const [kk, secs] of Object.entries<number>(store.stats[addDays(k, -i)]?.sk || {})) kinds[kk] = (kinds[kk] || 0) + (+secs || 0);
  const week = Object.entries(kinds).filter(([, secs]) => secs >= 60).sort((a, b) => b[1] - a[1]);
  const [sure, setSure] = useState('');
  const tz = tzOf(store); // checked: a bad time zone from an old backup would crash the tab
  return (
    <div className="card">
      <div className="bh"><span>Last 14 days</span></div>
      {week.length > 0 && (
        <p className="small muted" style={{ marginTop: 0 }}>Last 7 days: {week.map(([kk, secs]) => `${plain(KINDS[kk] || kk)} ${fmtDur(secs)}`).join(' · ')}</p>
      )}
      {!recs.length && <p className="muted small">Nothing here yet. Start the timer when you study on your own, or add time you already studied.</p>}
      {recs.map((x) => (
        <div className="li" key={x.id}>
          <div className="grow">
            <div><b>{fmtDur(x.elapsed || 0)}</b> · {x.rev ? 'Reviews' : x.prac ? 'Practice' : plain(KINDS[x.kind] || 'Self study')}{x.s ? ` · ${subjectName(store, x.s).replace(/^\S+ /, '')}` : ''}</div>
            <div className="s">
              {x.day}
              {x.start ? ` · ${new Date(x.start * 1000).toLocaleTimeString('en', { timeZone: tz, hour: 'numeric', minute: '2-digit' })}` : ' · added later'}
              {x.note ? ` · ${x.note}` : ''}
            </div>
          </div>
          {sure !== x.id ? (
            <button className="x" title="Remove this entry (its time leaves that day)" aria-label="Remove this entry" onClick={() => setSure(x.id)}>✕</button>
          ) : (
            <>
              <button className="danger" onClick={() => { update((s) => void deleteLog(s, x.id), { toast: '🗑 Removed' }); setSure(''); }}>Remove</button>
              <button onClick={() => setSure('')}>Keep</button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
