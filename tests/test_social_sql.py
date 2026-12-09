"""supabase/setup.sql (and guests.sql) on a real Postgres: they run (twice), and the rules let you see only your group
mates, change only your own rows, and keep guests out of Friends. Skipped where Postgres isn't installed (GitHub's runners have it)."""
import glob
import os
import shutil
import subprocess

import pytest

HERE = os.path.dirname(__file__)
SETUP = os.path.join(HERE, '..', 'supabase', 'setup.sql')
GUESTS = os.path.join(HERE, '..', 'supabase', 'guests.sql')
BIN = next(iter(sorted(glob.glob('/usr/lib/postgresql/*/bin'), reverse=True)), None) or (os.path.dirname(shutil.which('initdb')) if shutil.which('initdb') else None)

pytestmark = pytest.mark.skipif(not BIN or os.geteuid() == 0, reason='needs Postgres, run as a normal user')

# What Supabase has and a bare Postgres doesn't: the auth schema, auth.uid(), auth.jwt() and the two roles.
PRELUDE = """
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create role anon nologin; create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c'),
                              ('00000000-0000-0000-0000-00000000000d');
"""
A, B, C, D = (f'00000000-0000-0000-0000-00000000000{x}' for x in 'abcd')


@pytest.fixture(scope='module')
def pg(tmp_path_factory):
    d = tmp_path_factory.mktemp('pg')
    subprocess.run([f'{BIN}/initdb', '-D', str(d / 'data'), '-A', 'trust', '-U', 'postgres'], check=True, capture_output=True)
    subprocess.run([f'{BIN}/pg_ctl', '-D', str(d / 'data'), '-o', f"-k {d} -p 5499 -c listen_addresses=''", '-l', str(d / 'log'), '-w', 'start'],
                   check=True, capture_output=True)

    def sql(text, as_user=None, ok=True, guest=False):
        if as_user:
            claims = '{"is_anonymous": %s}' % ('true' if guest else 'false')
            text = f"set role authenticated; set request.jwt.claim.sub = '{as_user}'; set request.jwt.claims = '{claims}';\n{text}"
        r = subprocess.run(['psql', '-h', str(d), '-p', '5499', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'], input=text,
                           capture_output=True, text=True)
        if ok:
            assert r.returncode == 0, r.stderr
        return r.stdout.strip() if r.returncode == 0 else 'ERROR: ' + r.stderr.strip()

    sql(PRELUDE)
    with open(SETUP, encoding='utf-8') as f:
        setup = f.read()
    with open(GUESTS, encoding='utf-8') as f:
        guests = f.read()
    sql(setup)
    sql(guests)
    sql(setup)                                       # running them again is safe
    sql(guests)
    yield sql
    subprocess.run([f'{BIN}/pg_ctl', '-D', str(d / 'data'), '-m', 'fast', 'stop'], capture_output=True)


def test_the_rules_keep_each_person_to_their_groups(pg):
    pg(f"insert into profiles (id, name) values ('{A}', 'Asha');", A)
    assert 'row-level security' in pg(f"insert into profiles (id, name) values ('{B}', 'fake');", A, ok=False)       # not someone else's row
    code = pg("select code from create_group('Night owls');", A)
    assert len(code) == 8
    pg(f"insert into daily values ('{A}', '2026-12-06', 3600);", A)
    pg(f"insert into profiles (id, name) values ('{B}', 'Bo');", B)
    assert pg('select count(*) from profiles;', B) == '1'                     # before joining: only yourself
    assert pg(f"select name from join_group('{code.lower()}');", B) == 'Night owls'
    assert pg('select string_agg(name, \',\' order by name) from profiles;', B) == 'Asha,Bo'
    assert pg('select secs from daily;', B) == '3600'
    pg(f"update profiles set name = 'hacked' where id = '{A}';", B)          # someone else's row: nothing changes
    pg('delete from groups;', B)                                             # not the owner: nothing happens
    assert pg(f"select name from profiles where id = '{A}';", A) == 'Asha'
    assert pg('select count(*) from groups;', A) == '1'
    assert pg('select count(*) from profiles;', C) == '0'                     # in no group: sees nobody
    assert 'permission denied' in pg(f"insert into members select id, '{C}' from groups;", C, ok=False)   # only with the code
    assert 'No group with that code' in pg("select join_group('NOPE1234');", C, ok=False)
    pg(f"delete from members where user_id = '{B}';", A)                      # the owner takes Bo out
    assert pg('select count(*) from members;', A) == '1'
    assert 'permission denied' in pg('set role anon; select count(*) from profiles;', ok=False)          # logged out: nothing at all


def test_guests_get_no_friends(pg):
    """A guest (an anonymous sign-in, supabase/guests.sql) can't make, join or see groups, or put up a profile."""
    code = pg("select code from create_group('Guests welcome?');", A)
    assert 'Sign in with Google' in pg("select create_group('Mine');", D, ok=False, guest=True)
    assert 'Sign in with Google' in pg(f"select join_group('{code}');", D, ok=False, guest=True)
    assert 'row-level security' in pg(f"insert into profiles (id, name) values ('{D}', 'Guest');", D, ok=False, guest=True)
    assert 'row-level security' in pg(f"insert into daily values ('{D}', '2026-12-09', 60);", D, ok=False, guest=True)
    assert pg('select count(*) from profiles;', A, guest=True) == '0'          # even someone's own rows, while a guest
    assert pg('select count(*) from groups;', A, guest=True) == '0'
    assert pg('select count(*) from groups;', A) != '0'                       # the same person signed in normally sees them
    # once they add Google (same id, is_anonymous false) it all works
    assert pg(f"select name from join_group('{code}');", D) == 'Guests welcome?'
