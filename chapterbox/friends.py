"""👥 Study with friends: a shared board of how long each of you studied today.

No new service or account. Each friend's app keeps a small *card* (name, today's study time, goal, streak, studying
right now or not) in a secret gist of its own, written with the same GitHub token the app already uses for your data.
A secret gist can't be found by searching, but anyone who has its id can read it: that id is your **friend code**.
You give your code to friends, they give you theirs, and each app reads the others' cards from GitHub.

Only the card is shared: never your courses, notes or the gist that holds your data. GitHub tells us who owns each
card's gist, so a friend's name always comes with their real GitHub login (nobody can pretend to be someone else).
"""
from __future__ import annotations

import datetime as dt
import json
import re
from zoneinfo import ZoneInfo

import requests

from . import model as M

CARD_FILE = 'chapterbox-friend.json'
API = 'https://api.github.com'
STALE_RUN = 8 * 3600          # "studying now" for longer than this: they forgot to stop the timer, don't count it


class FriendError(Exception):
    pass


TOKEN_FIX = ('The app’s GitHub token isn’t allowed to make gists. On GitHub open Settings → Developer settings → '
             'Personal access tokens, open the token this app uses and set **Gists** to **Read and write** '
             '(a classic token: tick **gist**). Then press the button again.')


def _problem(r: requests.Response, doing: str = '') -> FriendError:
    """A GitHub refusal, in words a person can act on."""
    if r.status_code in (401, 403, 404) and ('personal access token' in r.text or r.status_code == 401):
        if r.status_code == 401:
            return FriendError('GitHub didn’t accept the app’s token (it may have expired). Make a new one and put it in the app’s secrets.')
        return FriendError(TOKEN_FIX)
    return FriendError(f'GitHub said {r.status_code}{doing}: {r.text[:200]}')


# ---------------- your card ----------------
def card(store: dict, name: str, day: str, goal: float, now_ts: float) -> dict:
    """What your friends see. 'today' is finished study only; a timer that is running is sent as 'since' and each
    app adds the time since then itself (so the board keeps ticking without saving every minute)."""
    run = (store.get('py') or {}).get('run')
    stats = store.get('stats') or {}
    week = sum(M.studied(stats.get(M.add_days(day, -i))) for i in range(7))
    return {
        'v': 1,
        'name': (name or '').strip()[:30] or 'A friend',
        'day': day,
        'tz': (store.get('py') or {}).get('tz') or 'Asia/Kolkata',
        'today': round(M.studied(stats.get(day))),
        'week': round(week),
        'goal': round(goal or 0),
        'streak': M.streak(store, day),
        'since': round(run['start']) if run and run.get('start') else None,
        'at': round(now_ts),
    }


def same_card(a: dict | None, b: dict | None) -> bool:
    """Nothing a friend would notice changed (the time it was made doesn't count)."""
    strip = lambda c: {k: v for k, v in (c or {}).items() if k != 'at'}
    return a is not None and b is not None and strip(a) == strip(b)


# ---------------- friend codes ----------------
_CODE = re.compile(r'(?<![0-9a-f])([0-9a-f]{20}|[0-9a-f]{32})(?![0-9a-f])')


def parse_code(text: str) -> str | None:
    """A friend code is a gist id; a pasted gist link works too."""
    m = _CODE.search((text or '').strip().lower())
    return m.group(1) if m else None


# ---------------- reading a friend's card ----------------
def _num(x, lo=0, hi=10 ** 9) -> float:
    return max(lo, min(hi, float(x))) if isinstance(x, (int, float)) and not isinstance(x, bool) else 0


