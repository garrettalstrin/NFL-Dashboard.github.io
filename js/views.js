// Builds the HTML for each part of the screen.
import { chanceAt, esc, percents, periodName, shortPlay, timeLeft } from "./data.js?v=33d688f6";
import { teamColors } from "./colors.js?v=33d688f6";

const logo = (t, size = 44) => t.logo
  ? `<img class="logo" src="${esc(t.logo)}" alt="" width="${size}" height="${size}" decoding="async">`
  : `<span class="logo" style="width:${size}px;height:${size}px"></span>`;

/** One icon from the set in index.html. */
export const icon = (name) => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const liveTag = '<span class="live-tag">Live</span>';

const football = '<svg class="ball" viewBox="0 0 24 24" role="img" aria-label="has the ball"><g transform="rotate(-40 12 12)"><path d="M0.5 12Q5 4.5 12 4.5T23.5 12Q19 19.5 12 19.5T0.5 12Z"/><path d="M7.5 12h9M10 9.5v5M14 9.5v5" fill="none" stroke="#141414" stroke-width="1.8"/></g></svg>';

export const tint = (game) => {
  const c = teamColors(game);
  return `--away:${c.away};--home:${c.home};--away-ink:${c.awayInk};--home-ink:${c.homeInk}`;
};

export const clockTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const dayName = (ms) => new Date(ms).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

export function until(ms, now = Date.now()) {
  const min = Math.round((ms - now) / 6e4);
  if (min <= 0) return "Starting soon";
  if (min < 60) return `Starts in ${min} min`;
  if (min < 24 * 60) return `Starts in ${Math.floor(min / 60)} hr ${min % 60} min`;
  return "";
}

/** A small icon with the temperature, or "Indoors". */
export const weather = (w, long = false) => !w ? "" :
  `<span class="weather">${icon(w.icon)}${
    w.temp === null ? esc(w.sky) : `${w.temp}°${long ? "F" : ""}${w.sky ? (long ? ` ${esc(w.sky)}` : `<span class="sr"> ${esc(w.sky)}</span>`) : ""}`}</span>`;

const HOLD = `<p class="soft hold">${icon("clock")}Matching your TV delay</p>`;

/** The two-color bar and the percentages above it. Left is always the away team. */
export function oddsBar(game, chance, before) {
  if (game.held) return HOLD;
  const [a, h] = percents(chance);
  if (chance === null || chance === undefined) return '<p class="soft odds-none">Win odds are not available</p>';
  const lead = chance > 0.5 ? "away" : chance < 0.5 ? "home" : "";
  const [ka, kh] = percents(before);
  return `<div class="odds" role="img" aria-label="Chance to win: ${esc(game.away.name)} ${a}, ${esc(game.home.name)} ${h}">
    <div class="odds-nums"><b class="${lead === "home" ? "behind" : ""}">${esc(a)}</b><span><em>Chance to win</em>${typeof before === "number" ? `${esc(ka)} – ${esc(kh)} at kickoff` : ""}</span><b class="${lead === "away" ? "behind" : ""}">${esc(h)}</b></div>
    ${splitBar(chance)}</div>`;
}

// ---- Games page -----------------------------------------------------------

/**
 * One game. On wide screens it is a row, and every row's bar shares one scale with a
 * mark at 50%, so a whole day can be compared at a glance. On phones it is a card.
 */
export function card(game, chance) {
  const post = game.state === "post";
  const odds = !post && !game.held && typeof chance === "number";
  const team = (side, mine) => {
    const t = game[side];
    const other = game[side === "away" ? "home" : "away"];
    const dim = (post ? !t.winner && other.winner : odds && mine < 0.5) ? " dim" : "";
    return {
      who: `<div class="team ${side}${dim}">${logo(t, 36)}<b>${esc(t.name)}</b><small>${esc(t.record)}</small>${game.state === "in" && game.ball === t.id ? football : ""}</div>`,
      score: game.state === "pre" ? "" : `<b class="score ${side}${dim}">${t.score}</b>`,
      pct: odds ? `<b class="pct ${side}${dim}">${esc(percents(chance)[side === "away" ? 0 : 1])}</b>` : "",
    };
  };
  const a = team("away", chance);
  const h = team("home", 1 - chance);
  const when = game.state === "in" ? `${liveTag}${game.held ? "" : `<b>${esc(timeLeft(game))}</b>`}`
    : post ? `<b>${esc(game.detail)}</b>` : `<b>${game.tbd || !game.start ? "Time TBD" : clockTime(game.start)}</b>`;
  const middle = game.held ? HOLD : post ? `<p class="soft result">${esc(result(game))}</p>`
    : odds ? splitBar(chance) : '<p class="soft result">No win odds yet</p>';
  const info = post ? "" : `<div class="info"><span>${game.tv ? `${icon("tv")}<span class="tv">${esc(game.tv)}</span>` : ""}</span>${weather(game.weather) || "<span></span>"}<span>${game.spread ? `<span class="sr">Spread </span>${esc(game.spread)}` : ""}</span></div>`;
  return `<div class="when">${when}</div>${a.who}${a.score}${a.pct}<div class="mid">${middle}</div>${h.pct}${h.score}${h.who}${info}${icon("next")}`;
}

