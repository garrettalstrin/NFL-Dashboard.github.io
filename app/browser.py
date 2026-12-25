"""The only file that talks to the web browser directly."""
import json
import time

import js
from jsffi import to_js

document = js.document


def find(id):
    return document.getElementById(id)


async def fetch_json(url, body=None):
    options = {"signal": js.AbortSignal.timeout(15000)}
    if body is not None:
        options["method"] = "POST"
        options["body"] = body
        options["headers"] = {"Content-Type": "application/json"}
    reply = await js.fetch(url, to_js(options))
    if not reply.ok:
        raise OSError("%s answered %d" % (url.split("?")[0], reply.status))
    return json.loads(await reply.text())


def now():
    # Not js.Date.now(): large whole numbers from JavaScript get cut to 32 bits.
    return time.time()


def hidden():
    return bool(document.hidden)


def covers_board():
    """On phones and upright iPads an open game fills the screen (see style.css)."""
    return js.window.innerWidth < 1000


def local_time(seconds, day=True):
    """A time in the viewer's own time zone, such as 'Sun, Dec 27, 1:00 PM'."""
    options = {"hour": "numeric", "minute": "2-digit"}
    if day:
        options.update({"weekday": "short", "month": "short", "day": "numeric"})
    return js.Date.new(seconds * 1000.0).toLocaleString("en-US", to_js(options))


def remember(key, value):
    try:
        js.localStorage.setItem(key, value)
    except Exception:
        pass    # private browsing can refuse; the setting just won't stick


def recall(key):
    try:
        return js.localStorage.getItem(key)
    except Exception:
        return None


_drawn = {}


def set_html(id, html):
    """Draw only if something changed. Returns True if it did."""
    if _drawn.get(id) == html:
        return False
    el = find(id)
    if not el:
        return False
    el.innerHTML = html
    _drawn[id] = html
    return True


def forget(prefix):
    for id in [k for k in _drawn if k.startswith(prefix)]:
        del _drawn[id]


class OnScreen:
    """Knows which market rows are scrolled into view."""

    def __init__(self, changed):
        self.tokens = set()
        self.changed = changed
        self.observer = js.IntersectionObserver.new(
            self.update, to_js({"rootMargin": "150px 0px"}))

    def follow(self, id):
        self.observer.disconnect()
        self.tokens = set()
        for row in find(id).querySelectorAll("[data-m]"):
            self.observer.observe(row)

    def update(self, entries, observer):
        for e in entries:
            if e.isIntersecting:
                self.tokens.add(e.target.dataset.m)
            else:
                self.tokens.discard(e.target.dataset.m)
        self.changed()


class Stream:
    """The live price connection. It reconnects by itself."""

    def __init__(self, url):
        self.url = url
        self.socket = None
        self.inbox = []
        self.wanted = set()
        self.sent = set()
        self.introduced = False     # has this connection had its first request?
        self.open = False
        self.heard = 0
        self.retry_at = 0
        self.failures = 0

    def connect(self):
        self.socket = socket = js.WebSocket.new(self.url)
        self.open = False
        self.heard = now()

        def on_open(event):
            self.open = True
            self.sent = set()
            self.introduced = False
            self.sync()

        def on_message(event):
            self.heard = now()
            self.failures = 0
            self.inbox.append(event.data)

        socket.onopen = on_open
        socket.onmessage = on_message

    def close(self):
        if self.socket:
            self.socket.onopen = None
            self.socket.onmessage = None
            self.socket.close()
        self.socket = None
        self.open = False

    def watch(self, tokens):
        self.wanted = set(tokens)
        if self.open:
            self.sync()

    def sync(self):
        """Tell Polymarket which markets we want."""
        add, drop = self.wanted - self.sent, self.sent - self.wanted
        if add and not self.introduced:
            self.introduced = True
            self.send({"type": "market", "assets_ids": list(add), "initial_dump": False})
        elif add:
            self.send({"operation": "subscribe", "assets_ids": list(add), "initial_dump": False})
        if drop:
            self.send({"operation": "unsubscribe", "assets_ids": list(drop)})
        self.sent = set(self.wanted)

    def send(self, message):
        self.socket.send(message if isinstance(message, str) else json.dumps(message))

    def tick(self):
        """Call every few seconds: keeps the connection alive."""
        if not self.wanted:
            return
        if self.socket is None:
            if now() >= self.retry_at:
                self.connect()
            return
        if self.socket.readyState > 1 or now() - self.heard > 25:
            self.close()
            self.failures += 1
            self.retry_at = now() + min(30, 2 ** self.failures)
        elif self.open:
            self.send("PING")

    def healthy(self):
        return self.open and now() - self.heard < 25

    def take(self):
        inbox, self.inbox = self.inbox, []
        return inbox
