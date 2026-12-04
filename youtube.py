"""Adding YouTube lectures: links, chapter lists and the details YouTube already shows (with yt-dlp)."""
from __future__ import annotations

import re
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs, urlparse

from . import model as M

ID_RE = re.compile(r'^[\w-]{11}$')


def yt_id(s: str) -> str | None:
    s = (s or '').strip()
    if ID_RE.match(s):
        return s
    try:
        u = urlparse(s if re.match(r'^https?://', s) else 'https://' + s)
    except ValueError:
        return None
    if 'youtu.be' in u.netloc:
        return u.path[1:12] or None
    q = parse_qs(u.query)
    if q.get('v'):
        return q['v'][0][:11]
    m = re.search(r'/(embed|shorts|live|v)/([\w-]{11})', u.path)
    return m.group(2) if m else None


def playlist_id(s: str) -> str | None:
    s = (s or '').strip()
    try:
        q = parse_qs(urlparse(s if re.match(r'^https?://', s) else 'https://' + s).query)
        if q.get('list'):
            return q['list'][0]
    except ValueError:
        pass
    return s if re.match(r'^(PL|UU|OL|FL)[\w-]{10,}$', s) else None


def to_sec(s) -> int | None:
    if s is None:
        return None
    s = str(s).strip()
    if not s:
        return None
    if re.match(r'^\d+(\.\d+)?$', s):
        return round(float(s) * 60)     # a plain number is minutes
    parts = s.split(':')
    if len(parts) > 3 or not all(p.isdigit() for p in parts):
        return None
    t = 0
    for p in parts:
        t = t * 60 + int(p)
    return t


def parse_chapters(text: str) -> list[dict]:
    """Chapters from a description ("54:00 Problem 8", "Problem 8 - 54:00") or from YouTube's chapter panel
    (title on one line, time on the next). Same rules as the website."""
    out, last_text = [], ''
    for raw in (text or '').splitlines():
        line = raw.strip()
        if not line:
            continue
        m = re.search(r'(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)', line)
        if not m:
            last_text = line
            continue
        sec = int(m.group(1) or 0) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
        title = (line[:m.start()] + ' ' + line[m.end():])
        title = re.sub(r'^[\s\-–—|:.,)\]•*>]+', '', title)
        title = re.sub(r'[\s\-–—|:(\[•*]+$', '', title)
        title = re.sub(r'\s+', ' ', title).strip()
        if not title and last_text:
            title = last_text
        last_text = ''
        out.append({'start': sec, 'title': title})
    out.sort(key=lambda c: c['start'])
    dedup = [c for i, c in enumerate(out) if i == 0 or c['start'] != out[i - 1]['start']]
    if dedup and dedup[0]['start'] > 0:
        dedup.insert(0, {'start': 0, 'title': 'Intro'})
    for i, c in enumerate(dedup):
        if not c['title']:
            c['title'] = f'Part {i + 1}'
    return dedup


def chapters_to_text(chs: list[dict]) -> str:
    return '\n'.join(f'{M.fmt(c["start"])} {c["title"]}' for c in chs)


def auto_split(duration: int, minutes: int) -> list[dict]:
    step, out, t, i = max(1, minutes) * 60, [], 0, 1
    while t < duration - 30:
        out.append({'start': t, 'title': f'Part {i}'})
        t += step; i += 1
    return out


# ---------------- fetching from YouTube ----------------
def _ydl(flat: bool):
    import yt_dlp
    return yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'skip_download': True, 'socket_timeout': 20,
                             'extract_flat': 'in_playlist' if flat else False, 'noplaylist': not flat})


def _video_info(vid: str) -> dict:
    with _ydl(False) as ydl:
        info = ydl.extract_info(f'https://www.youtube.com/watch?v={vid}', download=False)
    chs = [[round(c.get('start_time') or 0), (c.get('title') or '').strip()] for c in (info.get('chapters') or [])]
    return {'y': vid, 't': info.get('title') or '', 'd': int(info.get('duration') or 0), 'c': chs}


