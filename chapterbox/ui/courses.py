"""📚 Courses: add lectures and playlists, import your backup, and manage what you have."""
from __future__ import annotations

import json
import time
from urllib.parse import urlparse

import streamlit as st

from .. import coach as C
from .. import model as M
from .. import storage as ST
from .. import youtube as Y
from . import state as S
from . import widgets as W


SPLITS = [10, 15, 20, 25, 30, 45, 60, 0]
LONG = 30 * 60           # a lecture longer than this with no chapters gets the offer to split it into parts


def split_pref(s) -> int:
    return int((s.get('py') or {}).get('split', 20))


def summary(res: dict) -> str:
    """What happened to each lecture, in words."""
    n = len(res['videos'])
    name = res['course']['title'] if res['course'] else res['videos'][0]['title']
    bits = []
    if res['real']:
        bits.append(f"{res['real']} with YouTube's chapters")
    if res['split']:
        bits.append(f"{res['split']} had none, so I split {'them' if res['split'] > 1 else 'it'} into parts")
    if res['none'] and not res['split']:
        bits.append(f"{res['none']} with no chapters on YouTube")
    if res['blocked']:
        bits.append(f"{res['blocked']} I couldn't check (YouTube blocked the server)")
    return f"Added **{name}**: {n} lecture{'s' if n != 1 else ''}" + (' · ' + ', '.join(bits) if bits else '') + '.'


def unsplit(s) -> list[dict]:
    """Long YouTube lectures with no chapters (they play as one huge chapter), except the ones you said to keep whole."""
    keep = set((s.get('py') or {}).get('keep_whole') or [])
    return [v for v in s['videos'] if not M.is_self(v) and Y.needs_split(v) and (v.get('duration') or 0) > LONG and v['id'] not in keep]


def split_offer(s):
    """✂️ After an import (a website backup, a lecture added by hand, or YouTube that couldn't be read), lectures with no
    chapters play as one huge chapter: offer to split them into parts. Not shown when you chose to keep them whole."""
    mins = split_pref(s)
    vids = unsplit(s) if mins else []
    if not vids:
        return
    n = len(vids)
    with st.container(border=True, key='split_offer'):
        names = ', '.join(f"**{W.md(v['title'][:40])}**" for v in vids[:3]) + (f' and {n - 3} more' if n > 3 else '')
        st.markdown(f"✂️ {n} long lecture{'s have' if n > 1 else ' has'} no chapters, so {'each' if n > 1 else 'it'} plays as one "
                    f"huge chapter: {names}. Split {'them' if n > 1 else 'it'} into {mins}-min parts? What you watched and ticked stays, "
                    'and you can still swap in the real chapters later with the 📥 bookmark.')
        a, b = st.columns(2)
        if a.button(f"✂️ Split {f'all {n}' if n > 1 else 'it'} into {mins}-min parts", type='primary', width='stretch', key='split_all'):
            done, _ = Y.split_lectures(vids, mins)
            S.save(f"✂️ Split {done} lecture{'s' if done != 1 else ''} into parts")
            st.rerun()
        if b.button('Keep them whole' if n > 1 else 'Keep it whole', width='stretch', key='split_keep'):
            keep = s['py'].setdefault('keep_whole', [])
            keep += [v['id'] for v in vids if v['id'] not in keep]
            S.save('OK, they stay whole' if n > 1 else 'OK, it stays whole')
            st.rerun()


def receive_grab():
    """The 📥 bookmark opens this app with ?addz=… : add those lectures with their chapters (once)."""
    code = st.query_params.get('addz')
    if not code:
        return
    s = S.store()
    try:
        data = Y.decode_grab(code)
        res = Y.import_lectures(s, data, auto_split_min=split_pref(s) or None)
        M.ensure(s)
        S.keep_transcripts(data)
        st.session_state.grab_note = ('success', '📥 ' + summary(res) + S.name_parts(res['videos']))
        S.save('📥 Chapters added from YouTube')
    except ValueError as e:
        st.session_state.grab_note = ('error', f'📥 {e}')
    st.query_params.clear()


