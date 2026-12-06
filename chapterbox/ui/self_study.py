"""📖 Self study: everything you study without a video. A timer for it (with a gentle 5-minute start), ideas for what
to do with the time, your own material (books, notes, question banks, topic lists) that the coach plans like a course,
flashcards (the website's, with the same spaced repetition), and a log of what you did."""
from __future__ import annotations

import datetime as dt

import pandas as pd
import streamlit as st

from .. import coach as C
from .. import model as M
from . import courses
from . import player as P
from . import state as S
from . import widgets as W

EXAMPLE = """Ch 1 · Units and measurement — 45m
Ch 2 · Motion in a straight line (1h 30m)
Ch 3 · Motion in a plane p. 52-80
Exercise 3.1 questions, 1:15"""


# On a phone Streamlit stacks columns; topic and log rows stay one row (buttons beside the text) like on the website.
ROW_CSS = ('<style>@media (max-width: 640px) {'
           ' [class*="st-key-ss_rows"] [data-testid="stHorizontalBlock"] { flex-wrap: nowrap !important; gap: 6px !important; }'
           ' [class*="st-key-ss_rows"] [data-testid="stColumn"] { min-width: 0 !important; width: auto !important; flex: 0 0 auto !important; }'
           ' [class*="st-key-ss_rows_t"] [data-testid="stColumn"]:nth-child(2), [class*="st-key-ss_rows_l"] [data-testid="stColumn"]:nth-child(1) { flex: 1 1 0 !important; }'
           ' [class*="st-key-ss_rows"] button { padding: 4px 9px !important; min-height: 34px !important; } }</style>')


def page():
    s = S.store()
    k, now = S.today_now()
    P.autosave_notes()
    st.title('📖 Self study')
    st.caption('Everything you study without a video: your books and notes, solving questions, revising, flashcards. It all counts '
               'towards your goal and streak, and the coach plans your own material like a course.')
    W.running_bar()
    W.rating_box()
    if st.session_state.get('fc'):
        review(s, k)
        return
    st.html(ROW_CSS)
    t1, t2, t3, t4 = st.tabs(['⏱ Study now', '📚 My material', f'🃏 Flashcards ({len(M.due_cards(s, k))} due)', '🗒 Log'])
    with t1:
        now_tab(s, k, now)
    with t2:
        material_tab(s, k)
    with t3:
        cards_tab(s, k)
    with t4:
        log_tab(s, k)


# ---------------- ⏱ study now ----------------
def subject_options(s) -> list:
    return [None] + [M.owner_key(o) for o in M.owners(s) if M.owner_progress(s, o)['total']]


def subject_name(s, key) -> str:
    if not key:
        return 'Nothing in particular'
    o = M.find_owner(s, key)
    return (('📖 ' if M.is_self(o) else '📚 ') + o['title']) if o else 'A removed course'


def now_tab(s, k, now):
    sd = s['stats'].get(k) or {}
    week = sum((s['stats'].get(M.add_days(k, -i)) or {}).get('ss', 0) for i in range(7))
    a, b, c = st.columns(3)
    a.metric('Self study today', M.fmt_dur(sd.get('ss', 0)))
    b.metric('Last 7 days', M.fmt_dur(week))
    c.metric('Flashcards due', len(M.due_cards(s, k)))
    if not S.running():
        timer_box(s, k)
    today_box(s, k, now)
    ideas_box(s, k)
    reviews_box(s, k)
    if C.coach_on(s):
        daily_box(s)


