"""Build the HTML for each part of the screen.

Prices are left as empty <b class="px"> tags. main.py fills them in, so a price
can change without redrawing anything around it.
"""
import polymarket
from util import esc, money, signed


def price_tag(market, side):
    return '<b class="px" data-t="%s" data-s="%d">–</b>' % (esc(market["token"]), side)


def outcome_label(market, side, short=None):
    """'Packers −3.5', 'Over 45.5' or a plain outcome name.

    Give short team names to get the compact form for cards: 'GB −3.5', 'O 45.5'.
    """
    name = market["outcomes"][side]
    label = (short or {}).get(name, name)
    line = market["line"]
    if line is None:
        return label
    if polymarket.is_spread(market):
        return label + " " + signed(line if side == 0 else -line)
    if name in ("Over", "Under"):
        return "%s %g" % (name if short is None else name[0], line)
    return label


def logo(team):
    url = team["logo"]
    at = url.find("/i/teamlogos/")
    if at > 0:      # ask ESPN for a small version
        url = "https://a.espncdn.com/combiner/i?img=" + url[at:] + "&h=80&w=80"
    if not url:
        return '<span class="logo"></span>'
    return '<img class="logo" src="%s" alt="" width="32" height="32">' % esc(url)


def status(game, when):
    if game["state"] == "pre":
        return '<span class="when">%s</span>' % esc(when)
    if game["state"] == "in":
        return '<span class="live">Live</span> <span class="when">%s</span>' % esc(game["detail"])
    return '<span class="when">%s</span>' % esc(game["detail"])


def team_row(game, side):
    team = game[side]
    started = game["state"] != "pre"
    has_ball = game["state"] == "in" and game["possession"] == team["id"]
    classes = "team"
    if game["state"] == "post" and game["home" if side == "away" else "away"]["winner"]:
        classes += " lost"
    return ('<div class="%s" style="--team:#%s">%s<span class="name">%s%s</span>'
            '<span class="record">%s</span><span class="score">%s</span></div>') % (
        classes, esc(team["color"]), logo(team), esc(team["name"]),
        '<i class="ball" title="Has the ball"><span class="sr">has the ball</span></i>' if has_ball else "",
        esc(team["record"]), esc(team["score"]) if started else "")


def situation(game):
    if game["state"] != "in":
        return ""
    bits = ""
    if game["down"]:
        bits = '<p class="down">%s%s</p>' % (
            esc(game["down"]), ' <span class="redzone">Red zone</span>' if game["red_zone"] else "")
    if game["last_play"]:
        bits += '<p class="last">%s</p>' % esc(game["last_play"].strip())
    return '<div class="situation">%s</div>' % bits if bits else ""


def ticker(game, mains, loaded):
    """The three headline markets shown on a card."""
    if not mains:
        text = "No Polymarket markets found" if loaded else "Loading markets…"
        return '<p class="quiet">%s</p>' % text
    short = {game["away"]["name"]: game["away"]["abbr"], game["home"]["name"]: game["home"]["abbr"]}
    names = {"moneyline": "Win", "spreads": "Spread", "totals": "Total"}
    rows = ""
    for m in mains:
        rows += '<div class="tick"><span class="kind">%s</span>' % names[m["type"]]
        for side in (0, 1):
            rows += '<span class="quote"><span>%s</span>%s</span>' % (
                esc(outcome_label(m, side, short)), price_tag(m, side))
        rows += "</div>"
    return '<div class="ticker">%s</div>' % rows


def card(game, when, mains, loaded):
    meta = '<div class="meta"><span>%s</span><span class="tv">%s</span></div>' % (
        status(game, when), esc(game["tv"]))
    return meta + team_row(game, "away") + team_row(game, "home") + situation(game) + \
        ticker(game, mains, loaded)


def board(games, selected):
    """Empty cards in their sections."""
    out = ""
    for state, title in (("in", "Live now"), ("pre", "Upcoming"), ("post", "Final")):
        group = [g for g in games if g["state"] == state]
        if not group:
            continue
        out += '<section><h2>%s</h2><div class="cards">' % title
        for g in group:
            here = ' aria-current="true"' if g["id"] == selected else ""
            out += '<a class="card %s" id="card-%s" href="#%s"%s></a>' % (state, g["id"], g["id"], here)
        out += "</div></section>"
    return out or '<p class="empty">No games this week.</p>'


def week_options(weeks, current):
    return "".join(['<option value="%d"%s>%s</option>' % (
        i, " selected" if w[2] == current else "",
        esc(w[0] + (" · " + w[1] if w[1] else ""))) for i, w in enumerate(weeks)])


