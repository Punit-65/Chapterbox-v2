"""The app's state: your data, saving it, the clock, the ML brain, and the actions every page uses."""
from __future__ import annotations

import copy
import datetime as dt
import hashlib
import json
import math
import os
import time
import uuid

import streamlit as st

from .. import ai as AI
from .. import coach as C
from .. import ml
from .. import model as M
from .. import social as SO
from .. import storage as S


# ---------------- data ----------------
def secrets() -> dict:
    try:
        return {k: dict(v) if hasattr(v, 'keys') else v for k, v in st.secrets.items()}
    except Exception:            # no secrets file: running on your laptop
        return {}


def ai_key() -> str | None:
    """The Anthropic API key for 🧠 quizzes and 🏷 topic names ([ai] anthropic_api_key in the secrets), or None: then neither shows."""
    return AI.api_key(secrets())


def transcripts() -> dict:
    """Subtitles the 📥 bookmark brought this visit, by YouTube id. Kept only while the app is open (too big for your saved data)."""
    return st.session_state.setdefault('tx', {})


def keep_transcripts(data: dict) -> dict:
    """Remember the subtitles that came with the 📥 bookmark. Returns the ones that came."""
    got = {k: t for k, t in ((k, AI.clean_transcript(v)) for k, v in (data.get('tx') or {}).items()) if t}
    transcripts().update(got)
    return got


def name_parts(videos: list[dict]) -> str:
    """🏷 Give lectures that were split into equal parts topic names, from their subtitles. Returns words to add to a note
    ('' when there is no key, no subtitles or nothing to name)."""
    key, tx = ai_key(), transcripts()
    if not key or not any(AI.is_auto_split(v) and tx.get(v['ytId']) for v in videos):
        return ''
    with st.spinner('🏷 Naming the parts by topic…'):
        n, problems = AI.name_split_lectures(key, videos, tx)
    out = f" 🏷 Named the parts of {n} lecture{'s' if n != 1 else ''} by topic." if n else ''
    return out + (f' (🏷 Topic names: {problems[0]}.)' if problems else '')


def storage():
    if 'storage' not in st.session_state:
        st.session_state.storage = S.from_settings(secrets())
    return st.session_state.storage


def store() -> dict:
    if 'store' not in st.session_state:
        try:
            st.session_state.store = M.ensure(storage().load())
            st.session_state.load_error = None
        except Exception as e:   # never start from an empty store by accident: that would overwrite your data on save
            st.session_state.store = M.ensure(M.empty_store())
            st.session_state.load_error = str(e)
    return st.session_state.store


def saver() -> S.BackgroundSaver | None:
    """Online (the gist) saves go out in the background, so a click never waits for GitHub. A file on your laptop is
    quick, so it is saved right away."""
    disk = storage()
    if not isinstance(disk, S.GistStorage):
        return None
    sv = st.session_state.get('saver')
    if sv is None or sv.storage is not disk:
        sv = st.session_state.saver = S.BackgroundSaver(disk)
    return sv


def catch_up():
    """Once each time a page runs: bring in what another device changed (found by a background save), and tell you if
    a background save failed (and try it again: every save sends all your data)."""
    sv = st.session_state.get('saver')
    if sv is None or st.session_state.get('load_error'):
        return
    if sv.adopt(store()):
        st.toast('🔄 Also kept what you did in your other tab or device')
    if sv.error:
        st.error(f'Could not save your last change: {sv.error}. Trying again…')
        sv.error = None
        sv.save(store())


def flush(timeout: float = 30) -> bool:
    """Wait for background saves to finish (before reloading your data from storage)."""
    sv = st.session_state.get('saver')
    return sv.flush(timeout) if sv else True


def save(msg: str | None = None):
    if st.session_state.get('load_error'):
        st.error("Not saved: your data couldn't be loaded, so saving now could overwrite it. Check Settings → Storage.")
        return
    sv = saver()
    if sv:
        if sv.save(store()):
            st.toast('🔄 Also kept what you did in your other tab or device')
        if msg:
            st.toast(msg)
        share_card()
        return
    try:
        merged = getattr(storage(), 'merged', 0)
        storage().save(store())
        if msg:
            st.toast(msg)
        if getattr(storage(), 'merged', 0) != merged:      # the app was open somewhere else too, and saved there
            st.toast('🔄 Also kept what you did in your other tab or device')
    except Exception as e:
        st.error(f'Could not save: {e}')
        return
    share_card()