def fetch(url: str, with_chapters: bool = True, progress=None, workers: int = 4) -> dict:
    """{'p': {'id', 't'} or None, 'v': [{'y', 't', 'd', 'c': [[start, title], ...]}]} — the website's share format."""
    pl, vid = playlist_id(url), yt_id(url)
    if pl and not pl.startswith('RD'):
        with _ydl(True) as ydl:
            info = ydl.extract_info(f'https://www.youtube.com/playlist?list={pl}', download=False)
        items = [{'y': e.get('id'), 't': e.get('title') or '', 'd': int(e.get('duration') or 0), 'c': []}
                 for e in (info.get('entries') or []) if e and ID_RE.match(e.get('id') or '')]
        if not items:
            raise ValueError('No videos found in that playlist')
        if with_chapters:
            done = [0]

            def one(it):
                for attempt in range(2):
                    try:
                        full = _video_info(it['y'])
                        it.update({'c': full['c'], 'd': full['d'] or it['d'], 't': it['t'] or full['t']})
                        break
                    except Exception:
                        time.sleep(1)
                done[0] += 1
                if progress:
                    progress(done[0], len(items))
            with ThreadPoolExecutor(max_workers=workers) as ex:
                list(ex.map(one, items))
        return {'p': {'id': pl, 't': info.get('title') or 'Playlist'}, 'v': items}
    if vid:
        return {'p': None, 'v': [_video_info(vid)]}
    raise ValueError("That doesn't look like a YouTube video or playlist link")


def _clean(c) -> list[dict]:
    out = []
    for x in c or []:
        if isinstance(x, (list, tuple)) and x and isinstance(x[0], (int, float)):
            out.append({'start': max(0, int(x[0])), 'title': str(x[1] if len(x) > 1 else '')[:200]})
    out.sort(key=lambda x: x['start'])
    return [x for i, x in enumerate(out) if i == 0 or x['start'] != out[i - 1]['start']]


def import_lectures(store: dict, data: dict, auto_split_min: int | None = None, now_ms: int | None = None) -> dict:
    """Add (or update) lectures, like the website's import. Returns {'course', 'videos', 'chapters'}."""
    now_ms = now_ms or int(time.time() * 1000)
    p, course = data.get('p'), None
    if p and p.get('id'):
        course = next((c for c in store['courses'] if c['id'] == str(p['id'])), None)
        if not course:
            course = {'id': str(p['id'])[:100], 'title': str(p.get('t') or 'Playlist')[:200], 'order': []}
            store['courses'].append(course)
        elif p.get('t'):
            course['title'] = str(p['t'])[:200]
    vids = []
    for i, d in enumerate(data.get('v') or []):
        if not d or not ID_RE.match(d.get('y') or ''):
            continue
        c = _clean(d.get('c'))
        v = next((x for x in store['videos'] if x['ytId'] == d['y']), None)
        if v:
            if c:
                v['chapters'] = c
            if d.get('d'):
                v['duration'] = d['d']
            if d.get('t') and not v.get('titleSet'):
                v['title'] = str(d['t'])[:200]; v['titleSet'] = True
        else:
            v = {'id': f'v{now_ms:x}{i}', 'ytId': d['y'], 'title': str(d.get('t') or 'Untitled video')[:200], 'titleSet': bool(d.get('t')),
                 'duration': d.get('d') or None, 'chapters': c, 'done': {}, 'notes': {}, 'lastChapter': 0, 'lastTime': 0, 'added': now_ms}
            store['videos'].append(v)
        if not v['chapters'] and auto_split_min and v.get('duration'):
            v['chapters'] = auto_split(v['duration'], auto_split_min)
        if course:
            v['course'] = course['id']
        vids.append(v)
    if course:
        course['order'] = [v['ytId'] for v in vids] + [y for y in course['order'] if y not in {v['ytId'] for v in vids}]
    return {'course': course, 'videos': vids, 'chapters': sum(len(M.chapters(store, v)) for v in vids)}


def embed_url(vid: str, start: int = 0, end: int | None = None, autoplay: bool = False) -> str:
    q = f'start={int(start)}&rel=0&modestbranding=1&playsinline=1' + (f'&end={int(end)}' if end else '') + ('&autoplay=1' if autoplay else '')
    return f'https://www.youtube-nocookie.com/embed/{vid}?{q}'


def watch_url(vid: str, t: int = 0) -> str:
    return f'https://www.youtube.com/watch?v={vid}' + (f'&t={int(t)}s' if t else '')
