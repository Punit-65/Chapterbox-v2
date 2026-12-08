"""▶ Watch, like the website: a player that plays one chapter (its own 0:00 → end), the lecture's chapters beside it,
your playlists in the sidebar, and notes, ratings and the predicted difficulty below."""
from __future__ import annotations

import streamlit as st

from .. import coach as C
from .. import model as M
from .. import youtube as Y
from . import player as P
from . import state as S
from . import widgets as W

LEVEL = lambda sc: ('🟢 Easy', '🟡 Medium', '🔴 Hard')[0 if sc < 2.3 else 1 if sc < 3.5 else 2]
FACES = ['😀 Easy', '😐 OK', '😵 Hard']
AWAY_MS = 30 * 60_000      # auto-play doesn't start the next chapter by itself after this long without you touching the page


def _current(s):
    w = st.session_state.get('watch')
    if w:
        v = M.find_video(s, w['vid'])
        c = M.find_chapter(s, v, w['key']) if v and not M.is_self(v) else None
        if c:
            return v, c, w.get('from', 0), w.get('to')
    v = M.find_video(s, s.get('currentId')) if s.get('currentId') else None
    if not v or M.is_self(v):
        v = next((x for x in s['videos'] if not M.is_self(x)), None)        # your own material isn't played here
    if not v:
        return None, None, 0, None
    c = next((c for c in M.chapters(s, v) if not v['done'].get(c['key'])), M.chapters(s, v)[0])
    return v, c, int(M.reach_of(v, c)), None


def first_open(s, v):
    """The chapter to open in a lecture: the first one not done (where you stopped in it)."""
    chs = M.chapters(s, v)
    c = next((x for x in chs if not v['done'].get(x['key'])), chs[0])
    return c, int(M.reach_of(v, c)) if not v['done'].get(c['key']) else 0


def neighbours(s, v, c):
    """(previous, next) as (video, chapter): across lectures of the same course too."""
    chs = M.chapters(s, v)
    prev = (v, chs[c['idx'] - 1]) if c['idx'] > 0 else None
    nxt = (v, chs[c['idx'] + 1]) if c['idx'] < len(chs) - 1 else None
    cv = M.owner_videos(s, M.owner_of(s, v))
    i = next((j for j, x in enumerate(cv) if x['id'] == v['id']), 0)
    if not prev and i > 0:
        pv = cv[i - 1]
        prev = (pv, M.chapters(s, pv)[-1])
    if not nxt and i < len(cv) - 1:
        nv = cv[i + 1]
        nxt = (nv, M.chapters(s, nv)[0])
    return prev, nxt


def go(target, play=True):
    v, c = target
    S.select_unit(v['id'], c['key'], int(M.reach_of(v, c)) if not v['done'].get(c['key']) else 0, play=play)
    st.rerun()


def lecture_data(s, v) -> dict:
    groups = []
    for o in M.yt_owners(s):
        vids = M.owner_videos(s, o)
        items, done_all, total_all, secs = [], 0, 0, 0
        for i, x in enumerate(vids):
            chs = M.chapters(s, x)
            d = sum(1 for ch in chs if x['done'].get(ch['key']))
            done_all, total_all, secs = done_all + d, total_all + len(chs), secs + (x.get('duration') or 0)
            items.append({'id': x['id'], 'n': i + 1 if M.is_course(o) else 0, 'title': x['title'], 'thumb': P.thumb(x['ytId']), 'done': d, 'total': len(chs)})
        info = (f"{len(vids)} lecture{'s' if len(vids) != 1 else ''} · " if M.is_course(o) else '') + f"{done_all}/{total_all} chapters" + (f" · {M.fmt_dur(secs)}" if secs else '')
        groups.append({'key': M.owner_key(o), 'title': ('📚 ' if M.is_course(o) else '🎬 ') + o['title'], 'info': info,
                       'pct': round(100 * done_all / total_all) if total_all else 0, 'items': items})
    return {'groups': groups, 'current': v['id'], 'current_group': M.owner_key(M.owner_of(s, v))}


