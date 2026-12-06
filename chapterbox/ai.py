"""🧠 Optional help from Claude: quiz questions for a chapter, and topic names for the equal parts a lecture was split into.

Everything here needs an Anthropic API key in the app's secrets:

    [ai]
    anthropic_api_key = "sk-ant-..."

Without one, the app works exactly as before (nothing here is called). The SDK is imported only when a call is made.
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor

from . import model as M

MODEL = 'claude-opus-5-5'
PART_RE = re.compile(r'^Part \d+$')
MAX_TX_CHARS = 60_000           # transcript text sent for one lecture (about 1.5 hours of speech)


class AIError(Exception):
    """Claude couldn't answer (no network, a bad key, out of credit…). The message is fit to show."""


def api_key(secrets: dict | None) -> str | None:
    k = ((secrets or {}).get('ai') or {}).get('anthropic_api_key')
    return str(k).strip() if k and str(k).strip() else None


def _ask(key: str, system: str, prompt: str, schema: dict, max_tokens: int = 4000) -> dict:
    """One request with a JSON answer that must match `schema`."""
    try:
        import anthropic
    except ImportError as e:                                    # requirements.txt has it; a laptop install may not
        raise AIError('The anthropic package is not installed (pip install anthropic)') from e
    client = anthropic.Anthropic(api_key=key, timeout=90.0)
    req = dict(model=MODEL, max_tokens=max_tokens, system=system, messages=[{'role': 'user', 'content': prompt}],
               output_config={'effort': 'low', 'format': {'type': 'json_schema', 'schema': schema}})
    try:
        try:                    # if Claude declines a question, the API retries it on another model by itself (fallbacks)
            r = client.beta.messages.create(**req, betas=['server-side-fallback-2026-07-01'], fallbacks='default')
        except anthropic.BadRequestError:
            r = client.messages.create(**req)                   # an account without that option: ask the plain way
    except anthropic.AuthenticationError as e:
        raise AIError('The Anthropic API key in the secrets was refused') from e
    except anthropic.PermissionDeniedError as e:
        raise AIError("The Anthropic API key isn't allowed to do this") from e
    except anthropic.RateLimitError as e:
        raise AIError('Claude is busy right now (rate limit). Try again in a minute') from e
    except anthropic.APIStatusError as e:
        raise AIError(f'Claude had a problem ({e.status_code}). Try again later') from e
    except anthropic.APIConnectionError as e:
        raise AIError("Couldn't reach Claude. Check the internet connection") from e
    if r.stop_reason == 'refusal':
        raise AIError('Claude declined this one')
    text = next((b.text for b in r.content if b.type == 'text'), '')
    try:
        return json.loads(text)
    except ValueError as e:
        raise AIError('Claude gave an answer I could not read. Try again') from e


# ---------------- transcripts (from the 📥 bookmark; kept only while the app is open) ----------------
def clean_transcript(tx) -> list[tuple[int, str]]:
    """[[seconds, text], ...] from the bookmark → sorted (seconds, text) pairs, junk left out."""
    out = []
    for x in tx or []:
        if isinstance(x, (list, tuple)) and len(x) >= 2 and isinstance(x[0], (int, float)) and isinstance(x[1], str) and x[1].strip():
            out.append((max(0, int(x[0])), ' '.join(x[1].split())[:2000]))
    out.sort(key=lambda x: x[0])
    return out


def transcript_between(tx: list[tuple[int, str]], a: int, b: int | None, limit: int = MAX_TX_CHARS) -> str:
    text = ' '.join(t for s, t in tx if s >= a and (b is None or s < b))
    return text[:limit]


# ---------------- 🏷 topic names for split parts ----------------
NAMES_SYSTEM = ('You name the parts of a recorded lecture for a student\'s study app. Each name is 2 to 6 words, says the main topic '
                'taught in that part, in the lecture\'s own terms, and in English even if the lecture mixes languages. No numbering, '
                'no quotes, no "Part", no "Introduction to" unless it really is an introduction.')


def is_auto_split(v: dict) -> bool:
    chs = v.get('chapters') or []
    return len(chs) > 1 and all(PART_RE.match(c.get('title') or '') for c in chs)


