// Turns ESPN and Polymarket replies into simple objects. No page code in here,
// so all of it can be tested with `node --test`.

const ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const GAMMA = "https://gamma-api.polymarket.com";
export const PRICES_URL = "https://clob.polymarket.com/prices";
const HISTORY = "https://data-api.polymarket.com/v2/prices-history";
const TRADES = "https://data-api.polymarket.com/v2/trades";
const DAY = 864e5;

export const num = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));

export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- Scores (ESPN) --------------------------------------------------------

export const scoreboardUrl = (week) =>
  `${ESPN}/scoreboard${week ? `?seasontype=${week.type}&week=${week.number}&dates=${week.year}` : ""}`;
export const summaryUrl = (id) => `${ESPN}/summary?event=${id}`;

function parseTeam(c) {
  const t = c.team ?? {};
  return {
    id: String(c.id ?? t.id ?? ""),
    abbr: t.abbreviation ?? "TBD",
    name: t.shortDisplayName ?? t.displayName ?? "TBD",
    colors: [t.color, t.alternateColor].filter(Boolean),
    logo: smallLogo(t.logoDark ?? t.logo),
    score: Number(c.score ?? 0),
    record: c.records?.find((r) => r.type === "total")?.summary ?? "",
    winner: !!c.winner,
    quarters: (c.linescores ?? []).map((q) => q.displayValue ?? ""),
  };
}

function smallLogo(url) {
  const at = url?.indexOf("/i/teamlogos/") ?? -1;
  return at < 0 ? url ?? "" : `https://a.espncdn.com/combiner/i?img=${url.slice(at)}&h=120&w=120`;
}

export function parseGame(event) {
  const comp = event.competitions[0];
  const status = event.status ?? comp.status ?? {};
  const kind = status.type ?? {};
  const side = (s) => parseTeam(comp.competitors.find((c) => c.homeAway === s));
  const sit = comp.situation ?? {};
  const state = kind.state ?? "pre";
  return {
    id: String(event.id),
    start: Date.parse(event.date) || null,
    tbd: comp.timeValid === false,
    state, // "pre", "in" or "post"
    detail: kind.shortDetail ?? "",
    halftime: kind.name === "STATUS_HALFTIME",
    period: status.period ?? 0,
    clock: status.displayClock ?? "",
    away: side("away"),
    home: side("home"),
    tv: comp.broadcast ?? "",
    venue: comp.venue?.fullName ?? "",
    weather: parseWeather(event.weather, comp.venue?.indoor),
    // Only upcoming games keep a spread.
    spread: state === "pre" ? comp.odds?.find((o) => o?.details)?.details ?? "" : "",
    ball: String(sit.possession ?? ""),
    down: sit.downDistanceText ?? "",
    yard: num(sit.yardLine), // 0 is the home goal line, 100 the away goal line
    toGo: num(sit.distance),
    redZone: !!sit.isRedZone,
    lastPlay: (sit.lastPlay?.text ?? "").trim(),
    timeouts: { away: num(sit.awayTimeouts), home: num(sit.homeTimeouts) },
  };
}

const SKIES = [
  ["storm", /thunder|t-?storm/i], ["snow", /snow|flurr|ice|sleet|freezing/i], ["rain", /rain|shower|drizzle/i],
  ["fog", /fog|haz|mist/i], ["wind", /wind/i], ["partly", /partly|intermittent|mostly (sunny|clear)|some clouds/i],
  ["cloud", /cloud|overcast|dreary/i], ["night", /clear|moon/i], ["sun", /sun|hot/i],
];

/** { icon, sky, temp }, or null when unknown. Indoor games have no sky to report. */
export function parseWeather(w, indoor) {
  if (indoor) return { icon: "indoor", sky: "Indoors", temp: null };
  // ESPN sometimes swaps the words and the code, so take whichever one is words.
  const sky = [w?.displayValue, w?.conditionId].find((v) => v && isNaN(v)) ?? "";
  const temp = num(w?.temperature ?? w?.highTemperature);
  if (!sky && temp === null) return null;
  return { icon: SKIES.find(([, words]) => words.test(sky))?.[0] ?? "cloud", sky, temp };
}

export function parseScoreboard(data) {
  const games = [];
  for (const event of data.events ?? []) {
    try {
      games.push(parseGame(event));
    } catch (e) {
      console.warn("Skipped a game", event?.id, e); // one odd game should not hide the rest
    }
  }
  games.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || a.id.localeCompare(b.id));
  const year = data.season?.year;
  const weeks = [];
  for (const part of data.leagues?.[0]?.calendar ?? []) {
    for (const e of part?.entries ?? []) {
      const pre = part.value === "1" && !e.label.startsWith("Pre") ? "Pre " : "";
      weeks.push({ type: +part.value, number: +e.value, year, label: pre + e.label, dates: e.detail ?? "" });
    }
  }
  return { games, weeks, week: { type: data.season?.type, number: data.week?.number, year } };
}

export const sameWeek = (a, b) => !!a && !!b && a.type === b.type && a.number === b.number && a.year === b.year;

