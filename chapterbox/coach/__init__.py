"""🧭 The study coach: one planner for every course, built around your real day.

How it plans:
* a day never gets more than the free time between your commitments and meals, so missed work can't pile up
* deadlines first: each deadline subject gets what it MUST do today, then (earliest deadline first) its steady share;
  a deadline that can't be met any more gets at most 60% of a day, so it doesn't make the others late too
* the rest is shared by priority, and no subject goes past its own daily limit (which includes its practice)
* long videos are cut into equal parts (no scraps), real chapters stay whole, short videos share a session
* free stretches are filled in time order; each goes to the subject owed the biggest part of its share whose next part
  fits; subjects take turns (at most 2 in a row, 4 if a deadline is in danger); the hardest goes first while you're fresh

The ML "brain" (see ml.py) can feed it: your learned pace per subject, predicted chapter difficulty and the time of day
you really study. Without a brain it uses your settings and the title rules.

The parts: schedule (settings, free time), planner (filling days, today and the future, status), advice (words for a session,
what the coach tells you, fix options), export (week table, calendar file). Everything is available as coach.<name>.
"""
from __future__ import annotations

from .schedule import (  # noqa: F401
    best_start, busy_on, cal, cfg_of, coach_on,
    day_hours, day_info, ENERGY, fit_cap, free_slots, MEALS,
    num, PACES, PNAME, PRIO, sub_of, target_min,
    usable,
)
from .planner import (  # noqa: F401
    day_sig, days_from, energy_today, fill_day, future, make_diff,
    pack, plan_day, plan_days, removed, rev_map, session_done,
    simulate, split_unit, status, today_plan, unit_done, units_for,
)
from .advice import (  # noqa: F401
    fix_options, messages, self_ideas, session_name, session_state, session_what, subject_title,
    unit_label,
)
from .export import (  # noqa: F401
    ics, week_rows,
)