def timer_box(s, k):
    with st.container(border=True):
        st.markdown('**⏱ Study on my own**')
        opts = subject_options(s)
        a, b = st.columns(2)
        key = a.selectbox('Subject', opts, format_func=lambda x: subject_name(s, x), key='ss_subject')
        o = M.find_owner(s, key) if key else None
        vid = None
        if M.is_self(o):
            left = [v for v in M.course_videos(s, o) if not v['done'].get('0')]
            if left:
                vid = b.selectbox('Topic', [None] + [v['id'] for v in left], index=1, key=f'ss_topic_{key}',
                                  format_func=lambda i: 'Just the subject' if not i else M.find_video(s, i)['title'])
        kinds = list(M.KINDS)
        default = 'read' if (M.is_self(o) or not key) else 'questions'
        kind = st.segmented_control('What', kinds, format_func=M.KINDS.get, key=f'ss_kind_{key}', default=default, required=True)
        x, y = st.columns(2)
        if x.button('▶ Start', type='primary', key='ss_start', width='stretch'):
            S.start_self(key, kind, vid=vid)
            st.rerun()
        if y.button('🌱 Just 5 minutes', key='ss_start5', width='stretch', help="Can't get going? Promise yourself only 5 minutes. Most of the time you'll keep going."):
            S.start_self(key, kind, goal=300, vid=vid)
            st.rerun()
    with st.expander('➕ Add time you already studied (forgot the timer?)'):
        with st.form('ss_log', clear_on_submit=True, border=False):
            a, b = st.columns(2)
            day = a.date_input('Day', value=M.parse_day(k), min_value=M.parse_day(M.add_days(k, -6)), max_value=M.parse_day(k), format='DD/MM/YYYY')
            mins = b.number_input('Minutes', 5, 600, value=30, step=5)
            c, d = st.columns(2)
            key = c.selectbox('Subject', subject_options(s), format_func=lambda x: subject_name(s, x))
            kind = d.selectbox('What you did', list(M.KINDS), format_func=M.KINDS.get)
            note = st.text_input('Note (optional)', placeholder='e.g. read chapter 4, made a summary')
            if st.form_submit_button('➕ Add it', type='primary'):
                S.log_self(M.day_key(day), mins, key, kind, note)
                st.rerun()


def today_box(s, k, now):
    """The self-study, practice and review blocks the coach planned for today."""
    if not C.coach_on(s):
        return
    t = S.plan_today()
    mine = [x for x in t['sessions'] if S.page_for(x) == 'self']
    if not mine:
        return
    with st.container(border=True):
        st.markdown("**🧭 Today's plan for this page**")
        run = S.running()
        first = True                                                     # only the next one gets the big button
        for x in mine:
            state = C.session_state(s, x, t, now)
            big, first = first and state in ('now', 'next'), first and state not in ('now', 'next')
            a, b = st.columns([7, 3], vertical_alignment='center')
            tag = {'done': '✅ ', 'missed': '⚠️ ', 'now': '▶ '}.get(state, '')
            a.markdown(f"{tag}**{M.fmt_clock(x['a'])} – {M.fmt_clock(x['b'])}** · {W.md(C.session_name(s, x))}  \n"
                       f"<span style='font-size:13px;opacity:.8'>{W.md(C.session_what(s, x))}</span>", unsafe_allow_html=True)
            if run and run['id'] == x['id']:
                b.markdown('⏱ **studying**')
            elif state != 'done' and not run and b.button('▶ Start', key=f"ss_go_{x['id']}", type='primary' if big else 'secondary', width='stretch'):
                S.start_session(x['id'])
                st.rerun()


