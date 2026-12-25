// Loads data on a schedule and keeps the screen up to date.
import * as data from "./data.js?v=33d688f6";
import * as views from "./views.js?v=33d688f6";
import { teamColors } from "./colors.js?v=33d688f6";
import { drawChart } from "./chart.js?v=33d688f6";
import { canSpoil, delayLine, holdBack } from "./delay.js?v=33d688f6";
import { tradeFeed } from "./feed.js?v=33d688f6";

// How often to refresh, in seconds.
const EVERY = {
  scoresLive: 6, scoresSoon: 30, scoresIdle: 300,
  pricesLive: 2, pricesIdle: 30,
  playsOpen: 7, playsLive: 10,
  trades: 60, // usually answered from the browser's own copy, which lasts 5 minutes
  markets: 300,
};
const SAVER = { scoresLive: 20, pricesLive: 10, pricesIdle: 60, playsOpen: 30, playsLive: 120, trades: 305 };

const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private browsing */ } },
};

const state = {
  games: [], weeks: [], week: null, thisWeek: null, loaded: false,
  current: [],            // this week's games as shown, which the Live page always uses
  raw: [],                // this week's games as they really are right now, never shown
  started: new Map(),     // game id -> first and last play times, for loading graphs
  asked: new Set(),       // graphs that are loaded or waiting out the TV delay
  scored: new Map(),      // game id -> which team just scored, and until when
  markets: new Map(),     // game id -> market
  chance: new Map(),      // game id -> away team's chance
  history: new Map(),     // game id -> graph points
  trades: new Map(),      // game id -> [[time, dollars], ...]
  tradesAt: new Map(),    // game id -> when trades should next be downloaded
  summary: new Map(),     // game id -> plays
  signature: new Map(),   // game id -> what the plays were last loaded for
  open: new Map(),        // drives the person opened or closed
  view: "games", id: null,
  problem: "", updated: 0,
  saver: store.get("data-saver") === "on",
  awake: store.get("keep-awake") !== "off",
};
const MOST_DELAY = 180;
const tv = delayLine();
tv.seconds = Math.min(MOST_DELAY, Math.max(0, Number(store.get("tv-delay")) || 0));
/** Shows news about a game now, or after the TV delay if it could spoil something. */
const reveal = (g, run) => (canSpoil(real(g.id) ?? g) ? tv.add(run) : run());

const seconds = (k) => (state.saver && SAVER[k]) || EVERY[k];
const find = (id) => state.games.find((g) => g.id === id) ?? state.current.find((g) => g.id === id);
const liveGames = () => state.current.filter((g) => g.state === "in"); // on screen
const real = (id) => state.raw.find((g) => g.id === id);
const reallyLive = () => state.raw.filter((g) => g.state === "in"); // decides what to load
const allGames = () => [...new Map([...state.games, ...state.raw].map((g) => [g.id, g])).values()];

