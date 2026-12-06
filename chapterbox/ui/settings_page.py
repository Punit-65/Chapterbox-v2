"""⚙️ Settings: where your data lives, your time zone, and the learning switches."""
from __future__ import annotations

import streamlit as st

from .. import storage as ST
from . import state as S

ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles',
         'Pacific/Auckland', 'Australia/Sydney', 'UTC']


def page():
    s = S.store()
    st.title('⚙️ Settings')
    with st.container(border=True):
        st.markdown('**💾 Your data**')
        if st.session_state.get('load_error'):
            st.error(f"Your data couldn't be loaded: {st.session_state.load_error}. Nothing will be saved until this is fixed (so nothing gets overwritten).")
        st.markdown(f'Saved in {S.storage().describe()}. Every change is saved right away.')
        if isinstance(S.storage(), ST.GistStorage) and not (S.secrets().get('auth') or {}).get('password'):
            st.warning('⚠️ This app has no password, so anyone who finds its address can see and change your data. '
                       'Add one to the app’s secrets:\n\n```toml\n[auth]\npassword = "something only you know"\n```')
        sec = S.secrets().get('storage') or {}
        if isinstance(S.storage(), ST.LocalStorage) and sec.get('github_token') and not sec.get('gist_id'):
            st.info('You added a GitHub token. Last step: make the private gist your data will live in (your data from here is copied into it).')
            if st.button('Create my private gist', type='primary'):
                try:
                    gid = ST.GistStorage.create(sec['github_token'])
                    ST.GistStorage(sec['github_token'], gid).save(s)
                    st.success('Done! Add this line under [storage] in your app’s secrets, then reboot the app:')
                    st.code(f'gist_id = "{gid}"', language='toml')
                except Exception as e:
                    st.error(f'GitHub said no: {e}')
        elif isinstance(S.storage(), ST.LocalStorage):
            st.caption('Running online on Streamlit Cloud? Files there are wiped when the app restarts, so add a GitHub token to the app’s secrets (see README) and your data goes to a private gist instead.')
        if st.button('🔄 Reload from storage'):
            for k in ('store', 'brain', 'brain_sig', 'fc_cache', 'future_cache'):
                st.session_state.pop(k, None)
            st.rerun()
    with st.container(border=True):
        st.markdown('**🕐 Time zone** (the app may run on a server in another country)')
        cur = (s.get('py') or {}).get('tz') or 'Asia/Kolkata'
        z = st.selectbox('Time zone', ZONES if cur in ZONES else [cur] + ZONES, index=(ZONES if cur in ZONES else [cur] + ZONES).index(cur), label_visibility='collapsed')
        if z != cur:
            s['py']['tz'] = z
            S.save('Time zone saved')
            st.rerun()
    with st.container(border=True):
        st.markdown('**🔁 Spaced review**: chapters you rate 😵 Hard come back after 1, 3, 7, 16 and 35 days.')
        on = s['settings'].get('revise') is not False
        if st.toggle('Spaced review', value=on) != on:
            s['settings']['revise'] = not on
            S.save()
            st.rerun()
    with st.container(border=True):
        st.markdown('**🤖 Learning** · the four models retrain by themselves whenever your data changes. Switch what the plan uses on the 🤖 Insights page.')
        if st.button('Retrain now'):
            for k in ('brain_sig', 'fc_cache', 'future_cache'):
                st.session_state.pop(k, None)
            S.brain()
            st.toast('🤖 Retrained')
    with st.container(border=True):
        st.markdown('**🧠 Help from Claude** (optional): quiz questions under each chapter on ▶ Watch, and topic names for lectures split into equal parts.')
        if S.ai_key():
            st.caption('✅ On. Topic names need the lecture\'s subtitles, which come with the 📥 Grab chapters bookmark.')
        else:
            st.caption('Off. To turn it on, make an API key at console.anthropic.com and add it to the app’s secrets, then reboot the app:')
            st.code('[ai]\nanthropic_api_key = "sk-ant-..."', language='toml')
