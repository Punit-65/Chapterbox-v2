"""🔎 Search: one box for your chapter names, your notes and your flashcards."""
from __future__ import annotations

import streamlit as st

from .. import model as M
from .. import search as Q
from . import state as S
from . import widgets as W

FILTERS = {'all': 'Everything', 'chapter': '🎬 Chapters', 'note': '📝 Notes', 'card': '🃏 Flashcards'}


def page():
    s = S.store()
    st.title('🔎 Search')
    q = st.text_input('Search', key='search_q', placeholder='A chapter, a word in your notes, a flashcard…', label_visibility='collapsed')
    f = st.segmented_control('Show', list(FILTERS), default='all', format_func=FILTERS.get, key='search_kind', label_visibility='collapsed') or 'all'
    if not Q.words(q):
        st.caption('Type a few words: every word has to be there, in any order. "newton law" finds "Newton\'s second law".')
        return
    found = Q.search(s, q, None if f == 'all' else {f})
    if not found:
        st.info(f'Nothing found for “{q.strip()}”.')
        return
    st.caption(f"{len(found)}{'+' if len(found) >= 60 else ''} found")
    for i, r in enumerate(found):
        result(s, r, i)


def result(s: dict, r: dict, i: int):
    with st.container(border=True):
        a, b = st.columns([6, 1.4], vertical_alignment='center')
        a.markdown(f"{Q.KINDS[r['kind']]} · **{W.md(r['title'])}**  \n<span style='opacity:.65;font-size:.9em'>{W.md(r['where'])}</span>",
                   unsafe_allow_html=True)
        if b.button('📖 Open' if r['self'] else '▶ Open', key=f"sr_{i}_{r['vid']}_{r['key']}", width='stretch',
                    help='Open it in Self study' if r['self'] else 'Open this chapter on Watch'):
            open_result(s, r)
        if r['kind'] == 'note':
            st.markdown(f"<div style='opacity:.85'>{W.md(r['text'])}</div>", unsafe_allow_html=True)
        elif r['kind'] == 'card':
            with st.expander('Show the answer'):
                st.markdown(W.md(r['a']))


def open_result(s: dict, r: dict):
    if r['self']:
        st.switch_page(st.session_state.pages['self'])
    v = M.find_video(s, r['vid'])
    c = M.find_chapter(s, v, r['key']) if v else None
    if c:
        S.select_unit(v['id'], c['key'], int(M.reach_of(v, c)) if not v['done'].get(c['key']) else 0, play=False)
    st.switch_page(st.session_state.pages['watch'])
