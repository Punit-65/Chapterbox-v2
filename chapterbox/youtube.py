"""Adding YouTube lectures: links, chapter lists and the chapters YouTube already shows.

Chapters come from the lecture's own YouTube page (the same data the website's 📥 bookmark reads), then yt-dlp.
YouTube often refuses requests from cloud servers, so the 📥 Grab chapters bookmark (it runs in your browser)
is the sure way online; lectures that still have no chapters can be split into equal parts.
"""
from __future__ import annotations

import base64
import json
import re
import threading
import time
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import parse_qs, urlparse

import requests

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
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
COOKIES = {'CONSENT': 'YES+cb', 'SOCS': 'CAI'}                  # skip YouTube's cookie page
BLOCK_RE = re.compile(r"confirm you(’|'|\\u2019)re not a bot|LOGIN_REQUIRED|unusual traffic", re.I)


class Blocked(Exception):
    """YouTube didn't show the lecture to the server (it often refuses cloud servers)."""


def _initial(html: str, name: str):
    """A JSON object YouTube puts in its page (ytInitialData, ytInitialPlayerResponse)."""
    for m in re.finditer(re.escape(name) + r'\s*=\s*', html):
        a = html.find('{', m.end())
        if a < 0 or a - m.end() > 3:
            continue
        try:
            return json.JSONDecoder().raw_decode(html, a)[0]
        except ValueError:
            continue
    return None


def _find(o, key: str, out: list | None = None) -> list:
    out = [] if out is None else out
    if isinstance(o, dict):
        if key in o:
            out.append(o[key])
        for x in o.values():
            _find(x, key, out)
    elif isinstance(o, list):
        for x in o:
            _find(x, key, out)
    return out


def _txt(t) -> str:
    if not t:
        return ''
    if isinstance(t, str):
        return t
    return t.get('content') or t.get('simpleText') or ''.join(r.get('text', '') for r in t.get('runs') or [])


def official_chapters(text: str) -> list[list]:
    """Timestamps in a description count as chapters the way YouTube counts them: they start at 0:00 and there are at least 3."""
    chs = parse_chapters(text or '')
    stamps = [c for c in chs if c['title'] != 'Intro' or c['start'] != 0]
    if len(chs) < 3 or not re.search(r'(^|\s|\()0?0:00\b', text or ''):
        return []
    return [[c['start'], c['title']] for c in chs] if len(stamps) >= 2 else []


def parse_watch_page(html: str) -> dict | None:
    """Title, length and chapters from a lecture's YouTube page. None when YouTube didn't show the lecture."""
    data, player = _initial(html, 'ytInitialData'), _initial(html, 'ytInitialPlayerResponse')
    details = (player or {}).get('videoDetails') or {}
    seen, chs = set(), []
    for c in _find(data, 'chapterRenderer'):
        start = round((c.get('timeRangeStartMillis') or 0) / 1000)
        if start not in seen:
            seen.add(start)
            chs.append([start, _txt(c.get('title')).strip()])
    if not chs:                                                  # the chapter list under the video
        for c in _find(data, 'macroMarkersListItemRenderer'):
            start = (((c.get('onTap') or {}).get('watchEndpoint') or {}).get('startTimeSeconds'))
            if start is not None and start not in seen:
                seen.add(start)
                chs.append([int(start), _txt(c.get('title')).strip()])
    chs.sort()
    if not chs:
        chs = official_chapters(details.get('shortDescription') or '')
    m = re.search(r'"lengthSeconds":"(\d+)"', html)
    length = int(details.get('lengthSeconds') or (m.group(1) if m else 0) or 0)
    if not details and not chs:
        return None
    return {'t': details.get('title') or '', 'd': length, 'c': chs}


_local = threading.local()


def _http_get(url: str, **kw):
    """One connection per worker thread, kept open: a playlist's pages then don't each pay for a new connection."""
    if getattr(_local, 'http', None) is None:
        _local.http = requests.Session()
    return _local.http.get(url, **kw)


