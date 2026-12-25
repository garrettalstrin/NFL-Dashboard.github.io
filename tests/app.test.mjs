// Run with:  node --test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as data from "../js/data.js";
import * as views from "../js/views.js";
import { SURFACE, contrast, separation, teamColors } from "../js/colors.js";
import { bars, range, spread, thin } from "../js/chart.js";
import { check } from "../stamp.mjs";
import { tradeFeed } from "../js/feed.js";
import { canSpoil, delayLine, held, holdBack } from "../js/delay.js";

const load = (n) => JSON.parse(readFileSync(new URL(`fixtures/${n}.json`, import.meta.url)));
const board = () => data.parseScoreboard(load("scoreboard"));
const pick = (abbr) => board().games.find((g) => g.home.abbr === abbr);

test("scoreboard", () => {
  const b = board();
  assert.deepEqual(b.week, { type: 2, number: 16, year: 2026 });
  assert.ok(b.weeks.some((w) => w.label === "Week 17"));
  const g = pick("CHI");
  assert.equal(g.state, "in");
  assert.equal(data.timeLeft(g), "4th 11:51");
  assert.equal(pick("PHI").detail, "Final");
});

test("only upcoming games have a spread, and nothing shows a total", () => {
  assert.equal(pick("DEN").spread, "BUF -3");
  assert.equal(pick("CHI").spread, "");
  const raw = load("scoreboard");
  const live = raw.events.find((e) => e.id === "401873141");
  live.competitions[0].odds = [{ details: "GB -3", overUnder: 40 }];
  assert.equal(data.parseGame(live).spread, "");
  assert.ok(!/over|under|53\.5/i.test(views.card(pick("DEN"), 0.6)));
});

test("one odd game does not hide the rest", () => {
  const raw = load("scoreboard");
  raw.events[0].competitions = [];
  assert.equal(data.parseScoreboard(raw).games.length, 3);
});

test("big moments go to the right team", () => {
  const got = data.parseSummary(load("live"), pick("CHI")).events.map((e) => [e.code, e.team === "3" ? "CHI" : "GB", e.away, e.home].join(" "));
  assert.deepEqual(got.slice(0, 7), ["TD CHI 0 7", "INT CHI 0 7", "FUM GB 0 7", "TD GB 7 7", "FG GB 10 7", "INT CHI 10 7", "TD CHI 10 14"]);
  const final = data.parseSummary(load("final"), pick("PHI"));
  assert.deepEqual(final.events.map((e) => e.code), ["TD", "TD", "FUM", "MISS", "DN", "FG", "FG", "MISS", "FG", "TD"]);
  assert.equal(final.events.find((e) => e.code === "DN").team, "34"); // Philadelphia was stopped, so Houston took over
  assert.deepEqual(final.periods.map((p) => p.n), [1, 2, 3, 4]);
});

test("a defensive touchdown counts for the defense", () => {
  const g = pick("CHI");
  const play = { id: "1", type: { text: "Interception Return Touchdown" }, scoringPlay: true, isTurnover: true, awayScore: 0, homeScore: 6, wallclock: "2026-12-25T18:10:00Z", period: { number: 1 }, start: { team: { id: "9" } } };
  const [e] = data.parseSummary({ drives: { previous: [{ id: "d", team: { id: "9" }, plays: [play] }] } }, g).events;
  assert.deepEqual([e.code, e.team], ["TD", "3"]);
  assert.deepEqual(data.parseSummary({}, g).events, []);
});

test("markets match games, even with a different date in the name", () => {
  const { games } = board();
  const open = data.parseMarkets(load("open"), games);
  const closed = data.parseMarkets(load("closed"), games);
  assert.equal(open.get(pick("DEN").id).chance, 0.615);
  assert.equal(open.get(pick("IND").id).chance, 0.775); // named 12-27, played 12-26
  assert.deepEqual([closed.get(pick("PHI").id).chance, closed.get(pick("PHI").id).closed], [1, true]);
  const later = games.map((g) => ({ ...g, start: g.start + 21 * 864e5 }));
  assert.equal(data.parseMarkets(load("open"), later).size, 0); // a rematch is not this game
});

