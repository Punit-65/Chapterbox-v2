"""Runs one page of the app inside Streamlit's test runner (the page to open is in session_state['_page'])."""
import streamlit as st

from chapterbox.ui import coach_page, courses, friends_page, home, insights, search_page, self_study, settings_page, watch
from chapterbox.ui import state as S

S.store()
S.catch_up()
S.social()
courses.receive_grab()
want = st.session_state.get('_page', 'home')
funcs = {'home': home.page, 'watch': watch.page, 'self': self_study.page, 'coach': coach_page.page, 'insights': insights.page, 'courses': courses.page, 'search': search_page.page,
         'friends': friends_page.page, 'settings': settings_page.page}
pages = {k: st.Page(f, title=k, url_path=k, default=(k == want)) for k, f in funcs.items()}
st.session_state.pages = pages
st.navigation(list(pages.values()), position='hidden').run()
