'use client';
// 🧠 Help from Claude on the pages: whether it's on for you (useAi), the 🧠 quiz under a chapter on ▶ Watch, the card
// in ⚙️ Settings, and topic names for lectures split into equal parts (useNameParts, after the 📥 bookmark or a split).
// Port of widgets.quiz_panel and the Claude bits of the Streamlit pages. Claude itself is asked on Cloudflare.
import { useCallback, useEffect, useState } from 'react';
import { useStore } from './StoreProvider';
import { asCard, isAutoSplit, PART_RE, transcriptBetween, type Question } from '@/lib/ai';
import { aiStatus, applyNames, askQuiz, nameParts, namedNote, transcriptOf, type AiState } from '@/lib/aiclient';
import { addCards } from '@/lib/cards';
import { ownerOf, today, type Part, type Video } from '@/lib/model';

/** Whether Claude can help you on this site ('checking' until the site has said). */
export function useAi(): AiState {
  const { user } = useStore();
  const uid = user?.id || '';
  const [a, setA] = useState<AiState & { uid?: string }>({ state: 'checking' });
  useEffect(() => {
    let live = true;
    void aiStatus(uid).then((x) => live && setA({ ...x, uid }));
    return () => {
      live = false;
    };
  }, [uid]);
  return a.uid === uid ? a : { state: 'checking' };
}

/** After lectures were added or split: name the parts of the ones split into equal parts by topic, from what is said
 *  in them (when Claude is on here and the 📥 bookmark brought their subtitles). `say` gets words for the message. */
export function useNameParts() {
  const { update, user } = useStore();
  const uid = user?.id || '';
  return useCallback(async (videos: Video[], say: (note: string) => void) => {
    if (!videos.some((v) => isAutoSplit(v) && transcriptOf(v.ytId))) return;
    if ((await aiStatus(uid)).state !== 'on') return;
    say(' 🏷 Naming the parts by topic…');
    const { named, problems } = await nameParts(videos);
    let n = 0;
    if (Object.keys(named).length) update((s) => void (n = applyNames(s, named)));
    say(namedNote(n, problems));
  }, [update, uid]);
}

type Quizzed = { gen: number; qs: Question[]; picks: (number | null)[] };
const QUIZZES = new Map<string, Quizzed>(); // by account and chapter, until the site is left (like the Streamlit app's session); cards you keep are saved

/** 🧠 Claude asks a few questions about this chapter. Answer them here, and keep the ones worth remembering as 🃏
 *  flashcards. Shows only when Claude is on for you. */