def _get(url: str) -> str:
    r = _http_get(url, headers={'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9'}, cookies=COOKIES, timeout=15)
    if r.status_code != 200:
        raise Blocked(f'YouTube answered {r.status_code}')
    return r.text


def _video_page(vid: str) -> dict:
    html = _get(f'https://www.youtube.com/watch?v={vid}&hl=en')
    info = parse_watch_page(html)
    if info is None:
        raise Blocked('YouTube asked the server to sign in' if BLOCK_RE.search(html) else 'YouTube showed an empty page')
    return {'y': vid, **info}


def _ydl(flat: bool):
    import yt_dlp
    return yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'skip_download': True, 'socket_timeout': 20,
                             'extract_flat': 'in_playlist' if flat else False, 'noplaylist': not flat})


def _video_ydl(vid: str) -> dict:
    with _ydl(False) as ydl:
        info = ydl.extract_info(f'https://www.youtube.com/watch?v={vid}', download=False)
    chs = [[round(c.get('start_time') or 0), (c.get('title') or '').strip()] for c in (info.get('chapters') or [])]
    return {'y': vid, 't': info.get('title') or '', 'd': int(info.get('duration') or 0), 'c': chs or official_chapters(info.get('description') or '')}


def _video_info(vid: str) -> dict:
    """One lecture: {'y', 't', 'd', 'c'}. Raises Blocked when neither way could read it."""
    why = []
    for way in (_video_page, _video_ydl):
        try:
            return way(vid)
        except Exception as e:                                   # noqa: BLE001 — try the next way
            why.append(str(e).split('\n')[0][:120])
    raise Blocked(' · '.join(why))


def _playlist_page(pl: str) -> tuple[str, list[dict]]:
    pd = _initial(_get(f'https://www.youtube.com/playlist?list={pl}&hl=en'), 'ytInitialData') or {}
    title = (((pd.get('header') or {}).get('pageHeaderRenderer') or {}).get('pageTitle')
             or _txt(((pd.get('metadata') or {}).get('playlistMetadataRenderer') or {}).get('title')) or 'Playlist')
    items = [{'y': l.get('contentId'), 't': _txt(((l.get('metadata') or {}).get('lockupMetadataViewModel') or {}).get('title')), 'd': 0}
             for l in _find(pd, 'lockupViewModel') if l.get('contentType') == 'LOCKUP_CONTENT_TYPE_VIDEO']
    if not items:
        items = [{'y': v.get('videoId'), 't': _txt(v.get('title')), 'd': int(v.get('lengthSeconds') or 0)} for v in _find(pd, 'playlistVideoRenderer')]
    seen = set()
    return title, [x for x in items if x['y'] and ID_RE.match(x['y']) and not (x['y'] in seen or seen.add(x['y']))]


def _playlist(pl: str) -> tuple[str, list[dict]]:
    try:
        with _ydl(True) as ydl:
            info = ydl.extract_info(f'https://www.youtube.com/playlist?list={pl}', download=False)
        items = [{'y': e.get('id'), 't': e.get('title') or '', 'd': int(e.get('duration') or 0)}
                 for e in (info.get('entries') or []) if e and ID_RE.match(e.get('id') or '')]
        if items:
            return info.get('title') or 'Playlist', items
    except Exception:                                            # noqa: BLE001 — the page itself next
        pass
    return _playlist_page(pl)


# ---------------- the official YouTube Data API (works from cloud servers) ----------------
# YouTube blocks page reads and yt-dlp from cloud IPs, but its official API answers anyone with a key, from anywhere.
# It has no "chapters" field: it gives the full description, and creator chapters ARE the description's timestamps.
# YouTube's own auto-generated chapters are not in the API, so for those we still try the page (works on a laptop).
API = 'https://www.googleapis.com/youtube/v3/'
_DUR_RE = re.compile(r'^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$')


def iso_seconds(s: str) -> int:
    """'PT1H2M3S' → 3723 (the API's video length)."""
    m = _DUR_RE.match(s or '')
    if not m:
        return 0
    d, h, mi, se = (int(x or 0) for x in m.groups())
    return ((d * 24 + h) * 60 + mi) * 60 + se