def ideas_box(s, k):
    ideas = C.self_ideas(s, k)
    if not ideas:
        return
    with st.container(border=True):
        st.markdown('**💡 Ideas for your self-study time**')
        busy = bool(S.running())
        for i, it in enumerate(ideas):
            a, b = st.columns([8, 3], vertical_alignment='center')
            a.markdown(f"{it['icon']} {it['text']}")
            what = it['what']
            label = {'doubt': '▶ Watch it', 'reviews': '↓ Reviews', 'cards': '▶ Review', 'practice': '⏱ Start', 'chapter': '▶ Open', 'topic': '⏱ Study'}[what[0]]
            if what[0] == 'reviews':
                b.caption('below ↓')
                continue
            if what[0] in ('practice', 'topic') and busy:
                continue
            if b.button(label, key=f'ss_idea_{i}', width='stretch'):
                if what[0] == 'doubt':
                    S.select_unit(what[1], what[2], max(0, int(what[3]) - 5))
                    st.switch_page(st.session_state.pages['watch'])
                elif what[0] == 'chapter':
                    v = M.find_video(s, what[1])
                    if M.is_self(v):          # a topic of your own material: revise it with the timer on
                        S.start_self(M.owner_key(M.owner_of(s, v)), 'revise', vid=v['id'])
                    else:
                        S.select_unit(what[1], what[2], 0)
                        st.switch_page(st.session_state.pages['watch'])
                elif what[0] == 'cards':
                    W.start_review([x['id'] for x in M.due_cards(s, k)])
                elif what[0] == 'practice':
                    S.start_self(what[1], 'questions')
                elif what[0] == 'topic':
                    v = M.find_video(s, what[1])
                    S.start_self(M.owner_key(M.owner_of(s, v)), 'read', vid=v['id'])
                st.rerun()


def reviews_box(s, k):
    due = M.due_reviews(s, k)
    if not due:
        return
    with st.container(border=True):
        st.markdown(f"**🔁 {len(due)} review{'s' if len(due) > 1 else ''} due**: read your notes on it, or skim it at 2×. Did you remember it?")
        for i, (v, c, r) in enumerate(due[:15]):
            a, b, d = st.columns([8, 2, 2], vertical_alignment='center')
            o = M.owner_of(s, v)
            note = (v.get('notes') or {}).get(c['key'], '')
            title = c['title'] if len(M.chapters(s, v)) > 1 else v['title']
            a.markdown(f"**{W.md(title)}** · {W.md(o['title'])}" + (f"  \n📝 {W.md(note[:120])}" if note else ''))
            if b.button('✓ Yes', key=f'ss_rok{i}', width='stretch', help='Remembered: it comes back later'):
                res = M.reviewed(v, c['key'], True, k)
                S.save('🏆 Learned for good' if res == 'done' else f'✓ Next review in {res} days')
                st.rerun()
            if d.button('↺ Again', key=f'ss_rno{i}', width='stretch', help="Didn't remember: it comes back tomorrow"):
                M.reviewed(v, c['key'], False, k)
                S.save('↺ It comes back tomorrow')
                st.rerun()


def daily_box(s):
    """📖 The daily self-study time the coach plans (also in 🧭 Coach → ⚙ Settings → Study time)."""
    cfg = C.cfg_of(s)
    with st.expander('⚙️ Daily self-study time' + (f" · {M.fmt_min(cfg['self'])} a day" if cfg['self'] else ' · off')):
        st.caption('The coach keeps this much of each study day for your own study and tells you what to do with it. It comes out of your daily study time.')
        with st.form('ss_daily', border=False):
            a, b = st.columns(2)
            opts = sorted(set([0, 15, 20, 30, 45, 60, 90, 120, cfg['self']]))
            mins = a.selectbox('A day', opts, index=opts.index(cfg['self']), format_func=lambda x: 'none' if not x else M.fmt_min(x))
            when = b.segmented_control('When', ['last', 'first'], default=cfg['selfWhen'], required=True,
                                       format_func={'last': 'After my lectures', 'first': 'First thing'}.get)
            days = st.pills('On', [M.DAYS[d] for d in M.WEEK], selection_mode='multi', default=[M.DAYS[d] for d in M.WEEK if d in cfg['selfDays']])
            if st.form_submit_button('💾 Save', type='primary'):
                co = s['settings'].setdefault('coach', {})
                co['selfMin'], co['selfWhen'] = int(mins), when or 'last'
                co['selfDays'] = sorted(M.DAYS.index(d) for d in days or []) or [0, 1, 2, 3, 4, 5, 6]
                S.plan_today(force=True)
                S.save('📖 Saved. Your plan has your self-study time now' if mins else 'Saved: no daily self-study time')
                st.rerun()