def chapter_data(s, v, c, b) -> dict:
    chs = M.chapters(s, v)
    doubts = [d.get('t') or 0 for d in v.get('doubts') or [] if isinstance(d, dict) and not d.get('ok')]     # still confusing
    items = []
    for x in chs:
        end = x['end'] if x['end'] is not None else (v.get('duration') or 10 ** 9)
        sc = b.difficulty(s, v, x)
        items.append({'key': x['key'], 'n': x['idx'] + 1, 'title': x['title'] if len(chs) > 1 else v['title'],
                      'len': M.fmt(M.chapter_len(v, x)) if M.chapter_len(v, x) else '', 'done': bool(v['done'].get(x['key'])),
                      'star': bool((v.get('stars') or {}).get(x['key'])), 'diff': 0 if sc < 2.3 else 1 if sc < 3.5 else 2,
                      'note': bool((v.get('notes') or {}).get(x['key'])), 'q': any(x['start'] <= t < end for t in doubts)})
    return {'items': items, 'current': c['key'], 'thumb': P.thumb(v['ytId']), 'watched': sum(i['done'] for i in items), 'total': len(items)}


def pickers(s, v):
    """Course and lecture boxes (on a phone the sidebar is hidden, so these are the quick way to switch)."""
    owners = M.yt_owners(s)
    keys = [M.owner_key(o) for o in owners]
    o = M.owner_of(s, v)
    col1, col2 = st.columns(2)
    ok = col1.selectbox('Course', keys, index=keys.index(M.owner_key(o)), format_func=lambda k: M.find_owner(s, k)['title'], key=f'w_course_{M.owner_key(o)}')
    if ok != M.owner_key(o):
        o2 = M.find_owner(s, ok)
        vids2 = M.owner_videos(s, o2)
        nv = next((x for x in vids2 if any(not x['done'].get(ch['key']) for ch in M.chapters(s, x))), vids2[0])
        c, frm = first_open(s, nv)
        S.select_unit(nv['id'], c['key'], frm)
        st.rerun()
    vids = M.owner_videos(s, o)
    if len(vids) > 1:
        vi = col2.selectbox('Lecture', range(len(vids)), index=vids.index(v), format_func=lambda i: f'L{i + 1} · {vids[i]["title"]}', key=f'w_lec_{v["id"]}')
        if vids[vi] is not v:
            c, frm = first_open(s, vids[vi])
            S.select_unit(vids[vi]['id'], c['key'], frm)
            st.rerun()


