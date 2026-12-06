"""Where your data lives.

* On your laptop: a JSON file next to the app (chapterbox_data.json).
* Online (Streamlit Cloud forgets files when it restarts): a private GitHub gist, using a token you put in the
  app's secrets. The file is the same JSON as a ChapterBox backup.

The app can be open in two places at once (your phone and your laptop, or two tabs). Each one keeps its own copy of
your data and saves all of it, so before saving it checks whether the other one saved in the meantime and, if so,
brings those changes in first (merge_into). Nothing done on either side is lost.
"""
from __future__ import annotations

import copy
import datetime as dt
import glob
import json
import os
import tempfile
import threading

import requests

from . import model as M

GIST_FILE = 'chapterbox-data.json'


class StorageError(Exception):
    pass


# ---------------- two places at once: bring the other one's changes in ----------------
_GONE = object()
COUNTERS = {('stats', '*', 's'), ('stats', '*', 'c'), ('stats', '*', 'x'), ('stats', '*', 'o', '*'), ('stats', '*', 'p', '*'),
            ('stats', '*', 'ss'), ('stats', '*', 'sk', '*')}
FARTHEST = {('videos', '*', 'reach', '*'), ('videos', '*', 'wt', '*')}
WHOLE = {('py', 'today'), ('py', 'run'), ('py', 'energy'), ('py', 'plans', '*'), ('py', 'account')}       # never mixed: yours wins
BY_ID = {('videos',), ('courses',), ('cards',), ('py', 'sessions'), ('py', 'todos'), ('py', 'ddays')}


def _is(path: tuple, rules: set) -> bool:
    return any(len(r) == len(path) and all(a == '*' or a == b for a, b in zip(r, path)) for r in rules)


def _same(a, b) -> bool:
    return a is b or (a is not _GONE and b is not _GONE and a == b)


def _num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def merge_into(local: dict, base: dict, remote: dict, path: tuple = ()) -> dict:
    """Bring the changes another device made (from base to remote) into local, in place: your own changes since base
    win where both changed the same thing, time studied on both adds up, and the farthest point watched wins.
    Objects you already have stay the same objects (pages may be holding them)."""
    for k in list(dict.fromkeys([*local, *remote, *base])):
        b, mine, theirs = base.get(k, _GONE), local.get(k, _GONE), remote.get(k, _GONE)
        p = path + (str(k),)
        if _same(theirs, b):                                  # they didn't change it
            continue
        if _same(mine, b):                                    # only they changed it: take theirs (into the objects you have)
            if theirs is _GONE:
                local.pop(k, None)
            elif isinstance(mine, dict) and isinstance(theirs, dict) and not _is(p, WHOLE):
                merge_into(mine, b if isinstance(b, dict) else {}, theirs, p)
            elif isinstance(mine, list) and isinstance(theirs, list) and _is(p, BY_ID):
                _merge_list(mine, b if isinstance(b, list) else [], theirs, p)
            elif isinstance(mine, list) and isinstance(theirs, list):
                mine[:] = copy.deepcopy(theirs)
            else:
                local[k] = copy.deepcopy(theirs)
            continue
        if mine is _GONE or theirs is _GONE or _is(p, WHOLE):  # both changed it (or one deleted it): yours wins
            continue
        if isinstance(mine, dict) and isinstance(theirs, dict):
            merge_into(mine, b if isinstance(b, dict) else {}, theirs, p)
        elif _is(p, COUNTERS) and _num(mine) and _num(theirs):
            local[k] = mine + theirs - (b if _num(b) else 0)
        elif _is(p, FARTHEST) and _num(mine) and _num(theirs):
            local[k] = max(mine, theirs)
        elif isinstance(mine, list) and isinstance(theirs, list):
            _merge_list(mine, b if isinstance(b, list) else [], theirs, p)
    return local


