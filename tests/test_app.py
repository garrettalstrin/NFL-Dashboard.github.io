import json
from datetime import datetime, timezone

import espn
import polymarket
import util
import views
from polymarket import Book


def market(token="a", kind="spreads", line=-3.5, bid=0.5, ask=0.52, volume=10, closed=False, **more):
    m = {"token": token, "other": token + "2", "outcomes": ["Bills", "Broncos"], "question": "q",
         "name": "n", "type": kind, "line": line, "volume": volume, "closed": closed,
         "bid": bid, "ask": ask, "last": None, "price": 1.0 if closed else None}
    m.update(more)
    return m


# ---- util ----

def test_times_match_python():
    for text in ("2026-12-25T18:00Z", "2027-01-01T01:15Z", "2028-02-29T23:59Z", "2027-03-01T00:00Z"):
        when = datetime.strptime(text, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc)
        assert util.parse_time(text) == when.timestamp()
        assert util.date_text(when.timestamp()) == text[:10]
    assert util.parse_time(None) is None
    assert util.parse_time("soon") is None


def test_text():
    assert [util.cents(x) for x in (0.535, 0.53, 0.0, 1.0, None)] == ["53.5¢", "53¢", "0¢", "100¢", "–"]
    assert [util.signed(x) for x in (-3.5, 3, 0)] == ["−3.5", "+3", "PK"]
    assert util.money(1771861) == "$1.8M" and util.money(4664) == "$4K" and util.money(None) == "$0"
    assert util.esc("<a b=\"c\">'&") == "&lt;a b=&quot;c&quot;&gt;&#39;&amp;"


# ---- ESPN ----

def test_scoreboard(load):
    data = espn.parse_scoreboard(load("scoreboard"))
    assert data["week"] == ("2", "16", "2026")
    assert ("Week 17") in [w[0] for w in data["weeks"]]
    games = espn.sort_games(data["games"])
    assert [g["state"] for g in games] == ["in", "pre", "post"]
    live = games[0]
    assert (live["away"]["abbr"], live["away"]["score"], live["home"]["score"]) == ("GB", "10", "7")
    assert live["halftime"] and live["last_play"]


def test_one_bad_game_does_not_hide_the_others(load):
    data = load("scoreboard")
    data["events"][0]["competitions"] = []
    assert len(espn.parse_scoreboard(data)["games"]) == 2


def test_summary(load):
    s = espn.parse_summary(load("summary"))
    ids = [d["id"] for d in s["drives"]]
    assert ids and len(ids) == len(set(ids))        # current drive is not repeated
    assert s["drives"][0]["plays"][0]["text"] == "END QUARTER 2"
    assert s["scoring"][-1]["team"] == "CHI"
    assert espn.parse_summary({}) == {"drives": [], "scoring": []}


# ---- Polymarket ----

def game(load):
    return [g for g in espn.parse_scoreboard(load("scoreboard"))["games"] if g["home"]["abbr"] == "CHI"][0]


def test_event_url_covers_date_and_team_differences():
    g = {"away": {"abbr": "WSH"}, "home": {"abbr": "LAR"}, "start": util.parse_time("2027-01-02T21:30Z")}
    url = polymarket.event_url(g)
    for day in ("2027-01-01", "2027-01-02", "2027-01-03"):
        assert "slug=nfl-was-la-" + day in url


def test_events(load):
    g = game(load)
    markets, slug = polymarket.parse_events(load("events"), g)
    assert slug == "nfl-gb-chi-2026-12-25"
    book = Book()
    book.add(markets)
    assert [m["type"] for m in polymarket.main_markets(markets, book)] == ["moneyline", "spreads", "totals"]
    # A rematch weeks away must not be mistaken for this game.
    g["start"] += 21 * 86400
    assert polymarket.parse_events(load("events"), g) == ([], None)


def test_second_outcome_updates_the_same_price():
    book = Book()
    book.add([market()])
    assert round(book.price("a"), 4) == 0.51
    book.take_changed()
    book.quote("a2", bid=0.30, ask=0.32)
    assert round(book.price("a"), 4) == 0.69
    assert book.take_changed() == {"a"} and book.take_changed() == set()


def test_stream_messages():
    book = Book()
    book.add([market()])
    for junk in ("PONG", "", "{oops", '{"event_type":"new"}', "[]"):
        book.on_message(junk)
    book.on_message(json.dumps({"event_type": "price_change", "price_changes": [
        {"asset_id": "a", "best_bid": "0.60", "best_ask": "0.62"},
        {"asset_id": "stranger", "best_bid": "0.1", "best_ask": "0.2"}]}))
    assert round(book.price("a"), 4) == 0.61
    book.on_prices({"a": {"BUY": "0.40", "SELL": "0.42"}})
    assert round(book.price("a"), 4) == 0.41


def test_price_with_wide_or_missing_offers():
    book = Book()
    book.add([market("w", bid=0.2, ask=0.8, last=0.33), market("n", bid=None, ask=None),
              market("c", closed=True)])
    assert (book.price("w"), book.price("n"), book.price("c")) == (0.33, None, 1.0)


def test_a_slow_market_list_does_not_overwrite_a_live_price():
    book = Book()
    book.add([market()])
    book.quote("a", 0.7, 0.72)
    book.add([market()])
    assert round(book.price("a"), 4) == 0.71


def test_main_line():
    book = Book()
    ms = [market("far", bid=0.8, ask=0.82, volume=999), market("near", bid=0.49, ask=0.5),
          market("thin", bid=0.3, ask=0.7)]
    book.add(ms)
    assert polymarket.main_line(ms, "spreads", book)["token"] == "near"
    done = [market("x", closed=True, volume=5), market("y", closed=True, volume=50)]
    assert polymarket.main_line(done, "spreads", book)["token"] == "y"
    assert polymarket.main_line(ms, "totals", book) is None


def test_select():
    ms = [market("1", line=-4.5), market("2", line=-1.5, closed=True),
          market("3", "receptions", 4.5, question="Rome Odunze: Receptions O/U 4.5"),
          market("4", "brand_new_type", None)]
    assert polymarket.group_names(ms) == ["Main", "Players", "Other"]
    assert [m["token"] for m in polymarket.select(ms, "Main")[0][1]] == ["1", "2"]
    ms[1]["volume"] = 99
    assert [m["token"] for m in polymarket.select(ms, "Main")[0][1]] == ["2", "1"]     # most traded first
    assert [m["token"] for m in polymarket.select(ms, "Main", open_only=True)[0][1]] == ["1"]
    assert polymarket.select(ms, "Main", "odunze recep")[0][1][0]["token"] == "3"


# ---- Views ----

def test_views_escape_and_label(load):
    g = game(load)
    g["last_play"] = "<script>"
    m = market()
    html = views.card(g, "", [m], True)
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert views.outcome_label(m, 0) == "Bills −3.5" and views.outcome_label(m, 1) == "Broncos +3.5"
    total = market(kind="totals", line=45.5, outcomes=["Over", "Under"])
    assert views.outcome_label(total, 1) == "Under 45.5"
    assert views.outcome_label(total, 1, {}) == "U 45.5"
