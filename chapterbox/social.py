"""👥 Study groups, like YPT: an account, groups you make or join with a code, and a board of everyone's study time.

Everything lives in one free Supabase project (its accounts and its database), which every friend's app points at:
put its address and its *publishable* key in the app's secrets ([social] url, key; see supabase/README.md). Those two
are safe to give to friends: what each person can see and change is decided by the rules in supabase/setup.sql
(you see only the people in your groups, and change only your own numbers).

What goes up: your name, a short status line, today's study time, your daily goal, your streak, when a timer you are
running started, your time zone, and one number per day (seconds studied). Never your courses, notes or anything else.
"""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import secrets
import time
import urllib.parse
from zoneinfo import ZoneInfo

import requests

from . import model as M

STALE_RUN = 8 * 3600          # "studying now" for longer than this: they forgot to stop the timer, don't count it
BACKFILL = 35                 # days of history sent once after you log in (enough for "this month")


class SocialError(Exception):
    pass


def _says(r) -> str:
    """What Supabase said went wrong, in its own words (its replies differ between accounts and the database)."""
    try:
        j = r.json() or {}
    except ValueError:
        return r.text[:200]
    if not isinstance(j, dict):
        return str(j)[:200]
    return str(j.get('msg') or j.get('error_description') or j.get('message') or j.get('error') or r.text)[:200]


FRIENDLY = {
    'Invalid login credentials': 'Wrong email or password',
    'Email not confirmed': 'Open the link in the email Supabase sent you first, then log in',
    'User already registered': 'There is already an account with that email: log in instead',
}


def _err(r, doing: str) -> SocialError:
    said = _says(r)
    if r.status_code == 429:
        return SocialError('Too many tries just now. Wait a minute and try again')
    return SocialError(FRIENDLY.get(said, f'{said}' if said else f'{doing} failed ({r.status_code})'))