# ---------------- 👥 study groups (an account on the friends' shared Supabase project) ----------------
SHARE_EVERY = 120        # seconds between updates of your numbers (starting or stopping a timer goes out at once)


def social_cfg() -> dict:
    """[social] url and key in the secrets: the Supabase project you and your friends share."""
    c = secrets().get('social') or {}
    return c if c.get('url') and c.get('key') else {}


def social() -> SO.Client | None:
    """The shared project, logged in if you are (tests put a fake one in st.session_state['_social_http'])."""
    cfg = social_cfg()
    fake = st.session_state.get('_social_http')
    if not cfg and fake is None:
        return None
    cl = st.session_state.get('social')
    if cl is None:
        cl = SO.Client(cfg.get('url') or 'https://test.supabase.co', cfg.get('key') or 'sb_publishable_test', http=fake)
        cl.on_refresh = _keep_login
        st.session_state.social = cl
        acc = store()['py'].get('account') or {}
        if acc.get('rt'):                   # logged in before (on any of your devices): carry on without a password
            try:
                cl.resume(acc['rt'])
            except Exception as e:
                st.session_state.social_error = f'Please log in again ({e})'
                if 'account' in store()['py']:
                    store()['py']['account'] = {'email': acc.get('email')}
                    _save_quietly()
    return cl


def _keep_login(sess: dict):
    """A new refresh token (each one works once): keep the newest with your data, so you stay logged in."""
    s = store()
    s['py']['account'] = {'rt': sess['refresh'], 'uid': sess.get('uid'), 'email': sess.get('email')}
    _save_quietly()


def _save_quietly():
    st.session_state._syncing = True
    try:
        save()
    finally:
        st.session_state._syncing = False


def logged_in() -> bool:
    cl = social()
    return bool(cl and cl.session)


def daily_goal(s: dict, k: str) -> float:
    """Today's goal in seconds: the coach's target, or the goal you set yourself (1 hour if none)."""
    return (C.target_min(s, C.cfg_of(s), k) if C.coach_on(s) else int(s['settings'].get('goal') or 60)) * 60


def share_card(force: bool = False) -> bool:
    """Send your numbers to the shared project if you're logged in and something changed. Never gets in the way of
    saving: a failure is kept in st.session_state.social_error and shown on the 👥 Friends page."""
    if st.session_state.get('_syncing'):
        return False
    cl = social()
    if not cl or not cl.session:
        return False
    s = store()
    k, _ = today_now()
    c = SO.my_card(s, k, daily_goal(s, k))
    last, when = st.session_state.get('social_card'), st.session_state.get('social_card_t', 0.0)
    if not force:
        if last == c:
            return False
        if (last or {}).get('since') == c['since'] and time.time() - when < SHARE_EVERY:
            return False
    st.session_state._syncing = True
    try:
        cl.share_card(c)
        back = not st.session_state.get('social_backfilled')
        cl.save_days(SO.my_days(s, k, SO.BACKFILL if back else 2))
        st.session_state.social_backfilled = True
        st.session_state.social_card, st.session_state.social_card_t = c, time.time()
        st.session_state.social_error = None
        return True
    except Exception as e:           # no network, the project paused, logged out somewhere else...
        st.session_state.social_error = str(e)
        return False
    finally:
        st.session_state._syncing = False


def restore(data: dict, msg: str = '⏪ Restored') -> bool:
    """Put an earlier copy of your data back. What you have now stays available as an earlier copy (the gist keeps every
    revision; on your laptop it is kept as "<today> before restore"), so a restore can be undone the same way.
    A session that is running right now keeps running."""
    if st.session_state.get('load_error'):
        st.error("Not restored: your data couldn't be loaded, so saving now could overwrite it. Check Settings → Storage.")
        return False
    cur = store()
    if isinstance(storage(), S.LocalStorage):
        try:
            storage().snapshot(f'{clock().date().isoformat()} before restore')
        except OSError as e:
            st.error(f'Not restored: could not keep a copy of what you have now ({e})')
            return False
    new = M.ensure(copy.deepcopy(data))
    new['py']['run'] = (cur.get('py') or {}).get('run')
    st.session_state.store = new
    for k in ('brain', 'brain_sig', 'fc_cache', 'future_cache'):
        st.session_state.pop(k, None)
    save(msg)
    return True


