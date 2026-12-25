"""Stream logic, with stand-ins for the browser."""
import json
import sys
import types

import pytest


@pytest.fixture
def stream(monkeypatch):
    js = types.ModuleType("js")
    js.document = None
    jsffi = types.ModuleType("jsffi")
    jsffi.to_js = lambda x: x
    monkeypatch.setitem(sys.modules, "js", js)
    monkeypatch.setitem(sys.modules, "jsffi", jsffi)
    monkeypatch.delitem(sys.modules, "browser", raising=False)
    import browser

    class Socket:
        readyState = 1

        def __init__(self):
            self.sent = []

        def send(self, text):
            self.sent.append(json.loads(text))

        def close(self):
            pass

    js.WebSocket = types.SimpleNamespace(new=lambda url: Socket())
    s = browser.Stream("wss://test")
    yield s
    sys.modules.pop("browser", None)


def test_only_the_first_request_on_a_connection_is_an_introduction(stream):
    stream.watch(["a"])
    stream.connect()
    stream.socket.onopen(None)
    stream.watch([])            # opening a game on a phone drops every card...
    stream.watch(["b"])         # ...before the game's own rows are known
    sent = stream.socket.sent
    assert sent[0]["type"] == "market" and sent[0]["assets_ids"] == ["a"]
    assert sent[1] == {"operation": "unsubscribe", "assets_ids": ["a"]}
    assert sent[2]["operation"] == "subscribe" and sent[2]["assets_ids"] == ["b"]


def test_a_new_connection_asks_for_everything_again(stream):
    stream.watch(["a", "b"])
    for _ in range(2):
        stream.connect()
        stream.socket.onopen(None)
        assert set(stream.socket.sent[0]["assets_ids"]) == {"a", "b"}
        assert stream.socket.sent[0]["type"] == "market"
        stream.close()