def name_parts(key: str, title: str, chapters: list[dict], tx: list[tuple[int, str]], duration: int | None = None) -> list[str] | None:
    """A topic name for each part, from what is said in it. None when a part has nothing said in it to go by."""
    chs = sorted(chapters, key=lambda c: c['start'])
    per = max(2000, MAX_TX_CHARS // max(1, len(chs)))
    texts = [transcript_between(tx, c['start'], chs[i + 1]['start'] if i + 1 < len(chs) else duration, per) for i, c in enumerate(chs)]
    if sum(1 for t in texts if len(t) > 80) < len(texts) / 2:
        return None
    body = f'Lecture: {title}\n\n' + '\n\n'.join(
        f'<part n="{i + 1}" from="{M.fmt(c["start"])}">\n{t or "(nothing said)"}\n</part>' for i, (c, t) in enumerate(zip(chs, texts)))
    body += f'\n\nGive exactly {len(chs)} names, one per part, in order.'
    schema = {'type': 'object', 'properties': {'names': {'type': 'array', 'items': {'type': 'string'}}}, 'required': ['names'], 'additionalProperties': False}
    names = _ask(key, NAMES_SYSTEM, body, schema, max_tokens=2000).get('names') or []
    names = [' '.join(str(n).split()).strip(' "\'.')[:80] for n in names]
    if len(names) != len(chs) or not all(names):
        return None
    return names


def name_split_lectures(key: str, videos: list[dict], transcripts: dict, progress=None, workers: int = 4) -> tuple[int, list[str]]:
    """Give the equal parts of these lectures topic names, where a transcript came with them. Returns (named, problems).
    The part a name replaces is only the title: chapter starts (and so progress and notes) stay as they are."""
    todo = [v for v in videos if is_auto_split(v) and transcripts.get(v['ytId'])]
    named, problems = 0, []

    def one(v):
        return v, name_parts(key, v['title'], v['chapters'], transcripts[v['ytId']], v.get('duration'))
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(one, v) for v in todo]
        for i, f in enumerate(futs, 1):
            try:
                v, names = f.result()
                if names:
                    for c, n in zip(sorted(v['chapters'], key=lambda c: c['start']), names):
                        c['title'] = n
                    named += 1
            except AIError as e:
                problems.append(str(e))
            if progress:
                progress(i, len(todo))
    return named, problems


# ---------------- 🧠 quiz questions for a chapter ----------------
QUIZ_SYSTEM = ('You write short multiple-choice quizzes that check whether a student understood one chapter of a lecture they just '
               'watched. Ask about ideas, not trivia like who said what or at what minute. Each question has 4 choices with exactly one '
               'correct, plausible wrong choices, and a one or two sentence explanation of the right answer. Use only what the material '
               'covers. Write in English.')


def quiz(key: str, course: str, lecture: str, chapter: str, others: list[str], notes: str = '', transcript: str = '', n: int = 5) -> list[dict]:
    """n questions: [{'q', 'choices': [4 strings], 'answer': index, 'why'}]."""
    parts = [f'Course: {course}', f'Lecture: {lecture}', f'This chapter: {chapter}']
    if others:
        parts.append('Other chapters of the lecture (for context, do not ask about them): ' + '; '.join(others[:40]))
    if transcript:
        parts.append(f'<transcript>\n{transcript[:MAX_TX_CHARS]}\n</transcript>')
    if notes.strip():
        parts.append(f'<my_notes>\n{notes.strip()[:6000]}\n</my_notes>')
    if not transcript:
        parts.append('There is no transcript: ask about what a chapter with this title in this lecture normally teaches.')
    parts.append(f'Write {n} questions.')
    schema = {'type': 'object', 'additionalProperties': False, 'required': ['questions'], 'properties': {'questions': {'type': 'array', 'items': {
        'type': 'object', 'additionalProperties': False, 'required': ['q', 'choices', 'answer', 'why'],
        'properties': {'q': {'type': 'string'}, 'choices': {'type': 'array', 'items': {'type': 'string'}}, 'answer': {'type': 'integer'}, 'why': {'type': 'string'}}}}}}
    out = []
    for x in _ask(key, QUIZ_SYSTEM, '\n\n'.join(parts), schema).get('questions') or []:
        ch = [str(c).strip() for c in x.get('choices') or [] if str(c).strip()]
        a = x.get('answer')
        if str(x.get('q') or '').strip() and 2 <= len(ch) <= 6 and isinstance(a, int) and 0 <= a < len(ch):
            out.append({'q': str(x['q']).strip(), 'choices': ch, 'answer': a, 'why': str(x.get('why') or '').strip()})
    if not out:
        raise AIError('Claude gave no usable questions. Try again')
    return out[:n]


def as_card(x: dict) -> dict:
    """A quiz question as a flashcard: the question on the front, the right answer and why on the back."""
    return {'q': x['q'], 'a': x['choices'][x['answer']] + (f"\n\n{x['why']}" if x.get('why') else '')}