def page():
    s = S.store()
    st.title('📚 Courses')
    note = st.session_state.pop('grab_note', None)
    if note:
        (st.success if note[0] == 'success' else st.error)(note[1])
    split_offer(s)
    add_section(s)
    grab_section(s)
    owners = M.yt_owners(s)
    if M.materials(s):
        st.caption(f"📖 Your own material ({len(M.materials(s))}) is on the **Self study** page.")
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
                S.select_unit(v['id'], c['key'], int(M.reach_of(v, c)), play=True)
                st.switch_page(st.session_state.pages['watch'])
            vids = M.owner_videos(s, o)
            bare = [v for v in vids if Y.needs_split(v)]
            if bare and split_pref(s):
                c1, c2 = st.columns([3, 2], vertical_alignment='center')
                c1.caption(f"✂️ {len(bare)} lecture{'s have' if len(bare) > 1 else ' has'} no chapters. Get the real ones with the 📥 bookmark above, "
                           f"or split {'them' if len(bare) > 1 else 'it'} into {split_pref(s)}-min parts.")
                if c2.button(f'✂️ Split into {split_pref(s)}-min parts', key=f'split_{key}', width='stretch'):
                    n, skipped = Y.split_lectures(bare, split_pref(s))
                    S.save(f'✂️ Split {n} lecture(s)' + (f'. {skipped} had no length: add it in ✂️ Chapters' if skipped else '') + S.name_parts(bare))
                    st.rerun()
            with st.expander('✂️ Chapters, rename, delete'):
                vi = st.selectbox('Lecture', range(len(vids)), format_func=lambda i, vids=vids: f'L{i + 1} · {vids[i]["title"]}', key=f'ed_l_{key}') if len(vids) > 1 else 0
                v = vids[vi]
                txt = st.text_area('Chapters (one per line, like "12:30 Pointers")', Y.chapters_to_text(v.get('chapters') or []), key=f'ed_c_{v["id"]}', height=150)
                dur = st.text_input('Length (like 1:05:00), if YouTube did not give one', M.fmt(v['duration']) if v.get('duration') else '', key=f'ed_d_{v["id"]}')
                title = st.text_input('Name', o['title'], key=f'ed_t_{key}')
                c1, c2 = st.columns(2)
                if c1.button('💾 Save', key=f'ed_s_{key}', width='stretch'):
                    Y.set_chapters(v, Y.parse_chapters(txt))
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
                        delete_owner(s, o)
                        S.save('Deleted')
                        st.rerun()


def delete_owner(s, o):
    """Delete a course (or a single video) and everything that pointed at it: its coach settings, a session running on it,
    the lecture the app would open, and today's sessions for it (today is planned again without it)."""
    key = M.owner_key(o)
    ids = {x['id'] for x in M.owner_videos(s, o)}
    s['videos'] = [x for x in s['videos'] if x['id'] not in ids]
    if M.is_course(o):
        s['courses'] = [c for c in s['courses'] if c['id'] != o['id']]
    ((s['settings'].get('coach') or {}).get('subjects') or {}).pop(key, None)
    run = s['py'].get('run')
    if run and (run.get('s') == key or any(u.get('vid') in ids for u in run.get('units') or [])):
        s['py']['run'] = None
        st.session_state.ask_rating = False
    if s.get('currentId') in ids:
        s['currentId'] = None
    if (st.session_state.get('watch') or {}).get('vid') in ids:
        st.session_state.watch = None
    if st.session_state.get('fix') == key:
        st.session_state.fix = None
    if C.coach_on(s):
        S.plan_today(force=True)


def youtube_key() -> str | None:
    """The YouTube Data API key from the app's secrets ([youtube] api_key) or the YOUTUBE_API_KEY variable."""
    import os
    return (S.secrets().get('youtube') or {}).get('api_key') or os.environ.get('YOUTUBE_API_KEY') or None