const splitBar = (chance) => `<div class="bar"><i style="flex-grow:${Math.max(chance, 0.01)}"></i><i style="flex-grow:${Math.max(1 - chance, 0.01)}"></i></div>`;

const margin = (g) => Math.abs(g.away.score - g.home.score);
/** "Eagles by 7" */
function result(g) {
  const won = g.away.winner ? g.away : g.home.winner ? g.home : null;
  return won ? `${won.name} by ${margin(g)}` : "Tie";
}

export const loading = `<div class="board" role="status" aria-label="Loading games"><section><div class="cards">${'<div class="card ghost"></div>'.repeat(6)}</div></section></div>`;

/** The few games worth knowing about first, picked from the odds or the final scores. */
export function highlights(games, chances) {
  const stat = (name, label, g, value, note) =>
    `<a class="stat" href="#/game/${g.id}">${icon(name)}<small>${label}</small><b>${esc(value)}</b><span>${esc(note)}</span></a>`;
  const names = (g) => `${g.away.name} at ${g.home.name}`;
  const least = (list, by) => list.reduce((a, b) => (by(b) < by(a) ? b : a));
  const open = games.filter((g) => g.state !== "post" && !g.held && typeof chances.get(g.id) === "number");
  const done = games.filter((g) => g.state === "post");
  let out = "";
  if (open.length > 1) {
    const p = (g) => chances.get(g.id);
    const edge = (g) => Math.abs(p(g) - 0.5);
    const close = least(open, edge);
    const sure = least(open, (g) => -edge(g));
    const best = p(sure) >= 0.5 ? 0 : 1;
    const next = games.find((g) => g.state === "pre" && g.start && !g.tbd);
    if (next) out += stat("clock", "Next kickoff", next, clockTime(next.start), names(next));
    out += stat("scale", "Closest odds", close, percents(p(close)).join(" – "), names(close));
    out += stat("star", "Biggest favorite", sure, percents(p(sure))[best], `${best ? sure.home.name : sure.away.name} ${best ? "vs" : "at"} ${best ? sure.away.name : sure.home.name}`);
  } else if (done.length > 1) {
    const close = least(done, margin);
    const wide = least(done, (g) => -margin(g));
    out += stat("scale", "Closest finish", close, `${close.away.score}–${close.home.score}`, names(close));
    out += stat("star", "Biggest win", wide, `${wide.away.score}–${wide.home.score}`, names(wide));
  }
  return out && `${out}<div class="stat">${icon("flag")}<small>Games finished</small><b>${done.length} of ${games.length}</b><div class="done-bar" aria-hidden="true"><i style="width:${(100 * done.length) / games.length}%"></i></div></div>`;
}

export function board(games) {
  if (!games.length) return '<p class="empty">No games this week.</p>';
  const list = (title, found, extra = "") => `<section><div class="day"><h2>${title}</h2>${extra || `<small>${found.length} ${found.length === 1 ? "game" : "games"}</small>`}</div>
    <div class="cards">${found.map((g) => `<a class="card ${g.state}" href="#/game/${g.id}" data-card="${g.id}" style="${tint(g)}"></a>`).join("")}</div></section>`;
  let out = "";
  const live = games.filter((g) => g.state === "in");
  if (live.length) out += list("Live now", live, `<a class="btn" href="#/live">${icon("live")}Open live view</a>`);
  const days = new Map();
  for (const g of games.filter((v) => v.state === "pre")) {
    const day = g.start ? dayName(g.start) : "To be decided";
    days.set(day, [...(days.get(day) ?? []), g]);
  }
  for (const [day, found] of days) out += list(esc(day), found);
  const done = games.filter((g) => g.state === "post");
  if (done.length) out += list("Final", done);
  const heads = '<div class="heads" aria-hidden="true"><span>Time</span><span>Away</span><span>Chance to win</span><span>Home</span><span>TV</span><span>Weather</span><span>Spread</span></div>';
  return `<div class="stats" data-part="stats"></div><div class="board">${live.length || days.size ? heads : ""}${out}</div>`;
}

