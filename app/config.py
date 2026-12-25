"""Settings you are most likely to want to change."""

ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl"
GAMMA = "https://gamma-api.polymarket.com"
CLOB = "https://clob.polymarket.com"
STREAM = "wss://ws-subscriptions-clob.polymarket.com/ws/market"

# How often to refresh, in seconds.
SCORES_LIVE = 6          # a game is being played
SCORES_SOON = 30         # a game starts within 20 minutes
SCORES_IDLE = 300        # nothing on
MARKETS_LIVE = 300       # market lists (Polymarket caches these for 5 minutes)
MARKETS_IDLE = 1800
PRICES_STREAMING = 20    # double-check prices while the stream is healthy
PRICES_FALLBACK = 4      # poll prices when the stream is down
SAVER_SCORES = 20        # data saver: live scores and plays
SAVER_PRICES = 15        # data saver: prices (nothing is streamed)
PAINT = 0.25             # how often new prices are drawn on screen

# ESPN abbreviation -> Polymarket abbreviation, where they differ.
TEAM_CODES = {"LAR": "la", "WSH": "was"}

# Tabs in the Markets view: (name, [Polymarket market types]).
# Any type that is not listed here appears under "Other".
MARKET_GROUPS = [
    ("Main", ["moneyline", "spreads", "totals"]),
    ("1st half", ["first_half_moneyline", "first_half_spreads",
                  "first_half_totals", "first_half_team_totals"]),
    ("2nd half", ["second_half_moneyline", "second_half_spreads",
                  "second_half_totals", "second_half_team_totals"]),
    ("Quarters", [q + t for q in ("q1", "q2", "q3", "q4")
                  for t in ("_moneyline", "_spreads", "_totals")]),
    ("Teams", ["team_totals", "team_touchdowns", "exact_margin"]),
    ("Players", ["anytime_touchdowns", "two_plus_touchdowns", "passing_yards",
                 "passing_touchdowns", "rushing_yards", "receiving_yards",
                 "receptions", "longest_reception"]),
    ("First TD", ["first_touchdowns"]),
]

TYPE_NAMES = {"moneyline": "Winner", "spreads": "Spread", "totals": "Total points",
              "first_touchdowns": "First touchdown scorer",
              "anytime_touchdowns": "Anytime touchdown",
              "two_plus_touchdowns": "Two or more touchdowns"}
