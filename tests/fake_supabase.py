"""A Supabase project without the network: accounts (/auth/v1) and the four tables of supabase/setup.sql (/rest/v1),
with the same rules (you see only people in your groups and change only your own rows). test_social_sql.py checks
the real rules on a real Postgres."""
import itertools
import json as J
import time
import uuid


class R:
    def __init__(self, status, body=None):
        self.status_code, self._body = status, body
        self.text = '' if body is None else J.dumps(body)

    def json(self):
        return self._body


class FakeSupabase:
    def __init__(self, confirm_email=False, google=True):
        self.confirm_email, self.google = confirm_email, google
        self.codes = {}                       # Google sign-ins waiting: code -> (uid, email, code_challenge)
        self.users = {}                       # email -> {'id', 'password', 'name', 'confirmed'}
        self.access, self.refresh = {}, {}    # token -> uid
        self.profiles, self.daily, self.groups, self.members = {}, {}, {}, {}
        self.calls = []
        self.n = itertools.count(1)
        self.now = time.time()                # the clock tokens run out by

    # ---------------- accounts ----------------
    def add_user(self, email, password='secret1', name=None, profile=None):
        uid = str(uuid.UUID(int=next(self.n)))
        self.users[email] = {'id': uid, 'password': password, 'name': name, 'confirmed': True}
        if profile is not None:
            self.profiles[uid] = {'id': uid, 'name': name or email, 'status': '', 'tz': 'Asia/Kolkata', 'day': None, 'today': 0, 'goal': 0,
                                  'streak': 0, 'since': None, 'updated_at': None, **profile}
        return uid

    def _session(self, uid, email):
        a, r = f'at-{next(self.n)}', f'rt-{next(self.n)}'
        self.access[a], self.refresh[r] = uid, uid
        return {'access_token': a, 'refresh_token': r, 'expires_in': 3600, 'expires_at': self.now + 3600, 'user': {'id': uid, 'email': email}}

    def post(self, url, headers=None, json=None, timeout=None):
        self.calls.append(('POST', url.split('/v1/', 1)[1]))
        assert headers['apikey'].startswith('sb_publishable')
        path = url.split('/auth/v1/', 1)[1]
        email = (json or {}).get('email')
        if path == 'signup':
            if email in self.users:
                return R(422, {'code': 422, 'error_code': 'user_already_exists', 'msg': 'User already registered'})
            uid = self.add_user(email, json['password'], json['data']['name'])
            self.users[email]['confirmed'] = not self.confirm_email
            if self.confirm_email:
                return R(200, {'id': uid, 'email': email})
            return R(200, self._session(uid, email))
        if path == 'token?grant_type=password':
            u = self.users.get(email)
            if not u or u['password'] != json['password']:
                return R(400, {'code': 400, 'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'})
            if not u['confirmed']:
                return R(400, {'code': 400, 'error_code': 'email_not_confirmed', 'msg': 'Email not confirmed'})
            return R(200, self._session(u['id'], email))
        if path == 'token?grant_type=refresh_token':
            uid = self.refresh.pop(json['refresh_token'], None)        # each refresh token works once
            if not uid:
                return R(400, {'code': 400, 'error_code': 'refresh_token_not_found', 'msg': 'Invalid Refresh Token: Refresh Token Not Found'})
            email = next(e for e, u in self.users.items() if u['id'] == uid)
            return R(200, self._session(uid, email))
        if path == 'token?grant_type=pkce':
            got = self.codes.pop(json['auth_code'], None)              # each code works once
            if not got:
                return R(404, {'code': 404, 'error_code': 'flow_state_not_found', 'msg': 'invalid flow state, no valid flow state found'})
            uid, email, ch = got
            from chapterbox.social import challenge
            if challenge(json['code_verifier']) != ch:
                return R(400, {'code': 400, 'error_code': 'bad_code_verifier', 'msg': 'code challenge does not match previously saved code verifier'})
            return R(200, self._session(uid, email))
        if path == 'recover':
            return R(200, {})
        if path == 'logout':
            self.access.pop(headers['Authorization'].split()[1], None)
            return R(204)
        return R(404, {'msg': 'no such route'})

    def get(self, url, headers=None, timeout=None):
        self.calls.append(('GET', url.split('/v1/', 1)[1]))
        if url.endswith('/auth/v1/settings'):
            return R(200, {'external': {'email': True, 'google': self.google}})
        return R(404, {'msg': 'no such route'})

    def google_says_yes(self, authorize_url, email, name='Google person'):
        """What happens in the browser: Google signs the person in (making the account the first time), and Supabase
        sends them back to redirect_to?code=..."""
        from urllib.parse import parse_qs, urlsplit
        q = {k: v[0] for k, v in parse_qs(urlsplit(authorize_url).query).items()}
        assert q['provider'] == 'google' and q['code_challenge_method'] == 's256'
        if email not in self.users:
            self.add_user(email, password=None, name=name)
        code = f'code-{next(self.n)}'
        self.codes[code] = (self.users[email]['id'], email, q['code_challenge'])
        return q['redirect_to'], code

    # ---------------- the database ----------------
    def _mates(self, uid):
        mine = {g for g, u in self.members if u == uid}
        return {u for g, u in self.members if g in mine} | {uid}

    def request(self, method, url, headers=None, params=None, json=None, timeout=None):
        path = url.split('/rest/v1/', 1)[1]
        self.calls.append((method, path))
        uid = self.access.get(headers['Authorization'].split()[1])
        if not uid:
            return R(401, {'message': 'JWT expired'})
        p = params or {}
        eq = lambda k: (p.get(k) or '')[3:] if (p.get(k) or '').startswith('eq.') else None
        inn = lambda k: (p.get(k) or '')[4:-1].split(',') if (p.get(k) or '').startswith('in.(') else None
        mates = self._mates(uid)
        if path == 'profiles' and method == 'GET':
            want = set(inn('id') or [eq('id')])
            return R(200, [dict(x) for i, x in self.profiles.items() if i in want and i in mates])
        if path == 'profiles' and method == 'POST':
            if json['id'] != uid:
                return R(403, {'message': 'new row violates row-level security policy for table "profiles"'})
            if not json.get('name'):   # like Postgres: required fields are checked before it looks for the row you have
                return R(400, {'code': '23502', 'message': 'null value in column "name" of relation "profiles" violates not-null constraint'})
            row = self.profiles.get(uid)
            if row is None:
                row = self.profiles[uid] = {'status': '', 'tz': 'Asia/Kolkata', 'day': None, 'today': 0, 'goal': 0, 'streak': 0, 'since': None}
            row.update(json)
            return R(201)
        if path == 'profiles' and method == 'PATCH':
            if eq('id') == uid and uid in self.profiles:     # only your own row (the rule "change mine")
                self.profiles[uid].update(json)
            return R(204)
        if path == 'daily' and method == 'POST':
            for d in json:
                if d['user_id'] != uid:
                    return R(403, {'message': 'new row violates row-level security policy for table "daily"'})
                self.daily[(uid, d['day'])] = d['secs']
            return R(201)
        if path == 'daily' and method == 'GET':
            who, frm = set(inn('user_id')), p['day'][4:]
            return R(200, [{'user_id': u, 'day': d, 'secs': s} for (u, d), s in self.daily.items() if u in who and u in mates and d >= frm])
        if path == 'groups' and method == 'GET':
            mine = {g for g, u in self.members if u == uid}
            return R(200, sorted((dict(g) for i, g in self.groups.items() if i in mine), key=lambda g: g['created_at']))
        if path == 'groups' and method in ('PATCH', 'DELETE'):
            g = self.groups.get(eq('id'))
            if g and g['owner'] == uid:
                if method == 'PATCH':
                    g.update(json)
                else:
                    del self.groups[g['id']]
                    self.members = {k: v for k, v in self.members.items() if k[0] != g['id']}
            return R(204)
        if path == 'members' and method == 'GET':
            gid = eq('group_id')
            if (gid, uid) not in self.members:
                return R(200, [])
            return R(200, [{'user_id': u, 'joined_at': t} for (g, u), t in self.members.items() if g == gid])
        if path == 'members' and method == 'DELETE':
            gid, who = eq('group_id'), eq('user_id')
            if who == uid or (self.groups.get(gid) or {}).get('owner') == uid:
                self.members.pop((gid, who), None)
            return R(204)
        if path == 'rpc/create_group':
            gid = str(uuid.UUID(int=10 ** 6 + next(self.n)))
            g = self.groups[gid] = {'id': gid, 'name': json['p_name'], 'about': json.get('p_about') or '', 'code': f'C0DE{next(self.n):04d}'[-8:],
                                    'owner': uid, 'goal': json.get('p_goal') or 0, 'created_at': f'2026-12-06T00:00:{next(self.n):02d}Z'}
            self.members[(gid, uid)] = g['created_at']
            return R(200, dict(g))
        if path == 'rpc/join_group':
            g = next((g for g in self.groups.values() if g['code'] == json['p_code'].strip().upper()), None)
            if not g:
                return R(400, {'code': 'P0001', 'message': 'No group with that code'})
            self.members.setdefault((g['id'], uid), '2026-12-06T01:00:00Z')
            return R(200, dict(g))
        return R(404, {'message': f'no route {method} {path}'})