# ---------------- 📚 my material ----------------
def material_tab(s, k):
    mats = M.materials(s)
    add_box(s, k, expanded=not mats)
    if not mats:
        return
    for o in mats:
        material_box(s, k, o)


def add_box(s, k, expanded=False):
    with st.expander('➕ Add your own material: a book, notes, a question bank or a list of topics', expanded=expanded):
        st.caption('One topic per line. Add how long it takes you if you know (45m, 1h 30m, 1:15), or the pages (p. 12-40). '
                   'The coach plans it like a course, and learns from your timed study how good your estimates are.')
        a, b = st.columns([3, 2])
        title = a.text_input('Name', placeholder='e.g. NCERT Physics Part 1', key='ss_m_title')
        mtype = b.selectbox('Type', list(M.MATERIAL_TYPES), format_func=M.MATERIAL_TYPES.get, key='ss_m_type')
        text = st.text_area('Topics, one per line', placeholder=EXAMPLE, height=150, key='ss_m_topics')
        c, d, e = st.columns(3)
        dflt = c.number_input('Minutes for a topic without a time', 5, 600, value=45, step=5, key='ss_m_min')
        per = d.number_input('Minutes per page (for lines with pages)', 0.0, 30.0, value=4.0 if mtype == 'book' else 0.0, step=0.5, key=f'ss_m_pp_{mtype}')
        due = e.date_input('Finish by (optional)', value=None, min_value=M.parse_day(k), format='DD/MM/YYYY', key='ss_m_due')
        topics = M.parse_topics(text, int(dflt), per or None)
        if topics:
            st.caption(f"{len(topics)} topic{'s' if len(topics) > 1 else ''} · about {M.fmt_dur(sum(t['min'] for t in topics) * 60)} in all")
            st.dataframe(pd.DataFrame([{'Topic': t['title'], 'Minutes': t['min'], 'Pages': t['pages']} for t in topics]), hide_index=True,
                         width='stretch', height=min(36 * (len(topics) + 1) + 3, 260))
        if st.button('➕ Add it', type='primary', key='ss_m_add', disabled=not (title.strip() and topics)):
            o = M.new_material(s, title.strip(), mtype, topics, int(S.now_ts() * 1000))
            if due:
                subs = s['settings'].setdefault('coach', {}).setdefault('subjects', {})
                subs[M.owner_key(o)] = {**subs.get(M.owner_key(o), {}), 'due': M.day_key(due)}
            for key in ('ss_m_title', 'ss_m_topics', 'ss_m_due'):
                st.session_state.pop(key, None)
            if C.coach_on(s):
                S.plan_today(force=True)
            S.save(f"📖 Added {o['title']}" + (': the coach plans it from now' if C.coach_on(s) else ''))
            st.rerun()


def material_box(s, k, o):
    key = M.owner_key(o)
    vids = M.course_videos(s, o)
    p = M.owner_progress(s, o)
    nxt = next((v for v in vids if not v['done'].get('0')), None)
    sub = C.sub_of(s, C.cfg_of(s), o)
    with st.container(border=True):
        a, b = st.columns([7, 3], vertical_alignment='center')
        a.markdown(f"**{M.MATERIAL_TYPES.get(o.get('type'), '📖')[:2]} {W.md(o['title'])}**  \n{p['done']}/{p['total']} topics · "
                   f"{M.fmt_dur(p['left'])} left" + (f" · finish by {M.fmt_day(sub['due'])}" if sub['due'] else ''))
        busy = bool(S.running())
        if nxt and not busy and b.button('⏱ Study next', key=f'ss_next_{key}', type='primary', width='stretch', help=nxt['title']):
            S.start_self(key, 'read', vid=nxt['id'])
            st.rerun()
        st.progress(p['done'] / p['total'] if p['total'] else 0.0)
        with st.expander('Topics'), st.container(key=f"ss_rows_t_{o['id']}"):
            for v in vids:
                topic_row(s, k, o, v, busy)
        with st.expander('✏️ Edit'):
            edit_box(s, k, o, vids)


