"""▶ Watch: one chapter at a time, with notes, ratings and the predicted difficulty."""
from __future__ import annotations

import streamlit as st

from .. import coach as C
from .. import model as M
from .. import youtube as Y
from . import state as S
from . import widgets as W

LEVEL = lambda sc: ('🟢 Easy', '🟡 Medium', '🔴 Hard')[0 if sc < 2.3 else 1 if sc < 3.5 else 2]


def _current(s):
    w = st.session_state.get('watch')
    if w:
        v = M.find_video(s, w['vid'])
        c = M.find_chapter(s, v, w['key']) if v else None
        if c:
            return v, c, w.get('from', 0), w.get('to')
    v = M.find_video(s, s.get('currentId')) if s.get('currentId') else None
    if not v and s['videos']:
        v = s['videos'][0]
    if not v:
        return None, None, 0, None
    c = next((c for c in M.chapters(s, v) if not v['done'].get(c['key'])), M.chapters(s, v)[0])
    return v, c, int(M.reach_of(v, c)), None


def page():
    s = S.store()
    W.running_bar()
    W.rating_box()
    v, c, frm, to = _current(s)
    if not v:
        st.info('Nothing to watch yet. Add a lecture in 📚 Courses.')
        return
    owners = M.owners(s)
    keys = [M.owner_key(o) for o in owners]
    o = M.owner_of(s, v)
    col1, col2 = st.columns(2)
    ok = col1.selectbox('Course', keys, index=keys.index(M.owner_key(o)), format_func=lambda k: M.find_owner(s, k)['title'], key=f'w_course_{M.owner_key(o)}')
    if ok != M.owner_key(o):     # switched course: open its next unfinished chapter
        o2 = M.find_owner(s, ok)
        nv = next((x for x in M.owner_videos(s, o2) if any(not x['done'].get(ch['key']) for ch in M.chapters(s, x))), M.owner_videos(s, o2)[0])
        nc = next((ch for ch in M.chapters(s, nv) if not nv['done'].get(ch['key'])), M.chapters(s, nv)[0])
        S.select_unit(nv['id'], nc['key'], int(M.reach_of(nv, nc)))
        st.rerun()
    vids = M.owner_videos(s, o)
    if len(vids) > 1:
        vi = col2.selectbox('Lecture', range(len(vids)), index=vids.index(v), format_func=lambda i: f'L{i + 1} · {vids[i]["title"]}', key=f'w_lec_{v["id"]}')
        if vids[vi] is not v:
            nv = vids[vi]
            nc = next((ch for ch in M.chapters(s, nv) if not nv['done'].get(ch['key'])), M.chapters(s, nv)[0])
            S.select_unit(nv['id'], nc['key'], int(M.reach_of(nv, nc)))
            st.rerun()
    if s.get('currentId') != v['id']:
        s['currentId'] = v['id']
    chs = M.chapters(s, v)
    b = S.brain()
    st.subheader(f"{c['idx'] + 1}. {c['title']}" if len(chs) > 1 else v['title'])
    full = M.chapter_len(v, c)
    start = c['start'] + (frm or 0)
    end = c['start'] + to if to else (c['end'] or None)
    sc = b.difficulty(s, v, c)
    rated = (v.get('rate') or {}).get(c['key'])
    st.caption(f"Part {c['idx'] + 1} of {len(chs)} · {M.fmt(full)} long" + (f" · playing {M.fmt(frm or 0)}–{M.fmt(to)}" if to else '') +
               f" · {LEVEL(sc)}{'' if rated else ' (predicted)' if b.diff_model.ready else ''}")
    st.iframe(Y.embed_url(v['ytId'], start, end), height=420)
    st.caption(f"The video stops by itself at the end of this {'part' if to else 'chapter'}. [Open on YouTube]({Y.watch_url(v['ytId'], start)})")
    run = S.running()
    a1, a2, a3, a4 = st.columns(4)
    done = bool(v['done'].get(c['key']))
    if run is None and not done:
        if a1.button('▶ Start studying', type='primary', width='stretch', help='Times your study, so your real pace can be learned'):
            S.start_free(v['id'], c['key'])
            st.rerun()
    elif run is None and done:
        a1.button('✓ Done', disabled=True, width='stretch')
    if a2.button('Mark not done' if done else '✓ Mark done', width='stretch', disabled=run is not None):
        S.mark_done(v, c, not done)
        st.rerun()
    if a3.button('⏮ Prev', width='stretch', disabled=c['idx'] == 0):
        p = chs[c['idx'] - 1]
        S.select_unit(v['id'], p['key'], 0)
        st.rerun()
    nxt = chs[c['idx'] + 1] if c['idx'] < len(chs) - 1 else None
    nlec = None
    if not nxt and M.course_of(s, v):
        cv = M.course_videos(s, M.course_of(s, v))
        nlec = cv[cv.index(v) + 1] if cv.index(v) < len(cv) - 1 else None
    if a4.button('Next ⏭' if nxt or not nlec else 'Next lecture ⏭', width='stretch', disabled=not (nxt or nlec)):
        if nxt:
            S.select_unit(v['id'], nxt['key'], int(M.reach_of(v, nxt)))
        else:
            S.select_unit(nlec['id'], M.chapters(s, nlec)[0]['key'], 0)
        st.rerun()
    r1, r2 = st.columns([3, 2], vertical_alignment='center')
    with r1:
        choice = st.segmented_control('How hard was it for you?', ['😀 Easy', '😐 OK', '😵 Hard'], default=None if not rated else ['😀 Easy', '😐 OK', '😵 Hard'][rated - 1],
                                      key=f"rate_{v['id']}_{c['key']}_{rated or 0}")
        if choice and (['😀 Easy', '😐 OK', '😵 Hard'].index(choice) + 1) != rated:
            S.rate(v, c, ['😀 Easy', '😐 OK', '😵 Hard'].index(choice) + 1)
            st.rerun()
    with r2:
        star = bool((v.get('stars') or {}).get(c['key']))
        if st.button('⭐ In my revise list' if star else '☆ Revise later', width='stretch'):
            v.setdefault('stars', {})
            if star:
                v['stars'].pop(c['key'], None)
            else:
                v['stars'][c['key']] = True
            S.save()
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
                st.caption('🤖 Predicted from chapters you rated that look similar: ' + ', '.join(names))
    whole = len(chs) == 1
    note = st.text_area(f"📝 My notes for {'this video' if whole else c['title']} (saved when you click outside the box)", value=(v.get('notes') or {}).get(c['key'], ''), height=140,
                        key=f"note_{v['id']}_{c['key']}", placeholder='Key points, doubts, code to try… Write [2:15] to remember a moment.')
    if note != (v.get('notes') or {}).get(c['key'], ''):
        if note.strip():
            v.setdefault('notes', {})[c['key']] = note
        else:
            (v.get('notes') or {}).pop(c['key'], None)
        S.save('📝 Notes saved')
    if whole:
        if not v.get('chapters') and (v.get('duration') or 0) > 1800:
            a, b = st.columns([3, 2], vertical_alignment='center')
            a.caption('This lecture has no chapters. Split it into equal parts, or get the real chapters with the 📥 bookmark in 📚 Courses.')
            mins = (s.get('py') or {}).get('split') or 20
            if b.button(f'✂️ Split into {mins}-min parts', key=f"wsplit_{v['id']}", width='stretch'):
                Y.split_lectures([v], mins)
                S.select_unit(v['id'], '0', 0)
                S.save('✂️ Split into parts')
                st.rerun()
        return
    with st.expander(f'All {len(chs)} chapters of this lecture', expanded=False):
        rows = [{'': '✅' if v['done'].get(x['key']) else ('▶' if x['key'] == c['key'] else ''), '#': x['idx'] + 1, 'Chapter': x['title'],
                 'Length': M.fmt(M.chapter_len(v, x)), 'Difficulty': LEVEL(b.difficulty(s, v, x)), 'Notes': '📝' if (v.get('notes') or {}).get(x['key']) else ''} for x in chs]
        ev = st.dataframe(rows, hide_index=True, width='stretch', on_select='rerun', selection_mode='single-row', key=f"chs_{v['id']}_{c['key']}")
        sel = ev.selection.rows if ev and ev.selection else []
        if sel and chs[sel[0]]['key'] != c['key']:
            x = chs[sel[0]]
            S.select_unit(v['id'], x['key'], int(M.reach_of(v, x)))
            st.rerun()
