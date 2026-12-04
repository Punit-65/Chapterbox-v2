"""Where your data lives.

* On your laptop: a JSON file next to the app (chapterbox_data.json).
* Online (Streamlit Cloud forgets files when it restarts): a private GitHub gist, using a token you put in the
  app's secrets. The file is the same JSON as a ChapterBox backup.
"""
from __future__ import annotations

import json
import os
import tempfile

import requests

from . import model as M

GIST_FILE = 'chapterbox-data.json'


class StorageError(Exception):
    pass


class LocalStorage:
    def __init__(self, path: str):
        self.path = os.path.abspath(path)

    def describe(self) -> str:
        return f'a file on this computer ({self.path})'

    def load(self) -> dict:
        if not os.path.exists(self.path):
            return M.ensure(M.empty_store())
        with open(self.path, encoding='utf-8') as f:
            return M.ensure(json.load(f))

    def save(self, store: dict) -> None:
        folder = os.path.dirname(self.path) or '.'
        fd, tmp = tempfile.mkstemp(dir=folder, suffix='.tmp')
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            json.dump(store, f, ensure_ascii=False)
        os.replace(tmp, self.path)   # all or nothing: a power cut never leaves half a file


class GistStorage:
    API = 'https://api.github.com'

    def __init__(self, token: str, gist_id: str, session: requests.Session | None = None):
        self.token, self.gist_id = token, gist_id
        self.http = session or requests.Session()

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

    def load(self) -> dict:
        r = self.http.get(f'{self.API}/gists/{self.gist_id}', headers=self.headers, timeout=20)
        if r.status_code >= 300:
            raise StorageError(f'GitHub said {r.status_code} when reading your data: {r.text[:200]}')
        f = (r.json().get('files') or {}).get(GIST_FILE)
        if not f:
            return M.ensure(M.empty_store())
        text = f.get('content') or ''
        if f.get('truncated') and f.get('raw_url'):   # big files come in full only from the raw link
            raw = self.http.get(f['raw_url'], headers=self.headers, timeout=30)
            if raw.status_code >= 300:
                raise StorageError(f'GitHub said {raw.status_code} when reading your data')
            text = raw.text
        return M.ensure(json.loads(text or '{}') or M.empty_store())

    def save(self, store: dict) -> None:
        r = self.http.patch(f'{self.API}/gists/{self.gist_id}', headers=self.headers,
                            json={'files': {GIST_FILE: {'content': json.dumps(store, ensure_ascii=False)}}}, timeout=30)
        if r.status_code >= 300:
            raise StorageError(f'GitHub said {r.status_code} when saving: {r.text[:200]}')


def from_settings(secrets: dict | None, default_path: str = 'chapterbox_data.json'):
    """Gist storage when the app has a GitHub token in its secrets, otherwise a local file."""
    s = (secrets or {}).get('storage') or {}
    token, gist = s.get('github_token'), s.get('gist_id')
    if token and gist:
        return GistStorage(token, gist)
    return LocalStorage(os.environ.get('CHAPTERBOX_DATA', default_path))


# ---------------- backups (the website's format, both ways) ----------------
def export_backup(store: dict) -> str:
    return json.dumps(store, ensure_ascii=False)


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
        for f in ('s', 'c', 'x'):
            if f in x or f in m:
                merged[f] = max(m.get(f, 0) or 0, x.get(f, 0) or 0)
        for f in ('o', 'p'):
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
        ids = {s.get('id') for s in mine.get('sessions') or []}
        mine.setdefault('sessions', []).extend(s for s in py.get('sessions') or [] if s.get('id') not in ids)
        mine.setdefault('plans', {}).update(py.get('plans') or {})
    return added, updated