# ---- One game ------------------------------------------------------------

def game_header(game, when):
    out = '<div class="meta"><span>%s</span><span class="tv">%s</span></div>' % (
        status(game, when), esc(game["tv"]))
    out += team_row(game, "away") + team_row(game, "home") + situation(game)
    count = max(len(game["away"]["quarters"]), len(game["home"]["quarters"]))
    if game["state"] != "pre" and count:
        heads = "".join(["<th>%s</th>" % (i + 1 if i < 4 else "OT") for i in range(count)])
        rows = ""
        for side in ("away", "home"):
            q = game[side]["quarters"]
            cells = "".join(["<td>%s</td>" % esc(q[i] if i < len(q) else "") for i in range(count)])
            rows += '<tr><th scope="row">%s</th>%s<td><b>%s</b></td></tr>' % (
                esc(game[side]["abbr"]), cells, esc(game[side]["score"]))
        out += ('<table class="line"><thead><tr><th><span class="sr">Team</span></th>%s<th>T</th>'
                '</tr></thead><tbody>%s</tbody></table>') % (heads, rows)
    return out


TABS = (("markets", "Markets"), ("plays", "Plays"), ("scoring", "Scoring"))


def tabs(game_id, current):
    return "".join(['<a href="#%s/%s"%s>%s</a>' % (
        game_id, key, ' aria-current="page"' if key == current else "", name)
        for key, name in TABS])


def group_chips(names, current):
    return "".join(['<button type="button" data-group="%s" aria-pressed="%s">%s</button>' % (
        esc(n), "true" if n == current else "false", esc(n)) for n in names])


def row_label(m):
    if polymarket.is_spread(m) or m["type"].endswith("moneyline"):
        return ""
    if m["type"].endswith("totals") and "team" not in m["type"]:
        return ""
    if m["outcomes"][0] == "Yes":
        return m["name"]
    return m["question"].split(" O/U")[0].split(": O/U")[0].rstrip(":")


def market_row(m):
    label = row_label(m)
    out = '<li class="market%s%s" data-m="%s">' % (
        " closed" if m["closed"] else "", "" if label else " bare", esc(m["token"]))
    out += '<span class="about">%s<small>%s</small></span>' % (
        "<span>%s</span>" % esc(label) if label else "",
        "Closed" if m["closed"] else money(m["volume"]) + (" traded" if label else ""))
    for side in (0, 1):
        out += '<span class="quote"><span>%s</span>%s</span>' % (
            esc(outcome_label(m, side)), price_tag(m, side))
    return out + "</li>"


def market_list(sections, slug, state):
    if state == "loading":
        return '<p class="empty">Loading markets…</p>'
    if state == "failed":
        return '<p class="empty">Polymarket did not respond. Trying again shortly.</p>'
    if not sections:
        return '<p class="empty">No markets match. Try another group, or turn off "Open only".</p>'
    out = ""
    for title, rows in sections:
        out += '<h3>%s <small>%d</small></h3><ul>%s</ul>' % (
            esc(title), len(rows), "".join([market_row(m) for m in rows]))
    if slug:
        out += ('<p class="quiet"><a href="https://polymarket.com/event/%s" target="_blank" '
                'rel="noopener">See this game on Polymarket</a></p>') % esc(slug)
    return out


def play_row(p, game, team=""):
    period = "" if not p["period"] else ("Q%d" % p["period"] if p["period"] < 5 else "OT")
    score = ""
    if p["scoring"] or team:
        score = '<b class="tally">%s %s, %s %s</b>' % (
            esc(game["away"]["abbr"]), esc(p["away"]), esc(game["home"]["abbr"]), esc(p["home"]))
    return ('<li class="play%s"><span class="clock">%s<br>%s</span><div>%s<p>%s</p>%s</div></li>') % (
        " scoring" if p["scoring"] else "", period, esc(p["clock"]),
        '<small>%s</small>' % esc(team or p["down"]) if team or p["down"] else "",
        esc(p["text"].strip()), score)


def plays(summary, game):
    if not summary["drives"]:
        return '<p class="empty">Plays appear here after kickoff.</p>'
    out = ""
    for d in summary["drives"]:
        about = " · ".join([x for x in (d["result"], d["about"]) if x])
        out += '<h3>%s <small>%s</small></h3><ul>%s</ul>' % (
            esc(d["team"]), esc(about), "".join([play_row(p, game) for p in d["plays"]]))
    return out


def scoring(summary, game):
    if not summary["scoring"]:
        return '<p class="empty">No scores yet.</p>'
    return "<ul>%s</ul>" % "".join([play_row(p, game, p["team"]) for p in summary["scoring"]])