test("the chance is always the away team's, whichever side is listed first", () => {
  const raw = load("open");
  const m = raw.markets.find((x) => x.slug.includes("buf-den"));
  m.outcomes = '["Broncos", "Bills"]';
  const market = data.parseMarkets(raw, board().games).get(pick("DEN").id);
  assert.equal(+market.chance.toFixed(3), 0.385);
  assert.equal(+data.priceOf({ [market.token]: { BUY: "0.6", SELL: "0.62" } }, market).toFixed(2), 0.39);
});

test("chance and percent", () => {
  assert.equal(data.chance(0.2, 0.8, 0.33), 0.33); // offers too far apart: last trade
  assert.equal(data.chance(null, null), null);
  assert.equal(data.priceOf({}, { token: "x" }), null);
  assert.deepEqual(data.percents(0.615), ["62%", "38%"]);
  assert.deepEqual(data.percents(0.004), ["<1%", ">99%"]);
  assert.deepEqual(data.percents(0.9995), [">99%", "<1%"]);
  assert.deepEqual(data.percents(1), ["100%", "0%"]);
  assert.deepEqual(data.percents(null), ["–", "–"]);
});

test("the graph starts at kickoff, without the opening blip", () => {
  const g = pick("PHI");
  const points = data.parseHistory(load("history"), { flip: false }, g.start);
  assert.deepEqual(points[0], [g.start, 0.725]);
  assert.ok(!points.slice(0, 5).some((p) => p[1] === 0.855));
  assert.equal(data.chanceAt(points, g.start - 1), null);
  assert.equal(data.chanceAt(points, g.start + 61e3), 0.725);
  assert.equal(data.chanceAt(points, Infinity), points.at(-1)[1]);
});

test("graph range grows while live and ends with the game", () => {
  const start = 0;
  const live = (min) => range({ start, live: true, points: [[0, 0.5], [min * 6e4, 0.5]] })[1] / 6e4;
  assert.equal(live(5), 40);
  assert.ok(live(120) > 120 && live(120) < 135);
  assert.equal(range({ start, live: false, points: [[0, 0.5], [180 * 6e4, 1]] })[1], 180 * 6e4);
  const many = thin([...Array(2000).keys()].map((i) => [i, 0.5]));
  assert.ok(many.length <= 402 && many.at(-1)[0] === 1999);
});

test("every pair of team colors is visible and distinct", () => {
  const teams = load("teams");
  const bad = [];
  for (const away of teams) for (const home of teams) {
    if (away.abbr === home.abbr) continue;
    const c = teamColors({ away, home });
    if (contrast(c.away, SURFACE) < 3 || contrast(c.home, SURFACE) < 3 || separation(c.away, c.home) < 1) bad.push(`${away.abbr}-${home.abbr} ${c.away} ${c.home} ${c.score.toFixed(2)}`);
    if (contrast(c.awayInk, c.away) < 4.5 || contrast(c.homeInk, c.home) < 4.5) bad.push(`ink ${away.abbr}-${home.abbr}`);
  }
  assert.deepEqual(bad, []);
});

test("text from the feeds is made safe", () => {
  const g = pick("CHI");
  g.lastPlay = "<script>x</script>";
  assert.ok(!views.situation(g).includes("<script>"));
});

