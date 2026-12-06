"""🔎 One search over everything you wrote and study: chapter and lecture names, your notes, and your flashcards.

Every word you type has to be there (in any order, any case), so "newton law" finds "Newton's second law".
Results come best first: a match in a name beats one in a note or a card, and a whole-phrase match beats scattered words.
"""
from __future__ import annotations

import re

from . import model as M

KINDS = {'chapter': '🎬 Chapter', 'note': '📝 Note', 'card': '🃏 Flashcard'}


def words(q: str) -> list[str]:
    return [w for w in re.split(r'\s+', str(q or '').strip().lower()) if w]


def _hit(text: str, ws: list[str]) -> bool:
    t = str(text or '').lower()
    return bool(ws) and all(w in t for w in ws)


def snippet(text: str, ws: list[str], width: int = 160) -> str:
    """The part of a long text around the first word found, on one line."""
    t = ' '.join(str(text or '').split())
    if len(t) <= width:
        return t
    low = t.lower()
    at = min((low.find(w) for w in ws if low.find(w) >= 0), default=0)
    a = max(0, at - width // 3)
    b = min(len(t), a + width)
    a = max(0, b - width)
    return ('…' if a else '') + t[a:b].strip() + ('…' if b < len(t) else '')


def _score(kind: str, text: str, q: str) -> int:
    base = {'chapter': 30, 'note': 20, 'card': 10}[kind]
    low = str(text or '').lower()
    return base + (8 if q in low else 0) + (4 if low.startswith(q) else 0)


def _name(store: dict, o: dict, v: dict, c: dict, n: int, own: bool) -> str:
    """A chapter's name as the pages show it; a lecture or topic that is one piece goes by its own title."""
    if n <= 1:
        return v['title']
    return c['title'] if own else M.part_title(store, o, v, c)


def search(store: dict, query: str, kinds: set[str] | None = None, limit: int = 60) -> list[dict]:
    """What matches the query. Each result: kind, title (what it is), where (subject, and the lecture in a course),
    text (the matching note or the card's answer), vid and key (the chapter to open), self (your own material),
    and for a card q and a."""
    ws = words(query)
    if not ws:
        return []
    q = ' '.join(ws)
    kinds = kinds or set(KINDS)
    out = []
    by_id = {v['id']: v for v in store.get('videos') or []}
    for v in store.get('videos') or []:
        o = M.owner_of(store, v)
        own = M.is_self(v) or M.is_self(o)
        chs = M.chapters(store, v)
        course = M.is_course(o)
        for c in chs:
            name = _name(store, o, v, c, len(chs), own)
            where = o['title'] + (f" · {v['title']}" if course and len(chs) > 1 and not own else '')
            base = {'vid': v['id'], 'key': c['key'], 'where': where, 'self': own, 'title': name}
            if 'chapter' in kinds:
                full = f"{name} {v['title']} {o['title']}"      # "calculus limits" finds the Limits chapter of Calculus
                if _hit(full, ws):
                    out.append({**base, 'kind': 'chapter', 'text': '', 'score': _score('chapter', name, q)})
            note = (v.get('notes') or {}).get(c['key']) or ''
            if 'note' in kinds and note and _hit(note, ws):
                out.append({**base, 'kind': 'note', 'text': snippet(note, ws), 'score': _score('note', note, q)})
    if 'card' in kinds:
        for x in store.get('cards') or []:
            if not isinstance(x, dict):
                continue
            qa = f"{x.get('q', '')}\n{x.get('a', '')}"
            if not _hit(qa, ws):
                continue
            v = by_id.get(x.get('v'))
            c = M.find_chapter(store, v, x.get('k')) if v else None
            if not v or not c:
                continue
            o = M.owner_of(store, v)
            own = M.is_self(v) or M.is_self(o)
            title = _name(store, o, v, c, len(M.chapters(store, v)), own)
            out.append({'kind': 'card', 'vid': v['id'], 'key': c['key'], 'where': o['title'] if title == o['title'] else f"{o['title']} · {title}", 'self': own, 'title': str(x.get('q', '')),
                        'text': str(x.get('a', '')), 'q': str(x.get('q', '')), 'a': str(x.get('a', '')), 'id': x.get('id'),
                        'score': _score('card', qa, q)})
    out.sort(key=lambda r: -r['score'])           # stable: same score keeps the order of your courses
    return out[:limit]