# ---------------- talking to Supabase ----------------
class Client:
    """Accounts (/auth/v1) and the database (/rest/v1) of one Supabase project. 'session' is the logged-in user:
    {'access', 'refresh', 'expires', 'uid', 'email'}; it is refreshed by itself, and on_refresh is told about the new
    one (the refresh token changes every time, so the app keeps the newest)."""

    def __init__(self, url: str, key: str, http=None, clock=time.time):
        self.url, self.key = url.rstrip('/'), key
        self.http = http or requests.Session()
        self.clock = clock
        self.session: dict | None = None
        self.on_refresh = None

    # --- accounts ---
    def _auth(self, path: str, body: dict, bearer: str | None = None):
        h = {'apikey': self.key, 'Content-Type': 'application/json'}
        if bearer:
            h['Authorization'] = f'Bearer {bearer}'
        return self.http.post(f'{self.url}/auth/v1/{path}', headers=h, json=body, timeout=20)

    def _took(self, j: dict) -> dict:
        exp = j.get('expires_at') or (self.clock() + float(j.get('expires_in') or 3600))
        u = j.get('user') or {}
        self.session = {'access': j['access_token'], 'refresh': j['refresh_token'], 'expires': float(exp), 'uid': u.get('id'), 'email': u.get('email')}
        return self.session

    def sign_up(self, email: str, password: str, name: str) -> dict | None:
        """A new account. Returns the session, or None when Supabase first wants the email confirmed."""
        r = self._auth('signup', {'email': email.strip(), 'password': password, 'data': {'name': name.strip()[:30]}})
        if r.status_code >= 300:
            raise _err(r, 'Making the account')
        j = r.json() or {}
        return self._took(j) if j.get('access_token') else None

    def sign_in(self, email: str, password: str) -> dict:
        r = self._auth('token?grant_type=password', {'email': email.strip(), 'password': password})
        if r.status_code >= 300:
            raise _err(r, 'Logging in')
        return self._took(r.json())

    def providers(self) -> dict:
        """Which ways to log in the project has turned on: {'google': True, 'email': True, ...} (empty if unknown)."""
        try:
            r = self.http.get(f'{self.url}/auth/v1/settings', headers={'apikey': self.key}, timeout=10)
            return dict((r.json() or {}).get('external') or {}) if r.status_code < 300 else {}
        except (requests.RequestException, ValueError, AttributeError):
            return {}

    # --- Google (Supabase does the Google part; we get a one-time code back on our own address) ---
    def google_url(self, back_to: str, verifier: str) -> str:
        """Where 'Continue with Google' goes. Google sends you to Supabase, and Supabase back to back_to?code=..."""
        q = urllib.parse.urlencode({'provider': 'google', 'redirect_to': back_to, 'code_challenge': challenge(verifier), 'code_challenge_method': 's256'})
        return f'{self.url}/auth/v1/authorize?{q}'

    def google_done(self, code: str, verifier: str) -> dict:
        """Swap the code Supabase sent back (with the secret only this app knows) for a login."""
        r = self._auth('token?grant_type=pkce', {'auth_code': code, 'code_verifier': verifier})
        if r.status_code >= 300:
            raise _err(r, 'Signing in with Google')
        return self._took(r.json())

    def resume(self, refresh: str) -> dict:
        """Log in again with a saved refresh token (no password)."""
        r = self._auth('token?grant_type=refresh_token', {'refresh_token': refresh})
        if r.status_code >= 300:
            self.session = None
            raise _err(r, 'Staying logged in')
        s = self._took(r.json())
        if self.on_refresh:
            self.on_refresh(s)
        return s

    def sign_out(self):
        if self.session:
            try:
                self._auth('logout', {}, self.session['access'])
            except requests.RequestException:
                pass
        self.session = None

    @property
    def uid(self) -> str | None:
        return (self.session or {}).get('uid')

    # --- the database ---
    def _call(self, method: str, path: str, params: dict | None = None, body=None, prefer: str | None = None, doing: str = 'That'):
        if not self.session:
            raise SocialError('Log in first')
        if self.session['expires'] - self.clock() < 60:
            self.resume(self.session['refresh'])
        for again in (True, False):
            h = {'apikey': self.key, 'Authorization': f"Bearer {self.session['access']}", 'Content-Type': 'application/json'}
            if prefer:
                h['Prefer'] = prefer
            r = self.http.request(method, f'{self.url}/rest/v1/{path}', headers=h, params=params, json=body, timeout=20)
            if r.status_code == 401 and again:              # the access token ran out early: refresh once and retry
                self.resume(self.session['refresh'])
                continue
            if r.status_code >= 300:
                raise _err(r, doing)
            return r.json() if r.text.strip() else None

    def profile(self) -> dict | None:
        rows = self._call('GET', 'profiles', {'id': f'eq.{self.uid}', 'select': '*'}, doing='Reading your profile')
        return rows[0] if rows else None

    def save_profile(self, fields: dict):
        """Makes or changes your row. It must have your name: the database checks a row's required fields before it looks
        for the one you already have. Only your own row can be written: the database checks that too."""
        self._call('POST', 'profiles', {'on_conflict': 'id'}, {**fields, 'id': self.uid, 'updated_at': _iso(self.clock())},
                   prefer='resolution=merge-duplicates,return=minimal', doing='Saving your profile')

    def share_card(self, card: dict):
        """Your numbers, into the row you already have (nothing happens if you have none)."""
        self._call('PATCH', 'profiles', {'id': f'eq.{self.uid}'}, {**card, 'updated_at': _iso(self.clock())},
                   prefer='return=minimal', doing='Saving your profile')

    def save_days(self, days: dict[str, float]):
        if days:
            rows = [{'user_id': self.uid, 'day': k, 'secs': int(min(86400, max(0, round(v))))} for k, v in sorted(days.items())]
            self._call('POST', 'daily', {'on_conflict': 'user_id,day'}, rows, prefer='resolution=merge-duplicates,return=minimal', doing='Saving your study time')

    def groups(self) -> list[dict]:
        return self._call('GET', 'groups', {'select': '*', 'order': 'created_at'}, doing='Reading your groups') or []

    def create_group(self, name: str, about: str = '', goal: int = 0) -> dict:
        return self._call('POST', 'rpc/create_group', body={'p_name': name, 'p_about': about, 'p_goal': int(goal)}, doing='Making the group')

    def join_group(self, code: str) -> dict:
        return self._call('POST', 'rpc/join_group', body={'p_code': code.strip()}, doing='Joining the group')

    def edit_group(self, gid: str, fields: dict):
        self._call('PATCH', 'groups', {'id': f'eq.{gid}'}, fields, prefer='return=minimal', doing='Saving the group')

    def leave_group(self, gid: str, uid: str | None = None):
        """Leave (or, as its owner, take someone out of) a group."""
        self._call('DELETE', 'members', {'group_id': f'eq.{gid}', 'user_id': f'eq.{uid or self.uid}'}, prefer='return=minimal', doing='Leaving the group')

    def delete_group(self, gid: str):
        self._call('DELETE', 'groups', {'id': f'eq.{gid}'}, prefer='return=minimal', doing='Deleting the group')

    def board(self, gid: str, since_day: str) -> tuple[list[dict], list[dict]]:
        """Everyone in a group: their profiles, and their days from since_day on."""
        ids = [m['user_id'] for m in self._call('GET', 'members', {'group_id': f'eq.{gid}', 'select': 'user_id,joined_at'}, doing='Reading the group') or []]
        if not ids:
            return [], []
        inn = f"in.({','.join(ids)})"
        people = self._call('GET', 'profiles', {'id': inn, 'select': '*'}, doing='Reading the group') or []
        days = self._call('GET', 'daily', {'user_id': inn, 'day': f'gte.{since_day}', 'select': 'user_id,day,secs'}, doing='Reading the group') or []
        return people, days


def new_verifier() -> str:
    """The secret half of a Google sign-in (PKCE): it stays in the app, only its fingerprint goes to Google."""
    return secrets.token_urlsafe(48)


def challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')


def back_address(url: str) -> str:
    """This app's 👥 Friends page, from the address the browser has open (whatever page, whatever ?query)."""
    u = urllib.parse.urlsplit(url or '')
    base = u.path.replace('/~/+', '').rstrip('/')                # Streamlit Cloud serves the app itself under /~/+/
    base = base[:base.rfind('/')] if base.rsplit('/', 1)[-1] in PAGES else base
    return urllib.parse.urlunsplit((u.scheme, u.netloc, f'{base}/friends', '', ''))


PAGES = {'friends', 'watch', 'self-study', 'coach', 'insights', 'courses', 'search', 'settings', 'home'}


def _iso(ts: float) -> str:
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).isoformat()


def _ts(x) -> float | None:
    if not x:
        return None
    try:
        return dt.datetime.fromisoformat(str(x).replace('Z', '+00:00')).timestamp()
    except ValueError:
        return None


# ---------------- your numbers ----------------
def my_card(store: dict, day: str, goal: float) -> dict:
    """What goes into your profile row. 'today' is finished study only; a running timer goes as 'since' and each app
    adds the time since then itself (so the board keeps ticking without sending every minute)."""
    run = (store.get('py') or {}).get('run')
    return {'tz': (store.get('py') or {}).get('tz') or 'Asia/Kolkata', 'day': day,
            'today': int(min(86400, round(M.studied((store.get('stats') or {}).get(day))))), 'goal': int(min(86400, round(goal or 0))),
            'streak': M.streak(store, day), 'since': _iso(run['start']) if run and run.get('start') else None}


def my_days(store: dict, day: str, n: int) -> dict[str, float]:
    stats = store.get('stats') or {}
    out = {}
    for i in range(n):
        k = M.add_days(day, -i)
        v = M.studied(stats.get(k))
        if v or i == 0:
            out[k] = v
    return out


# ---------------- a person as they stand right now ----------------
def _tz(name) -> ZoneInfo:
    try:
        return ZoneInfo(str(name))
    except Exception:
        return ZoneInfo('UTC')


def live(p: dict, now: dt.datetime) -> dict:
    """Someone's profile right now: a row from an earlier day (their time zone) means nothing studied yet today, and a
    running timer adds the time since it started (from midnight, if it started yesterday)."""
    z = _tz(p.get('tz'))
    their_day = M.day_key(now.astimezone(z).date())
    day = str(p.get('day') or '')
    out = {'today': 0.0, 'studying': False, 'streak': int(p.get('streak') or 0), 'day': their_day}
    if day == their_day:
        out['today'] = float(p.get('today') or 0)
    elif not day or M.day_diff(day, their_day) > 1:
        out['streak'] = 0                    # a whole day missed since (or their app hasn't been opened)
    since, ts = _ts(p.get('since')), now.timestamp()
    if since and 0 <= ts - since <= STALE_RUN:
        midnight = dt.datetime.combine(now.astimezone(z).date(), dt.time(), z).timestamp()
        out['studying'] = True
        out['today'] += ts - max(since, midnight)
    return out


PERIODS = {'today': 'Today', 'week': 'This week', 'month': 'This month'}


def period_start(day: str, period: str) -> str:
    """The first day of a period, ending on 'day': this week from Monday (like YPT), this month from the 1st."""
    if period == 'week':
        return M.add_days(day, -((M.parse_day(day).weekday())))
    if period == 'month':
        return day[:8] + '01'
    return day


def ranking(people: list[dict], days: list[dict], period: str, now: dt.datetime, me: str | None = None) -> list[dict]:
    """Everyone in a group, most studied first: each person's own today (live), plus their earlier days in the period
    (counted in their own calendar)."""
    per: dict[str, dict[str, float]] = {}
    for d in days:
        per.setdefault(str(d.get('user_id')), {})[str(d.get('day'))] = float(d.get('secs') or 0)
    out = []
    for p in people:
        lv = live(p, now)
        today = lv['day']
        start = period_start(today, period)
        earlier = sum(v for k, v in per.get(str(p['id']), {}).items() if start <= k < today)
        out.append({'id': p['id'], 'name': p.get('name') or 'Someone', 'status': p.get('status') or '', 'me': p['id'] == me,
                    'total': lv['today'] + earlier, 'today': lv['today'], 'studying': lv['studying'], 'streak': lv['streak'],
                    'goal': float(p.get('goal') or 0), 'seen': _ts(p.get('updated_at'))})
    out.sort(key=lambda r: (-r['total'], r['name'].lower()))
    return out


def ago(ts: float | None, now: float) -> str:
    if not ts:
        return 'not seen yet'
    s = max(0, now - ts)
    if s < 120:
        return 'just now'
    if s < 3600:
        return f'{int(s // 60)} min ago'
    if s < 86400:
        return f'{int(s // 3600)} h ago'
    return f'{int(s // 86400)} d ago'