def _api(path: str, key: str, **params) -> dict:
    r = _http_get(API + path, params={**params, 'key': key}, timeout=15)
    if r.status_code != 200:
        try:
            why = r.json()['error']['errors'][0]['reason']       # e.g. quotaExceeded, keyInvalid
        except Exception:                                        # noqa: BLE001
            why = str(r.status_code)
        raise Blocked(f'YouTube API: {why}')
    return r.json()


def _api_playlist(pl: str, key: str) -> tuple[str, list[dict]]:
    meta = _api('playlists', key, part='snippet', id=pl).get('items') or []
    if not meta:
        raise ValueError('No playlist with that link (or it is private)')
    items, seen, token = [], set(), None
    for _ in range(40):                                          # 40 pages × 50 = 2000 lectures is plenty
        page = _api('playlistItems', key, part='snippet', playlistId=pl, maxResults=50, **({'pageToken': token} if token else {}))
        for it in page.get('items') or []:
            sn = it.get('snippet') or {}
            vid = (sn.get('resourceId') or {}).get('videoId') or ''
            if ID_RE.match(vid) and vid not in seen and sn.get('title') not in ('Private video', 'Deleted video'):
                seen.add(vid)
                items.append({'y': vid, 't': sn.get('title') or '', 'd': 0})
        token = page.get('nextPageToken')
        if not token:
            break
    return meta[0]['snippet'].get('title') or 'Playlist', items


def _api_videos(ids: list[str], key: str) -> dict[str, dict]:
    """{id: {'y', 't', 'd', 'c'}} for up to any number of ids, 50 per request (1 quota unit each)."""
    out = {}
    for i in range(0, len(ids), 50):
        for it in _api('videos', key, part='snippet,contentDetails', id=','.join(ids[i:i + 50]), maxResults=50).get('items') or []:
            sn = it.get('snippet') or {}
            out[it['id']] = {'y': it['id'], 't': sn.get('title') or '', 'd': iso_seconds((it.get('contentDetails') or {}).get('duration')),
                             'c': official_chapters(sn.get('description') or '')}
    return out


def fetch(url: str, with_chapters: bool = True, progress=None, workers: int = 4, api_key: str | None = None) -> dict:
    """{'p': {'id', 't'} or None, 'v': [{'y', 't', 'd', 'c': [[start, title], ...], 'ok'}]}: the website's share format,
    plus 'ok' = whether YouTube let us look for chapters (False: it blocked the server).

    With an api_key the official API comes first: it never blocks the server, so titles, lengths and the chapters in
    descriptions always arrive. Only lectures it found no chapters for go on to the page / yt-dlp (auto chapters)."""
    pl, vid = playlist_id(url), yt_id(url)
    if pl and pl.startswith('RD'):
        pl = None
    if not pl and not vid:
        raise ValueError("That doesn't look like a YouTube video or playlist link")
    if pl:
        title, items = _api_playlist(pl, api_key) if api_key else _playlist(pl)
        if not items:
            raise ValueError('No videos found in that playlist')
    else:
        title, items = None, [{'y': vid, 't': '', 'd': 0}]
    for it in items:
        it.update({'c': [], 'ok': False})
    if api_key:
        got = _api_videos([it['y'] for it in items], api_key)
        for it in items:
            g = got.get(it['y'])
            if g:
                it.update({'t': it['t'] or g['t'], 'd': g['d'], 'c': g['c'], 'ok': bool(g['c'])})
        if not pl and not got:
            raise ValueError('That video is private, deleted or not on YouTube')
    if with_chapters:
        todo = [it for it in items if not it['c']]               # with a key: only lectures the API found no chapters for
        blocked = threading.Event()                              # once YouTube blocks us, stop asking (saves minutes on a big playlist)

        def one(it):
            for _ in range(2):
                if blocked.is_set():
                    return
                try:
                    full = _video_info(it['y'])
                    it.update({'c': full['c'], 'd': full['d'] or it['d'], 't': it['t'] or full['t'], 'ok': True})
                    return
                except Blocked:
                    if api_key:                                  # the API already gave us everything else: don't wait on a blocked server
                        blocked.set()
                        return
                    time.sleep(1)
                except Exception:                                # noqa: BLE001 — counted and reported, never silent
                    time.sleep(1)
        with ThreadPoolExecutor(max_workers=workers) as ex:      # the progress bar is updated here, on the app's own thread
            for i, _ in enumerate(as_completed([ex.submit(one, it) for it in todo]), 1):
                if progress:
                    progress(i, len(todo))
    if not pl:
        it = items[0]
        if not it['ok'] and not api_key:
            raise Blocked('YouTube did not show that video to the server')
        return {'p': None, 'v': items}
    return {'p': {'id': pl, 't': title}, 'v': items}