def _merge_list(mine: list, base: list, theirs: list, path: tuple):
    if _is(path, BY_ID):
        ids = lambda xs: {x['id']: x for x in xs if isinstance(x, dict) and x.get('id') is not None}
        bi, mi, ti = ids(base), ids(mine), ids(theirs)
        out = []
        for x in mine:
            i = x.get('id') if isinstance(x, dict) else None
            if i is not None and i in bi and i not in ti and _same(x, bi[i]):
                continue                                      # they deleted it and you didn't touch it
            if i is not None and i in ti:
                merge_into(x, bi.get(i, {}), ti[i], path + (str(i),))
            out.append(x)
        out += [copy.deepcopy(x) for i, x in ti.items() if i not in mi and i not in bi]     # new on their side
        mine[:] = out
    elif path == ('blk',):                                    # study sittings: all of them, once
        seen = {tuple(x[:2]) for x in mine + base if isinstance(x, list)}
        mine += [copy.deepcopy(x) for x in theirs if isinstance(x, list) and tuple(x[:2]) not in seen]
        mine.sort(key=lambda x: x[0] if isinstance(x, list) and x else 0)
    elif path == ('hours',) and len(mine) == len(theirs):     # watch time per hour of the day: both add up
        mine[:] = [m + t - (base[i] if i < len(base) and _num(base[i]) else 0) if _num(m) and _num(t) else m for i, (m, t) in enumerate(zip(mine, theirs))]


class LocalStorage:
    KEEP = 30                                # earlier copies kept (one a day)

    def __init__(self, path: str):
        self.path = os.path.abspath(path)
        self.base: str | None = None        # the file as this copy of the app last read or wrote it
        self.merged = 0                      # how many times another tab's changes were brought in

    # ---- ⏪ earlier copies: before the first save of a day, the file as it was at the end of its last day is kept ----
    @property
    def folder(self) -> str:
        return self.path + '.history'

    def _keep_copy(self, today: str | None = None):
        if not os.path.exists(self.path):
            return
        day = dt.date.fromtimestamp(os.path.getmtime(self.path)).isoformat()
        if day == (today or dt.date.today().isoformat()):
            return                           # already kept today's first copy (this file was written today)
        self.snapshot(day)

    def snapshot(self, name: str):
        """Keep a copy of the file as it is now, as <name>.json (only the newest KEEP copies stay)."""
        text = self._read()
        if not text:
            return
        os.makedirs(self.folder, exist_ok=True)
        with open(os.path.join(self.folder, name + '.json'), 'w', encoding='utf-8') as f:
            f.write(text)
        for old in sorted(glob.glob(os.path.join(self.folder, '*.json')), key=os.path.getmtime)[:-self.KEEP]:
            os.unlink(old)

    def history(self) -> list[dict]:
        """Earlier copies, newest first: {'ref', 'when' (when it was kept, ISO time), 'day' (the day it is the end of)}."""
        out = []
        for f in glob.glob(os.path.join(self.folder, '*.json')):
            name = os.path.basename(f)[:-5]
            when = dt.datetime.fromtimestamp(os.path.getmtime(f), dt.timezone.utc)
            out.append({'ref': name, 'when': when.isoformat(), 'day': name[:10], 'time': '' if len(name) == 10 else name[11:]})
        return sorted(out, key=lambda x: (x['day'], x['when']), reverse=True)

    def load_version(self, ref: str) -> dict:
        path = os.path.join(self.folder, os.path.basename(str(ref)) + '.json')
        if not os.path.exists(path):
            raise StorageError('That copy is gone')
        with open(path, encoding='utf-8') as f:
            return M.ensure(json.loads(f.read() or '{}') or M.empty_store())

    def describe(self) -> str:
        return f'a file on this computer ({self.path})'

    def _read(self) -> str | None:
        if not os.path.exists(self.path):
            return None
        with open(self.path, encoding='utf-8') as f:
            return f.read()

    def load(self) -> dict:
        text = self._read()
        self.base = text
        return M.ensure(json.loads(text) if text else M.empty_store())

    def save(self, store: dict) -> None:
        if self.base is not None:
            text = self._read()
            if text and text != self.base:                    # another tab saved since: bring its changes in
                merge_into(store, json.loads(self.base), json.loads(text))
                self.merged += 1
        try:
            self._keep_copy()
        except OSError:
            pass                             # an earlier copy that can't be kept never stops a save
        folder = os.path.dirname(self.path) or '.'
        os.makedirs(folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=folder, prefix='.chapterbox-', suffix='.tmp')
        try:
            body = json.dumps(store, ensure_ascii=False)
            with os.fdopen(fd, 'w', encoding='utf-8') as f:
                f.write(body)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)   # all or nothing: a power cut never leaves half a file
        except BaseException:
            try:
                os.unlink(tmp)           # never leave a half-written temp file behind
            except OSError:
                pass
            raise
        self.base = body