test("weather, even when ESPN swaps the words and the code", () => {
  assert.deepEqual(data.parseWeather({ displayValue: "1", conditionId: "Sunny", temperature: 34 }), { icon: "sun", sky: "Sunny", temp: 34 });
  const icon = (v) => data.parseWeather({ displayValue: v, conditionId: "4", temperature: 50 }).icon;
  assert.deepEqual(["Intermittent clouds", "Mostly clear", "Clear", "Showers", "Snow", "Thunderstorms", "Cloudy", "Partly sunny"].map(icon),
    ["partly", "partly", "night", "rain", "snow", "storm", "cloud", "partly"]);
  assert.deepEqual(data.parseWeather({ displayValue: "Rain", temperature: 44 }, true), { icon: "indoor", sky: "Indoors", temp: null });
  assert.equal(data.parseWeather(undefined, false), null);
});

test("play text is cut down to what matters", () => {
  assert.equal(data.shortPlay("(4:14) (Shotgun) C.Stroud pass deep middle to F.Moreau for 16 yards, TOUCHDOWN. K.Fairbairn extra point is GOOD, Center-A.B, Holder-K.K."), "C.Stroud pass deep middle to F.Moreau for 16 yards, TOUCHDOWN");
  assert.equal(data.shortPlay("J.Elliott 45 yard field goal is GOOD, Center-R.Underwood, Holder-B.Mann."), "J.Elliott 45 yard field goal is GOOD");
});

test("the TV delay releases news in order, and only when it is old enough", () => {
  let now = 0;
  const seen = [];
  const line = delayLine(() => now);
  line.add(() => seen.push("a")); // no delay: straight away
  line.seconds = 30;
  line.add(() => seen.push("b"));
  now = 10e3; line.add(() => seen.push("c"));
  now = 29e3; line.flush();
  assert.deepEqual(seen, ["a"]);
  now = 30e3; line.flush();
  assert.deepEqual(seen, ["a", "b"]);
  line.seconds = 60; now = 60e3; line.flush(); // more delay: c keeps waiting
  assert.deepEqual([seen.length, line.waiting], [2, 1]);
  line.seconds = 0; line.flush();
  assert.deepEqual(seen, ["a", "b", "c"]);
});

test("held-back games give nothing away", () => {
  const { games } = board();
  const live = pick("CHI");
  const now = live.start + 3 * 36e5;
  const first = holdBack(games, () => undefined, now).find((g) => g.id === live.id);
  assert.ok(first.held);
  const text = [views.card(first, 0.09), views.scoreline(first), views.oddsBar(first, 0.09), views.situation(first), views.moments(first, null, [])].join("");
  assert.ok(!/4th|\d%|>21<|>14<|>10</.test(text), text);
  const old = { ...live, home: { ...live.home, score: 7 } };
  assert.equal(holdBack([live], () => old, now)[0], old); // stays as it was on screen
  const justOver = { ...live, state: "post" };
  assert.ok(canSpoil(justOver, now) && !canSpoil(justOver, now + 864e5) && !canSpoil(pick("DEN"), now));
  assert.equal(held(justOver).state, "in");
});

test("graph badges never overlap or leave the graph", () => {
  const got = spread([100, 102, 104, 298, 299].map((at) => ({ at, wide: 24 })), 40, 300);
  got.forEach((b, i) => assert.ok(b.cx - 12 >= 40 && b.cx + 12 <= 300 && (!i || b.cx - got[i - 1].cx >= 24)));
});