def clean(raw: dict) -> dict:
    """A card from someone else's gist: keep only what we know, with sane types (it's their file, not ours)."""
    if not isinstance(raw, dict):
        raise FriendError("That code isn't a ChapterBox friend code")
    if raw.get('off'):
        return {'off': True, 'name': str(raw.get('name') or '')[:30]}
    day = raw.get('day') if isinstance(raw.get('day'), str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', raw.get('day') or '') else None
    tz = raw.get('tz') if isinstance(raw.get('tz'), str) else 'UTC'
    try:
        ZoneInfo(tz)
    except Exception:
        tz = 'UTC'
    since = raw.get('since')
    return {'name': str(raw.get('name') or 'A friend')[:30], 'day': day, 'tz': tz, 'today': _num(raw.get('today'), hi=86400),
            'week': _num(raw.get('week'), hi=7 * 86400), 'goal': _num(raw.get('goal'), hi=86400), 'streak': int(_num(raw.get('streak'), hi=100000)),
            'since': _num(since, hi=1e11) if since else None, 'at': _num(raw.get('at'), hi=1e11)}


def live(c: dict, now: dt.datetime) -> dict:
    """A card as it stands right now: a card from yesterday (their time zone) means nothing studied yet today, and a
    running timer adds the time since it started."""
    out = {'today': 0.0, 'week': c.get('week', 0), 'goal': c.get('goal', 0), 'streak': c.get('streak', 0), 'studying': False}
    if c.get('off') or not c.get('day'):
        return out
    their_day = M.day_key(now.astimezone(ZoneInfo(c['tz'])).date())
    ts = now.timestamp()
    if c['day'] == their_day:
        out['today'] = c['today']
    elif M.day_diff(c['day'], their_day) > 1:
        out['streak'] = 0                    # a whole day missed since (or their app hasn't been opened)
    since = c.get('since')
    if since and 0 <= ts - since <= STALE_RUN:
        start_day = M.day_key(dt.datetime.fromtimestamp(since, ZoneInfo(c['tz'])).date())
        out['studying'] = True
        out['today'] += ts - (since if start_day == their_day else dt.datetime.combine(now.astimezone(ZoneInfo(c['tz'])).date(), dt.time(), ZoneInfo(c['tz'])).timestamp())
    return out


# ---------------- GitHub ----------------
class Hub:
    """Writes your card and reads your friends' cards (api.github.com, with your token)."""

    def __init__(self, token: str, session: requests.Session | None = None):
        self.token = token
        self.http = session or requests.Session()

    @property
    def headers(self):
        return {'Authorization': f'Bearer {self.token}', 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}

    def create(self, c: dict) -> str:
        """A new secret gist for your card. Returns its id: your friend code."""
        r = self.http.post(f'{API}/gists', headers=self.headers, timeout=20,
                           json={'description': 'ChapterBox study-with-friends card (only today\'s study time)', 'public': False,
                                 'files': {CARD_FILE: {'content': json.dumps(c)}}})
        if r.status_code >= 300:
            raise _problem(r)
        return r.json()['id']

    def publish(self, code: str, c: dict) -> None:
        r = self.http.patch(f'{API}/gists/{code}', headers=self.headers, timeout=20, json={'files': {CARD_FILE: {'content': json.dumps(c)}}})
        if r.status_code >= 300:
            raise _problem(r, ' when sharing your card')

    def fetch(self, code: str) -> dict:
        """A friend's card, with the GitHub login that owns it."""
        r = self.http.get(f'{API}/gists/{code}', headers=self.headers, timeout=15)
        if r.status_code == 404:
            raise FriendError('No card with that code (check it, or ask your friend to turn sharing on again)')
        if r.status_code >= 300:
            raise FriendError(f'GitHub said {r.status_code}')
        g = r.json() or {}
        f = (g.get('files') or {}).get(CARD_FILE)
        if not f:
            raise FriendError("That code isn't a ChapterBox friend code")
        text = f.get('content') or ''
        if f.get('truncated'):
            raise FriendError('That card is too big to be a ChapterBox card')
        try:
            c = clean(json.loads(text))
        except ValueError:
            raise FriendError("That card couldn't be read") from None
        c['login'] = str(((g.get('owner') or {}).get('login')) or '')[:40]
        return c