def topic_row(s, k, o, v, busy):
    c = M.chapters(s, v)[0]
    done = bool(v['done'].get('0'))
    a, b, c3, d = st.columns([1, 8, 2, 2], vertical_alignment='center')
    if a.button('✓' if not done else '↩', key=f"ss_t_done_{v['id']}", help='Mark done' if not done else 'Not done after all'):
        S.mark_done(v, c, not done)
        st.rerun()
    meta = M.fmt_dur(v.get('duration') or 0) + (f" · {v['pages']}" if v.get('pages') else '')
    part = M.reach_of(v, c)
    if part and not done:
        meta += f" · {round(100 * part / max(1, M.chapter_len(v, c)))}% done"
    n_cards = len(M.cards_for(s, v, '0'))
    b.markdown(f"{'~~' if done else ''}{W.md(v['title'])}{'~~' if done else ''}  \n<span style='font-size:12px;opacity:.75'>{meta}"
               f"{' · 📝' if (v.get('notes') or {}).get('0') else ''}{f' · 🃏 {n_cards}' if n_cards else ''}</span>", unsafe_allow_html=True)
    if not done and not busy and c3.button('⏱', key=f"ss_t_go_{v['id']}", help='Study it now (timer)', width='stretch'):
        S.start_self(M.owner_key(o), 'read', vid=v['id'])
        st.rerun()
    with d.popover('📝', help='Notes and flashcards', width='stretch'):
        note = st.container(key=f"cbnote_ss_{v['id']}").text_area(
            'Notes', value=(v.get('notes') or {}).get('0', ''), key=f"ss_t_note_{v['id']}", height=120,
            placeholder='Your notes, saved as you type. Lines like "Q: …" + "A: …" or "term :: meaning" can become flashcards.')
        if note != (v.get('notes') or {}).get('0', ''):
            first = not (v.get('notes') or {}).get('0')
            v.setdefault('notes', {})['0'] = note
            S.save('📝 Saved' if first else None)
        st.markdown('**🃏 Flashcards**')
        W.cards_panel(v, c, f"ss_t_cards_{v['id']}", note)