# ---------------- the 📥 Grab chapters bookmark ----------------
MAX_GRAB_BYTES = 8_000_000          # 500 lectures with chapters are far less, and subtitles are capped at 60 KB a lecture


def _inflate(raw: bytes) -> bytes:
    d = zlib.decompressobj(-15)
    out = d.decompress(raw, MAX_GRAB_BYTES + 1)
    if len(out) > MAX_GRAB_BYTES or d.unconsumed_tail:
        raise ValueError('That is far too big for what the 📥 bookmark sends')
    return out


def decode_grab(text: str) -> dict:
    """What the bookmark sends (a link with ?addz=…, the copied 'chapterbox:…' text, or plain JSON) → the share format.
    A lecture whose page had no chapter list comes with the timestamp lines of its description ('dl'): they count as
    chapters the way YouTube counts them. One with no chapters at all may come with its subtitles ('tx', [[sec, text], …]):
    they go to data['tx'][ytId]."""
    t = (text or '').strip()
    m = re.search(r'addz=([\w-]+)', t)
    t = m.group(1) if m else t[len('chapterbox:'):] if t.startswith('chapterbox:') else t
    if len(t) > MAX_GRAB_BYTES:
        raise ValueError('That is far too big for what the 📥 bookmark sends')
    if t.startswith('{'):
        data = json.loads(t)
    else:
        try:
            raw = _inflate(base64.urlsafe_b64decode(t + '=' * (-len(t) % 4)))
        except ValueError as e:
            if 'too big' in str(e):
                raise
            raise ValueError("That isn't what the 📥 bookmark copies") from e
        except Exception as e:                                   # noqa: BLE001
            raise ValueError("That isn't what the 📥 bookmark copies") from e
        try:
            data = json.loads(raw)
        except Exception as e:                                   # noqa: BLE001
            raise ValueError("That isn't what the 📥 bookmark copies") from e
    if not isinstance(data, dict) or not isinstance(data.get('v'), list):
        raise ValueError("That isn't what the 📥 bookmark copies")
    for it in data['v']:
        if isinstance(it, dict):
            it['ok'] = True
            dl = it.pop('dl', None)
            if not it.get('c') and isinstance(dl, str):
                it['c'] = official_chapters(dl)
            tx = it.pop('tx', None)
            if not it.get('c') and isinstance(tx, list) and isinstance(it.get('y'), str):
                data.setdefault('tx', {})[it['y']] = tx          # what is said in it: for 🏷 topic names and 🧠 quizzes (never saved)
    return data