/** "4th 11:51", "Halftime", "Final/OT" */
export function timeLeft(game) {
  if (game.state !== "in" || game.halftime || !game.period || /end|delay/i.test(game.detail)) return game.detail;
  return `${periodName(game.period)} ${game.clock}`;
}

export const periodName = (n) => ["", "1st", "2nd", "3rd", "4th"][n] ?? (n === 5 ? "OT" : `${n - 4}OT`);

// ---- Plays (ESPN) ---------------------------------------------------------

export function parseSummary(data, game) {
  const previous = data.drives?.previous ?? [];
  const current = data.drives?.current;
  // The current drive is often repeated in the previous list.
  const raw = current ? [...previous.filter((d) => d.id !== current.id), current] : previous;
  const drives = [];
  const events = [];
  const clock = []; // [time, period, clock] of every play
  const other = (id) => (id === game.away.id ? game.home.id : game.away.id);
  let away = 0;
  let home = 0;

  for (const d of raw) {
    const plays = [];
    const offense = String(d.team?.id ?? "");
    (d.plays ?? []).forEach((p, i) => {
      const t = Date.parse(p.wallclock) || null;
      const kind = p.type?.text ?? "";
      const play = {
        id: String(p.id ?? ""), t, kind,
        text: (p.text || kind).trim(),
        period: p.period?.number ?? 0,
        clock: p.clock?.displayValue ?? "",
        down: p.start?.shortDownDistanceText ?? p.start?.downDistanceText ?? "",
        away: p.awayScore ?? away, home: p.homeScore ?? home,
      };
      const gained = { away: play.away - away, home: play.home - home };
      ({ away, home } = play);
      const ev = eventOf(p, kind, gained, game, other);
      if (ev) play.event = ev;
      else if (i === d.plays.length - 1 && d.displayResult === "Downs")
        play.event = { code: "DN", label: "Turnover on downs", team: other(offense) };
      if (t) clock.push([t, play.period, play.clock]);
      if (play.event) events.push({ ...play.event, id: play.id, t, text: play.text, period: play.period, clock: play.clock, away, home });
      plays.push(play);
    });
    drives.push({
      id: String(d.id ?? drives.length), team: offense, result: d.displayResult ?? "",
      about: d.description ?? "", plays: plays.reverse(),
    });
  }
  clock.sort((a, b) => a[0] - b[0]);
  const periods = [];
  for (const [t, n] of clock) if (n && n > (periods.at(-1)?.n ?? 0)) periods.push({ n, t });
  return {
    drives: drives.reverse(), events, clock, periods,
    gust: num(data.gameInfo?.weather?.gust), wet: num(data.gameInfo?.weather?.precipitation),
    start: clock[0]?.[0] ?? null, end: clock.at(-1)?.[0] ?? null,
  };
}

/** The part of a play worth reading at a glance. */
export function shortPlay(text) {
  return text.replace(/^(\([^)]*\)\s*)+/, "").replace(/(TOUCHDOWN)\b.*$/s, "$1").replace(/,\s*Center-.*$/s, "")
    .replace(/^.*reported in as eligible\.\s*/s, "").trim();
}

/** Is this play a moment worth marking on the graph? */
function eventOf(p, kind, gained, game, other) {
  if (p.scoringPlay && (gained.away > 0 || gained.home > 0)) {
    const team = gained.away > 0 ? game.away.id : game.home.id;
    if (/touchdown/i.test(kind) || Math.max(gained.away, gained.home) >= 6) return { code: "TD", label: "Touchdown", team };
    if (/field goal/i.test(kind) || Math.max(gained.away, gained.home) === 3) return { code: "FG", label: "Field goal", team };
    return { code: "SAF", label: "Safety", team };
  }
  if (p.isTurnover || /\(opponent\)/i.test(kind)) {
    const after = String(p.end?.team?.id ?? "");
    const team = after || other(String(p.start?.team?.id ?? ""));
    return /intercept/i.test(kind) ? { code: "INT", label: "Interception", team } : { code: "FUM", label: "Fumble recovered", team };
  }
  if (/field goal/i.test(kind) && /miss|block/i.test(kind))
    return { code: "MISS", label: /block/i.test(kind) ? "Field goal blocked" : "Field goal missed", team: String(p.start?.team?.id ?? "") };
  return null;
}

// ---- Win odds (Polymarket) ------------------------------------------------

const CODES = { LAR: "la", WSH: "was" }; // where the two sites use different names
const code = (abbr) => CODES[abbr] ?? abbr.toLowerCase();
const prefix = (g) => `nfl-${code(g.away.abbr)}-${code(g.home.abbr)}-`;

/** One small request for every game. Polymarket's date can be a day off, so ask for all three. */
export function marketsUrl(games, closed) {
  const slugs = games.filter((g) => g.start).flatMap((g) =>
    [0, 1, -1].map((d) => `slug=${prefix(g)}${new Date(g.start + d * DAY).toISOString().slice(0, 10)}`));
  return `${GAMMA}/markets/keyset?limit=50&closed=${closed}&${slugs.join("&")}`;
}