def add_section(s):
    with st.container(border=True):
        st.markdown('**+ Add a YouTube lecture or a whole playlist**')
        url = st.text_input('Link', placeholder='https://www.youtube.com/playlist?list=… or a video link', label_visibility='collapsed', key='add_url')
        c1, c2 = st.columns([3, 2], vertical_alignment='bottom')
        cur = split_pref(s)
        split = c1.selectbox('Lectures with no chapters on YouTube', SPLITS, index=SPLITS.index(cur) if cur in SPLITS else 2, key='add_split',
                             format_func=lambda m: f'split into {m}-min parts' if m else "keep them whole")
        if split != cur:
            s['py']['split'] = split
            S.save()
        if c2.button('➕ Add', type='primary', width='stretch', disabled=not url):
            bar = st.progress(0.0, text='Asking YouTube…')
            try:
                data = Y.fetch(url, progress=lambda i, n: bar.progress(i / n, text=f'Getting chapters {i}/{n}…'), api_key=youtube_key())
                res = Y.import_lectures(s, data, auto_split_min=split or None)
                bar.empty()
                st.session_state.grab_note = ('success', '✅ ' + summary(res) + (
                    "\n\n⚠️ YouTube doesn't always let this online app read chapters. **Use the 📥 Grab chapters bookmark below** to get the real ones "
                    "(it reads them in your own browser)." if res['blocked'] else ''))
                S.save('Added')
                st.rerun()
            except Y.Blocked:
                bar.empty()
                st.error("YouTube didn't let this online app read that video. Use the **📥 Grab chapters** bookmark below (it reads YouTube in your own browser), "
                         'or add it by hand.')
            except Exception as e:                                       # noqa: BLE001
                bar.empty()
                st.error(f"Couldn't get that from YouTube ({str(e)[:160]}). Try the 📥 bookmark below, or add it by hand.")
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
                    Y.import_lectures(s, {'p': None, 'v': [{'y': vid, 't': t or 'Untitled video', 'd': Y.to_sec(d) or 0, 'c': [[x['start'], x['title']] for x in Y.parse_chapters(c)]}]},
                                      auto_split_min=split_pref(s) or None)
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


def app_address() -> str:
    """Where the 📥 bookmark sends the chapters: this app's 📚 Courses page."""
    try:
        u = urlparse(st.context.url or '')
        if u.scheme and u.netloc:
            return f'{u.scheme}://{u.netloc}/courses'
    except Exception:                                                   # noqa: BLE001
        pass
    return 'http://localhost:8501/courses'


def grab_section(s):
    with st.expander('📥 Get the real chapters with the Grab chapters bookmark (works every time, on a computer)'):
        st.markdown('YouTube often stops this online app from reading chapters. This bookmark reads them **in your own browser** '
                    'and sends them here, so it always works.\n\n'
                    '1. **Drag the red button into your bookmarks bar** (one time). Bookmarks bar hidden? Press **⌘ Shift B** (Mac) or **Ctrl Shift B**.\n'
                    '2. Open a YouTube **playlist** (or one lecture) and click **📥 Grab chapters** in your bookmarks bar.\n'
                    '3. ChapterBox opens with every lecture split into its chapters. Lectures with no chapters on YouTube get split into parts.')
        app = st.text_input('Send chapters to', app_address(), key='grab_app', help='The address of this app. Change it only if it looks wrong.')
        href = Y.bookmarklet(app.strip() or app_address())
        st.iframe(f"""<a href="{href}" onclick="return false" title="Drag me to your bookmarks bar"
            style="display:inline-block;padding:10px 18px;border-radius:8px;background:#ff4e45;color:#fff;font:600 15px system-ui,sans-serif;
            text-decoration:none;cursor:grab">📥 Grab chapters</a>
            <span style="font:13px system-ui,sans-serif;color:#aaa;margin-left:10px">← drag me to your bookmarks bar</span>""", height=56)
        with st.popover("Can't drag it?"):
            st.caption('Make a new bookmark (⌘ D / Ctrl D), name it "Grab chapters", and paste this as its address (URL):')
            st.code(href, language=None, wrap_lines=True)
        st.markdown('**Did the bookmark say "copy"?** (big playlists are too long for a link) Paste it here:')
        a, b = st.columns([4, 1], vertical_alignment='bottom')
        pasted = a.text_input('Paste', key='grab_paste', placeholder='chapterbox:…', label_visibility='collapsed')
        if b.button('Add', key='grab_add', width='stretch', disabled=not pasted.strip()):
            try:
                data = Y.decode_grab(pasted)
                res = Y.import_lectures(s, data, auto_split_min=split_pref(s) or None)
                M.ensure(s)
                S.keep_transcripts(data)
                st.session_state.grab_note = ('success', '📥 ' + summary(res) + S.name_parts(res['videos']))
                S.save('📥 Chapters added')
                st.rerun()
            except ValueError as e:
                st.error(str(e))