class GistStorage:
    API = 'https://api.github.com'

    def __init__(self, token: str, gist_id: str, session: requests.Session | None = None):
        self.token, self.gist_id = token, gist_id
        self.http = session or requests.Session()
        self.base: str | None = None         # the gist as this copy of the app last read or wrote it
        self.version: str | None = None      # …and which revision of the gist that was
        self.updated: str = ''
        self.merged = 0                      # how many times another device's changes were brought in

    @property
    def headers(self):
        return {'Authorization': f'Bearer {self.token}', 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}

    def describe(self) -> str:
        return f'your private GitHub gist ({self.gist_id[:8]}…)'

    @classmethod
    def create(cls, token: str, session: requests.Session | None = None) -> str:
        http = session or requests.Session()
        r = http.post(f'{cls.API}/gists', headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json'},
                      json={'description': 'ChapterBox data (kept up to date by the ChapterBox Python app)', 'public': False,
                            'files': {GIST_FILE: {'content': json.dumps(M.empty_store())}}}, timeout=20)
        if r.status_code >= 300:
            raise StorageError(f'GitHub said {r.status_code}: {r.text[:200]}')
        return r.json()['id']

    def _get(self) -> tuple[str, dict]:
        r = self.http.get(f'{self.API}/gists/{self.gist_id}', headers=self.headers, timeout=20)
        if r.status_code >= 300:
            raise StorageError(f'GitHub said {r.status_code} when reading your data: {r.text[:200]}')
        g = r.json()
        f = (g.get('files') or {}).get(GIST_FILE)
        if not f:
            return '', g
        text = f.get('content') or ''
        if f.get('truncated') and f.get('raw_url'):   # big files come in full only from the raw link
            raw = self.http.get(f['raw_url'], headers=self.headers, timeout=30)
            if raw.status_code >= 300:
                raise StorageError(f'GitHub said {raw.status_code} when reading your data')
            text = raw.text
        return text, g

    def _seen(self, text: str, g: dict):
        h = (g.get('history') or [{}])[0]
        self.base, self.version, self.updated = text, h.get('version') or self.version, g.get('updated_at') or h.get('committed_at') or self.updated

    def load(self) -> dict:
        text, g = self._get()
        self._seen(text, g)
        return M.ensure(json.loads(text or '{}') or M.empty_store())

    def _latest(self) -> str | None:
        """The newest revision of the gist (a tiny request); None if GitHub didn't say."""
        try:
            r = self.http.get(f'{self.API}/gists/{self.gist_id}/commits?per_page=1', headers=self.headers, timeout=15)
            if r.status_code < 300 and r.json():
                return r.json()[0].get('version')
        except (requests.RequestException, ValueError, AttributeError, IndexError, KeyError, TypeError):
            pass
        return None

    def _newer(self, g: dict) -> bool:
        """Is this gist newer than what we last saw? (GitHub can briefly answer with an older copy: never merge that one.)"""
        hist = [h.get('version') for h in g.get('history') or []]
        if not hist or not self.version:
            return True
        if hist[0] == self.version:
            return False
        if self.version in hist:
            return True
        return (g.get('updated_at') or '') > (self.updated or '')

    # ---- ⏪ earlier copies: GitHub keeps every revision of a gist ----
    def history(self, pages: int = 10) -> list[dict]:
        """Earlier revisions, newest first: {'ref' (the revision), 'when' (ISO time, UTC)}. Every save is a revision, so
        this reads up to 'pages' × 100 of them (a few weeks for most people)."""
        out = []
        for page in range(1, pages + 1):
            r = self.http.get(f'{self.API}/gists/{self.gist_id}/commits?per_page=100&page={page}', headers=self.headers, timeout=20)
            if r.status_code >= 300:
                raise StorageError(f'GitHub said {r.status_code} when listing earlier copies')
            got = r.json() or []
            out += [{'ref': c['version'], 'when': c.get('committed_at') or ''} for c in got if isinstance(c, dict) and c.get('version')]
            if len(got) < 100:
                break
        return out

    def load_version(self, ref: str) -> dict:
        r = self.http.get(f'{self.API}/gists/{self.gist_id}/{ref}', headers=self.headers, timeout=20)
        if r.status_code >= 300:
            raise StorageError(f'GitHub said {r.status_code} when reading that copy')
        f = ((r.json() or {}).get('files') or {}).get(GIST_FILE) or {}
        text = f.get('content') or ''
        if f.get('truncated') and f.get('raw_url'):
            raw = self.http.get(f['raw_url'], headers=self.headers, timeout=30)
            if raw.status_code >= 300:
                raise StorageError(f'GitHub said {raw.status_code} when reading that copy')
            text = raw.text
        return M.ensure(json.loads(text or '{}') or M.empty_store())

    def save(self, store: dict) -> None:
        if self.base is not None and (self.version is None or self._latest() != self.version):
            text, g = self._get()                                     # someone saved since we last looked
            if text and text != self.base and self._newer(g):
                merge_into(store, json.loads(self.base), json.loads(text))
                self.merged += 1
        body = json.dumps(store, ensure_ascii=False)
        r = self.http.patch(f'{self.API}/gists/{self.gist_id}', headers=self.headers, json={'files': {GIST_FILE: {'content': body}}}, timeout=30)
        if r.status_code >= 300:
            raise StorageError(f'GitHub said {r.status_code} when saving: {r.text[:200]}')
        try:
            self._seen(body, r.json() or {})
        except ValueError:
            self.base, self.version = body, None