export function Quiz({ v, p, parts }: { v: Video; p: Part; parts: Part[] }) {
  const ai = useAi();
  const { store, update, toast, user } = useStore();
  const k = `${user?.id || ''}|${v.id}|${p.key}`; // by account too: another account signed in in this tab doesn't see yours
  const [qz, setQz] = useState<Quizzed | undefined>(() => QUIZZES.get(k));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (ai.state !== 'on') return null;

  const what = parts.length > 1 ? 'chapter' : 'video';
  const notes = v.notes?.[p.key] || '';
  const tx = transcriptOf(v.ytId);
  const said = tx ? transcriptBetween(tx, p.start, p.end) : '';
  const keepQuiz = (q: Quizzed) => {
    QUIZZES.set(k, q);
    setQz(q);
  };
  const make = async () => {
    setBusy(true);
    setErr('');
    try {
      const qs = await askQuiz({
        course: String(ownerOf(store, v).title ?? ''), lecture: v.title, chapter: p.title,
        others: parts.filter((x) => x.key !== p.key).map((x) => x.title), notes, transcript: said,
      });
      keepQuiz({ gen: (qz?.gen ?? 0) + 1, qs, picks: qs.map(() => null) });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const keep = (xs: Question[]) => {
    let n = 0;
    update((s) => {
      const vv = s.videos.find((x) => x.id === v.id);
      if (vv) n = addCards(s, vv, p.key, xs.map(asCard), 'ai', today(s), Date.now());
    });
    toast(n ? `🃏 Made ${n} card${n !== 1 ? 's' : ''}` : 'Those cards are already here');
  };

  const answered = qz ? qz.picks.filter((x) => x != null).length : 0;
  const missed = qz ? qz.qs.filter((x, i) => qz.picks[i] != null && qz.picks[i] !== x.answer) : [];
  const src = said ? 'what is said in it (from its subtitles)'
    : `its title${notes.trim() ? ' and your notes' : ''}. Grab the lecture with the 📥 bookmark on 📚 Courses first and I can use what is said in it`;
  return (
    <details className="card quiz" open={!!qz || undefined}>
      <summary>🧠 Quiz me on this {what}</summary>
      {!qz && <p className="small muted">Claude writes 5 questions on this {what} from {src}.</p>}
      {!qz && !said && !notes.trim() && PART_RE.test(p.title) && (
        <p className="small warn">⚠️ This part has no name and no notes yet, so the questions can only follow the lecture&apos;s title.</p>
      )}
      {qz && (
        <div className="qs">
          {qz.qs.map((x, i) => {
            const pk = qz.picks[i];
            return (
              <fieldset key={`${qz.gen}-${i}`} className="q">
                <legend>{i + 1}. {x.q}</legend>
                {x.choices.map((c, j) => (
                  <label key={j} className="choice">
                    <input type="radio" name={`qz-${k}-${qz.gen}-${i}`} checked={pk === j}
                      onChange={() => keepQuiz({ ...qz, picks: qz.picks.map((y, n) => (n === i ? j : y)) })} />
                    {c}
                  </label>
                ))}
                {pk != null && (pk === x.answer
                  ? <p className="info ok small">✅ Right.{x.why ? ` ${x.why}` : ''}</p>
                  : <p className="info bad small">❌ It&apos;s <b>{x.choices[x.answer]}</b>.{x.why ? ` ${x.why}` : ''}</p>)}
              </fieldset>
            );
          })}
          {answered > 0 && (
            <p className="small muted score">
              {answered - missed.length} of {answered} right{answered < qz.qs.length ? ` · ${qz.qs.length - answered} to go` : ''}
            </p>
          )}
        </div>
      )}
      <div className="row">
        <button className={qz ? '' : 'primary'} disabled={busy} onClick={make}>
          {busy ? 'Claude is writing questions…' : qz ? '↻ New questions' : `🧠 Make 5 questions`}
        </button>
        {qz && (
          <>
            <button disabled={!missed.length} onClick={() => keep(missed)}>🃏 Keep the ones I missed as flashcards</button>
            <button onClick={() => keep(qz.qs)}>🃏 Keep all as flashcards</button>
          </>
        )}
      </div>
      {err && <p className="error small">🧠 {err}</p>}
    </details>
  );
}

/** The ⚙️ Settings card: is it on, and if not, what turns it on. */
export function ClaudeCard() {
  const ai = useAi();
  return (
    <div className="card claude">
      <div className="bh">Help from Claude</div>
      <p className="small muted" style={{ marginTop: 0 }}>Optional: quiz questions under each chapter on Watch, and topic names for lectures split into equal parts.</p>
      {ai.state === 'checking' && <p className="small muted">Checking…</p>}
      {ai.state === 'on' && <p className="small">✅ On. Topic names need the lecture&apos;s subtitles, which come with the 📥 bookmark on 📚 Courses.</p>}
      {ai.state === 'no-key' && (
        <p className="small">
          Off. To turn it on, the site&apos;s owner makes an API key at console.anthropic.com and adds it in Cloudflare: Workers &amp; Pages →
          this site → Settings → Variables and Secrets, as <code>ANTHROPIC_API_KEY</code> (type Secret), plus <code>AI_USERS</code> (type Text)
          with the email addresses that may use it, then deploys again. Steps in web/README.md.
        </p>
      )}
      {ai.state === 'not-allowed' && (
        <p className="small">
          Off for your account. The site&apos;s owner can turn it on for you by adding <b>{ai.email || 'your email address'}</b> to{' '}
          <code>AI_USERS</code> in the site&apos;s Cloudflare settings (each answer uses a little of the owner&apos;s Anthropic credit).
        </p>
      )}
      {(ai.state === 'signed-out' || ai.state === 'no-site') && <p className="small muted">Off: Claude only helps people signed in to this site.</p>}
      {ai.state === 'off' && (
        <p className="small muted">Off here: Claude is asked through the site&apos;s Cloudflare function, which couldn&apos;t be reached (it isn&apos;t there with npm run dev).</p>
      )}
    </div>
  );
}
