// Run with:  node --test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as data from "../js/data.js";
import * as views from "../js/views.js";
import { contrast, separation, teamColors } from "../js/colors.js";
import { range, thin } from "../js/chart.js";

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
    if (contrast(c.away, "#141c2b") < 3 || contrast(c.home, "#141c2b") < 3 || separation(c.away, c.home) < 1) bad.push(`${away.abbr}-${home.abbr} ${c.away} ${c.home} ${c.score.toFixed(2)}`);
    if (contrast(c.awayInk, c.away) < 4.5 || contrast(c.homeInk, c.home) < 4.5) bad.push(`ink ${away.abbr}-${home.abbr}`);
  }
  assert.deepEqual(bad, []);
});

test("text from the feeds is made safe", () => {
  const g = pick("CHI");
  g.lastPlay = "<script>x</script>";
  assert.ok(!views.situation(g).includes("<script>"));
});
