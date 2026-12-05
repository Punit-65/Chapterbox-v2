"""The week as a table, and the coming sessions as a calendar file."""
from __future__ import annotations

from .. import model as M
from .advice import session_what, subject_title
from .planner import session_done


# ---------------- the week as a table, and calendar files ----------------
def week_rows(store: dict, days: list[dict]) -> list[dict]:
    rows = []
    for d in days:
        for s in d['sessions']:
            vid = sum(u['vlen'] for u in s['units'])
            rows.append({'Date': d['k'], 'Day': M.DAYS[M.dow(d['k'])], 'Start': M.fmt_clock(s['a']), 'End': M.fmt_clock(s['b']),
                         'Subject': ('Practice · ' if s.get('prac') else '') + ('Review' if s.get('rev') else 'Self study' if s.get('self') else subject_title(store, s['s'])),
                         'What to study': session_what(store, s), 'Video': M.fmt(vid) if vid else '–', 'Study time': M.fmt(s['len']),
                         '_video_s': vid, '_study_s': s['len'], '_key': 'rev' if s.get('rev') else 'self' if s.get('self') else s['s']})
    return rows


def ics(store: dict, days: list[dict], now: int, app_url: str = '', alarm: bool = True) -> tuple[str, int]:
    """The coming sessions as a calendar file, with a reminder 10 minutes before each one."""
    import datetime as dt
    esc = lambda x: str(x).replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')
    when = lambda base, m: (base + dt.timedelta(minutes=m)).strftime('%Y%m%dT%H%M00')
    L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChapterBox//Study coach (Python)//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:ChapterBox study']
    n = 0
    utc = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    today = (store.get('py') or {}).get('today')
    for day in days:
        base = dt.datetime.combine(M.parse_day(day['k']), dt.time())
        for i, s in enumerate(day['sessions']):
            if day.get('today') and (s['b'] <= now or session_done(store, s, today)):
                continue
            title = '🔁 Review & flashcards' if s.get('rev') else '📖 Self study' if s.get('self') else (('✍️ Practice: ' if s.get('prac') else '📚 ') + subject_title(store, s['s']))
            desc = session_what(store, s) + (f'\n\nOpen ChapterBox: {app_url}' if app_url else '')
            L += ['BEGIN:VEVENT', f'UID:chapterbox-py-{day["k"]}-{i + 1}@chapterbox', f'DTSTAMP:{utc}', f'DTSTART:{when(base, s["a"])}',
                  f'DTEND:{when(base, s["b"])}', f'SUMMARY:{esc(title)}', f'DESCRIPTION:{esc(desc)}']
            if alarm:
                L += ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Study time', 'TRIGGER:-PT10M', 'END:VALARM']
            L.append('END:VEVENT')
            n += 1
    L.append('END:VCALENDAR')
    return '\r\n'.join(L) + '\r\n', n