def page():
    s = S.store()
    W.running_bar()
    W.rating_box()
    v, c, frm, to = _current(s)
    if not v:
        st.info('Nothing to watch yet. Add a lecture in 📚 Courses.')
        return
    b = S.brain()
    w = st.session_state.get('watch') or {}
    with st.sidebar:
        lec = P.lecture_list(lecture_data(s, v))
    if lec.lecture and lec.lecture.get('id') != v['id']:
        nv = M.find_video(s, lec.lecture['id'])
        if nv:
            c2, frm2 = first_open(s, nv)
            S.select_unit(nv['id'], c2['key'], frm2, play=True)
            st.rerun()
    st.html('<style>@media (min-width: 992px) { .st-key-w_pickers { display: none; } }'
            '@media (max-width: 640px) { .st-key-w_btns [data-testid="stHorizontalBlock"] { flex-wrap: nowrap !important; gap: 5px !important; }'
            ' .st-key-w_btns [data-testid="stColumn"] { min-width: 0 !important; width: auto !important; flex: 1 1 0 !important; }'
            ' .st-key-w_btns button { padding: 4px 2px !important; } .st-key-w_btns button p { font-size: 12.5px !important; white-space: nowrap; }'
            ' .st-key-w_doubts [data-testid="stHorizontalBlock"] { flex-wrap: nowrap !important; gap: 6px !important; }'
            ' .st-key-w_doubts [data-testid="stColumn"] { min-width: 0 !important; width: auto !important; flex: 0 0 auto !important; }'
            ' .st-key-w_doubts [data-testid="stColumn"]:nth-child(2) { flex: 1 1 0 !important; }'
            ' .st-key-w_doubts button { padding: 4px 9px !important; } }</style>')
    with st.container(key='w_pickers'):
        pickers(s, v)
    if s.get('currentId') != v['id']:                    # remembered, so the app opens here next time
        s['currentId'] = v['id']
        S.save()
    if S.follow_free(v, c):                              # ⏱ timing a chapter yourself: the next ones of the subject count too
        S.save()
    chs = M.chapters(s, v)
    prev, nxt = neighbours(s, v, c)
    left, right = st.columns([7, 4], gap='medium')
    with left:
        length = M.chapter_len(v, c)
        if to:                                           # a part of a chapter, from a coach session
            a, z, at = c['start'] + (frm or 0), c['start'] + to, c['start'] + (frm or 0)
        else:
            a, z = c['start'], c['end']
            at = c['start'] + frm if frm and (not length or frm < length - 5) else c['start']
        ev = P.player({'id': v['id'], 'yt': v['ytId'], 'key': c['key'], 'a': a, 'b': z, 'at': at, 'n': w.get('n', 0), 'play': bool(w.get('play'))})
        mine = lambda e: e and e.get('vid') == v['id'] and e.get('key') == c['key']
        # the time the video really played is study time; an event stays the same over reruns, so each one counts once
        seen = st.session_state.setdefault('cb_played', [])
        for e in (ev.pos, ev.ended):
            if e and e.get('played') and e.get('ts') not in seen:
                seen[:] = (seen + [e.get('ts')])[-20:]
                pv = next((x for x in s['videos'] if x['id'] == e.get('vid')), None)
                if pv:
                    S.played(pv, float(e['played']))
        start_of = lambda e: float(e['from']) - c['start'] if e.get('from') is not None else None   # where that stretch of playing began
        if mine(ev.pos):
            S.watched(v, c, float(ev.pos.get('t', 0)) - c['start'], start_of(ev.pos))
        if mine(ev.confused):
            t = float(ev.confused.get('t', 0))
            if M.add_doubt(v, t, int(S.now_ts() * 1000)):
                S.save(f"❓ Marked {M.fmt(t - c['start'])}. Write what confused you under ❓ Confusing moments below")
            else:
                st.toast('❓ Already marked here')
        if mine(ev.ended) and ev.ended.get('n') == w.get('n', 0):
            # it counts as watched only as far as you really watched it: a chapter is done when you watched it to its end,
            # not when you jumped there; then the next one starts by itself (in a session only its own parts, and not for
            # someone who went away a while ago)
            end = to or length or float(ev.ended.get('t', 0)) - c['start']
            S.watched(v, c, end, start_of(ev.ended))
            reach = M.reach_of(v, c)
            if (not to or to >= length - 5) and reach >= (length or end) - 5 and not v['done'].get(c['key']):
                S.set_done(v, c, True)
            whole = bool(v['done'].get(c['key'])) or reach >= end - 5
            if not whole:
                st.toast(f"⏭ You skipped ahead, so only what you watched counts (up to {M.fmt(reach)})." +
                         (' Play on from there to finish this part' if to else ' Tick Mark done if you already know this chapter'))
            elif to and not v['done'].get(c['key']):
                st.toast('✅ Part watched. Press ✓ Done on the session bar when you are done studying')
            away = float(ev.ended.get('idle') or 0) >= AWAY_MS
            run = S.running()
            if M.auto_next(s) and run and run.get('units') and S.page_for(run) == 'watch' and not run.get('free'):   # a lecture session: only its parts
                u = next((x for x in run['units'] if not C.unit_done(s, x) and not (x['vid'] == v['id'] and str(x['key']) == str(c['key']))), None)
                nv = M.find_video(s, u['vid']) if u else None
                nc = M.find_chapter(s, nv, u['key']) if nv else None
                if nc:
                    S.select_unit(nv['id'], nc['key'], S.unit_start(s, u), u['to'] if u.get('cut') else None, play=not away)
                elif whole:
                    st.toast('🎉 That was all the video of this session. Press ✓ Done on the session bar when you are done studying')
            elif M.auto_next(s) and nxt:
                if away:
                    st.toast('⏸ The next chapter is ready. Press ▶ when you are back')
                go(nxt, play=not away)
            st.rerun()
        if ev.nav and ev.nav.get('vid') == v['id']:
            target = nxt if ev.nav.get('go') == 'next' else prev
            if target:
                go(target)
        info(s, v, c, b, chs, prev, nxt, length, to, frm)
    with right:
        cl = P.chapter_list(chapter_data(s, v, c, b))
        if cl.pick:
            x = M.find_chapter(s, v, cl.pick.get('key'))
            if x and x['key'] != c['key']:
                go((v, x))
        if cl.done:
            x = M.find_chapter(s, v, cl.done.get('key'))
            if x:
                S.set_done(v, x, not v['done'].get(x['key']))
                st.rerun()
        if cl.star:
            x = M.find_chapter(s, v, cl.star.get('key'))
            if x:
                toggle_star(v, x)
                st.rerun()