async function getJson(url, body) {
  const options = body ? { method: "POST", body, headers: { "Content-Type": "application/json" } } : {};
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15e3);
  try {
    const reply = await fetch(url, { ...options, signal: stop.signal });
    if (!reply.ok) throw new Error(`${new URL(url).host} answered ${reply.status}`);
    return await reply.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---- Loading ----

async function loadScores() {
  const asked = state.week;
  const viewingNow = !asked || data.sameWeek(asked, state.thisWeek);
  const jobs = [getJson(data.scoreboardUrl())];
  if (!viewingNow) jobs.push(getJson(data.scoreboardUrl(asked)));
  try {
    const [now, other] = (await Promise.all(jobs)).map(data.parseScoreboard);
    state.thisWeek = now.week;
    state.raw = now.games;
    if (now.weeks.length) state.weeks = now.weeks;
    if (asked !== state.week) return 0; // the week changed while this was loading
    state.week ??= now.week;
    if (other) state.games = holdBack(other.games, find);
    showCurrent(tv.seconds ? holdBack(now.games, find) : now.games);
    if (tv.seconds) tv.add(() => { showCurrent(now.games); draw(); });
    state.loaded = true;
    state.problem = "";
    state.updated = Date.now();
  } catch (e) {
    console.warn("Scores:", e);
    state.problem = "Scores are not loading. Trying again";
    drawStatus();
    return 10;
  }
  if (allGames().some((g) => g.start && !state.markets.has(g.id))) kick(markets);
  if (reallyLive().length) kick(plays);
  draw();
  if (reallyLive().length) return seconds("scoresLive");
  const soon = state.raw.some((g) => g.state === "pre" && g.start && g.start - Date.now() < 12e5);
  return soon ? EVERY.scoresSoon : EVERY.scoresIdle;
}

/** Puts this week's games on screen, noting any score that changed. */
function showCurrent(games) {
  for (const g of games) {
    const was = state.current.find((v) => v.id === g.id);
    if (g.state !== "in" || was?.state !== "in" || was.held || g.held) continue;
    const side = ["away", "home"].find((s) => g[s].score > was[s].score);
    if (side) state.scored.set(g.id, { side, until: Date.now() + 15e3 });
  }
  state.current = games;
  if (data.sameWeek(state.week, state.thisWeek)) state.games = games;
}

async function loadMarkets() {
  const games = allGames().filter((g) => g.start);
  if (!games.length) return 2;
  // Each request holds up to 16 games.
  const groups = [];
  for (let i = 0; i < games.length; i += 16) groups.push(games.slice(i, i + 16));
  try {
    const replies = await Promise.all(groups.flatMap((g) => [false, true].map((closed) => getJson(data.marketsUrl(g, closed)))));
    for (const g of games) if (!state.markets.has(g.id)) state.markets.set(g.id, null); // asked, none found
    for (const reply of replies)
      for (const [id, m] of data.parseMarkets(reply, games)) {
        state.markets.set(id, m);
        reveal(games.find((g) => g.id === id), () => {
          // Live prices are newer than this list, so only fill gaps.
          if (!state.chance.has(id) || m.closed) state.chance.set(id, m.chance);
        });
      }
  } catch (e) {
    console.warn("Markets:", e);
    return 15;
  }
  draw();
  kick(prices);
  kick(plays);
  return EVERY.markets;
}

async function loadPrices() {
  watchTrades();
  const wanted = allGames().filter((g) => g.state !== "post" && state.markets.get(g.id) && !state.markets.get(g.id).closed);
  const live = wanted.filter((g) => g.state === "in");
  loadPrices.round = (loadPrices.round ?? 0) + 1;
  // Upcoming games move slowly, so most rounds only ask about live ones.
  const rest = Math.max(1, Math.round(seconds("pricesIdle") / seconds("pricesLive")));
  const ask = live.length && loadPrices.round % rest !== 1 ? live : wanted;
  if (!ask.length) return live.length ? 2 : 10;
  try {
    const reply = await getJson(data.PRICES_URL, data.pricesBody(ask.map((g) => state.markets.get(g.id).token)));
    const now = Date.now();
    for (const g of ask) {
      const p = data.priceOf(reply, state.markets.get(g.id));
      if (p === null) continue;
      reveal(g, () => {
        state.chance.set(g.id, p);
        if (g.state === "in") addPoint(g, now, p);
      });
    }
  } catch (e) {
    console.warn("Prices:", e);
    return 5;
  }
  drawOdds();
  return live.length ? seconds("pricesLive") : seconds("pricesIdle");
}

/** Extends a live graph. The newest point follows the price; a new one is kept every 15 seconds. */
function addPoint(game, now, p) {
  const points = state.history.get(game.id);
  if (!points?.length) return;
  const [a, b] = points.slice(-2);
  if (points.length > 2 && b[2] && now - a[0] < 15e3) points[points.length - 1] = [now, p, true];
  else points.push([now, p, true]);
}

/** Plays and graph history for games on the Live page or the open game. */
async function loadPlays() {
  const latest = (g) => real(g.id) ?? g;
  const open = state.view === "game" ? find(state.id) : null;
  const games = open ? [latest(open)] : state.view === "live" ? [...new Set([...liveGames().map(latest), ...reallyLive()])] : [];
  const now = Date.now();
  await Promise.all(games.map(async (g) => {
    const had = state.signature.get(g.id);
    const what = [g.state, g.away.score, g.home.score, g.ball, g.period].join();
    const wait = 1000 * (g.state !== "in" ? 3600 : seconds(open ? "playsOpen" : "playsLive"));
    if (!had || had.what !== what || now - had.at >= wait) {
      state.signature.set(g.id, { what, at: now });
      try {
        const summary = data.parseSummary(await getJson(data.summaryUrl(g.id)), g);
        state.started.set(g.id, { start: summary.start, end: summary.end });
        reveal(g, () => state.summary.set(g.id, summary));
      } catch (e) {
        console.warn("Plays:", e);
        state.signature.set(g.id, { what: "", at: now - wait + 1e4 }); // again in 10 seconds
      }
    }
    if (g.state !== "pre") await Promise.all([loadHistory(g), loadTrades(g)]);
  }));
  if (games.length) drawDetails();
  const live = games.filter((g) => g.state === "in");
  if (!live.length) return 30;
  // Wakes when the next plays are due, and at least every 5 seconds to catch a score or a new drive.
  const every = seconds(open ? "playsOpen" : "playsLive");
  const due = live.map((g) => (state.signature.get(g.id)?.at ?? 0) / 1000 + every - Date.now() / 1000);
  return Math.min(5, Math.max(0.5, Math.min(...due)));
}

const kickoff = (g) => {
  const first = state.started.get(g.id)?.start;
  // The first play tells the real kickoff time, unless it looks wrong.
  return first && Math.abs(first - g.start) < 3 * 36e5 ? first : g.start;
};

async function loadHistory(g) {
  const market = state.markets.get(g.id);
  if (!market || !g.start || state.asked.has(g.id)) return;
  const summary = state.started.get(g.id);
  const end = g.state === "post" && summary?.end ? summary.end + 3e5 : null;
  try {
    const points = data.parseHistory(await getJson(data.historyUrl(market, kickoff(g), end)), market, kickoff(g), g.start);
    if (!points.length) return;
    state.asked.add(g.id);
    reveal(g, () => state.history.set(g.id, points));
  } catch (e) {
    console.warn("Graph:", e);
  }
}

/** Is it in view, or within `near` pixels of it? */
function onScreen(el, near = 0) {
  const r = el?.getBoundingClientRect();
  return r?.height > 0 && r.bottom > -near && r.top < innerHeight + near;
}

const feed = tradeFeed((id, trade) => {
  const g = find(id) ?? real(id);
  if (!g || trade[1] < data.SMALL_TRADE) return;
  reveal(g, () => {
    if (!state.trades.has(id)) state.trades.set(id, []);
    state.trades.get(id).push(trade); // drawn with the next price
  });
});
/** Follows new trades only for live graphs that are on screen, because the feed is large. */
function watchTrades() {
  const want = document.hidden || state.saver ? [] : shownGames().filter(([g, root]) =>
    (real(g.id) ?? g).state === "in" && state.markets.get(g.id)?.tokens && onScreen(part(root, "chart")));
  feed.watch(want.map(([g]) => [g.id, state.markets.get(g.id).tokens]));
}

/** Everything traded since kickoff, for the bars under the graph. */
async function loadTrades(g) {
  const market = state.markets.get(g.id);
  if (!market?.condition || !g.start || Date.now() < (state.tradesAt.get(g.id) ?? 0)) return;
  state.tradesAt.set(g.id, g.state === "in" ? Date.now() + seconds("trades") * 1000 : Infinity);
  try {
    const found = [];
    for (let page = 0, next = null; page < 6 && (next || !page); page++) {
      const reply = data.parseTrades(await getJson(data.tradesUrl(market, next)));
      found.push(...reply.trades);
      next = found.at(-1)?.[0] > kickoff(g) ? reply.next : null;
    }
    found.reverse();
    reveal(g, () => state.trades.set(g.id, data.mergeTrades(found, state.trades.get(g.id))));
  } catch (e) {
    console.warn("Trades:", e);
    state.tradesAt.set(g.id, Date.now() + 3e4);
  }
}

// ---- Schedules: each job says how many seconds to wait before running again ----

function job(run) {
  const self = { run, timer: 0, busy: false, again: false };
  self.go = async () => {
    clearTimeout(self.timer);
    if (document.hidden) return; // saves battery; on return everything refreshes
    if (self.busy) { self.again = true; return; }
    self.busy = true;
    let wait = 10;
    try {
      wait = await run();
    } catch (e) {
      console.error(e);
    }
    self.busy = false;
    if (self.again) { self.again = false; wait = 0; }
    clearTimeout(self.timer);
    self.timer = setTimeout(self.go, wait * 1000);
  };
  return self;
}
const kick = (j) => (j.busy ? (j.again = true) : j.go());
const scores = job(loadScores);
const markets = job(loadMarkets);
const prices = job(loadPrices);
const plays = job(loadPlays);

// ---- Drawing ----

/** Only touches the page when something actually changed. */
function put(el, html) {
  if (!el || el.shown === html) return false;
  el.shown = html;
  el.innerHTML = html;
  return true;
}
const part = (root, name) => root?.querySelector(`[data-part="${name}"]`);

function draw() {
  document.body.dataset.view = state.view;
  for (const a of document.querySelectorAll(".tabs a"))
    a.ariaCurrent = a.dataset.tab === (state.view === "live" ? "live" : "games") ? "page" : "false";
  const count = liveGames().length;
  put($("live-count"), count ? String(count) : "");
  $("live-count").parentElement.ariaLabel = count ? `Live, ${count} on now` : "Live";
  $("week-bar").hidden = state.view !== "games";
  put($("week"), state.weeks.map((w, i) =>
    `<option value="${i}"${data.sameWeek(w, state.week) ? " selected" : ""}>${data.esc(w.label)}${w.dates ? ` · ${data.esc(w.dates)}` : ""}</option>`).join(""));
  if (state.loaded) {
    if (state.view === "games") drawGames();
    else if (state.view === "live") drawLive();
    else drawGame();
  } else put($("page"), views.loading);
  drawStatus();
}

function drawGames() {
  put($("page"), views.board(state.games));
  drawOdds();
}

function drawLive() {
  const live = liveGames();
  const page = $("page");
  if (!live.length) {
    put(page, views.noneLive(state.current.find((g) => g.state === "pre")));
    return;
  }
  put(page, `<div class="tiles" data-count="${Math.min(live.length, 5)}">${live.map(views.tile).join("")}</div>`);
  drawOdds();
  drawDetails();
}

function drawGame() {
  const g = find(state.id);
  put($("page"), g ? views.gamePage(g) : `<p class="empty">That game is not in this week.<a class="btn main" href="#/games">${views.icon("games")}See all games</a></p>`);
  drawOdds();
  drawDetails();
}

/** Everything that depends on the win odds. */
function drawOdds() {
  if (state.view === "games") {
    put(part($("page"), "stats"), views.highlights(state.games, state.chance));
    for (const el of document.querySelectorAll("[data-card]")) {
      const g = find(el.dataset.card);
      if (g) put(el, views.card(g, state.chance.get(g.id)));
      markScore(g, el);
    }
    return;
  }
  for (const [g, root] of shownGames()) {
    put(part(root, "score"), views.scoreline(g));
    put(part(root, "odds"), g.state === "post" ? "" : views.oddsBar(g, state.chance.get(g.id), state.history.get(g.id)?.[0][1]));
    markScore(g, root);
    drawGraph(g, root);
  }
}

/** Turns a new score orange for a few seconds, so a change is hard to miss. */
function markScore(g, el) {
  const s = g && state.scored.get(g.id);
  const side = s && Date.now() < s.until ? s.side : "";
  if ((el.dataset.scored ?? "") !== side) el.dataset.scored = side;
}

function shownGames() {
  if (state.view === "live") return [...document.querySelectorAll("[data-tile]")].map((el) => [find(el.dataset.tile), el]).filter(([g]) => g);
  const g = state.view === "game" && find(state.id);
  return g ? [[g, $("page")]] : [];
}

function drawGraph(g, root) {
  const el = part(root, "chart");
  if (!el) return;
  el.hidden = g.state === "pre" || g.held || state.markets.get(g.id) === null;
  if (el.hidden || !onScreen(el, 300)) return; // drawn when scrolled to
  const summary = state.summary.get(g.id);
  const points = state.history.get(g.id) ?? [];
  drawChart(el, {
    id: g.id, away: g.away, home: g.home, colors: teamColors(g), points, trades: state.trades.get(g.id) ?? [],
    events: summary?.events ?? [], periods: summary?.periods ?? [], clock: summary?.clock ?? [],
    start: points[0]?.[0] ?? kickoff(g), end: summary?.end, live: g.state === "in",
  });
}

function drawDetails() {
  for (const [g, root] of shownGames()) {
    put(part(root, "now"), views.situation(g));
    drawGraph(g, root);
    if (state.view !== "game") continue;
    const summary = state.summary.get(g.id);
    const graph = !part(root, "chart").hidden;
    put(part(root, "chart-title"), graph ? "Chance to win since kickoff" : "");
    put(part(root, "chart-help"), graph ? `Above the middle, the ${data.esc(g.away.name)} are favored. Below it, the ${data.esc(g.home.name)} are. Touch the graph to look back. Faint bars show money traded, in the color of the team that gained.` : "");
    put(part(root, "meta"), views.meta(g, summary));
    put(part(root, "line"), views.lineScore(g));
    put(part(root, "moments"), views.moments(g, summary, state.history.get(g.id) ?? []));
    put(part(root, "plays"), views.plays(g, summary, state.open));
  }
}

function drawStatus() {
  const el = $("status");
  el.classList.toggle("bad", !!state.problem);
  el.role = state.problem ? "alert" : null;
  put(el, state.problem ? views.icon("alert") + state.problem : tv.seconds ? `${views.icon("clock")}TV delay ${tv.seconds} sec`
    : state.updated ? `<i></i><span class="wide">Updated </span>${views.clockTime(state.updated)}` : "");
}

// ---- What the person does ----

function route() {
  const [, view, id] = location.hash.split("/");
  state.view = view === "live" || view === "game" ? view : "games";
  state.id = id ?? null;
  $("page").shown = null; // each page starts fresh
  draw();
  scrollTo(0, 0);
  kick(plays);
  keepAwake();
}

function changeWeek(i) {
  if (!state.weeks[i]) return;
  state.week = state.weeks[i];
  state.games = [];
  put($("week"), ""); // redraws the picker
  state.loaded = false;
  draw();
  kick(scores);
}

let lock = null;
/** Stops the screen from sleeping while the Live page is open. */
async function keepAwake() {
  const want = state.view === "live" && state.awake && !document.hidden;
  if (want === !!lock) return;
  if (!want) {
    lock.release().catch(() => {});
    lock = null;
    return;
  }
  try {
    lock = await navigator.wakeLock.request("screen");
    lock.addEventListener("release", () => { lock = null; });
  } catch { /* not supported, or low battery */ }
}

function homeScreenTip() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  $("tip").hidden = !ios || !!installed || store.get("tip") === "seen";
}

