// Builds the HTML for each part of the screen.
import { chanceAt, esc, percents, periodName, timeLeft } from "./data.js";
import { teamColors } from "./colors.js";

const logo = (t, size = 44) => t.logo
  ? `<img class="logo" src="${esc(t.logo)}" alt="" width="${size}" height="${size}" decoding="async">`
  : `<span class="logo" style="width:${size}px;height:${size}px"></span>`;

const football = '<svg class="ball" viewBox="0 0 24 16" role="img" aria-label="has the ball"><path d="M1 8Q12-5 23 8Q12 21 1 8Z"/><path d="M8 8h8M10 6v4M12 6v4M14 6v4" stroke="#0b1019" stroke-width="1.3"/></svg>';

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

/** The two-color bar and the percentages above it. */
export function oddsBar(game, chance, big = false) {
  const [a, h] = percents(chance);
  if (chance === null || chance === undefined) return '<p class="soft odds-none">Win odds are not available</p>';
  const lead = chance > 0.5 ? "away" : chance < 0.5 ? "home" : "";
  return `<div class="odds${big ? " big" : ""}" role="img" aria-label="Chance to win: ${esc(game.away.name)} ${a}, ${esc(game.home.name)} ${h}">
    <div class="odds-nums"><b class="${lead === "home" ? "behind" : ""}">${esc(a)}</b><span>chance to win</span><b class="${lead === "away" ? "behind" : ""}">${esc(h)}</b></div>
    <div class="bar"><i style="flex-grow:${Math.max(chance, 0.01)}"></i><i style="flex-grow:${Math.max(1 - chance, 0.01)}"></i></div></div>`;
}

// ---- Games page -----------------------------------------------------------

function cardTeam(game, side) {
  const t = game[side];
  const lost = game.state === "post" && !t.winner && game[side === "away" ? "home" : "away"].winner;
  return `<div class="row${lost ? " lost" : ""}">${logo(t)}<div class="who"><b>${esc(t.name)}</b><small>${esc(t.record)}</small></div>
    ${game.state === "in" && game.ball === t.id ? football : ""}${game.state === "pre" ? "" : `<span class="score">${t.score}</span>`}</div>`;
}

export function card(game, chance) {
  const top = game.state === "in"
    ? `<span class="live-tag">Live</span><b>${esc(timeLeft(game))}</b>`
    : game.state === "pre" ? `<b>${game.tbd || !game.start ? "Time to be decided" : clockTime(game.start)}</b>` : `<b>${esc(game.detail)}</b>`;
  return `<div class="card-top"><span>${top}</span><span class="soft">${esc(game.tv)}</span></div>
    ${cardTeam(game, "away")}${cardTeam(game, "home")}
    ${game.state === "post" ? "" : oddsBar(game, chance)}
    ${game.spread ? `<p class="soft foot">Spread ${esc(game.spread)}</p>` : ""}`;
}

export function board(games) {
  if (!games.length) return '<p class="empty">No games this week.</p>';
  const cards = (list) => `<div class="cards">${list.map((g) =>
    `<a class="card ${g.state}" href="#/game/${g.id}" data-card="${g.id}" style="${tint(g)}"></a>`).join("")}</div>`;
  let out = "";
  const live = games.filter((g) => g.state === "in");
  const section = (n) => `<section style="--n:${n}">`;
  if (live.length) out += `${section(live.length)}<h2>Live now <a class="more" href="#/live">Open live view</a></h2>${cards(live)}</section>`;
  const days = new Map();
  for (const g of games.filter((v) => v.state === "pre")) {
    const day = g.start ? dayName(g.start) : "To be decided";
    days.set(day, [...(days.get(day) ?? []), g]);
  }
  for (const [day, list] of days) out += `${section(list.length)}<h2>${esc(day)}</h2>${cards(list)}</section>`;
  const done = games.filter((g) => g.state === "post");
  if (done.length) out += `${section(done.length)}<h2>Final</h2>${cards(done)}</section>`;
  return `<div class="board">${out}</div>`;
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
    `<span class="points">${game[side].score}${game.state === "in" && game.ball === game[side].id ? football : ""}</span>`;
  const middle = game.state === "in"
    ? `<span class="live-tag">Live</span><b class="time">${esc(timeLeft(game))}</b>`
    : game.state === "pre"
      ? `<b class="time">${game.tbd || !game.start ? "TBD" : clockTime(game.start)}</b><span class="soft">${game.start ? esc(new Date(game.start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })) : ""}</span>`
      : `<b class="time">${esc(game.detail)}</b>`;
  return `<div class="scoreline">${team("away")}${score("away")}<div class="middle">${middle}<span class="soft">${esc(game.tv)}</span></div>${score("home")}${team("home")}</div>`;
}

export function situation(game) {
  if (game.state !== "in") return "";
  let field = "";
  if (game.down && game.yard !== null) {
    const homeBall = game.ball === game.home.id;
    const at = 100 - game.yard; // away end zone on the left, home on the right
    // The home team drives left, the away team drives right.
    const first = Math.min(100, Math.max(0, at + (homeBall ? -1 : 1) * (game.toGo ?? 0)));
    field = `<div class="field" aria-hidden="true"><i class="zone away"></i><div class="grass"><i class="first" style="left:${first}%"></i><i class="spot ${homeBall ? "left" : "right"}" style="left:${at}%"></i></div><i class="zone home"></i></div>`;
  }
  const down = game.down ? `<p class="down"><b>${esc(game.down)}</b>${game.redZone ? '<span class="red">Red zone</span>' : ""}</p>` : "";
  const last = game.lastPlay ? `<p class="last"><small>Last play</small>${esc(game.lastPlay)}</p>` : "";
  return down + field + last;
}

