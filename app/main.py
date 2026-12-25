"""The app: loads data on a schedule and keeps the screen up to date."""
import asyncio

import js

import config
import espn
import polymarket
import views
from browser import (OnScreen, Stream, covers_board, document, fetch_json, find,
                     forget, hidden, local_time, now, recall, remember, set_html)
from util import cents


class App:
    def __init__(self):
        self.games = []
        self.weeks = []
        self.this_week = None    # the week ESPN says is current
        self.week = None         # the week on screen
        self.markets = {}        # game id -> {"main", "props", "slug", "at", "props_at", "picks"}
        self.summaries = {}      # game id -> drives and scoring
        self.book = polymarket.Book()
        self.stream = Stream(config.STREAM)
        self.listed = []         # markets listed in the open game
        self.on_screen = OnScreen(self.watch)   # the ones scrolled into view
        self.shown = set()       # every price drawn, on screen or not
        self.selected = None
        self.tab = "markets"
        self.group = "Main"
        self.search = ""
        self.open_only = True
        self.saver = recall("data-saver") == "on"
        self.scores_at = 0       # last good scores
        self.scores_due = 0
        self.summary_due = 0
        self.prices_due = 0
        self.problem = ""

    # ---- Looking things up ----

    def game(self, id=None):
        id = id or self.selected
        for g in self.games:
            if g["id"] == id:
                return g
        return None

    def when(self, game):
        if game["state"] != "pre":
            return ""
        if game["start"] is None or game["tbd"]:
            return "Time to be decided"
        return local_time(game["start"])

    def market_info(self, id):
        return self.markets.setdefault(id, {
            "main": None, "props": None, "slug": None, "at": 0, "props_at": 0,
            "picks": [], "failed": False})

    def game_markets(self, id):
        info = self.market_info(id)
        return (info["main"] or []) + (info["props"] or [])

    # ---- Loading ----

    async def load_scores(self):
        asked = self.week
        url = espn.scoreboard_url(None if asked == self.this_week else asked)
        try:
            data = espn.parse_scoreboard(await fetch_json(url))
        except Exception as e:
            print("Scores:", e)
            self.problem = "ESPN is not responding"
            self.scores_due = now() + 10
            self.draw_status()
            return
        if asked != self.week:
            return      # the week was changed while this was loading
        if asked is None:
            self.week = self.this_week = data["week"]
        self.weeks = data["weeks"] or self.weeks
        self.games = espn.sort_games(data["games"])
        self.scores_at = now()
        self.problem = ""
        wait = config.SCORES_IDLE
        for g in self.games:
            if g["state"] == "in":
                wait = self.live_wait()
                break
            if g["state"] == "pre" and g["start"] and g["start"] - now() < 1200:
                wait = config.SCORES_SOON
        self.scores_due = now() + wait
        self.draw()

    def live_wait(self):
        return config.SAVER_SCORES if self.saver else config.SCORES_LIVE

    async def load_markets(self, game, props=False):
        info = self.market_info(game["id"])
        at = "props_at" if props else "at"
        info[at] = now()
        try:
            data = await fetch_json(polymarket.event_url(game, props))
            markets, slug = polymarket.parse_events(data, game)
        except Exception as e:
            print("Markets:", e)
            info["failed"] = True
            info[at] = now() - config.MARKETS_LIVE + 20     # try again in 20 seconds
            self.draw_detail()
            return
        info["failed"] = False
        info["props" if props else "main"] = markets
        if not props:
            info["slug"] = slug
        self.book.add(markets)
        if not props:
            info["picks"] = polymarket.main_markets(markets, self.book)
        self.draw_card(game)
        self.draw_detail()
        self.watch()

    async def load_summary(self):
        id = self.selected
        try:
            self.summaries[id] = espn.parse_summary(await fetch_json(espn.summary_url(id)))
        except Exception as e:
            print("Plays:", e)
        self.draw_detail()

    async def load_prices(self):
        tokens = list(self.shown)
        for i in range(0, len(tokens), 100):
            try:
                self.book.on_prices(await fetch_json(
                    polymarket.PRICES_URL, polymarket.prices_body(tokens[i:i + 100])))
            except Exception as e:
                print("Prices:", e)
                return

    def watch(self):
        """Stream only the prices on screen. Streaming a whole game can mean
        hundreds of messages a second, which wastes phone data and battery.
        Rows further down the list are refreshed by prices_loop instead."""
        listed = self.listed if self.selected and self.tab == "markets" else []
        rows = set([m["token"] for m in listed if not m["closed"]])
        cards = set()
        if not (self.selected and covers_board()):
            for g in self.games:
                cards |= set([m["token"] for m in self.market_info(g["id"])["picks"]
                              if not m["closed"]])
        on_screen = cards | (rows & self.on_screen.tokens)
        shown = on_screen if self.saver else rows | cards
        if shown - self.shown:
            self.prices_due = 0     # get the new ones right away
        self.shown = shown
        wanted = set() if self.saver else on_screen
        if wanted != self.stream.wanted:
            self.stream.watch(wanted)

    # ---- Drawing ----

    def draw(self):
        if not self.games and not self.scores_due:
            return      # still loading
        if set_html("board", views.board(self.games, self.selected)):
            forget("card-")
        set_html("week", views.week_options(self.weeks, self.week))
        for g in self.games:
            self.draw_card(g)
        self.draw_detail()
        self.draw_status()
        self.watch()

    def draw_card(self, game):
        info = self.market_info(game["id"])
        id = "card-" + game["id"]
        if set_html(id, views.card(game, self.when(game), info["picks"], info["main"] is not None)):
            self.fill(id)

    def draw_detail(self):
        game = self.game()
        document.body.classList.toggle("open", bool(game))
        if not game:
            return
        set_html("game-head", views.game_header(game, self.when(game)))
        set_html("game-tabs", views.tabs(game["id"], self.tab))
        find("market-tools").hidden = self.tab != "markets"
        if self.tab == "markets":
            self.draw_markets(game)
        elif game["id"] not in self.summaries:
            set_html("game-body", '<p class="empty">Loading…</p>')
        else:
            view = views.plays if self.tab == "plays" else views.scoring
            set_html("game-body", view(self.summaries[game["id"]], game))

    def draw_markets(self, game):
        info = self.market_info(game["id"])
        markets = self.game_markets(game["id"])
        names = polymarket.group_names(markets)
        if names and self.group not in names:
            self.group = names[0]
        set_html("groups", views.group_chips(names, None if self.search else self.group))
        state = "ready" if markets else ("failed" if info["failed"] else
                                         "loading" if info["main"] is None else "ready")
        # Every market in a finished game is closed, so show them all.
        open_only = self.open_only and game["state"] != "post"
        find("open-only").disabled = game["state"] == "post"
        sections = polymarket.select(markets, self.group, self.search, open_only)
        self.listed = [m for _, rows in sections for m in rows]
        if set_html("game-body", views.market_list(sections, info["slug"], state)):
            self.fill("game-body")
            self.on_screen.follow("game-body")

    def draw_status(self):
        if self.problem:
            text = self.problem
            if self.scores_at:
                text += ". Scores from " + local_time(self.scores_at, False)
        elif not self.scores_at:
            text = "Loading…"
        else:
            text = "Scores " + local_time(self.scores_at, False)
            if self.saver:
                text += " · Prices every %d sec" % config.SAVER_PRICES
            elif self.stream.wanted:
                text += " · Prices " + ("streaming" if self.stream.healthy() else "every few seconds")
        set_html("status", text)

    def show_price(self, el, flash):
        price = self.book.price(el.dataset.t)
        if price is not None:
            price = round(price, 3)     # so both sides add up to 100
            if el.dataset.s == "1":
                price = 1 - price
        text = cents(price)
        old = el.textContent
        if text == old:
            return
        el.textContent = text
        if flash and old != "–" and price is not None:
            before = float(old[:-1])
            el.className = "px"
            el.offsetWidth      # restarts the animation
            el.className = "px up" if price * 100 > before else "px down"

    def fill(self, id):
        for el in find(id).querySelectorAll(".px"):
            self.show_price(el, False)

    def paint_prices(self):
        for text in self.stream.take():
            self.book.on_message(text)
        changed = self.book.take_changed()
        if not changed:
            return
        for el in document.querySelectorAll(".px"):
            if el.dataset.t in changed:
                self.show_price(el, True)

    # ---- What the person does ----

    def read_address(self, event=None):
        """The address after # says which game and tab are open."""
        id, _, tab = str(js.location.hash)[1:].partition("/")
        if id != self.selected:
            self.group, self.search = "Main", ""
            find("search").value = ""
            self.summary_due = 0
            find("game").scrollTop = 0
        self.selected = id or None
        self.tab = tab if tab in ("plays", "scoring") else "markets"
        self.draw()

    def on_click(self, event):
        button = event.target.closest("[data-group]")
        if button:
            self.group, self.search = button.dataset.group, ""
            find("search").value = ""
            self.draw_detail()
            self.watch()

    def on_search(self, event):
        self.search = event.target.value.strip()
        self.draw_detail()
        self.watch()

    def on_open_only(self, event):
        self.open_only = bool(event.target.checked)
        self.draw_detail()
        self.watch()

    def on_saver(self, event):
        self.saver = bool(event.target.checked)
        remember("data-saver", "on" if self.saver else "off")
        if self.saver:
            self.stream.close()
        self.watch()
        self.scores_due = self.summary_due = self.prices_due = 0
        self.draw_status()

    def go_to_week(self, index):
        if not 0 <= index < len(self.weeks):
            return
        self.week = self.weeks[index][2]
        self.games = []
        js.location.hash = ""
        set_html("board", '<p class="empty">Loading…</p>')
        self.selected = None
        self.scores_due = 0
        self.watch()
        self.draw_detail()

    def on_week(self, event):
        self.go_to_week(int(event.target.value))

    def step_week(self, step):
        keys = [w[2] for w in self.weeks]
        if self.week in keys:
            self.go_to_week(keys.index(self.week) + step)

    def on_visible(self, event):
        if not hidden():
            self.scores_due = self.summary_due = self.prices_due = 0

    # ---- Schedules ----

    async def scores_loop(self):
        while True:
            if not hidden() and now() >= self.scores_due:
                await self.load_scores()
            await asyncio.sleep(0.5)

    async def markets_loop(self):
        """Loads one game at a time. Three of these run side by side."""
        while True:
            job = None if hidden() else self.next_market_job()
            if job:
                await self.load_markets(*job)
            await asyncio.sleep(0.05 if job else 0.5)

    def next_market_job(self):
        games = self.games
        opened = self.game()
        if opened:
            games = [opened] + [g for g in games if g is not opened]
        for g in games:
            if g["start"] is None:
                continue
            info = self.market_info(g["id"])
            every = config.MARKETS_LIVE if g["state"] == "in" else config.MARKETS_IDLE
            done = g["state"] == "post" and info["main"] and all([m["closed"] for m in info["main"]])
            if info["at"] == 0 or (not done and now() - info["at"] > every) or \
                    (info["failed"] and now() - info["at"] > config.MARKETS_LIVE):
                return g, False
            if g is opened and (info["props_at"] == 0 or
                                (not done and now() - info["props_at"] > every)):
                return g, True
        return None

    async def summary_loop(self):
        while True:
            game = self.game()
            if game and self.tab != "markets" and not hidden() and (
                    now() >= self.summary_due or game["id"] not in self.summaries):
                self.summary_due = now() + (self.live_wait() if game["state"] == "in" else 300)
                await self.load_summary()
            await asyncio.sleep(0.5)

    async def prices_loop(self):
        while True:
            if not hidden() and self.shown and now() >= self.prices_due:
                self.prices_due = now() + (config.SAVER_PRICES if self.saver else
                                           config.PRICES_STREAMING if self.stream.healthy()
                                           else config.PRICES_FALLBACK)
                await self.load_prices()
            await asyncio.sleep(0.5)

    async def stream_loop(self):
        while True:
            self.stream.tick()
            self.draw_status()
            await asyncio.sleep(8 if self.stream.open else 1)

    async def paint_loop(self):
        while True:
            self.paint_prices()
            await asyncio.sleep(config.PAINT)

    def start(self):
        js.window.addEventListener("hashchange", self.read_address)
        document.addEventListener("visibilitychange", self.on_visible)
        document.addEventListener("click", self.on_click)
        find("search").addEventListener("input", self.on_search)
        find("open-only").addEventListener("change", self.on_open_only)
        find("saver").checked = self.saver
        find("saver").addEventListener("change", self.on_saver)
        find("week").addEventListener("change", self.on_week)
        find("earlier").addEventListener("click", lambda e: self.step_week(-1))
        find("later").addEventListener("click", lambda e: self.step_week(1))
        self.read_address()
        for loop in (self.scores_loop, self.markets_loop, self.markets_loop,
                     self.markets_loop, self.summary_loop,
                     self.prices_loop, self.stream_loop, self.paint_loop):
            asyncio.create_task(keep_going(loop))


async def keep_going(loop):
    """If something unexpected breaks a loop, report it and start it again."""
    import sys
    while True:
        try:
            await loop()
        except Exception as e:
            sys.print_exception(e)
            await asyncio.sleep(2)


app = App()
app.start()