def toggle_star(v, c):
    """⭐ puts a chapter on your revise list. A chapter you already finished also gets its spaced reviews from it
    (or loses the ones it only had because of the star); reviews already under way stay as they are."""
    s = S.store()
    stars = v.setdefault('stars', {})
    on = not stars.get(c['key'])
    if on:
        stars[c['key']] = True
    else:
        stars.pop(c['key'], None)
    note = ''
    if v['done'].get(c['key']) and s['settings'].get('revise') is not False:
        kind = M.review_kind(v, c['key'], S.brain().difficulty(s, v, c))
        if ((v.get('rev') or {}).get(c['key']) or {}).get('k') != kind:
            M.schedule_review(s, v, c['key'], kind, S.today_now()[0])
            if kind:
                days = M.REV[kind][0]
                note = f". It comes back for a review in {days} day{'s' if days > 1 else ''}"
    S.save(('⭐ Added to your revise list' if on else '☆ Removed from your revise list') + note)


def info(s, v, c, b, chs, prev, nxt, length, to, frm):
    """Under the player: title, the buttons, auto-play, how it was, notes."""
    with st.container(border=True):
        st.markdown(f"#### {c['idx'] + 1}. {c['title']}" if len(chs) > 1 else f"#### {v['title']}")
        sc = b.difficulty(s, v, c)
        rated = (v.get('rate') or {}).get(c['key'])
        done = bool(v['done'].get(c['key']))
        star = bool((v.get('stars') or {}).get(c['key']))
        bp, br, bs, bd, bn = st.container(key='w_btns').columns(5)
        if bp.button('⏮ Prev', width='stretch', disabled=not prev, key='w_prev'):
            go(prev)
        if br.button('↺ Restart', width='stretch', key='w_restart'):
            S.select_unit(v['id'], c['key'], 0, to, play=True)
            st.rerun()
        if bs.button('★ Revise' if star else '☆ Revise', width='stretch', key='w_star', help='Your revise list'):
            toggle_star(v, c)
            st.rerun()
        if bd.button('✓ Done' if done else 'Mark done', type='secondary' if done else 'primary', width='stretch', key='w_done',
                     help='Click again to undo' if done else 'Mark this chapter done'):
            S.set_done(v, c, not done)
            if not done and M.auto_next(s) and nxt:
                go(nxt, play=False)
            st.rerun()
        if bn.button('Next ⏭', width='stretch', disabled=not nxt, key='w_next'):
            go(nxt)
        st.caption(f"Part {c['idx'] + 1} of {len(chs)} · {M.fmt(length)} long" + (f" · playing {M.fmt(frm or 0)}–{M.fmt(to)} of it" if to else '') +
                   f" · {LEVEL(sc)}{'' if rated else ' (predicted)' if b.diff_model.ready else ''}"
                   f" · [Open on YouTube]({Y.watch_url(v['ytId'], c['start'] + (frm or 0))})")
        a1, a2 = st.columns([1, 1], vertical_alignment='center')
        auto = a1.toggle('Auto-play next chapter', value=M.auto_next(s), key='w_auto')
        if auto != M.auto_next(s):
            M.set_auto_next(s, auto)
            S.save()
        with a2:
            choice = st.segmented_control('How was it?', FACES, default=None if not rated else FACES[rated - 1],
                                          key=f"rate_{v['id']}_{c['key']}_{rated or 0}", label_visibility='collapsed')
            if choice and (FACES.index(choice) + 1) != rated:
                S.rate(v, c, FACES.index(choice) + 1)
                st.rerun()
        st.caption('Keys: **Space** play/pause · **← →** 5 s · **Shift+N / Shift+P** next/prev · **F** full screen')
        if S.running() is None and not done:
            if st.button('⏱ Time my study of this chapter (teaches the coach my real pace)', width='stretch', key='w_time'):
                S.start_free(v['id'], c['key'])
                st.rerun()
    if not rated and b.diff_model.ready:
        sim = b.diff_model.similar_rated(v['id'] + ':' + c['key'])
        if sim:
            names = []
            for kk, _ in sim:
                vv = M.find_video(s, kk.split(':')[0])
                cc = M.find_chapter(s, vv, kk.split(':', 1)[1]) if vv else None
                if cc:
                    names.append(f"{cc['title']} ({['', '😀', '😐', '😵'][(vv.get('rate') or {}).get(cc['key'], 2) or 2]})")
            if names:
                st.caption('🤖 Difficulty predicted from chapters you rated that look similar: ' + ', '.join(names))
    doubts_box(v, c, to, frm)
    whole = len(chs) == 1
    P.autosave_notes()
    note = st.container(key=f"cbnote_w_{v['id']}_{c['key']}").text_area(
        f"📝 My notes for {'this video' if whole else c['title']}", value=(v.get('notes') or {}).get(c['key'], ''), height=130,
        key=f"note_{v['id']}_{c['key']}", placeholder='Key points, doubts, code to try… (saved as you type)')
    if note != (v.get('notes') or {}).get(c['key'], ''):
        first = not (v.get('notes') or {}).get(c['key'])
        if note.strip():
            v.setdefault('notes', {})[c['key']] = note
        else:
            (v.get('notes') or {}).pop(c['key'], None)
        S.save('📝 Notes saved' if first else None)      # it saves every pause in typing: one toast is enough
    n_cards = len(M.cards_for(s, v, c['key']))
    with st.expander('🃏 Flashcards for this chapter' + (f' ({n_cards})' if n_cards else '')):
        W.cards_panel(v, c, f"wcards_{v['id']}_{c['key']}", note)
    W.quiz_panel(v, c, chs, note)
    if whole and not v.get('chapters') and (v.get('duration') or 0) > 1800:
        x1, x2 = st.columns([3, 2], vertical_alignment='center')
        x1.caption('This lecture has no chapters. Split it into equal parts, or get the real chapters with the 📥 bookmark in 📚 Courses.')
        mins = (s.get('py') or {}).get('split') or 20
        if x2.button(f'✂️ Split into {mins}-min parts', key=f"wsplit_{v['id']}", width='stretch'):
            Y.split_lectures([v], mins)
            S.select_unit(v['id'], '0', 0)
            S.save('✂️ Split into parts' + S.name_parts([v]))
            st.rerun()