# ---------------- time ----------------
def clock() -> dt.datetime:
    """Now, where you are. Tests can pin it with st.session_state['_clock'], demos with the CHAPTERBOX_NOW setting."""
    c = st.session_state.get('_clock')
    if c is None and os.environ.get('CHAPTERBOX_NOW'):
        c = dt.datetime.fromisoformat(os.environ['CHAPTERBOX_NOW'])
    return M.now_local(store(), c)


def today_now() -> tuple[str, int]:
    return M.study_clock(store(), clock())


def now_ts() -> float:
    """Now as a Unix timestamp, from the same clock as the plan (so a pinned test or demo clock is used everywhere)."""
    return clock().timestamp()


# ---------------- the ML brain (retrained only when your data changes) ----------------
def brain() -> ml.Brain:
    s = store()
    k, _ = today_now()
    sig = ml.signature(s) + k
    if st.session_state.get('brain_sig') != sig:
        st.session_state.brain = ml.Brain(s, k)
        st.session_state.brain_sig = sig
    return st.session_state.brain


def plan_today(force: bool = False) -> dict:
    s = store()
    before = s['py'].get('today')
    t = C.today_plan(s, clock(), brain(), force=force)
    if t is not before:          # a new plan for today: save it at once, so it stays the same after a reload
        save()
    return t


def plan_future(t: dict | None = None) -> dict:
    """The days after today. Planning a year ahead takes a moment, so it is kept until something it depends on changes."""
    t = t or plan_today()
    s = store()
    b = brain()
    sig = hashlib.sha1(json.dumps([st.session_state.get('brain_sig'), t, s['videos'], s['courses'], s['settings'], s.get('cards'),
                                   (s.get('py') or {}).get('tz')], sort_keys=True, default=str).encode()).hexdigest()
    cache = st.session_state.get('future_cache')
    if cache and cache[0] == sig:
        return cache[1]
    f = C.future(s, clock(), b, t)
    st.session_state.future_cache = (sig, f)
    return f


def forecast(t: dict, f: dict) -> dict:
    """Chances to finish each subject on time, from your real habits (cached for this plan)."""
    s = store()
    sig = (ml.signature(s), t['date'], t['made'], len(t['sessions']))
    cache = st.session_state.get('fc_cache')
    if cache and cache[0] == sig:
        return cache[1]
    cfg = C.cfg_of(s)
    b = brain()
    b.forecast = ml.Forecast().fit(s, t['date'], lambda k: C.target_min(s, cfg, k) * 60 if C.coach_on(s) else (s['settings'].get('goal') or 60) * 60)
    days = [{'k': t['date'], 'q': {}}] + [{'k': d['k'], 'q': {}, 'off': bool(d['off']), 'room': d['room']} for d in f['days']]
    def add(day, key, sess):
        if sess.get('rev') or not key:
            return
        if sess.get('prac'):
            day['extra'] = day.get('extra', 0) + sess['len']
        else:
            day['q'][key] = day['q'].get(key, 0) + sess['len']
    for sess in t['sessions']:
        if not C.session_done(s, sess, t):
            add(days[0], sess['s'], sess)
    for i, d in enumerate(f['days']):
        for sess in d['sessions']:
            add(days[i + 1], sess['s']['key'] if sess.get('s') else None, sess)
    st_ = C.status(s, t, f)
    res = b.forecast.run(days, [{'key': x['key'], 'left': x['left'], 'due': x['due']} for x in st_ if not x['done']])
    st.session_state.fc_cache = (sig, res)
    return res


# ---------------- what you're studying right now ----------------
def running() -> dict | None:
    return store()['py'].get('run')


def select_unit(vid: str, key: str, frm: int = 0, to: int | None = None, play: bool = False):
    """Open a chapter (or a part of one, from–to seconds into it) on the Watch page. 'play' starts it right away;
    'n' tells the player a new choice was made, so it seeks once (and never on an ordinary rerun)."""
    n = (st.session_state.get('watch') or {}).get('n', 0) + 1
    st.session_state.watch = {'vid': vid, 'key': str(key), 'from': int(frm or 0), 'to': to, 'n': n, 'play': bool(play)}


