"""The website-style watch screen: a chapter player, the chapter list and your playlists (Streamlit components).

Each piece is a small JavaScript component (in assets/) that sends what you do back to Python:
- player: 'ended' (the chapter is over), 'pos' (how far you got), 'nav' (Shift+N / Shift+P), 'confused' (❓)
- chapter list: 'pick', 'done', 'star'
- lecture list: 'lecture'
- 🏠 Home's board (YPT style): 'act' = whatever you tapped ({'t': 'start', 'key': …}, {'t': 'todo_add', 'text': …}, …)
"""
from __future__ import annotations

from pathlib import Path

import streamlit as st

_ASSETS = Path(__file__).parent / 'assets'


def _read(name: str) -> str:
    return (_ASSETS / name).read_text(encoding='utf-8')


_PLAYER = st.components.v2.component('chapterbox_player', js=_read('player.js'), css=_read('player.css'), isolate_styles=False)
_CHAPTERS = st.components.v2.component('chapterbox_chapters', js=_read('chapters.js'), css=_read('chapters.css'), isolate_styles=False)
_LECTURES = st.components.v2.component('chapterbox_lectures', js=_read('lectures.js'), css=_read('lectures.css'), isolate_styles=False)
_TODAY = st.components.v2.component('chapterbox_today', js=_read('today.js'), css=_read('today.css'), isolate_styles=False)


def _noop():
    pass


def thumb(yt: str) -> str:
    return f'https://i.ytimg.com/vi/{yt}/mqdefault.jpg'


def player(data: dict, key: str = 'cb_player'):
    return _PLAYER(key=key, data=data, on_ended_change=_noop, on_pos_change=_noop, on_nav_change=_noop, on_confused_change=_noop)


def chapter_list(data: dict, key: str = 'cb_chapters'):
    return _CHAPTERS(key=key, data=data, on_pick_change=_noop, on_done_change=_noop, on_star_change=_noop)


def lecture_list(data: dict, key: str = 'cb_lectures'):
    return _LECTURES(key=key, data=data, on_lecture_change=_noop)


def today_board(data: dict, key: str = 'cb_today'):
    return _TODAY(key=key, data=data, on_act_change=_noop)
