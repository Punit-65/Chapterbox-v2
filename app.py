"""ChapterBox in Python: split long lectures into chapter videos, with a study coach that learns how you study.

Run on your laptop:   streamlit run app.py
Run online for free:  Streamlit Community Cloud (see README.md)
"""
import hmac
import time

import streamlit as st

from chapterbox.ui import coach_page, courses, friends_page, home, insights, search_page, self_study, settings_page, watch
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


PHONE_CSS = '''<style>
.st-key-phone_nav, div:has(> .st-key-phone_nav) { display: none; }
@media (max-width: 767.98px) {      /* where Streamlit tucks the page menu away behind » */
  div:has(> .st-key-phone_nav) { display: block; }
  .st-key-phone_nav { display: flex; flex-wrap: nowrap; gap: 2px; justify-content: space-between; margin: -2.5rem 0 .25rem;
                      overflow-x: auto; scrollbar-width: none; }
  .st-key-phone_nav > div { flex: 1 1 0; min-width: 44px; width: auto !important; }
  .st-key-phone_nav a { flex-direction: column; gap: 0; padding: 4px 2px; justify-content: center; text-align: center; }
  .st-key-phone_nav a p, .st-key-phone_nav a span { font-size: 10.5px; line-height: 1.2; white-space: nowrap; }
  .st-key-phone_nav a > span:first-child { font-size: 18px; margin: 0; }
}
</style>'''
SHORT = {'self': 'Study', 'insights': 'Stats', 'settings': 'Settings'}


def phone_menu(pages: dict):
    """On a phone Streamlit hides the page menu behind a small » in the corner: show the pages as a row of icons instead."""
    st.html(PHONE_CSS)
    with st.container(horizontal=True, key='phone_nav'):
        for k, p in pages.items():
            st.page_link(p, label=SHORT.get(k, p.title), icon=p.icon)


def old_home():
    """/home (an old bookmark or link): Home lives at the app's main address now, so go there without a "Page not found"."""
    st.switch_page(st.session_state.pages['home'])


if gate():
    S.store()
    S.catch_up()
    S.social()                       # 👥 stay logged in to your study groups (if the app has them)
    courses.receive_grab()
    pages = {
        'home': st.Page(home.page, title='Home', icon='🏠', default=True),          # at the main address (/)
        'watch': st.Page(watch.page, title='Watch', icon='▶️', url_path='watch'),
        'self': st.Page(self_study.page, title='Self study', icon='📖', url_path='self-study'),
        'coach': st.Page(coach_page.page, title='Coach', icon='🧭', url_path='coach'),
        'insights': st.Page(insights.page, title='Insights', icon='🤖', url_path='insights'),
        'courses': st.Page(courses.page, title='Courses', icon='📚', url_path='courses'),
        'search': st.Page(search_page.page, title='Search', icon='🔎', url_path='search'),
        'friends': st.Page(friends_page.page, title='Friends', icon='👥', url_path='friends'),
        'settings': st.Page(settings_page.page, title='Settings', icon='⚙️', url_path='settings'),
    }
    st.session_state.pages = pages
    hidden = [st.Page(old_home, title='Home', url_path='home', visibility='hidden')]
    nav = st.navigation(list(pages.values()) + hidden, position='top')
    phone_menu(pages)
    nav.run()