GRABBER = r"""async function grabber(APP){
  const u = new URL(location.href);
  const list = u.searchParams.get('list'), vid = u.searchParams.get('v');
  if(!/(^|\.)youtube\.com$/.test(u.hostname) || (!list && !vid)){ alert('Open a YouTube video or playlist first, then click this bookmark.'); return; }
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;top:14px;right:14px;max-width:340px;background:#ff4e45;color:#fff;font:600 14px/1.4 system-ui,sans-serif;padding:12px 16px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.45)';
  const say = t => { box.textContent = 'ChapterBox: ' + t; };
  document.body.appendChild(box); say('starting…');
  const grab = (html, name) => { const i = html.indexOf(name + ' = '); if(i < 0) return null; const a = html.indexOf('{', i); const b = html.indexOf(';<\/script>', a); try{ return JSON.parse(html.slice(a, b)); }catch(e){ return null; } };
  const find = (o, key, out) => { out = out || []; if(o && typeof o === 'object'){ if(o[key]) out.push(o[key]); for(const k in o) find(o[k], key, out); } return out; };
  const txt = t => !t ? '' : typeof t === 'string' ? t : (t.content || t.simpleText || (t.runs || []).map(r => r.text).join(''));
  const page = async path => (await fetch(path, {credentials: 'include'})).text();
  const chunks = segs => { const out = []; let total = 0;       /* what is said, in 30-second pieces (for 🏷 topic names and 🧠 quizzes) */
    for(const [ms, t] of segs){ const s = Math.floor(ms / 1000), w = (t || '').replace(/\s+/g, ' ').trim(); if(!w || total > 60000) continue;
      const last = out[out.length - 1];
      if(last && s - last[0] < 30){ if(last[1].length < 600){ last[1] += ' ' + w; total += w.length + 1; } } else { out.push([s, w]); total += w.length; } }
    return out; };
  const speech = async (html, wd) => {                         /* the lecture's subtitles: the transcript panel, else the caption track */
    const ep = find(wd, 'getTranscriptEndpoint')[0], cfg = window.ytcfg && window.ytcfg.get ? window.ytcfg : null;
    if(ep && ep.params){ try{
      const key = cfg && cfg.get('INNERTUBE_API_KEY'), ctx = (cfg && cfg.get('INNERTUBE_CONTEXT')) || {client: {clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en'}};
      const r = await fetch('/youtubei/v1/get_transcript?prettyPrint=false' + (key ? '&key=' + key : ''), {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({context: ctx, params: ep.params})});
      const segs = find(await r.json(), 'transcriptSegmentRenderer').map(s => [+s.startMs || 0, txt(s.snippet)]);
      if(segs.length) return chunks(segs); }catch(e){} }
    const pr = grab(html, 'ytInitialPlayerResponse'), tracks = (find(pr, 'captionTracks')[0] || []).filter(t => t && t.baseUrl);
    const en = t => /^en/.test(t.languageCode || ''), pick = tracks.find(t => en(t) && t.kind !== 'asr') || tracks.find(en) || tracks.find(t => t.kind !== 'asr') || tracks[0];
    if(!pick) return [];
    const j = await (await fetch(pick.baseUrl + '&fmt=json3', {credentials: 'include'})).json();
    return chunks((j.events || []).filter(e => e.segs).map(e => [e.tStartMs || 0, e.segs.map(x => x.utf8 || '').join('')]));
  };
  try{
    let items = [], ptitle = '';
    if(list && !/^RD/.test(list)){
      say('reading the playlist…');
      const pd = grab(await page('/playlist?list=' + encodeURIComponent(list)), 'ytInitialData');
      ptitle = (pd && pd.header && pd.header.pageHeaderRenderer && pd.header.pageHeaderRenderer.pageTitle) || txt(pd && pd.metadata && pd.metadata.playlistMetadataRenderer && pd.metadata.playlistMetadataRenderer.title) || 'Playlist';
      items = find(pd, 'lockupViewModel').filter(l => l.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO').map(l => ({y: l.contentId, t: txt(l.metadata && l.metadata.lockupMetadataViewModel && l.metadata.lockupMetadataViewModel.title)}));
      if(!items.length) items = find(pd, 'playlistVideoRenderer').map(v => ({y: v.videoId, t: txt(v.title)}));
      const seen = {}; items = items.filter(x => x.y && !seen[x.y] && (seen[x.y] = 1));
    }
    if(!items.length && vid) items = [{y: vid, t: ''}];
    if(!items.length) throw new Error('no videos found on this page');
    let n = 0; const queue = items.slice();
    const one = async it => {
      const html = await page('/watch?v=' + it.y);
      const wd = grab(html, 'ytInitialData'); const seen = {};
      it.c = find(wd, 'chapterRenderer').map(c => [Math.round(c.timeRangeStartMillis / 1000), txt(c.title)]);
      if(!it.c.length) it.c = find(wd, 'macroMarkersListItemRenderer').map(m => [((m.onTap || {}).watchEndpoint || {}).startTimeSeconds, txt(m.title)]).filter(c => c[0] != null).map(c => [+c[0], c[1]]);
      it.c = it.c.filter(c => !seen[c[0]] && (seen[c[0]] = 1)).sort((a, b) => a[0] - b[0]);
      if(!it.c.length){ const dm = html.match(/"shortDescription"\s*:\s*"((?:[^"\\]|\\.)*)"/); let ds = ''; try{ ds = dm ? JSON.parse('"' + dm[1] + '"') : ''; }catch(e){ ds = ''; }
        const ls = ds.split('\n'), st = l => /\d:\d\d/.test(l || ''); const dl = ls.filter((l, i) => st(l) || st(ls[i + 1])).join('\n'); if(dl) it.dl = dl.slice(0, 4000); }
      if(!it.c.length){ try{ const t = await speech(html, wd); if(t.length) it.tx = t; }catch(e){} }
      const len = html.match(/"lengthSeconds":"(\d+)"/); it.d = len ? +len[1] : 0;
      if(!it.t){ const tm = html.match(/"videoDetails"\s*:\s*\{\s*"videoId"\s*:\s*"[^"]*"\s*,\s*"title"\s*:\s*"((?:[^"\\]|\\.)*)"/); try{ it.t = tm ? JSON.parse('"' + tm[1] + '"') : ''; }catch(e){ it.t = ''; } }
      n++; say('getting chapters ' + n + '/' + items.length + '…');
    };
    await Promise.all([0, 1, 2].map(async () => { while(queue.length){ const it = queue.shift(); try{ await one(it); }catch(e){ it.c = it.c || []; } } }));
    const data = list && items.length > 1 ? {p: {id: list, t: ptitle}, v: items, bv: 2} : {v: items, bv: 2};
    const z = new Uint8Array(await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    let bin = ''; for(let i = 0; i < z.length; i++) bin += String.fromCharCode(z[i]);
    const code = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const url = APP + (APP.indexOf('?') < 0 ? '?' : '&') + 'addz=' + code;
    const total = items.reduce((a, x) => a + (x.c ? x.c.length : 0), 0);
    if(window.__chapterboxTest) return {url: url, code: 'chapterbox:' + code};
    const got = 'got ' + items.length + (items.length > 1 ? ' lectures' : ' video') + ' with ' + total + ' chapters.';
    if(url.length <= 7000){
      say(got + ' Opening ChapterBox…');
      const w = window.open(url, '_blank'); if(!w) location.href = url;
      setTimeout(() => box.remove(), 6000);
      return;
    }
    say(got + ' That is too much for a link, so copy it:');
    const b = document.createElement('button');
    b.textContent = '📋 Copy for ChapterBox';
    b.style.cssText = 'display:block;margin-top:8px;padding:6px 12px;border:0;border-radius:6px;background:#fff;color:#c00;font:700 14px system-ui,sans-serif;cursor:pointer';
    b.onclick = () => navigator.clipboard.writeText('chapterbox:' + code).then(() => { say('copied! In ChapterBox → 📚 Courses → 📥 paste it into the box.'); setTimeout(() => box.remove(), 8000); }, () => say('copying failed: click again'));
    box.appendChild(b);
  }catch(e){ say('something went wrong: ' + e.message); setTimeout(() => box.remove(), 8000); }
}"""