def unit_start(s: dict, u: dict) -> int:
    """Where a session's part starts playing: where you stopped in its chapter, like any chapter you open (only what you
    really watched counts, so a part planned after a stretch you haven't watched yet starts with that stretch), or at the
    part's start when you already watched it to its end."""
    v = M.find_video(s, u['vid'])
    c = M.find_chapter(s, v, u['key']) if v else None
    if not c:
        return int(u['from'])
    r, ln = M.reach_of(v, c), M.chapter_len(v, c)
    at = 0 if v['done'].get(c['key']) else int(r) if r and (not ln or r < ln - 5) else 0
    to = u['to'] if u.get('cut') else None
    return at if to is None or at < to - 1 else int(min(u['from'], to - 1))


def _snapshot(s: dict, units: list[dict]) -> dict:
    """Where each part of a session stood when it started: how far you had got, and whether it was already done.
    The player moves 'reach' while you watch, so the session counts its time and chapters from this, not from the end."""
    reach, done = {}, []
    for u in units:
        v = M.find_video(s, u['vid'])
        c = M.find_chapter(s, v, u['key']) if v else None
        if c:
            uk = f"{v['id']}:{c['key']}"
            reach[uk] = M.reach_of(v, c)
            if v['done'].get(c['key']):
                done.append(uk)
    return {'start_reach': reach, 'already_done': done}


def start_session(sid: str):
    s = store()
    t = plan_today()
    sess = next((x for x in t['sessions'] if x['id'] == sid), None)
    if not sess:
        st.toast('That session changed. Here is the new plan')
        return
    own = M.is_self(M.find_owner(s, sess['s'])) if sess.get('s') else False      # a part of your own material
    s['py']['run'] = {'id': sess['id'], 'start': now_ts(), 's': sess['s'], 'a': sess['a'], 'b': sess['b'], 'len': sess['len'],
                      'units': sess['units'], 'prac': sess.get('prac', False), 'rev': sess.get('rev', False), 'day': t['date'],
                      'self': bool(sess.get('self') or own), 'kind': 'read' if own else 'questions' if sess.get('prac') else 'revise' if sess.get('rev') else 'other',
                      **_snapshot(s, sess['units'])}
    run = s['py']['run']
    if not (run['self'] or run['prac'] or run['rev']):
        run['played'] = 0            # a lecture: how long its video really plays (see played())
    save()
    if sess.get('units') and not own:
        u = next((x for x in sess['units'] if not C.unit_done(s, x)), sess['units'][0])
        select_unit(u['vid'], u['key'], unit_start(s, u), u['to'] if u.get('cut') else None, play=True)


def start_free(vid: str, key: str):
    """Studying something that isn't in the plan: it still counts."""
    s = store()
    v = M.find_video(s, vid)
    c = M.find_chapter(s, v, key)
    o = M.owner_of(s, v)
    u = {'vid': vid, 'key': c['key'], 'from': int(M.reach_of(v, c)), 'to': int(M.chapter_len(v, c)), 'vlen': int(M.chapter_len(v, c) - M.reach_of(v, c)), 'cut': False, 'est': False}
    s['py']['run'] = {'id': 'free-' + uuid.uuid4().hex[:8], 'start': now_ts(), 's': M.owner_key(o), 'units': [u], 'prac': False, 'rev': False,
                      'day': today_now()[0], 'free': True, **_snapshot(s, [u]), 'played': 0}
    save()
    select_unit(vid, key, u['from'], play=True)


def follow_free(v: dict, c: dict) -> bool:
    """⏱ A chapter you time yourself takes in the chapters of the same subject you move on to (the next one playing by
    itself, or one you pick), so what you watch of them counts too: like its first one, from where each stood then.
    True when it took one in."""
    s = store()
    run = s['py'].get('run')
    if not run or not run.get('free') or run.get('self') or run.get('prac') or run.get('rev') or not run.get('units') or len(run['units']) >= 60:
        return False
    if M.owner_key(M.owner_of(s, v)) != run.get('s') or any(u['vid'] == v['id'] and str(u['key']) == str(c['key']) for u in run['units']):
        return False
    u = {'vid': v['id'], 'key': c['key'], 'from': int(M.reach_of(v, c)), 'to': int(M.chapter_len(v, c)), 'vlen': int(M.chapter_len(v, c) - M.reach_of(v, c)),
         'cut': False, 'est': False}
    snap = _snapshot(s, [u])
    run['units'].append(u)
    run['start_reach'] = {**(run.get('start_reach') or {}), **snap['start_reach']}
    run['already_done'] = [*(run.get('already_done') or []), *snap['already_done']]
    return True