class BackgroundSaver:
    """Saves to a slow place (the gist: two calls to GitHub, about a second) without making you wait.

    save() takes a copy of your data and returns at once; a thread sends it. If you click again while a save is on its
    way, only the newest copy is sent next (nothing in between is needed: each copy has everything). When the gist turns
    out to have changes from another device, they were merged into the copy that was sent, and adopt() brings them into
    the data the app is holding, so the next save keeps them too. A failed save is kept in 'error' for the page to show
    and try again: every save sends all of your data, so the next one that works makes up for it."""

    def __init__(self, storage):
        self.storage = storage
        self.lock = threading.Lock()
        self.idle = threading.Condition(self.lock)
        self.queued: dict | None = None      # the newest copy, waiting to be sent
        self.busy = False                    # a copy is being sent right now
        self.remote: list[tuple[dict, dict]] = []   # (what was sent, what it became after merging another device's changes)
        self.error: str | None = None        # the last save that failed (cleared by one that works)
        self.merges = 0                      # how many times another device's changes came in (for the 🔄 toast)
        self.thread: threading.Thread | None = None

    def adopt(self, store: dict) -> int:
        """Bring changes another device made (found while saving in the background) into the data you're holding.
        Returns how many sets of changes came in. Call it from the app's own thread, never from the saver's."""
        with self.lock:
            got, self.remote = self.remote, []
        for sent, merged in got:
            merge_into(store, sent, merged)
        return len(got)

    def save(self, store: dict) -> int:
        """Send a copy of 'store' in the background. Returns how many sets of another device's changes came in first."""
        got = self.adopt(store)
        snap = json.loads(json.dumps(store, ensure_ascii=False))
        with self.lock:
            self.queued = snap
            if not self.thread or not self.thread.is_alive():
                self.thread = threading.Thread(target=self._run, name='chapterbox-save', daemon=True)
                self.thread.start()
        return got

    def _run(self):
        while True:
            with self.lock:
                snap, self.queued = self.queued, None
                if snap is None:
                    self.busy = False
                    self.idle.notify_all()
                    return
                self.busy = True
            sent = copy.deepcopy(snap)
            before = getattr(self.storage, 'merged', 0)
            try:
                self.storage.save(snap)          # may merge another device's changes into snap
                err = None
            except Exception as e:               # noqa: BLE001 (shown on the next run of the page; tried again with the next save)
                err = str(e) or e.__class__.__name__
            with self.lock:
                self.error = err                 # (the next save sends everything again, so nothing is lost for good)
                if not err and getattr(self.storage, 'merged', 0) != before:
                    self.merges += 1
                    self.remote.append((sent, snap))
                    if self.queued is not None:  # a newer copy was made before these changes were known: give it them too
                        merge_into(self.queued, sent, snap)

    def flush(self, timeout: float = 30) -> bool:
        """Wait until everything is sent (before reloading, and in tests). False if it is still going after timeout."""
        with self.lock:
            return self.idle.wait_for(lambda: not self.busy and self.queued is None, timeout)


