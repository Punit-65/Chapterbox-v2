"""ChapterBox in Python: split long lectures into chapter videos, with a study coach that learns how you study.

Run on your laptop:   streamlit run app.py
Run online for free:  Streamlit Community Cloud (see README.md)
"""
import hmac
import time

import streamlit as st

from chapterbox.ui import coach_page, courses, friends_page, home, insights, self_study, settings_page, watch
from chapterbox.ui import state as S

st.set_page_config(page_title='ChapterBox', page_icon='🎬', layout='wide')


def gate() -> bool:
    """A password for the online app (set auth.password in the secrets). On your laptop there is none."""
    pw = (S.secrets().get('auth') or {}).get('password')
    if not pw or st.session_state.get('authed'):
        return True
    st.title('🎬 ChapterBox')
    with st.form('login'):
        typed = st.text_input('Password', type='password')
        if st.form_submit_button('Open', type='primary'):
            if hmac.compare_digest(typed.encode(), str(pw).encode()):
                st.session_state.authed = True
                st.rerun()
            time.sleep(0.5)                  # guessing passwords one after another gets slow
            st.error('Wrong password')
    return False


if gate():
    S.store()
    courses.receive_grab()
    pages = {
        'home': st.Page(home.page, title='Home', icon='🏠', url_path='home', default=True),
        'watch': st.Page(watch.page, title='Watch', icon='▶️', url_path='watch'),
        'self': st.Page(self_study.page, title='Self study', icon='📖', url_path='self-study'),
        'coach': st.Page(coach_page.page, title='Coach', icon='🧭', url_path='coach'),
        'insights': st.Page(insights.page, title='Insights', icon='🤖', url_path='insights'),
        'courses': st.Page(courses.page, title='Courses', icon='📚', url_path='courses'),
        'friends': st.Page(friends_page.page, title='Friends', icon='👥', url_path='friends'),
        'settings': st.Page(settings_page.page, title='Settings', icon='⚙️', url_path='settings'),
    }
    st.session_state.pages = pages
    st.navigation(list(pages.values()), position='top').run()
