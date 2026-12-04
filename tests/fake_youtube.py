"""Pages shaped like YouTube's (the parts ChapterBox reads), so chapter reading is tested without the internet."""
import json

PLAYLIST = 'PLfakeCalculus0000000000000000001'
LECTURES = {
    'calcLect001': ('Calculus 1 Lecture 1: Limits', 5400, [(0, 'Intro'), (420, 'What is a limit'), (1800, 'Limit laws'), (3600, 'Examples')]),
    'calcLect002': ('Calculus 1 Lecture 2: Continuity', 4800, []),                        # no chapters on YouTube
    'calcLect003': ('Calculus 1 Lecture 3: Derivatives', 6000, [(0, 'Welcome'), (900, 'Slopes'), (2700, 'Power rule')]),
}


def _script(name: str, obj) -> str:
    return f'<script nonce="x">var {name} = {json.dumps(obj)};</script>'


def watch_page(vid: str, blocked: bool = False, chapters_in_description: bool = False, macro_only: bool = False) -> str:
    """chapters_in_description: the chapters are only timestamps in the description; macro_only: only in the
    "In this video" panel under the video (no chapter markers on the progress bar)."""
    if blocked:
        return '<html><body>Sign in to confirm you’re not a bot</body></html>'
    title, length, chs = LECTURES[vid]
    desc = 'Notes at example.com\n' + '\n'.join(f'{s // 60}:{s % 60:02d} {t}' for s, t in chs) if chapters_in_description else 'Notes at example.com'
    markers = [] if (chapters_in_description or macro_only) else [{'chapterRenderer': {'title': {'simpleText': t}, 'timeRangeStartMillis': s * 1000}} for s, t in chs]
    panel = [{'macroMarkersListItemRenderer': {'title': {'simpleText': t}, 'onTap': {'watchEndpoint': {'videoId': vid, 'startTimeSeconds': s}}}} for s, t in chs] if macro_only else []
    data = {'contents': {'twoColumnWatchNextResults': {}}, 'engagementPanels': [{'engagementPanelSectionListRenderer': {'content': {'macroMarkersListRenderer': {'contents': panel}}}}],
            'playerOverlays': {'playerOverlayRenderer': {'decoratedPlayerBarRenderer': {'decoratedPlayerBarRenderer': {'playerBar': {
                'multiMarkersPlayerBarRenderer': {'markersMap': [{'key': 'DESCRIPTION_CHAPTERS', 'value': {'chapters': markers}}] if markers else []}}}}}}}
    player = {'videoDetails': {'videoId': vid, 'title': title, 'lengthSeconds': str(length), 'shortDescription': desc}}
    # the website's bookmark reads the title with a regex on "videoDetails":{"videoId":…,"title":…
    return ('<html><head></head><body>' + _script('ytInitialPlayerResponse', player) + _script('ytInitialData', data) +
            f'<div>"lengthSeconds":"{length}"</div></body></html>')


def playlist_page() -> str:
    data = {'header': {'pageHeaderRenderer': {'pageTitle': 'Calculus 1 (Fake Prof)'}},
            'contents': {'items': [{'lockupViewModel': {'contentType': 'LOCKUP_CONTENT_TYPE_VIDEO', 'contentId': vid,
                                                        'metadata': {'lockupMetadataViewModel': {'title': {'content': t}}}}}
                                   for vid, (t, _, _) in LECTURES.items()]}}
    return '<html><body>' + _script('ytInitialData', data) + '</body></html>'