def from_settings(secrets: dict | None, default_path: str = 'chapterbox_data.json'):
    """Gist storage when the app has a GitHub token in its secrets, otherwise a local file."""
    s = (secrets or {}).get('storage') or {}
    token, gist = s.get('github_token'), s.get('gist_id')
    if token and gist:
        return GistStorage(token, gist)
    return LocalStorage(os.environ.get('CHAPTERBOX_DATA', default_path))


# ---------------- ⏪ restoring an earlier copy ----------------
def day_copies(items: list[dict], tz, today: str, recent: int = 5) -> list[dict]:
    """From a list of revisions (newest first, 'when' in UTC), the ones worth offering: the last few of today (the
    newest is what you have now, so it is skipped), then the last copy of each earlier day, i.e. how your data stood
    at the end of that day. Each gets 'day' and 'time' in your time zone."""
    out, seen, n_today = [], set(), 0
    for i, x in enumerate(items):
        try:
            when = dt.datetime.fromisoformat(str(x['when']).replace('Z', '+00:00')).astimezone(tz)
        except (ValueError, KeyError):
            continue
        day = when.date().isoformat()
        if day >= today:
            if i == 0 or n_today >= recent:
                continue
            n_today += 1
        elif day in seen:
            continue
        seen.add(day)
        out.append({**x, 'day': day, 'time': when.strftime('%H:%M')})
    return out


def summary(store: dict) -> dict:
    """What a copy of your data holds, to compare before restoring it."""
    vids = [v for v in store.get('videos') or [] if isinstance(v, dict)]
    days = [k for k, x in (store.get('stats') or {}).items() if M.studied(x) >= 60]
    return {'lectures': sum(1 for v in vids if not M.is_self(v)), 'topics': sum(1 for v in vids if M.is_self(v)),
            'done': sum(len([d for d in (v.get('done') or {}).values() if d]) for v in vids),
            'notes': sum(len([n for n in (v.get('notes') or {}).values() if str(n or '').strip()]) for v in vids),
            'cards': len([c for c in store.get('cards') or [] if isinstance(c, dict)]),
            'days': len(days), 'last': max(days) if days else None}


# ---------------- backups (the website's format, both ways) ----------------
def export_backup(store: dict) -> str:
    """A backup the website can open too. Your own material (📖 self study) isn't something the website can play, so it
    travels in the Python-only part (py.material) and comes back when the backup is imported here."""
    if (store.get('py') or {}).get('account'):      # 👥 your login stays with your data, never in a backup file
        store = dict(store, py={k: v for k, v in store['py'].items() if k != 'account'})
    mats = M.materials(store)
    if not mats:
        return json.dumps(store, ensure_ascii=False)
    out = dict(store)
    out['courses'] = [c for c in store['courses'] if not M.is_self(c)]
    out['videos'] = [v for v in store['videos'] if not M.is_self(v)]
    out['py'] = dict(store.get('py') or {}, material={'courses': mats, 'videos': [v for v in store['videos'] if M.is_self(v)]})
    return json.dumps(out, ensure_ascii=False)