/** The empty frame for one game on the Live page. app.js fills in each part. */
export const tile = (g) => `<article class="tile" data-tile="${g.id}" style="${tint(g)}">
  <a class="cover" href="#/game/${g.id}" data-part="score" aria-label="Open ${esc(g.away.name)} at ${esc(g.home.name)}"></a>
  <div data-part="odds"></div><div class="situation" data-part="now"></div><div class="chart" data-part="chart" tabindex="0" role="img"></div></article>`;

export function noneLive(next) {
  return `<div class="idle"><h2>No games are live right now</h2>${next?.start
    ? `<p>${esc(next.away.name)} at ${esc(next.home.name)} is next, ${esc(dayName(next.start))} at ${clockTime(next.start)}.</p>` : ""}
    <p class="soft">Leave this page open and games appear here at kickoff.</p></div>`;
}

export const gamePage = (g) => `<div class="game" style="${tint(g)}">
  <a class="back" href="#/games"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Games</a>
  <div class="hero" data-part="score"></div>
  <div class="game-cols"><div><div class="panel"><div data-part="odds"></div><h3 data-part="chart-title"></h3><div class="chart tall" data-part="chart" tabindex="0" role="img"></div><p class="legend" data-part="legend"></p></div>
  <div class="panel situation" data-part="now"></div><div class="panel" data-part="line"></div><div class="panel" data-part="moments"></div></div>
  <div class="panel" data-part="plays"></div></div></div>`;

export function lineScore(game) {
  const n = Math.max(game.away.quarters.length, game.home.quarters.length);
  if (game.state === "pre" || !n) return "";
  const cols = [...Array(n).keys()];
  const row = (t) => `<tr><th scope="row"><i class="key ${t === game.away ? "away" : "home"}"></i>${esc(t.abbr)}</th>${cols.map((i) => `<td>${esc(t.quarters[i] ?? "")}</td>`).join("")}<td><b>${t.score}</b></td></tr>`;
  return `<table class="line-score"><thead><tr><th><span class="sr">Team</span></th>${cols.map((i) => `<th>${periodName(i + 1)}</th>`).join("")}<th>Total</th></tr></thead><tbody>${row(game.away)}${row(game.home)}</tbody></table>`;
}

const teamOf = (game, id) => (id === game.away.id ? game.away : game.home);
const sideOf = (game, id) => (id === game.away.id ? "away" : "home");

/** Big plays and how far each one moved the odds. */
export function moments(game, summary, points) {
  if (!summary?.events.length) return game.state === "pre" ? "" : '<h3>Big moments</h3><p class="soft">Scores and turnovers show up here.</p>';
  const rows = [...summary.events].reverse().map((e) => {
    const away = e.team === game.away.id;
    const before = e.t && chanceAt(points, e.t - 3e4);
    const after = e.t && chanceAt(points, e.t + 12e4);
    const show = (p) => percents(p)[away ? 0 : 1];
    const move = typeof before === "number" && typeof after === "number"
      ? `<span class="move"><small>${esc(teamOf(game, e.team).abbr)} chance</small>${esc(show(before))} <span aria-label="to">→</span> <b>${esc(show(after))}</b></span>` : "";
    return `<li><span class="tag ${sideOf(game, e.team)}">${e.code}</span><div><b>${esc(teamOf(game, e.team).name)} · ${esc(e.label)}</b>
      <p>${esc(e.text)}</p><small>${periodName(e.period)} ${esc(e.clock)} · ${esc(game.away.abbr)} ${e.away}, ${esc(game.home.abbr)} ${e.home}</small></div>${move}</li>`;
  });
  return `<h3>Big moments</h3><ul class="moments">${rows.join("")}</ul>`;
}

export function plays(game, summary, open) {
  if (game.state === "pre") return `<h3>Before kickoff</h3><dl class="facts">${[["Spread", game.spread], ["Where", game.venue], ["TV", game.tv]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl><p class="soft">The graph and every play start at kickoff.</p>`;
  if (!summary) return "<h3>Every play</h3><p class=\"soft\">Loading…</p>";
  return `<h3>Every play</h3>${summary.drives.map((d, i) => {
    const t = teamOf(game, d.team);
    const shown = open.has(d.id) ? open.get(d.id) : i === 0;
    return `<details data-drive="${esc(d.id)}"${shown ? " open" : ""}><summary><i class="key ${sideOf(game, d.team)}"></i><b>${esc(t.abbr)}</b><span>${esc(d.result || (i === 0 && game.state === "in" ? "Driving now" : ""))}</span><small>${esc(d.about)}</small></summary>
      <ol>${d.plays.map((p) => `<li><small>${periodName(p.period)} ${esc(p.clock)}</small><div>${p.event ? `<span class="tag ${sideOf(game, p.event.team)}">${p.event.code}</span>` : ""}${p.down ? `<small>${esc(p.down)}</small>` : ""}<p>${esc(p.text)}</p></div></li>`).join("")}</ol></details>`;
  }).join("")}`;
}