// ---- Live page and game page ----------------------------------------------

export function scoreline(game) {
  const team = (side) => {
    const t = game[side];
    const left = game.timeouts[side];
    return `<div class="side ${side}">${logo(t, 64)}<b>${esc(t.name)}</b><small>${esc(t.record)}</small>
      ${game.state === "in" && left !== null ? `<span class="outs" role="img" aria-label="${left} timeouts left">${[0, 1, 2].map((i) => `<i${i < left ? ' class="on"' : ""}></i>`).join("")}</span>` : ""}</div>`;
  };
  const score = (side) => game.state === "pre" ? "" :
    `<span class="points ${side}">${game[side].score}${game.state === "in" && game.ball === game[side].id ? football : ""}</span>`;
  const middle = game.state === "in"
    ? `${liveTag}<b class="time">${game.held ? "" : esc(timeLeft(game))}</b>`
    : game.state === "pre"
      ? `<b class="time">${game.tbd || !game.start ? "TBD" : clockTime(game.start)}</b><span class="soft">${game.start ? esc(new Date(game.start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })) : ""}</span>`
      : `<b class="time">${esc(game.detail)}</b>`;
  return `<div class="scoreline">${team("away")}${score("away")}<div class="middle">${middle}<span class="soft">${esc(game.tv)}</span>${game.state === "in" ? weather(game.weather) : ""}</div>${score("home")}${team("home")}</div>`;
}

export function situation(game) {
  if (game.state !== "in" || game.held) return "";
  let field = "";
  if (game.down && game.yard !== null) {
    const homeBall = game.ball === game.home.id;
    const at = 100 - game.yard; // away end zone on the left, home on the right
    // The home team drives left, the away team drives right.
    const first = Math.min(100, Math.max(0, at + (homeBall ? -1 : 1) * (game.toGo ?? 0)));
    field = `<div class="field" aria-hidden="true"><i class="zone away"></i><div class="grass"><i class="first" style="left:${first}%"></i><i class="spot ${homeBall ? "left" : "right"}" style="left:${at}%"></i></div><i class="zone home"></i></div>`;
  }
  const down = game.down ? `<p class="down"><b>${esc(game.down)}</b>${game.redZone ? '<span class="red">Red zone</span>' : ""}</p>` : "";
  const last = game.lastPlay ? `<p class="last"><small>Last play</small><span>${esc(game.lastPlay)}</span></p>` : "";
  return down + field + last;
}

/** The empty frame for one game on the Live page. app.js fills in each part. */
export const tile = (g) => `<article class="tile" data-tile="${g.id}" style="${tint(g)}">
  <a class="cover" href="#/game/${g.id}" data-part="score" aria-label="Open ${esc(g.away.name)} at ${esc(g.home.name)}"></a>
  <div data-part="odds"></div><div class="situation" data-part="now"></div><div class="chart" data-part="chart" tabindex="0" role="img"></div>
  <a class="btn" href="#/game/${g.id}">${icon("games")}Every play<span class="sr"> of ${esc(g.away.name)} at ${esc(g.home.name)}</span></a></article>`;

export function noneLive(next) {
  return `<div class="idle">${icon("live")}<h2>No games are live right now</h2>${next?.start
    ? `<p>${esc(next.away.name)} at ${esc(next.home.name)} is next, ${esc(dayName(next.start))} at ${clockTime(next.start)}.</p>` : ""}
    <p class="soft">Leave this page open and games appear here at kickoff.</p>
    <a class="btn main" href="#/games">${icon("games")}See all games</a></div>`;
}

export const gamePage = (g) => `<div class="game" style="${tint(g)}">
  <a class="btn" href="#/games">${icon("prev")}All games</a>
  <div class="hero"><div data-part="score"></div><p class="meta" data-part="meta"></p></div>
  <div class="game-cols"><div><div class="panel"><div data-part="odds"></div><h3 data-part="chart-title"></h3><p class="soft" data-part="chart-help"></p><div class="chart tall" data-part="chart" tabindex="0" role="img"></div></div>
  <div class="panel situation" data-part="now"></div><div class="panel" data-part="line"></div><div class="panel" data-part="moments"></div></div>
  <div class="panel" data-part="plays"></div></div></div>`;

/** Where it is and what the weather is like. */
export function meta(game, summary) {
  const sky = weather(game.weather, true);
  const outside = game.weather && game.weather.icon !== "indoor" && game.state !== "post";
  return [game.venue && icon("pin") + esc(game.venue), game.state === "post" ? "" : sky,
    outside && summary?.gust ? `${icon("wind")}Gusts ${summary.gust} mph` : "",
    outside && game.state === "pre" && summary?.wet ? `${icon("rain")}${summary.wet}% chance of rain or snow` : ""].filter(Boolean).map((v) => `<span>${v}</span>`).join("");
}