def start_self(key: str | None = None, kind: str = 'read', goal: int = 0, vid: str | None = None):
    """📖 A timer for studying without a video: reading, solving questions, notes… for a subject or in general. On a topic
    of your own material it counts like a session on it: the topic is done when you finish (or partly done), and the pace
    model learns how good your time estimates are. goal: a first small goal in seconds (🌱 just 5 minutes)."""
    s = store()
    units = []
    if vid:
        v = M.find_video(s, vid)
        c = M.chapters(s, v)[0]
        units = [{'vid': vid, 'key': c['key'], 'from': int(M.reach_of(v, c)), 'to': int(M.chapter_len(v, c)),
                  'vlen': int(M.chapter_len(v, c) - M.reach_of(v, c)), 'cut': False, 'est': False}]
        key = M.owner_key(M.owner_of(s, v))
    s['py']['run'] = {'id': 'self-' + uuid.uuid4().hex[:8], 'start': now_ts(), 's': key, 'units': units, 'prac': False, 'rev': False,
                      'self': True, 'kind': kind if kind in M.KINDS else 'other', 'goal': int(goal or 0), 'day': today_now()[0], 'free': True,
                      **_snapshot(s, units)}
    save('⏱ Timer on. Good luck!' if not goal else '🌱 Just 5 minutes. Starting is the hardest part')