addEventListener("hashchange", route);
$("week").addEventListener("change", (e) => changeWeek(+e.target.value));
const step = (by) => changeWeek(state.weeks.findIndex((w) => data.sameWeek(w, state.week)) + by);
$("earlier").addEventListener("click", () => step(-1));
$("later").addEventListener("click", () => step(1));
$("saver").checked = state.saver;
$("saver").addEventListener("change", (e) => {
  state.saver = e.target.checked;
  store.set("data-saver", state.saver ? "on" : "off");
  kick(scores);
  kick(prices);
});
$("awake").checked = state.awake;
$("awake-row").hidden = !("wakeLock" in navigator);
$("awake").addEventListener("change", (e) => {
  state.awake = e.target.checked;
  store.set("keep-awake", state.awake ? "on" : "off");
  keepAwake();
});

// Settings
const showDelay = (n) => put($("delay-now"), n ? `${n} sec` : "Off");
function setDelay(n) {
  tv.seconds = Math.min(MOST_DELAY, Math.max(0, n));
  store.set("tv-delay", String(tv.seconds));
  $("delay").value = tv.seconds;
  showDelay(tv.seconds);
  release();
  drawStatus();
}
/** Shows whatever has now waited long enough. */
function release() {
  if (!tv.waiting) return;
  tv.flush();
  drawOdds();
  drawDetails();
}
setInterval(release, 500);
$("delay").value = tv.seconds;
showDelay(tv.seconds);
// Only the final position counts, so sliding past zero cannot spoil anything.
$("delay").addEventListener("input", (e) => showDelay(+e.target.value));
$("delay").addEventListener("change", (e) => setDelay(+e.target.value));
$("delay-less").addEventListener("click", () => setDelay(tv.seconds - 5));
$("delay-more").addEventListener("click", () => setDelay(tv.seconds + 5));
$("open-settings").addEventListener("click", () => $("settings").showModal());
$("settings").addEventListener("click", (e) => { if (e.target === $("settings")) $("settings").close(); });

$("tip-close").addEventListener("click", () => { store.set("tip", "seen"); $("tip").hidden = true; });
$("page").addEventListener("toggle", (e) => {
  if (e.target.dataset?.drive) state.open.set(e.target.dataset.drive, e.target.open);
}, true);
document.addEventListener("visibilitychange", () => {
  keepAwake();
  watchTrades();
  if (document.hidden) { state.leftAt = Date.now(); return; }
  // After a long break, load the part of each live graph that was missed.
  if (Date.now() - (state.leftAt ?? 0) > 6e4) { state.asked.clear(); state.tradesAt.clear(); }
  [scores, markets, prices, plays].forEach(kick);
});
const drawGraphs = () => shownGames().forEach(([g, el]) => drawGraph(g, el));
new ResizeObserver(() => requestAnimationFrame(drawGraphs)).observe($("page"));
let scrolling = 0;
addEventListener("scroll", () => {
  scrolling ||= requestAnimationFrame(() => { scrolling = 0; drawGraphs(); });
}, { passive: true });

homeScreenTip();
route();
[scores, markets, prices].forEach(kick);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