def bookmarklet(app_url: str) -> str:
    """The bookmark's address. APP is where it sends the chapters (this app's 📚 Courses page)."""
    from urllib.parse import quote
    return 'javascript:' + quote('void((' + GRABBER + ')(' + json.dumps(app_url) + '))', safe='')


# ---------------- lectures without chapters ----------------
def needs_split(v: dict) -> bool:
    return not v.get('chapters')


def remap_progress(v: dict, old: list[dict], new: list[dict]):
    """When a lecture's chapters change (parts → real chapters), keep what you did: a new chapter is done when every old
    chapter it overlaps was done, and notes move to the new chapter where they started."""
    dur = v.get('duration') or max([c['start'] for c in old + new] + [0]) + 1

    def spans(chs, whole_key):
        if not chs:
            return [(whole_key, 0, dur)]
        chs = sorted(chs, key=lambda c: c['start'])
        return [(M.ckey(c['start']), c['start'], chs[i + 1]['start'] if i + 1 < len(chs) else dur) for i, c in enumerate(chs)]
    before, after = spans(old, '0'), spans(new, '0')
    done, notes = v.get('done') or {}, v.get('notes') or {}
    new_done, new_notes = {}, {}
    for key, a, b in after:
        over = [k for k, oa, ob in before if oa < b and ob > a]
        if over and all(done.get(k) for k in over):
            new_done[key] = True
    for k, oa, ob in before:
        if notes.get(k):
            target = next((key for key, a, b in after if a <= oa < b), after[0][0])
            new_notes[target] = (new_notes.get(target, '') + '\n' + notes[k]).strip()
    for k in [k for k, _, _ in before]:
        done.pop(k, None)
        notes.pop(k, None)
    done.update(new_done)
    notes.update(new_notes)
    v['done'], v['notes'] = done, notes