const list = (v) => {
  try {
    return typeof v === "string" ? JSON.parse(v) : v ?? [];
  } catch {
    return [];
  }
};

/** game id -> { token, tokens, condition, flip, chance, closed }. `chance` is the AWAY team's, from 0 to 1. */
export function parseMarkets(data, games) {
  const found = new Map();
  for (const m of data.markets ?? []) {
    if (m.sportsMarketType !== "moneyline") continue;
    const when = Date.parse(String(m.gameStartTime ?? m.endDate ?? "").replace(" ", "T").replace(/\+00$/, "Z"));
    const game = games.find((g) => m.slug?.startsWith(prefix(g)) && (!when || Math.abs(when - g.start) < 1.5 * DAY));
    const tokens = list(m.clobTokenIds);
    if (!game || tokens.length !== 2) continue;
    const names = list(m.outcomes);
    const flip = names[0] === game.home.name && names[0] !== game.away.name;
    const first = m.closed ? num(list(m.outcomePrices)[0])
      : chance(num(m.bestBid), num(m.bestAsk), num(m.lastTradePrice)) ?? num(list(m.outcomePrices)[0]);
    found.set(game.id, { token: tokens[0], tokens, condition: m.conditionId, flip, closed: !!m.closed, chance: turn(first, flip) });
  }
  return found;
}

const turn = (p, flip) => (p === null ? null : flip ? 1 - p : p);

/** The middle of the best buy and sell offers. If they are far apart, use the last trade. */
export function chance(bid, ask, last = null) {
  if (!bid && (!ask || ask >= 1)) return last;
  const low = bid ?? 0;
  const high = ask ?? 1;
  return high - low > 0.1001 ? last : (low + high) / 2;
}

export const pricesBody = (tokens) =>
  JSON.stringify(tokens.flatMap((t) => [{ token_id: t, side: "BUY" }, { token_id: t, side: "SELL" }]));

/** Reads one market out of a /prices reply. */
export function priceOf(data, market) {
  const q = data[market.token];
  return q ? turn(chance(num(q.BUY), num(q.SELL)), market.flip) : null;
}

/** Whole percents that always add up to 100, e.g. ["38%", "62%"]. */
export function percents(awayChance) {
  if (awayChance === null || awayChance === undefined) return ["–", "–"];
  if (awayChance > 0 && awayChance < 0.01) return ["<1%", ">99%"];
  if (awayChance < 1 && awayChance > 0.99) return [">99%", "<1%"];
  const a = Math.round(awayChance * 100);
  return [`${a}%`, `${100 - a}%`];
}

export function historyUrl(market, start, end) {
  const s = (ms) => Math.floor(ms / 1000);
  return `${HISTORY}?token_id=${market.token}&start=${s(start) - 600}${end ? `&end=${s(end)}` : ""}&bucket_seconds=60`;
}

/**
 * [[time, away chance], ...] starting exactly at kickoff.
 * Polymarket's order book empties for a moment when a game starts, which leaves one
 * meaningless price, so the graph opens with the last price from before kickoff.
 */
export function parseHistory(data, market, start, scheduled = start) {
  const points = (data.data ?? []).map((d) => [d.timestamp * 1000, turn(d.price, market.flip)])
    .filter(([t]) => t < scheduled || t >= scheduled + 55e3);
  const before = points.filter((p) => p[0] < start - 5e3).at(-1);
  const after = points.filter((p) => p[0] > start);
  return before ? [[start, before[1]], ...after] : after;
}

/** Trades under $100 are skipped: they are most of the download but only about 2% of the money. */
export const SMALL_TRADE = 100;
export const tradesUrl = (market, cursor) =>
  `${TRADES}?condition=${market.condition}&limit=1000&filter_type=CASH&filter_amount=${SMALL_TRADE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;

/** One page of trades, newest first, as [[time, dollars], ...] and where the next page starts. */
export const parseTrades = (reply) => ({
  trades: (reply.data ?? []).map((t) => [t.timestamp * 1000, t.size * t.price]).filter(([t, usd]) => t > 0 && usd > 0),
  next: reply.pagination?.next_cursor ?? null,
});

/** A fresh download, plus anything newer that is already on screen from the live feed. */
export function mergeTrades(fresh, shown = []) {
  const known = fresh.at(-1)?.[0] ?? 0;
  return [...fresh, ...shown.filter(([t]) => t > known)];
}

/** Short dollars, e.g. "$850", "$42K", "$1.3M". */
export function dollars(n) {
  if (n < 1000) return `$${Math.round(n)}`;
  const [v, unit] = n < 999500 ? [n / 1e3, "K"] : [n / 1e6, "M"];
  return `$${v < 9.95 ? +v.toFixed(1) : Math.round(v)}${unit}`;
}

/** The chance at a moment: the last known point at or before it. */
export function chanceAt(points, t) {
  let lo = 0;
  let hi = points.length - 1;
  if (hi < 0 || t < points[0][0]) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return points[lo][1];
}
