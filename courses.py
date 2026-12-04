"""📚 Courses: add lectures and playlists, import your backup, and manage what you have."""
from __future__ import annotations

import json
import time

import streamlit as st

from .. import model as M
from .. import storage as ST
from .. import youtube as Y
from . import state as S


def page():
    s = S.store()
    st.title('📚 Courses')
    add_section(s)
    owners = M.owners(s)
    if not owners:
        return
    st.subheader(f'Your courses ({len(owners)})')
    for o in owners:
        p = M.owner_progress(s, o)
        key = M.owner_key(o)
        with st.container(border=True):
            a, b = st.columns([7, 3], vertical_alignment='center')
            n_lec = len(M.owner_videos(s, o))
            a.markdown(f"**{'📚' if M.is_course(o) else '🎬'} {o['title']}**  \n{n_lec} lecture{'s' if n_lec != 1 else ''} · {p['done']}/{p['total']} parts · {M.fmt_dur(p['left'])} left")
            a.progress(p['done'] / p['total'] if p['total'] else 0)
            if b.button('▶ Continue' if p['done'] else '▶ Start', key=f'go_{key}', type='primary', width='stretch'):
                v = next((x for x in M.owner_videos(s, o) if any(not x['done'].get(c['key']) for c in M.chapters(s, x))), M.owner_videos(s, o)[0])
                c = next((c for c in M.chapters(s, v) if not v['done'].get(c['key'])), M.chapters(s, v)[0])
                S.select_unit(v['id'], c['key'], int(M.reach_of(v, c)))
                st.switch_page(st.session_state.pages['watch'])
            with st.expander('✂️ Chapters, rename, delete'):
                vids = M.owner_videos(s, o)
                vi = st.selectbox('Lecture', range(len(vids)), format_func=lambda i: f'L{i + 1} · {vids[i]["title"]}', key=f'ed_l_{key}') if len(vids) > 1 else 0
                v = vids[vi]
                txt = st.text_area('Chapters (one per line, like "12:30 Pointers")', Y.chapters_to_text(v.get('chapters') or []), key=f'ed_c_{v["id"]}', height=150)
                dur = st.text_input('Length (like 1:05:00), if YouTube did not give one', M.fmt(v['duration']) if v.get('duration') else '', key=f'ed_d_{v["id"]}')
                title = st.text_input('Name', o['title'], key=f'ed_t_{key}')
                c1, c2 = st.columns(2)
                if c1.button('💾 Save', key=f'ed_s_{key}', width='stretch'):
                    v['chapters'] = Y.parse_chapters(txt)
                    d = Y.to_sec(dur)
                    if d:
                        v['duration'] = d
                    o['title'] = title.strip() or o['title']
                    S.save('Saved')
                    st.rerun()
                if c2.button('🗑 Delete', key=f'ed_x_{key}', width='stretch'):
                    st.session_state[f'confirm_{key}'] = True
                if st.session_state.get(f'confirm_{key}'):
                    st.warning(f"Delete **{o['title']}** with its notes and progress?")
                    if st.button('Yes, delete it', key=f'ed_y_{key}', type='primary'):
                        ids = {x['id'] for x in M.owner_videos(s, o)}
                        s['videos'] = [x for x in s['videos'] if x['id'] not in ids]
                        if M.is_course(o):
                            s['courses'] = [c for c in s['courses'] if c['id'] != o['id']]
                        S.save('Deleted')
                        st.rerun()


def add_section(s):
    with st.container(border=True):
        st.markdown('**+ Add a YouTube lecture or a whole playlist**')
        url = st.text_input('Link', placeholder='https://www.youtube.com/playlist?list=… or a video link', label_visibility='collapsed', key='add_url')
        c1, c2 = st.columns([3, 2], vertical_alignment='center')
        chs = c1.checkbox('Get the chapters of every lecture (slower for big playlists)', value=True, key='add_chs')
        if c2.button('➕ Add', type='primary', width='stretch', disabled=not url):
            bar = st.progress(0.0, text='Asking YouTube…')
            try:
                data = Y.fetch(url, with_chapters=chs, progress=lambda i, n: bar.progress(i / n, text=f'Getting chapters {i}/{n}…'))
                res = Y.import_lectures(s, data)
                S.save(f"Added {res['course']['title'] if res['course'] else res['videos'][0]['title']}: {len(res['videos'])} lecture(s), {res['chapters']} chapters")
                bar.empty()
                st.rerun()
            except Exception as e:
                bar.empty()
                st.error(f"Couldn't get that from YouTube ({str(e)[:160]}). You can add it by hand below.")
        with st.expander('✍️ Add by hand (title, link, length, chapters)'):
            t = st.text_input('Title', key='man_t')
            u = st.text_input('YouTube link', key='man_u')
            d = st.text_input('Length (like 2:38:00)', key='man_d')
            c = st.text_area('Chapters, one per line ("0:00 Intro", "12:30 Pointers"). Leave empty to play it whole.', key='man_c')
            if st.button('Add this video', key='man_go'):
                vid = Y.yt_id(u)
                if not vid:
                    st.error("That doesn't look like a YouTube link")
                else:
                    Y.import_lectures(s, {'p': None, 'v': [{'y': vid, 't': t or 'Untitled video', 'd': Y.to_sec(d) or 0, 'c': [[x['start'], x['title']] for x in Y.parse_chapters(c)]}]})
                    S.save('Added')
                    st.rerun()
        c1, c2 = st.columns(2)
        up = c1.file_uploader('⬆️ Import a ChapterBox backup (.json)', type=['json'], key='imp')
        if up is not None and st.session_state.get('imp_done') != up.file_id:
            try:
                added, updated = ST.merge_backup(s, json.loads(up.getvalue().decode('utf-8')))
                M.ensure(s)
                st.session_state.imp_done = up.file_id
                S.save(f'Imported: {added} new, {updated} updated')
                st.rerun()
            except Exception as e:
                st.error(f"That file isn't a ChapterBox backup ({e})")
        c2.download_button('⬇️ Download backup (works on the website too)', ST.export_backup(s), file_name=f"chapterbox-backup-{time.strftime('%Y-%m-%d')}.json",
                           mime='application/json', width='stretch')