def set_chapters(v: dict, chs: list[dict]):
    old = v.get('chapters') or []
    if [(c['start']) for c in old] != [c['start'] for c in chs]:
        remap_progress(v, old, chs)
    v['chapters'] = chs


def split_lectures(videos: list[dict], minutes: int) -> tuple[int, int]:
    """Split lectures that have no chapters into equal parts. Returns (split, no length to split by)."""
    n = skipped = 0
    for v in videos:
        if needs_split(v):
            if v.get('duration'):
                set_chapters(v, auto_split(v['duration'], minutes))
                n += 1
            else:
                skipped += 1
    return n, skipped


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
                set_chapters(v, c)
            if d.get('d'):
                v['duration'] = d['d']
            if d.get('t') and not v.get('titleSet'):
                v['title'] = str(d['t'])[:200]; v['titleSet'] = True
        else:
            v = {'id': f'v{now_ms:x}{i}', 'ytId': d['y'], 'title': str(d.get('t') or 'Untitled video')[:200], 'titleSet': bool(d.get('t')),
                 'duration': d.get('d') or None, 'chapters': c, 'done': {}, 'notes': {}, 'lastChapter': 0, 'lastTime': 0, 'added': now_ms}
            store['videos'].append(v)
        v['_got'] = 'chapters' if c else 'none' if d.get('ok', True) else 'blocked'
        if not v['chapters'] and auto_split_min and v.get('duration'):
            v['chapters'] = auto_split(v['duration'], auto_split_min)
            v['_got'] += '+split'
        if course:
            v['course'] = course['id']
        vids.append(v)
    if course:
        course['order'] = [v['ytId'] for v in vids] + [y for y in course['order'] if y not in {v['ytId'] for v in vids}]
    got = [v.pop('_got') for v in vids]
    return {'course': course, 'videos': vids, 'chapters': sum(len(M.chapters(store, v)) for v in vids),
            'real': sum(g.startswith('chapters') for g in got), 'split': sum(g.endswith('+split') for g in got),
            'blocked': sum(g.startswith('blocked') for g in got), 'none': sum(g.startswith('none') and not g.endswith('+split') for g in got),
            'whole': sum(not v['chapters'] for v in vids)}


def embed_url(vid: str, start: int = 0, end: int | None = None, autoplay: bool = False) -> str:
    q = f'start={int(start)}&rel=0&modestbranding=1&playsinline=1' + (f'&end={int(end)}' if end else '') + ('&autoplay=1' if autoplay else '')
    return f'https://www.youtube-nocookie.com/embed/{vid}?{q}'


def watch_url(vid: str, t: int = 0) -> str:
    return f'https://www.youtube.com/watch?v={vid}' + (f'&t={int(t)}s' if t else '')