def finish_session(rating: int | None = None, keep_going: bool = False, minutes: float | None = None, note: str = '', kind: str | None = None,
                   partial: bool = False):
    """You finished: mark its parts done, count the time, remember how long it really took (the pace model learns from it).
    What counts is measured from where each part stood when the session started (see _snapshot): the player has been
    moving 'reach' and may have ticked chapters while you watched.
    A lecture counts the video you really watched (what the player saw you play, never just what was planned: stopping
    halfway leaves the rest to do, and a part ends up done only when you watched it to its end or ticked it yourself).
    Study without a video (📖 self study, practice, reviews) counts as self study; 'minutes' corrects a timer you forgot
    to stop, 'note' and 'kind' say what you did, 'partial' that you didn't finish the topic (it moves on by the time you
    studied instead of being ticked) or the planned session (it stays on today's plan). The rating goes to the parts you
    studied."""
    s = store()
    run = s['py'].get('run')
    if not run:
        return
    k, _ = today_now()
    end = now_ts()
    elapsed = max(60, end - run["start"]) if minutes is None else max(60, round(float(minutes) * 60))
    own = bool(run.get('self') or run.get('prac') or run.get('rev'))
    t = plan_today()
    snap = 'start_reach' in run                       # sessions started before this was kept: count the old way
    start_reach, before = run.get('start_reach') or {}, set(run.get('already_done') or [])
    video = 0
    chapters_done = 0
    diffs = []
    b = brain()
    units = [dict(u) for u in run.get('units') or []]
    if partial and own:          # part of a topic: it moves on by the time studied (your estimate is in study time)
        share = elapsed / max(1, len(units))
        for u in units:
            v = M.find_video(s, u['vid'])
            full = M.chapter_len(v, M.find_chapter(s, v, u['key'])) if v and M.find_chapter(s, v, u['key']) else u['to']
            u['to'] = int(min(full - 30, max(u['from'], start_reach.get(f"{u['vid']}:{u['key']}", u['from'])) + share))
            u['cut'] = True
    for u in units:
        v = M.find_video(s, u['vid'])
        c = M.find_chapter(s, v, u['key']) if v else None
        if not c:
            continue
        uk = f"{v['id']}:{c['key']}"
        full = M.chapter_len(v, c)
        reach = M.reach_of(v, c)
        was_done = uk in before if snap else bool(v['done'].get(c['key']))
        start = start_reach.get(uk, u['from']) if snap else (reach if reach < u['to'] else u['from'])
        # how far into the part this session got: for study without a video, what you said; for a lecture, how far the
        # player saw you watch (the end of the planned stretch when you got to within 5 seconds of it)
        upto, finished = u['to'], not u.get('cut') or u['to'] >= full - 5
        if not own:
            reached = reach >= u['to'] - 5 if full else bool(v['done'].get(c['key']))   # (length not known: the player ticks it at its end)
            if not reached:
                upto = min(reach, u['to'])            # stopped before the end: nothing is ticked or moved on
            finished = finished and reached
        if finished:
            if not v['done'].get(c['key']):
                v['done'][c['key']] = True
                d = b.difficulty(s, v, c)
                M.schedule_review(s, v, c['key'], M.review_kind(v, c['key'], d), k)
        elif u.get('cut') and upto >= u['to'] - 5:
            v.setdefault('reach', {})[c['key']] = max(reach, u['to'])
        if v['done'].get(c['key']) and not was_done:  # finished in this session (by the player, by you or just now)
            chapters_done += 1
        did = max(0, upto - max(u['from'], start))
        if rating in (1, 2, 3) and (own or did > 0 or (v['done'].get(c['key']) and not was_done)):
            v.setdefault('rate', {})[c['key']] = rating
            (v.get('diffSet') or {}).pop(c['key'], None)
            if v['done'].get(c['key']):
                M.schedule_review(s, v, c['key'], M.review_kind(v, c['key'], 2.5), k)
        video += did
        diffs.append(b.difficulty(s, v, c))
    if run.get('prac') or run.get('rev') or (run.get('self') and not run.get('units')) or partial:
        video = 0          # (a part of a topic, measured by the time you studied, would teach the pace model nothing)
        if not partial and any(x['id'] == run['id'] for x in t['sessions']):     # one you didn't finish stays on today's plan
            (t.setdefault('marks', {}))[run['id']] = True
    sd = M.stat_day(s, k)
    sd['c'] = sd.get('c', 0) + chapters_done
    kind = kind if kind in M.KINDS else run.get('kind') or 'other'
    if own:      # no video: all of it is self study ('video' stays in the record: how much of your material it covered)
        M.credit_self(s, k, elapsed, run.get('s'), kind)
    else:
        seen = min(video, elapsed)   # the day gets the time really spent: at 2x (or after a jump) more video goes by than that
        sd['s'] = sd.get('s', 0) + seen
        sd['x'] = sd.get('x', 0) + max(0, elapsed - seen)
        if run.get('s') and seen:
            o = sd.setdefault('o', {})
            o[run['s']] = o.get(run['s'], 0) + seen
        hrs = s.setdefault('hours', [0] * 24)
        hrs[dt.datetime.fromtimestamp(run['start'], M.tz(s)).hour] += seen
        stop = end if minutes is None else run['start'] + elapsed          # (a timer you fixed ends when you said)
        s.setdefault('blk', []).append([int(run['start'] * 1000), int(stop * 1000), int(video)])   # the website learns from sittings too
    rec = {'id': run['id'], 'day': run.get('day') or k, 's': run.get('s'), 'start': run['start'], 'end': run['start'] + elapsed if minutes is not None else end,
           'elapsed': elapsed, 'video': video, 'status': 'done', 'prac': run.get('prac', False), 'rev': run.get('rev', False), 'planned_a': run.get('a'),
           'd': (sum(diffs) / len(diffs)) if diffs else 2.5, 'rating': rating}
    if own:
        rec.update({'self': True, 'kind': kind})
        if note.strip():
            rec['note'] = note.strip()[:300]
    s['py']['sessions'].append(rec)
    s['py']['run'] = None
    save('✓ Session saved. Nice work!')


