// New trades the moment they happen, for the bars under a live graph.
// Polymarket's public feed also carries every order change (about 50 KB a second for
// one busy game), so connect only for graphs on screen and skip the rest unread.

const URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";

/** Calls onTrade(game id, [time, dollars]) for each new trade. */
export function tradeFeed(onTrade, { Socket = globalThis.WebSocket, now = Date.now } = {}) {
  const lines = new Map(); // game id -> { ws, ping, tries, again }

  function open(id, tokens, line) {
    const ws = new Socket(URL);
    line.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "market", assets_ids: tokens }));
      line.ping = setInterval(() => ws.send("PING"), 1e4);
    };
    ws.onmessage = ({ data }) => {
      line.tries = 0;
      if (lines.get(id) !== line) return; // closing
      if (!data.includes('"last_trade_price"')) return;
      for (const m of [].concat(JSON.parse(data))) {
        const usd = m.price * m.size;
        if (m.event_type === "last_trade_price" && usd > 0) onTrade(id, [Number(m.timestamp) || now(), usd]);
      }
    };
    ws.onclose = () => {
      clearInterval(line.ping);
      line.ws = null;
      line.again = now() + Math.min(60, 2 ** ++line.tries) * 1000; // waits longer after each failure
    };
  }

  return {
    /** The games to follow from now on: [[game id, tokens], ...]. Call it often, it also reconnects. */
    watch(games) {
      const want = new Map(games);
      for (const [id, line] of lines) {
        if (want.has(id)) continue;
        lines.delete(id);
        clearInterval(line.ping);
        line.ws?.close();
      }
      for (const [id, tokens] of want) {
        if (!lines.has(id)) lines.set(id, { ws: null, tries: 0, again: 0 });
        const line = lines.get(id);
        if (!line.ws && now() >= line.again) open(id, tokens, line);
      }
    },
  };
}
