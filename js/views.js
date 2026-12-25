// Builds the HTML for each part of the screen.
import { chanceAt, esc, percents, periodName, shortPlay, timeLeft } from "./data.js?v=da7c8343";
import { teamColors } from "./colors.js?v=da7c8343";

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

const CLOUD = '<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 11.1 3.5 3.5 0 0 0 7 18z"/>';
const HIGH = '<path d="M7 14h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 7.1 3.5 3.5 0 0 0 7 14z"/>';
const SKY = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  night: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
  partly: `<path d="M9 3v1.5M3.5 8.5H5M4.8 4.8l1 1M13.2 4.8l-1 1"/>${CLOUD}`,
  cloud: CLOUD,
  rain: `${HIGH}<path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>`,
  snow: `${HIGH}<path d="M8 18h.01M12 18h.01M16 18h.01M10 21h.01M14 21h.01" stroke-width="2.6"/>`,
  storm: `${HIGH}<path d="M12.5 15l-2.5 3.5h3.5L11 22"/>`,
  fog: `${HIGH}<path d="M6 17.5h12M8 21h8"/>`,
  wind: '<path d="M3 9h11a2.5 2.5 0 1 0-2.5-2.5M3 13h15a2.5 2.5 0 1 1-2.5 2.5M3 17h7"/>',
  indoor: '<path d="M3 19v-6a9 6 0 0 1 18 0v6zM3 13h18M9 19v-3h6v3"/>',
};
/** A small icon with the temperature, or "Indoors". */
export const weather = (w, long = false) => !w ? "" :
  `<span class="weather"><svg viewBox="0 0 24 24" aria-hidden="true">${SKY[w.icon]}</svg>${
    w.temp === null ? esc(w.sky) : `${w.temp}°${long ? "F" : ""}${w.sky ? (long ? ` ${esc(w.sky)}` : `<span class="sr"> ${esc(w.sky)}</span>`) : ""}`}</span>`;

const HOLD = '<p class="soft hold">Waiting to match your TV delay</p>';

/** The two-color bar and the percentages above it. Left is always the away team. */
export function oddsBar(game, chance, before) {
  if (game.held) return HOLD;
  const [a, h] = percents(chance);
  if (chance === null || chance === undefined) return '<p class="soft odds-none">Win odds are not available</p>';
  const lead = chance > 0.5 ? "away" : chance < 0.5 ? "home" : "";
  const [ka, kh] = percents(before);
  return `<div class="odds" role="img" aria-label="Chance to win: ${esc(game.away.name)} ${a}, ${esc(game.home.name)} ${h}">
    <div class="odds-nums"><b class="${lead === "home" ? "behind" : ""}">${esc(a)}</b><span>chance to win${typeof before === "number" ? `<br>${esc(ka)} – ${esc(kh)} at kickoff` : ""}</span><b class="${lead === "away" ? "behind" : ""}">${esc(h)}</b></div>
    <div class="bar"><i style="flex-grow:${Math.max(chance, 0.01)}"></i><i style="flex-grow:${Math.max(1 - chance, 0.01)}"></i></div></div>`;
}

// ---- Games page -----------------------------------------------------------

/** One team per row: name, score, chance. The bars share a left edge so they are easy to compare. */
function cardTeam(game, side, chance) {
  const t = game[side];
  const other = game[side === "away" ? "home" : "away"];
  const odds = game.state !== "post" && !game.held && typeof chance === "number";
  const mine = side === "away" ? chance : 1 - chance;
  const dim = game.state === "post" ? !t.winner && other.winner : odds && mine < 0.5;
  return `<div class="row ${side}${dim ? " dim" : ""}">${logo(t, 40)}<div class="who"><b>${esc(t.name)}</b><small>${esc(t.record)}</small>${game.state === "in" && game.ball === t.id ? football : ""}</div>
    ${game.state === "pre" ? "" : `<span class="score">${t.score}</span>`}
    ${odds ? `<b class="pct">${esc(percents(chance)[side === "away" ? 0 : 1])}</b><div class="track"><i style="width:${Math.max(mine * 100, 1).toFixed(1)}%"></i></div>` : ""}</div>`;
}