def run_progress(s: dict, run: dict) -> dict | None:
    """A lecture session so far: the video it plans (seconds), how much of that you have really watched (what the player
    saw you play, or parts you ticked), and whether all of it is watched. None for study without a video. A chapter you
    time yourself counts the chapters it moved on to only once you watched some of them."""
    if run.get('self') or run.get('prac') or run.get('rev') or not run.get('units'):
        return None
    planned = got = 0
    every = True
    for i, u in enumerate(run['units']):
        v = M.find_video(s, u['vid'])
        c = M.find_chapter(s, v, u['key']) if v else None
        if not c:
            continue
        full, reach, uk = M.chapter_len(v, c), M.reach_of(v, c), f"{v['id']}:{c['key']}"
        if run.get('free') and i > 0 and (uk in (run.get('already_done') or []) or
                                          (not v['done'].get(c['key']) and reach <= (run.get('start_reach') or {}).get(uk, u['from']) + 1)):
            continue
        ok = bool(v['done'].get(c['key'])) or (bool(full) and reach >= u['to'] - 5)
        planned += max(0, u['to'] - u['from'])
        got += max(0, u['to'] - u['from']) if ok else max(0, min(reach, u['to']) - u['from'])
        every = every and ok
    return {'planned': planned, 'watched': got, 'all': every}


def suggest_minutes(run: dict, now: float) -> dict:
    """The minutes to count when you stop a timer: the time since it started, except when a lecture session's video
    played far less than that (the timer was left running while you were away): then the time the video really played
    plus as much again for pausing (notes, thinking), at least 10 minutes of it. 'capped' says which."""
    elapsed = max(0.0, now - run['start'])
    p = run.get('played')
    played = p if isinstance(p, (int, float)) and not isinstance(p, bool) and not (run.get('self') or run.get('prac') or run.get('rev')) else None
    fair = math.inf if played is None else played + max(600, played)
    secs = min(elapsed, fair)
    return {'minutes': max(1, min(600, math.floor(secs / 60 + 0.5))), 'capped': elapsed > fair, 'played': played}


def log_self(day: str, minutes: float, key: str | None = None, kind: str = 'other', note: str = ''):
    """Self study you did without the timer: it counts on that day like timed study (with no clock times, so the
    best-times model doesn't learn from it)."""
    s = store()
    secs = max(60, round(float(minutes) * 60))
    kind = kind if kind in M.KINDS else 'other'
    M.credit_self(s, day, secs, key, kind)
    rec = {'id': 'log-' + uuid.uuid4().hex[:8], 'day': day, 's': key, 'start': None, 'end': None, 'elapsed': secs, 'video': 0,
           'status': 'done', 'self': True, 'kind': kind, 'manual': True}
    if note.strip():
        rec['note'] = note.strip()[:300]
    s['py']['sessions'].append(rec)
    save(f'✓ Added {M.fmt_dur(secs)} of self study')


def delete_log(sid: str):
    """Take back a self-study entry: its time leaves that day's study (topics you finished stay finished)."""
    s = store()
    rec = next((x for x in s['py']['sessions'] if x.get('id') == sid and x.get('self')), None)
    if not rec:
        return
    M.credit_self(s, rec['day'], -float(rec.get('elapsed') or 0), rec.get('s'), rec.get('kind') or 'other')
    s['py']['sessions'] = [x for x in s['py']['sessions'] if x is not rec]
    save('🗑 Removed')


def cancel_session():
    store()['py']['run'] = None
    save('Session cancelled')


def mark_done(v: dict, c: dict, done: bool = True):
    """Ticking a chapter by hand (outside a session) marks it done. It adds no study time: not its length, not a topic's
    time estimate. Only time you really spent counts (the player's playing time, the timer, or self study you log)."""
    s = store()
    k, _ = today_now()
    if done and not v['done'].get(c['key']):
        v['done'][c['key']] = True
        sd = M.stat_day(s, k)
        sd['c'] = sd.get('c', 0) + 1
        M.schedule_review(s, v, c['key'], M.review_kind(v, c['key'], brain().difficulty(s, v, c)), k)
    elif not done:
        v['done'].pop(c['key'], None)
    save()


def watched(v: dict, c: dict, upto: float, frm: float | None = None):
    """The player says you got 'upto' seconds into chapter c, playing on from 'frm' (seconds into the chapter where it last
    started playing: after opening it, a jump or a pause): remember how far you really watched. Only playing counts: when
    it started more than M.SKIP seconds past what you had watched, you jumped ahead and that isn't watched (what you
    skipped is still to do). Without 'frm' any position counts. It adds no study time (2x speed would count time you
    didn't spend): played() counts the time the video really played."""
    s = store()
    length = M.chapter_len(v, c) or upto
    old, new = M.reach_of(v, c), min(length, max(0.0, float(upto)))
    if (frm is None or float(frm) <= old + M.SKIP) and new > old + 1:
        v.setdefault('reach', {})[c['key']] = round(new)
    v['lastChapter'], v['lastTime'] = c['idx'], round(c['start'] + new)
    s['currentId'] = v['id']
    save()