test("every icon exists, buttons are never bare text, and no template code leaks onto the page", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const { games } = board();
  const g = pick("PHI");
  const summary = data.parseSummary(load("final"), g);
  const points = data.parseHistory(load("history"), { flip: false }, g.start);
  const chances = new Map(games.map((v, i) => [v.id, 0.4 + i / 10]));
  const html = [views.board(games), views.highlights(games, chances), views.highlights([g, pick("CHI")].map((v) => ({ ...v, state: "post" })), chances),
    ...games.flatMap((v) => [views.card(v, 0.6), views.tile(v), views.gamePage(v), views.scoreline(v), views.situation(v), views.meta(v, summary)]),
    views.card(held(g)), views.moments(g, summary, points), views.plays(g, summary, new Map()), views.noneLive(pick("DEN"))].join("");
  assert.ok(html.includes("Biggest swing"));
  assert.ok(!/\$\{|undefined|NaN/.test(html));
  for (const [, name] of (page + html).matchAll(/href="#i-([\w-]+)"/g)) assert.ok(page.includes(`id="i-${name}"`), name);
  for (const [tag] of (page + html).matchAll(/<button.*?<\/button>|<a class="btn.*?<\/a>/gs)) assert.ok(tag.includes("<svg"), tag);
});

test("files carry the current version, so an update never mixes old and new", () => {
  assert.deepEqual(check().stale, [], "run: node stamp.mjs");
});

test("every element the app looks up exists in the page", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  for (const [, id] of app.matchAll(/\$\("([\w-]+)"\)/g)) assert.ok(page.includes(`id="${id}"`), id);
});

test("trades become dollars, and a fresh download never counts one twice", () => {
  const { trades, next } = data.parseTrades({
    data: [{ timestamp: 20, size: 400, price: 0.5 }, { timestamp: 10, size: 1000, price: 0.25 }],
    pagination: { next_cursor: "abc" },
  });
  assert.deepEqual(trades, [[20000, 200], [10000, 250]]);
  assert.equal(next, "abc");
  assert.deepEqual(data.parseTrades({}), { trades: [], next: null });
  assert.deepEqual(data.mergeTrades([[1, 5], [9, 5]], [[8, 7], [9, 5], [12, 6]]), [[1, 5], [9, 5], [12, 6]]);
  assert.deepEqual([0, 850, 1234, 42000, 999600, 1.26e6].map(data.dollars), ["$0", "$850", "$1.2K", "$42K", "$1M", "$1.3M"]);
});

test("volume bars add up and take the color of the team that gained", () => {
  const min = 6e4;
  const points = [[0, 0.5], [min, 0.6], [2 * min, 0.4], [3 * min, 0.4]];
  const trades = [[-5, 999], [10, 100], [20, 50], [min + 1, 70], [2 * min + 1, 30], [40 * min, 999]];
  const { minutes, list } = bars(trades, points, 0, 40 * min, 320);
  assert.equal(minutes, 1);
  assert.deepEqual(list.map((b) => [b.usd, b.up]), [[150, "away"], [70, "home"], [30, "home"]]); // no change keeps the last color
  assert.equal(bars(trades, points, 0, 200 * min, 320).minutes, 5); // wider steps keep bars readable
  assert.deepEqual(bars([], points, 0, 40 * min, 320).list, []);
});

test("the trade feed follows, ignores orders, reconnects and stops", () => {
  const made = [];
  class Socket {
    constructor() { made.push(this); this.sent = []; }
    send(m) { this.sent.push(m); }
    close() { this.closed = true; this.onclose(); }
  }
  let clock = 0;
  const got = [];
  const feed = tradeFeed((id, t) => got.push([id, ...t]), { Socket, now: () => clock });
  const games = [["7", ["a", "b"]]];
  feed.watch(games);
  feed.watch(games);
  assert.equal(made.length, 1);
  made[0].onopen();
  assert.deepEqual(JSON.parse(made[0].sent[0]).assets_ids, ["a", "b"]);
  const say = (m) => made.at(-1).onmessage({ data: typeof m === "string" ? m : JSON.stringify(m) });
  say("PONG");
  say([{ event_type: "book", last_trade_price: "0.5" }]);
  say({ event_type: "price_change", price: "0.5", size: "9" });
  say({ event_type: "last_trade_price", price: "0.5", size: "300", timestamp: "123" });
  assert.deepEqual(got, [["7", 123, 150]]);
  made[0].onclose();
  feed.watch(games);
  assert.equal(made.length, 1); // waits before trying again
  clock = 5000;
  feed.watch(games);
  assert.equal(made.length, 2);
  feed.watch([]);
  assert.ok(made[1].closed);
});