def edit_box(s, k, o, vids):
    key = M.owner_key(o)
    a, b = st.columns([3, 2])
    title = a.text_input('Name', value=o['title'], key=f'ss_e_title_{key}')
    types = list(M.MATERIAL_TYPES)
    mtype = b.selectbox('Type', types, index=types.index(o.get('type')) if o.get('type') in types else len(types) - 1,
                        format_func=M.MATERIAL_TYPES.get, key=f'ss_e_type_{key}')
    st.caption('Change, add (last row) or delete topics (select a row, then 🗑).')
    df = pd.DataFrame([{'id': v['id'], 'Done': bool(v['done'].get('0')), 'Topic': v['title'], 'Minutes': int((v.get('duration') or 0) // 60),
                        'Pages': v.get('pages', '')} for v in vids])
    if df.empty:
        df = pd.DataFrame(columns=['id', 'Done', 'Topic', 'Minutes', 'Pages'])
    ed = st.data_editor(df, key=f'ss_e_rows_{key}', num_rows='dynamic', hide_index=True, width='stretch',
                        column_config={'id': None, 'Done': st.column_config.CheckboxColumn('✓', width='small'),
                                       'Topic': st.column_config.TextColumn('Topic', default='', width='large'),
                                       'Minutes': st.column_config.NumberColumn('Minutes', min_value=5, max_value=600, step=5, default=45),
                                       'Pages': st.column_config.TextColumn('Pages', default='')})
    x, y = st.columns(2)
    if x.button('💾 Save changes', key=f'ss_e_save_{key}', type='primary', width='stretch'):
        rows = [{'id': r.get('id') if isinstance(r.get('id'), str) else None, 'done': r.get('Done') in (True, 1), 'title': r.get('Topic') if isinstance(r.get('Topic'), str) else '',
                 'min': int(r.get('Minutes') or 45) if pd.notna(r.get('Minutes')) else 45, 'pages': (r.get('Pages') or '') if isinstance(r.get('Pages'), str) else ''}
                for r in ed.to_dict('records')]
        o['title'], o['type'] = (title.strip() or o['title'])[:120], mtype
        res = M.update_material(s, o, rows, int(S.now_ts() * 1000))
        if C.coach_on(s):
            S.plan_today(force=True)
        S.save('💾 Saved' + (f" · {res['added']} added" if res['added'] else '') + (f" · {res['removed']} removed" if res['removed'] else ''))
        st.rerun()
    if y.button('🗑 Delete this material', key=f'ss_e_del_{key}', width='stretch'):
        st.session_state[f'ss_e_sure_{key}'] = True
    if st.session_state.get(f'ss_e_sure_{key}'):
        st.warning(f"Delete **{W.md(o['title'])}** and its topics? Your study time stays in your history.")
        if st.button('Yes, delete it', key=f'ss_e_yes_{key}', type='primary'):
            st.session_state.pop(f'ss_e_sure_{key}', None)
            courses.delete_owner(s, o)
            S.save('🗑 Deleted')
            st.rerun()


# ---------------- 🃏 flashcards ----------------
def cards_tab(s, k):
    ids = {v['id'] for v in s['videos']}
    all_cards = [x for x in s.get('cards') or [] if isinstance(x, dict) and x.get('v') in ids]
    due = M.due_cards(s, k)
    st.caption('Questions you answer from memory: the best way to make something stick. Good answers come back later and later, '
               'missed ones tomorrow (the same schedule as the website, so your cards work in both).')
    a, b, c = st.columns(3)
    if a.button(f'▶ Review {len(due)} due', type='primary', disabled=not due, width='stretch', key='ss_fc_due'):
        W.start_review([x['id'] for x in due])
        st.rerun()
    if b.button(f'Practise all ({len(all_cards)})', disabled=not all_cards, width='stretch', key='ss_fc_all'):
        W.start_review([x['id'] for x in all_cards])
        st.rerun()
    c.download_button('⬇️ For Anki (CSV)', M.cards_csv(s), file_name='chapterbox-flashcards.csv', mime='text/csv', disabled=not all_cards,
                      width='stretch', key='ss_fc_csv')
    if not all_cards:
        st.info('No flashcards yet. Make them under any chapter on ▶ Watch (🃏 under your notes) or any topic in 📚 My material (📝). '
                'Write "Q: …" and "A: …" lines, or "term :: meaning", in your notes and turn them into cards in one click.')
        return
    by: dict[str, list] = {}
    for x in all_cards:
        v = M.find_video(s, x['v'])
        by.setdefault(M.owner_key(M.owner_of(s, v)), []).append(x)
    rows = [{'Subject': subject_name(s, key), 'Cards': len(xs), 'Due': sum(1 for x in xs if (x.get('due') or '') <= k),
             'Next due': min((x.get('due') or k) for x in xs)} for key, xs in by.items()]
    st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch')


def review(s, k):
    """Going through flashcards: the question, then the answer, then how well you knew it (1 again … 4 easy)."""
    fc = st.session_state.fc
    byid = {x['id']: x for x in s.get('cards') or [] if isinstance(x, dict)}
    q = [i for i in fc['q'] if i in byid]
    if fc['i'] >= len(q):
        n = fc['n']
        st.session_state.fc = None
        st.toast(f"🃏 Done! {n} card{'s' if n != 1 else ''} reviewed")
        st.rerun()
    x = byid[q[fc['i']]]
    v = M.find_video(s, x['v'])
    c = M.find_chapter(s, v, x['k']) if v else None
    with st.container(border=True):
        a, b = st.columns([6, 2], vertical_alignment='center')
        a.markdown(f"**🃏 Flashcards** · {fc['i'] + 1} / {len(q)}")
        if b.button('Stop', key='fc_stop', width='stretch'):
            n = fc['n']
            st.session_state.fc = None
            if n:
                st.toast(f"🃏 {n} card{'s' if n != 1 else ''} reviewed")
            st.rerun()
        st.markdown(f"### {W.md(x['q'])}")
        where = (W.md(M.owner_of(s, v)['title']) + (f" · {W.md(c['title'])}" if c and len(M.chapters(s, v)) > 1 else f" · {W.md(v['title'])}" if M.is_course(M.owner_of(s, v)) else '')) if v else ''
        st.caption(where)
        if not fc['flip']:
            if st.button('Show the answer', type='primary', key='fc_flip', width='stretch'):
                fc['flip'] = True
                st.rerun()
            return
        st.divider()
        st.markdown(W.md(x['a']).replace('\n', '  \n'))
        cols = st.columns(4)
        for col, (gr, label) in zip(cols, [(1, '↺ Again'), (2, '😬 Hard'), (3, '🙂 Good'), (4, '😎 Easy')]):
            iv = M.next_iv(x, gr)
            sub = 'tomorrow' if gr == 1 else f"{iv} day{'s' if iv > 1 else ''}"
            if col.button(f'{label} · {sub}', key=f'fc_g{gr}', type='primary' if gr == 3 else 'secondary', width='stretch'):
                M.grade_card(x, gr, k)
                fc['n'] += 1
                if gr == 1 and fc['again'].get(x['id'], 0) < 2:      # missed: once more at the end (twice at most)
                    fc['again'][x['id']] = fc['again'].get(x['id'], 0) + 1
                    fc['q'].append(x['id'])
                fc['i'] += 1
                fc['flip'] = False
                S.save()
                st.rerun()
        if v and c and not M.is_self(v) and st.button('▶ Watch this part', key='fc_watch'):
            st.session_state.fc = None
            S.select_unit(v['id'], c['key'], 0)
            st.switch_page(st.session_state.pages['watch'])


# ---------------- 🗒 log ----------------
def log_tab(s, k):
    since = M.add_days(k, -13)
    recs = sorted([x for x in s['py']['sessions'] if x.get('self') and (x.get('day') or '') >= since],
                  key=lambda x: (x.get('day') or '', x.get('start') or 0), reverse=True)
    week = [s['stats'].get(M.add_days(k, -i)) or {} for i in range(7)]
    kinds: dict[str, float] = {}
    for sd in week:
        for kk, secs in (sd.get('sk') or {}).items():
            kinds[kk] = kinds.get(kk, 0) + secs
    if kinds:
        st.markdown('**Last 7 days:** ' + ' · '.join(f"{M.KINDS.get(kk, kk)} {M.fmt_dur(secs)}" for kk, secs in sorted(kinds.items(), key=lambda x: -x[1]) if secs >= 60))
    if not recs:
        st.info('Nothing here yet. Start the ⏱ timer when you study on your own, or add time you already studied.')
        return
    rows = st.container(key='ss_rows_l')
    for x in recs:
        a, b = rows.columns([11, 1], vertical_alignment='center')
        when = M.fmt_day(x['day']) + (f" · {dt.datetime.fromtimestamp(x['start'], M.tz(s)).strftime('%I:%M %p').lstrip('0')}" if x.get('start') else ' · added later')
        what = ('🔁 Reviews' if x.get('rev') else '✍️ Practice' if x.get('prac') else M.KINDS.get(x.get('kind'), '📖 Self study'))
        a.markdown(f"**{M.fmt_dur(x.get('elapsed') or 0)}** · {what}" + (f" · {W.md(subject_name(s, x['s']))}" if x.get('s') else '') +
                   f"  \n<span style='font-size:12px;opacity:.75'>{when}{' · ' + W.md(x['note']) if x.get('note') else ''}</span>", unsafe_allow_html=True)
        if b.button('🗑', key=f"ss_log_del_{x['id']}", help='Remove this entry (its time leaves that day)'):
            S.delete_log(x['id'])
            st.rerun()