def played(v: dict, secs: float):
    """The video of v really played for secs seconds of clock time (measured by the player, pauses left out): that counts
    as studied today. While the timer runs, the timer counts the time instead (a lecture session keeps how long its video
    really played, in run['played']: a timer left running while you were away shows up against it)."""
    if not secs or secs <= 0:
        return
    run = running()
    if run:
        if isinstance(run.get('played'), (int, float)) and not isinstance(run.get('played'), bool):
            run['played'] += min(float(secs), 3600.0)
            save()
        return
    s = store()
    sd = M.stat_day(s, today_now()[0])
    secs = min(float(secs), 3600.0)
    sd['s'] = sd.get('s', 0) + secs
    per = sd.setdefault('o', {})
    ok = M.owner_key(M.owner_of(s, v))
    per[ok] = per.get(ok, 0) + secs
    save()


def set_done(v: dict, c: dict, done: bool = True):
    """Tick or untick a chapter. Ticking adds no study time (only time really spent counts); inside a timed session a
    chapter that isn't part of the session still counts as done today."""
    run = running()
    if run:
        s = store()
        k = today_now()[0]
        if done and not v['done'].get(c['key']):
            v['done'][c['key']] = True
            M.schedule_review(s, v, c['key'], M.review_kind(v, c['key'], brain().difficulty(s, v, c)), k)
            if not any(u['vid'] == v['id'] and str(u['key']) == str(c['key']) for u in run.get('units') or []):
                sd = M.stat_day(s, k)
                sd['c'] = sd.get('c', 0) + 1
        elif not done:
            v['done'].pop(c['key'], None)
        save()
    else:
        mark_done(v, c, done)


def rate(v: dict, c: dict, r: int):
    s = store()
    v.setdefault('rate', {})[c['key']] = r
    (v.get('diffSet') or {}).pop(c['key'], None)      # like the website: your rating replaces a difficulty set by hand
    if v['done'].get(c['key']):
        M.schedule_review(s, v, c['key'], M.review_kind(v, c['key'], 2.5), today_now()[0])
    save({1: '😀 Marked easy', 2: '😐 Got it', 3: '😵 Marked hard: it comes back for a quick review'}[r])


def page_for(sess: dict | None) -> str:
    """Where a session happens: lectures on ▶ Watch; practice, reviews, self study and your own material on 📖 Self study."""
    if not sess:
        return 'watch'
    if sess.get('self') or sess.get('prac') or sess.get('rev') or (sess.get('s') and M.is_self(M.find_owner(store(), sess['s']))):
        return 'self'
    return 'watch'


def go_session(sid: str):
    """▶ Start on a planned session: start it and open the page where it happens."""
    start_session(sid)
    run = running()
    if not run or run['id'] != sid:      # the plan changed in the meantime: show the new one
        st.rerun()
    st.switch_page(st.session_state.pages[page_for(run)])


def coach_action(a: str):
    """Buttons inside coach messages."""
    s = store()
    cmd, _, arg = a.partition(':')
    if cmd == 'go':
        go_session(arg)
    elif cmd == 'replan':
        plan_today(force=True)
        save('↻ The rest of today is planned again from now')
    elif cmd == 'setup':
        st.session_state.show_setup = True
        st.switch_page(st.session_state.pages['coach'])
    elif cmd == 'fix':
        st.session_state.fix = arg
        st.switch_page(st.session_state.pages['coach'])
    elif cmd == 'scale':
        f = max(0.3, min(1.5, float(arg)))
        cfg = C.cfg_of(s)
        s['settings']['coach']['days'] = [max(15, round(x * f / 15) * 15) if x else 0 for x in cfg['days']]
        save('🎯 Targets updated. Small wins first, then we build up')
    elif cmd == 'more':
        m = int(arg)
        cfg = C.cfg_of(s)
        s['settings']['coach']['days'] = [min(960, x + m) if x else 0 for x in cfg['days']]
        save(f'🚀 +{m} min on every study day')
    elif cmd == 'reviews':
        st.switch_page(st.session_state.pages['self'])