export function lineScore(game) {
  const n = Math.max(game.away.quarters.length, game.home.quarters.length);
  if (game.state === "pre" || !n) return "";
  const cols = [...Array(n).keys()];
  const row = (t) => `<tr><th scope="row"><i class="key ${t === game.away ? "away" : "home"}"></i>${esc(t.abbr)}</th>${cols.map((i) => `<td>${esc(t.quarters[i] ?? "")}</td>`).join("")}<td><b>${t.score}</b></td></tr>`;
  return `<table class="line-score"><thead><tr><th><span class="sr">Team</span></th>${cols.map((i) => `<th>${periodName(i + 1)}</th>`).join("")}<th>Total</th></tr></thead><tbody>${row(game.away)}${row(game.home)}</tbody></table>`;
}

const teamOf = (game, id) => (id === game.away.id ? game.away : game.home);
const sideOf = (game, id) => (id === game.away.id ? "away" : "home");

/** Big plays and how far each one moved the odds. The biggest swing is called out. */
export function moments(game, summary, points) {
  if (game.held || game.state === "pre") return "";
  if (!summary?.events.length) return '<h3>Big moments</h3><p class="soft">Scores and turnovers show up here.</p>';
  const list = summary.events.map((e) => {
    const side = sideOf(game, e.team);
    const at = (t) => { const p = e.t && chanceAt(points, t); return typeof p === "number" ? p : null; };
    const [before, after] = [at(e.t - 3e4), at(e.t + 12e4)].map((p) => p === null ? null : side === "away" ? p : 1 - p);
    const swing = before === null || after === null ? null : Math.round(after * 100) - Math.round(before * 100);
    return { e, side, before, after, swing };
  });
  const most = Math.max(...list.map((m) => Math.abs(m.swing ?? 0)));
  let called = false;
  const rows = list.reverse().map(({ e, side, before, after, swing }) => {
    const top = !called && most >= 10 && Math.abs(swing ?? 0) === most;
    if (top) called = true;
    const t = teamOf(game, e.team);
    const move = swing === null ? "" : `<span class="move"><b>${swing > 0 ? "+" : swing < 0 ? "−" : ""}${Math.abs(swing)}</b><small>${esc(percents(before)[0])} to ${esc(percents(after)[0])}</small></span>`;
    return `<li${top ? ' class="biggest"' : ""}><span class="tag ${side}">${e.code}</span><div>${top ? `<small class="call">${icon("swing")}Biggest swing</small>` : ""}<b>${esc(t.name)} · ${esc(e.label)}</b>
      <p>${esc(shortPlay(e.text))}</p><small>${periodName(e.period)} ${esc(e.clock)} · ${esc(game.away.abbr)} ${e.away}, ${esc(game.home.abbr)} ${e.home}</small></div>${move}</li>`;
  });
  return `<h3>Big moments</h3><p class="soft">How much each play moved that team's chance to win</p><ul class="moments">${rows.join("")}</ul>`;
}

export function plays(game, summary, open) {
  if (game.state === "pre") return `<h3>Before kickoff</h3><dl class="facts">${[["Spread", game.spread], ["TV", game.tv]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl><p class="soft">The graph and every play start at kickoff.</p>`;
  if (game.held) return "";
  if (!summary) return "<h3>Every play</h3><p class=\"soft\">Loading…</p>";
  return `<h3>Every play</h3>${summary.drives.map((d, i) => {
    const t = teamOf(game, d.team);
    const shown = open.has(d.id) ? open.get(d.id) : i === 0 && game.state === "in";
    return `<details data-drive="${esc(d.id)}"${shown ? " open" : ""}><summary><i class="key ${sideOf(game, d.team)}"></i><b>${esc(t.abbr)}</b><span>${esc(d.result || (i === 0 && game.state === "in" ? "Driving now" : ""))}</span><small>${esc(d.about)}</small>${icon("down")}</summary>
      <ol>${d.plays.map((p) => `<li><small>${periodName(p.period)} ${esc(p.clock)}</small><div>${p.event ? `<span class="tag ${sideOf(game, p.event.team)}">${p.event.code}</span>` : ""}${p.down ? `<small>${esc(p.down)}</small>` : ""}<p>${esc(p.text)}</p></div></li>`).join("")}</ol></details>`;
  }).join("")}`;
}
