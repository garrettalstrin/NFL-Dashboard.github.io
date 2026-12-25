"""Find each game's Polymarket markets and keep track of their prices."""
import json

from config import CLOB, GAMMA, MARKET_GROUPS, TEAM_CODES, TYPE_NAMES
from util import date_text, number, parse_time

DAY = 86400


# ---- Finding markets ---------------------------------------------------

def team_code(abbr):
    return TEAM_CODES.get(abbr, abbr.lower())


def event_url(game, props=False):
    """Polymarket's date in the name can be a day off, so ask for all three."""
    base = "nfl-%s-%s-" % (team_code(game["away"]["abbr"]), team_code(game["home"]["abbr"]))
    endings = ("-player-props", "-first-td-scorer") if props else ("",)
    slugs = [base + date_text(game["start"] + n * DAY) + end
             for end in endings for n in (0, 1, -1)]
    return GAMMA + "/events/keyset?" + "&".join("slug=" + s for s in slugs)


def as_list(value):
    """Polymarket sends some lists as text."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return []
    return value or []


def parse_market(m):
    tokens = as_list(m.get("clobTokenIds"))
    outcomes = as_list(m.get("outcomes"))
    if len(tokens) != 2 or len(outcomes) != 2:
        return None
    prices = as_list(m.get("outcomePrices"))
    return {
        "token": tokens[0],     # the second outcome is always 1 minus the first
        "other": tokens[1],
        "outcomes": outcomes,
        "question": m.get("question") or "",
        "name": m.get("groupItemTitle") or m.get("question") or "",
        "type": m.get("sportsMarketType") or "other",
        "line": number(m.get("line")),
        "volume": number(m.get("volumeNum")) or 0,
        "closed": bool(m.get("closed")) or m.get("acceptingOrders") is False,
        "bid": number(m.get("bestBid")),
        "ask": number(m.get("bestAsk")),
        "last": number(m.get("lastTradePrice")),
        "price": number(prices[0]) if prices else None,
    }


def parse_events(data, game):
    """Returns (markets, event slug) for one game."""
    markets, slug = [], None
    for event in data.get("events") or []:
        start = parse_time(event.get("startTime") or event.get("endDate"))
        if start and game["start"] and abs(start - game["start"]) > 1.5 * DAY:
            continue
        slug = slug or event.get("slug")
        for raw in event.get("markets") or []:
            m = parse_market(raw)
            if m:
                markets.append(m)
    return markets, slug


# ---- Prices --------------------------------------------------------------

class Book:
    """The latest price of every market, by its first token."""

    def __init__(self):
        self.quotes = {}    # token -> [bid, ask, last trade]
        self.fixed = {}     # token -> final price of a closed market
        self.pair = {}      # second token -> first token
        self.changed = set()

    def add(self, markets, fresh=False):
        """Register markets. Known prices are kept, as they are newer."""
        for m in markets:
            t = m["token"]
            self.pair[m["other"]] = t
            if m["closed"]:
                if self.fixed.get(t) != m["price"]:
                    self.changed.add(t)
                self.fixed[t] = m["price"]
            else:
                self.fixed.pop(t, None)
                if t not in self.quotes:
                    self.quotes[t] = [m["bid"], m["ask"], m["last"]]
                    self.changed.add(t)

    def quote(self, token, bid=None, ask=None, last=None):
        flip = token in self.pair
        if flip:
            token = self.pair[token]
            bid, ask = (None if ask is None else 1 - ask), (None if bid is None else 1 - bid)
            last = None if last is None else 1 - last
        q = self.quotes.get(token)
        if q is None:
            return
        new = [q[0] if bid is None else bid, q[1] if ask is None else ask,
               q[2] if last is None else last]
        if new != q:
            self.quotes[token] = new
            self.changed.add(token)

    def price(self, token):
        """Midpoint of the best offers, like Polymarket shows.

        When the offers are more than 10 cents apart, use the last trade.
        """
        if token in self.fixed:
            return self.fixed[token]
        bid, ask, last = self.quotes.get(token) or (None, None, None)
        if not bid and (not ask or ask >= 1):
            return last or None
        bid, ask = bid or 0, ask or 1
        if ask - bid > 0.1001 and last:
            return last
        return (bid + ask) / 2

    def on_message(self, text):
        """Apply one message from the price stream."""
        if not text or text[0] not in "[{":
            return      # PONG
        try:
            data = json.loads(text)
        except ValueError:
            return
        for msg in data if isinstance(data, list) else [data]:
            kind = msg.get("event_type")
            for c in msg.get("price_changes") or []:
                self.quote(c.get("asset_id"), number(c.get("best_bid")), number(c.get("best_ask")))
            if kind == "best_bid_ask":
                self.quote(msg.get("asset_id"), number(msg.get("best_bid")),
                           number(msg.get("best_ask")))
            elif kind == "last_trade_price":
                self.quote(msg.get("asset_id"), last=number(msg.get("price")))

    def on_prices(self, data):
        """Apply a reply from the /prices endpoint (BUY = bid, SELL = ask)."""
        for token, sides in data.items():
            self.quote(token, number(sides.get("BUY")), number(sides.get("SELL")))

    def take_changed(self):
        changed, self.changed = self.changed, set()
        return changed


PRICES_URL = CLOB + "/prices"


def prices_body(tokens):
    return json.dumps([{"token_id": t, "side": s} for t in tokens for s in ("BUY", "SELL")])


# ---- Choosing and grouping -----------------------------------------------

def main_line(markets, kind, book):
    """The spread or total closest to 50/50; for finished games, the most traded."""
    options = [m for m in markets if m["type"] == kind]
    if not options:
        return None
    live = []
    for m in options:
        bid, ask, _ = book.quotes.get(m["token"]) or (None, None, None)
        if not m["closed"] and bid and ask and ask - bid <= 0.06:
            live.append(m)
    if live:
        return min(live, key=lambda m: (abs(book.price(m["token"]) - 0.5), -m["volume"]))
    return max(options, key=lambda m: m["volume"])


def main_markets(markets, book):
    found = [main_line(markets, kind, book) for kind in ("moneyline", "spreads", "totals")]
    return [m for m in found if m]


def type_name(kind):
    if kind in TYPE_NAMES:
        return TYPE_NAMES[kind]
    text = kind.replace("_", " ")
    for a, b in (("first half", "1st half"), ("second half", "2nd half"),
                 ("q1", "1st quarter"), ("q2", "2nd quarter"),
                 ("q3", "3rd quarter"), ("q4", "4th quarter"),
                 ("moneyline", "winner")):
        text = text.replace(a, b)
    return text[0].upper() + text[1:]


def is_spread(m):
    return m["type"].endswith("spreads")


def subject(m):
    """The team or player a market is about, so its lines stay together."""
    if is_spread(m):
        return m["outcomes"][0]
    return m["question"].split(" O/U")[0]


def group_of(kind):
    for name, kinds in MARKET_GROUPS:
        if kind in kinds:
            return name
    return "Other"


def group_names(markets):
    have = set(group_of(m["type"]) for m in markets)
    return [n for n in [g[0] for g in MARKET_GROUPS] + ["Other"] if n in have]


def select(markets, group, search="", open_only=False):
    """Markets to list, as [(heading, [market, ...]), ...].

    A search looks through every group.
    """
    words = search.lower().split()
    kinds = [k for _, ks in MARKET_GROUPS for k in ks]
    sections = {}
    for m in markets:
        if open_only and m["closed"]:
            continue
        if words:
            text = (m["question"] + " " + type_name(m["type"]) + " " +
                    " ".join(m["outcomes"])).lower()
            if not all(w in text for w in words):
                continue
        elif group_of(m["type"]) != group:
            continue
        sections.setdefault(m["type"], []).append(m)
    ordered = sorted(sections, key=lambda k: (kinds.index(k) if k in kinds else 999, k))
    out = []
    for kind in ordered:
        rows = sections[kind]
        if kind in ("first_touchdowns", "spreads", "totals"):   # most traded first
            rows = sorted(rows, key=lambda m: (-m["volume"], m["question"]))
        elif rows[0]["line"] is not None:
            rows = sorted(rows, key=lambda m: (subject(m), m["line"] or 0, m["question"]))
        out.append((type_name(kind), rows))
    return out