export function card(game, chance) {
  const top = game.state === "in"
    ? `<span class="live-tag">Live</span>${game.held ? "" : `<b>${esc(timeLeft(game))}</b>`}`
    : game.state === "pre" ? `<b>${game.tbd || !game.start ? "Time to be decided" : clockTime(game.start)}</b>` : `<b>${esc(game.detail)}</b>`;
  const odds = game.state !== "post" && !game.held;
  const foot = [game.state === "post" ? "" : esc(game.tv), game.state === "post" ? "" : weather(game.weather), game.spread ? `Spread ${esc(game.spread)}` : ""].filter(Boolean);
  return `<div class="card-top"><span>${top}</span>${odds ? `<small>${typeof chance === "number" ? "Chance to win" : "No win odds yet"}</small>` : ""}</div>
    ${cardTeam(game, "away", chance)}${cardTeam(game, "home", chance)}${game.held ? HOLD : ""}
    ${foot.length ? `<div class="foot">${foot.map((v) => `<span>${v}</span>`).join("")}</div>` : ""}`;
}

export const loading = `<div class="cards" role="status" aria-label="Loading games">${'<div class="card ghost"></div>'.repeat(6)}</div>`;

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
    `<span class="points ${side}">${game[side].score}${game.state === "in" && game.ball === game[side].id ? football : ""}</span>`;
  const middle = game.state === "in"
    ? `<span class="live-tag">Live</span><b class="time">${game.held ? "" : esc(timeLeft(game))}</b>`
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
  <div class="hero"><div data-part="score"></div><p class="meta" data-part="meta"></p></div>
  <div class="game-cols"><div><div class="panel"><div data-part="odds"></div><h3 data-part="chart-title"></h3><p class="soft" data-part="chart-help"></p><div class="chart tall" data-part="chart" tabindex="0" role="img"></div></div>
  <div class="panel situation" data-part="now"></div><div class="panel" data-part="line"></div><div class="panel" data-part="moments"></div></div>
  <div class="panel" data-part="plays"></div></div></div>`;

/** Where it is and what the weather is like. */
export function meta(game, summary) {
  const sky = weather(game.weather, true);
  const outside = game.weather && game.weather.icon !== "indoor" && game.state !== "post";
  return [esc(game.venue), game.state === "post" ? "" : sky,
    outside && summary?.gust ? `Wind gusts ${summary.gust} mph` : "",
    outside && game.state === "pre" && summary?.wet ? `${summary.wet}% chance of rain or snow` : ""].filter(Boolean).map((v) => `<span>${v}</span>`).join("");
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
    const move = swing === null ? "" : `<span class="move"><b>${swing > 0 ? "+" : swing < 0 ? "−" : ""}${Math.abs(swing)}</b><small>${esc(percents(before)[0])} → ${esc(percents(after)[0])}</small></span>`;
    return `<li${top ? ' class="top"' : ""}><span class="tag ${side}">${e.code}</span><div>${top ? '<small class="call">Biggest swing</small>' : ""}<b>${esc(t.name)} · ${esc(e.label)}</b>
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
    return `<details data-drive="${esc(d.id)}"${shown ? " open" : ""}><summary><i class="key ${sideOf(game, d.team)}"></i><b>${esc(t.abbr)}</b><span>${esc(d.result || (i === 0 && game.state === "in" ? "Driving now" : ""))}</span><small>${esc(d.about)}</small></summary>
      <ol>${d.plays.map((p) => `<li><small>${periodName(p.period)} ${esc(p.clock)}</small><div>${p.event ? `<span class="tag ${sideOf(game, p.event.team)}">${p.event.code}</span>` : ""}${p.down ? `<small>${esc(p.down)}</small>` : ""}<p>${esc(p.text)}</p></div></li>`).join("")}</ol></details>`;
  }).join("")}`;
}
