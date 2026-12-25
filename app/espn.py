"""Turn ESPN's data into simple dictionaries."""
from config import ESPN
from util import parse_time


def scoreboard_url(week=None):
    """week is (season type, week number, year), or None for this week."""
    if week is None:
        return ESPN + "/scoreboard"
    return ESPN + "/scoreboard?seasontype=%s&week=%s&dates=%s" % week


def summary_url(game_id):
    return ESPN + "/summary?event=" + game_id


def parse_team(c):
    team = c.get("team") or {}
    record = ""
    for r in c.get("records") or []:
        if r.get("type") == "total":
            record = r.get("summary") or ""
    return {
        "id": c.get("id") or team.get("id"),
        "abbr": team.get("abbreviation") or "TBD",
        "name": team.get("shortDisplayName") or team.get("displayName") or "TBD",
        "color": team.get("color") or "888888",
        "logo": team.get("logoDark") or team.get("logo") or "",
        "score": c.get("score") or "0",
        "record": record,
        "winner": bool(c.get("winner")),
        "quarters": [q.get("displayValue") or "" for q in c.get("linescores") or []],
    }


def parse_game(event):
    comp = event["competitions"][0]
    status = event.get("status") or comp.get("status") or {}
    kind = status.get("type") or {}
    sides = {c.get("homeAway"): parse_team(c) for c in comp["competitors"]}
    sit = comp.get("situation") or {}
    return {
        "id": event["id"],
        "start": parse_time(event.get("date")),
        "tbd": comp.get("timeValid") is False,
        "state": kind.get("state") or "pre",       # pre, in or post
        "detail": kind.get("shortDetail") or "",
        "halftime": kind.get("name") == "STATUS_HALFTIME",
        "away": sides["away"],
        "home": sides["home"],
        "tv": comp.get("broadcast") or "",
        "possession": sit.get("possession"),
        "down": sit.get("downDistanceText") or "",
        "red_zone": bool(sit.get("isRedZone")),
        "last_play": (sit.get("lastPlay") or {}).get("text") or "",
    }


def parse_scoreboard(data):
    games = []
    for event in data.get("events") or []:
        try:
            games.append(parse_game(event))
        except (KeyError, IndexError, TypeError):
            continue    # one odd game should not hide the rest
    season = data.get("season") or {}
    now = (str(season.get("type")), str((data.get("week") or {}).get("number")),
           str(season.get("year")))
    return {"games": games, "week": now, "weeks": parse_weeks(data, now[2])}


def parse_weeks(data, year):
    """Every week in the season as (label, dates, week key)."""
    weeks = []
    for league in (data.get("leagues") or [])[:1]:
        for part in league.get("calendar") or []:
            if not isinstance(part, dict):
                continue
            for e in part.get("entries") or []:
                label = e.get("label") or ""
                if part.get("value") == "1" and label.startswith("Preseason") is False:
                    label = "Pre: " + label
                weeks.append((label, e.get("detail") or "",
                              (str(part.get("value")), str(e.get("value")), year)))
    return weeks


def sort_games(games):
    """Live first, then upcoming, then finished."""
    order = {"in": 0, "pre": 1, "post": 2}
    return sorted(games, key=lambda g: (order.get(g["state"], 1), g["start"] or 0, g["id"]))


def parse_play(p):
    return {
        "text": p.get("text") or (p.get("type") or {}).get("text") or "",
        "clock": (p.get("clock") or {}).get("displayValue") or "",
        "period": (p.get("period") or {}).get("number") or 0,
        "down": (p.get("start") or {}).get("shortDownDistanceText") or
                (p.get("start") or {}).get("downDistanceText") or "",
        "scoring": bool(p.get("scoringPlay")),
        "away": p.get("awayScore"),
        "home": p.get("homeScore"),
    }


def parse_summary(data):
    """Drives and scoring plays, newest first."""
    drives = data.get("drives") or {}
    raw = list(drives.get("previous") or [])
    current = drives.get("current")
    if current:
        # The current drive is often repeated in the previous list.
        raw = [d for d in raw if d.get("id") != current.get("id")] + [current]
    out = []
    for d in raw:
        plays = [parse_play(p) for p in d.get("plays") or []]
        plays.reverse()
        out.append({
            "id": d.get("id") or "",
            "team": (d.get("team") or {}).get("abbreviation") or "",
            "result": d.get("displayResult") or "",
            "about": d.get("description") or "",
            "scored": bool(d.get("isScore")),
            "plays": plays,
        })
    out.reverse()
    scoring = []
    for p in data.get("scoringPlays") or []:
        play = parse_play(p)
        play["team"] = (p.get("team") or {}).get("abbreviation") or ""
        scoring.append(play)
    scoring.reverse()
    return {"drives": out, "scoring": scoring}