def merge_backup(store: dict, data: dict) -> tuple[int, int]:
    """Bring a ChapterBox backup in, like the website does: lectures are added or replaced by the saved copy,
    settings and study history are merged. Returns (added, updated)."""
    if not isinstance(data, dict) or not isinstance(data.get('videos'), list):
        raise ValueError("That file isn't a ChapterBox backup")
    added = updated = 0
    for v in data['videos']:
        if not isinstance(v, dict) or not v.get('ytId'):
            continue
        v.setdefault('done', {}); v.setdefault('notes', {}); v.setdefault('chapters', [])
        v.setdefault('id', 'v' + v['ytId'])
        i = next((n for n, x in enumerate(store['videos']) if x['id'] == v['id'] or x['ytId'] == v['ytId']), None)
        if i is None:
            store['videos'].append(v); added += 1
        else:
            store['videos'][i] = v; updated += 1
    for c in data.get('courses') or []:
        if not isinstance(c, dict) or not c.get('id') or not isinstance(c.get('order'), list):
            continue
        i = next((n for n, x in enumerate(store['courses']) if x['id'] == c['id']), None)
        if i is None:
            store['courses'].append(c)
        else:
            store['courses'][i] = c
    if isinstance(data.get('settings'), dict):
        store['settings'].update(data['settings'])
    for k, x in (data.get('stats') or {}).items():
        if not isinstance(x, dict):
            continue
        m = store['stats'].get(k) or {'s': 0, 'c': 0}
        merged = dict(m)
        for f in ('s', 'c', 'x', 'ss'):
            if f in x or f in m:
                merged[f] = max(m.get(f, 0) or 0, x.get(f, 0) or 0)
        for f in ('o', 'p', 'sk'):
            if isinstance(x.get(f), dict) or isinstance(m.get(f), dict):
                d = dict(m.get(f) or {})
                for kk, vv in (x.get(f) or {}).items():
                    d[kk] = max(d.get(kk, 0) or 0, vv or 0)
                merged[f] = d
        store['stats'][k] = merged
    if isinstance(data.get('blk'), list):
        seen = set()
        out = []
        for b in (store.get('blk') or []) + data['blk']:
            if not (isinstance(b, list) and len(b) >= 3):
                continue
            key = (round(b[0] / 1000), round(b[1] / 1000))
            if key in seen:
                continue
            seen.add(key); out.append(b)
        store['blk'] = sorted(out, key=lambda b: b[0])[-1000:]
    if isinstance(data.get('cards'), list):
        ids = {c.get('id') for c in store.get('cards') or []}
        store.setdefault('cards', []).extend(c for c in data['cards'] if isinstance(c, dict) and c.get('id') not in ids)
    if isinstance(data.get('hours'), list):
        store['hours'] = [max(a or 0, b or 0) for a, b in zip(store.get('hours') or [0] * 24, data['hours'])]
    for k in ('transcripts', 'docData', 'docs'):   # kept as they are, so a backup made here still has them for the website
        if k in data:
            store[k] = data[k]
    py = data.get('py')
    if isinstance(py, dict):
        mine = store.setdefault('py', {})
        for name in ('sessions', 'todos', 'ddays'):          # sessions, 🏠 your to-dos and D-days: each once
            ids = {x.get('id') for x in mine.get(name) or [] if isinstance(x, dict)}
            got = [x for x in py.get(name) or [] if isinstance(x, dict) and x.get('id') and x.get('id') not in ids]
            if got:
                mine.setdefault(name, []).extend(got)
        mine.setdefault('plans', {}).update(py.get('plans') or {})
        mat = py.get('material')                     # 📖 your own material, kept out of the website's lists
        if isinstance(mat, dict):
            have = {c['id'] for c in store['courses']}
            store['courses'].extend(c for c in mat.get('courses') or [] if isinstance(c, dict) and c.get('id') not in have)
            have = {v['id'] for v in store['videos']}
            for v in mat.get('videos') or []:
                if isinstance(v, dict) and v.get('id') and v['id'] not in have:
                    v.setdefault('done', {}); v.setdefault('notes', {}); v.setdefault('chapters', [])
                    store['videos'].append(v)
    return added, updated