def doubts_box(v, c, to, frm):
    """❓ Confusing moments in this chapter (like the website): jump back to each one, say what was confusing, clear or delete it."""
    ds = M.doubts_in(v, c)
    still = [d for d in ds if not d.get('ok')]
    with st.expander('❓ Confusing moments in this chapter' + (f' ({len(still)})' if still else ''), expanded=bool(still)):
        if not ds:
            st.caption("Press **❓** under the video the moment something doesn't click. It shows up here so you can come back to it.")
            return
        rows = st.container(key='w_doubts')
        seen = set()
        for d in still + [d for d in ds if d.get('ok')]:
            kid = d.get('id') or f"t{d.get('t')}"              # marks from older versions have no id: their time is just as steady
            while kid in seen:
                kid += '+'
            seen.add(kid)
            key = f"{v['id']}_{c['key']}_{kid}"
            rel = max(0, (d.get('t') or 0) - c['start'])
            a, b, x, y = rows.columns([2, 8, 1.3, 1.3], vertical_alignment='center')
            if a.button(f"⏱ {M.fmt(rel)}", key=f'dq_go_{key}', help='Jump back to this moment', width='stretch'):
                keep = to if (to and (frm or 0) <= rel <= to) else None
                S.select_unit(v['id'], c['key'], max(0, int(rel) - 5), keep, play=True)
                st.rerun()
            note = b.text_input('What was confusing?', value=M.doubt_note(d), key=f'dq_note_{key}', label_visibility='collapsed',
                                placeholder='What was confusing? (Enter to save)', disabled=bool(d.get('ok')))
            if note.strip() != M.doubt_note(d):
                d['note'] = note.strip()[:200]
                d.pop('q', None)
                S.save('📝 Saved')
            if x.button('↩' if d.get('ok') else '✓', key=f'dq_ok_{key}', width='stretch',
                        help='Put it back in the queue' if d.get('ok') else 'It makes sense now: clear it'):
                d['ok'] = 0 if d.get('ok') else int(S.now_ts() * 1000)
                S.save('✓ Cleared. Nice!' if d['ok'] else '↩ Back in the queue')
                st.rerun()
            if y.button('🗑', key=f'dq_del_{key}', width='stretch', help='Delete this mark'):
                v['doubts'] = [z for z in v.get('doubts') or [] if z is not d]
                S.save('🗑 Deleted')
                st.rerun()
