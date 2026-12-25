// The win-chance graph, drawn as SVG. One line starts at kickoff. Above the middle
// the away team is ahead, below it the home team, and the leader's color fills the
// space. Big plays sit in a lane at each team's own edge, clear of the line.
// Quiet bars along the bottom show how many dollars were traded.
import { chanceAt, dollars, esc, percents, periodName } from "./data.js?v=33d688f6";
import { SURFACE } from "./colors.js?v=33d688f6";

const MIN = 6e4;
const drawn = new WeakMap();

/** Points close to now stay detailed; older ones are thinned so drawing stays quick. */
export function thin(points, most = 400) {
  if (points.length <= most) return points;
  const step = Math.ceil(points.length / most);
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}

/** Left edge is always kickoff. While a game is live there is room to grow on the right. */
export function range(model) {
  const { points, start, live, end } = model;
  const last = Math.max(points.at(-1)?.[0] ?? start, end ?? 0);
  return live ? [start, start + Math.max(40 * MIN, (last - start) * 1.03)] : [start, Math.max(last, start + MIN)];
}

export function drawChart(el, model) {
  const width = el.clientWidth;
  const height = el.clientHeight;
  if (!width || !height) return;
  const last = model.points.at(-1);
  const key = [width, height, model.points.length, last, model.events.length, model.periods.length, model.live, model.trades.length, model.trades.at(-1)?.[0]].join();
  if (drawn.get(el)?.key === key) return;
  const plot = build(model, width, height);
  let state = drawn.get(el);
  if (!state) {
    el.innerHTML = '<div class="plot"></div><div class="cross" hidden></div><div class="tip" hidden></div>';
    state = {};
    drawn.set(el, state);
    listen(el, state);
  }
  Object.assign(state, { key, plot, model });
  el.firstChild.innerHTML = plot.svg;
  el.setAttribute("aria-label", describe(model));
  if (state.at !== undefined) hover(el, state, state.at);
}

function describe({ away, home, points }) {
  const [a, h] = percents(points.at(-1)?.[1]);
  return `Chance to win since kickoff. Higher is better for ${away.name}, lower is better for ${home.name}. Now: ${away.name} ${a}, ${home.name} ${h}. Use the left and right arrow keys to look back.`;
}

const LANE = 24; // room for one row of badges
const AXIS = 20;
const VOLUME = 36; // room for the trading bars
const TAG = 44; // room on the right for the current chance

/** Dollars traded in equal steps from kickoff. Steps get longer so bars never get too thin to see. */
export function bars(trades, points, t0, t1, width) {
  const minutes = [1, 2, 3, 5, 10, 15, 20].find((n) => (width * n * MIN) / (t1 - t0) >= 6) ?? 30;
  const step = minutes * MIN;
  const found = [];
  for (const [t, usd] of trades) {
    if (t < t0 || t >= t1) continue;
    const i = Math.floor((t - t0) / step);
    (found[i] ??= { i, from: t0 + i * step, usd: 0 }).usd += usd;
  }
  // Each bar takes the color of the team whose chance went up during it.
  let up = "away";
  const list = found.filter(Boolean);
  for (const b of list) {
    const change = chanceAt(points, b.from + step) - (chanceAt(points, b.from) ?? 0.5);
    if (change) up = change > 0 ? "away" : "home";
    b.up = up;
  }
  return { minutes, step, list };
}

/** Spreads badges out sideways so none overlap, keeping each group centered on its real times. */
export function spread(items, left, right) {
  const groups = [];
  for (const i of items.sort((a, b) => a.at - b.at)) {
    let g = { items: [i], wide: i.wide, mid: i.at };
    const place = () => { g.x = Math.max(left, Math.min(g.mid - g.wide / 2, right - g.wide)); };
    place();
    while (groups.length && groups.at(-1).x + groups.at(-1).wide + 3 > g.x) {
      const p = groups.pop();
      const n = p.items.length + g.items.length;
      g = { items: [...p.items, ...g.items], wide: p.wide + 3 + g.wide, mid: (p.mid * p.items.length + g.mid * g.items.length) / n };
      place();
    }
    groups.push(g);
  }
  for (const g of groups) {
    let x = g.x;
    for (const i of g.items) { i.cx = x + i.wide / 2; x += i.wide + 3; }
  }
  return items;
}

function build(model, W, H) {
  const { away, home, colors, events, periods } = model;
  const m = { top: LANE, right: TAG + 6, bottom: LANE + VOLUME + AXIS, left: 44 };
  const [t0, t1] = range(model);
  const w = W - m.left - m.right;
  const h = H - m.top - m.bottom;
  const x = (t) => m.left + ((t - t0) / (t1 - t0)) * w;
  const y = (p) => m.top + (1 - p) * h;
  const f = (n) => n.toFixed(1);
  const points = thin(model.points);
  let out = "";

  // Scale: 100% for the away team at the top, 100% for the home team at the bottom.
  for (const p of h > 130 ? [1, 0.75, 0.5, 0.25, 0] : [1, 0.5, 0]) {
    out += `<line class="${p === 0.5 ? "mid-line" : "grid"}" x1="${m.left}" x2="${W - m.right}" y1="${f(y(p))}" y2="${f(y(p))}"/>`;
    out += `<text class="tick" x="${m.left - 7}" y="${f(y(p) + 4)}" text-anchor="end">${Math.max(p, 1 - p) * 100}%</text>`;
  }
  for (const [team, color, at] of [[away, colors.away, LANE / 2 - 3], [home, colors.home, m.top + h + LANE / 2 + 3]])
    out += `<circle cx="4" cy="${f(at)}" r="4" fill="${color}"/><text class="team-name" x="12" y="${f(at + 5)}">${esc(team.abbr)}</text>`;
  let labelled = -99;
  for (const { n, t } of [{ n: 1, t: t0 }, ...periods.filter((p) => p.n > 1)]) {
    const at = x(t);
    if (n > 1) out += `<line class="grid" x1="${f(at)}" x2="${f(at)}" y1="${m.top}" y2="${m.top + h}"/>`;
    if (at - labelled > 34 && at < W - m.right - 14) {
      out += `<text class="tick" x="${f(at)}" y="${H - 4}">${periodName(n)}</text>`;
      labelled = at;
    }
  }

  const traded = bars(model.trades, points, t0, t1, w);
  const most = Math.max(...traded.list.map((b) => b.usd), 0);
  if (points.length && most) {
    const base = H - AXIS + 1;
    const wide = Math.max((w * traded.step) / (t1 - t0) - 1.5, 1);
    out += `<text class="tick" x="0" y="${base - 2}">Volume</text>`;
    for (const b of traded.list) {
      // Square root, so one huge trade does not flatten every other bar. Touching shows the real amount.
      const tall = Math.max(Math.sqrt(b.usd / most) * (VOLUME - 4), 1);
      const left = x(b.from);
      out += `<rect class="vol" data-i="${b.i}" x="${f(left)}" y="${f(base - tall)}" width="${f(Math.min(wide, W - m.right - left))}" height="${f(tall)}" fill="${colors[b.up]}"/>`;
    }
  }

  if (points.length) {
    const line = points.map(([t, p], i) => `${i ? "L" : "M"}${f(x(t))} ${f(y(p))}`).join("");
    const [lt, lp] = points.at(-1);
    const mid = y(0.5);
    for (const [side, color, top] of [["a", colors.away, m.top - 2], ["h", colors.home, mid]]) {
      const id = `c${model.id}${side}`;
      out += `<clipPath id="${id}"><rect x="${m.left}" y="${f(top)}" width="${w + 2}" height="${f(h / 2 + 2)}"/></clipPath>
        <g clip-path="url(#${id})"><path fill="${color}" fill-opacity=".2" d="${line}L${f(x(lt))} ${f(mid)}L${f(x(points[0][0]))} ${f(mid)}Z"/><path class="line" stroke="${color}" d="${line}"/></g>`;
    }

    const lanes = { away: [], home: [] };
    for (const e of events) {
      const p = e.t && chanceAt(points, Math.max(e.t + 45e3, points[0][0]));
      if (typeof p !== "number" || (e.code === "MISS" && w < 420)) continue;
      const at = Math.min(Math.max(x(e.t), m.left), W - m.right);
      lanes[e.team === away.id ? "away" : "home"].push({ e, p, at, wide: e.code === "MISS" ? 16 : e.code.length > 2 ? 29 : 24 });
    }
    for (const side of ["away", "home"]) {
      const cy = side === "away" ? LANE / 2 - 3 : m.top + h + LANE / 2 + 3;
      for (const { e, p, at, cx } of spread(lanes[side], m.left - 4, W - m.right + 14)) {
        out += `<path class="stem" d="M${f(cx)} ${f(cy + (side === "away" ? 8 : -8))}L${f(at)} ${f(y(p))}"/>`;
        out += badge(e, cx, cy, colors[side], colors[`${side}Ink`]);
      }
    }
    // The leader's chance right now, tied to the end of the line.
    const [side, share] = lp >= 0.5 ? ["away", percents(lp)[0]] : ["home", percents(lp)[1]];
    const [tx, ty] = [W - TAG, y(lp)];
    out += `<path class="lead" stroke="${colors[side]}" d="M${f(x(lt))} ${f(ty)}H${tx}"/><path fill="${colors[side]}" d="M${tx - 5} ${f(ty)}l7 -11H${W}v22H${tx + 2}z"/><text class="now" x="${tx + 23}" y="${f(ty + 5)}" text-anchor="middle" fill="${colors[`${side}Ink`]}">${esc(share)}</text>`;
    out += `<circle class="dot" cx="${f(x(lt))}" cy="${f(y(lp))}" r="6" fill="${lp >= 0.5 ? colors.away : colors.home}"/>`;
  } else {
    out += `<text class="none" x="${m.left + w / 2}" y="${m.top + h / 2 - 8}" text-anchor="middle">Loading the graph…</text>`;
  }
  return { svg: `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${out}</svg>`, t0, t1, m, w, h, W, traded };
}

function badge(e, cx, cy, fill, ink) {
  const f = (n) => n.toFixed(1);
  if (e.code === "MISS")
    return `<g class="badge"><circle cx="${f(cx)}" cy="${f(cy)}" r="7" fill="${SURFACE}" stroke="${fill}" stroke-width="2"/><path d="M${f(cx - 2.5)} ${f(cy - 2.5)}l5 5m0-5l-5 5" stroke="#fafaf7" stroke-width="1.5"/></g>`;
  const wide = e.code.length > 2 ? 29 : 24;
  // Scores are filled pills. Turnovers are outlined boxes, so shape tells them apart too.
  const take = e.code === "INT" || e.code === "FUM" || e.code === "DN";
  return `<g class="badge"><rect x="${f(cx - wide / 2)}" y="${f(cy - 8)}" width="${wide}" height="16" rx="${take ? 3 : 8}" fill="${take ? SURFACE : fill}"${take ? ` stroke="${fill}" stroke-width="2"` : ""}/><text x="${f(cx)}" y="${f(cy + 4)}" text-anchor="middle" fill="${take ? "#fafaf7" : ink}">${e.code}</text></g>`;
}

// ---- Looking back in time: mouse, finger or arrow keys ----

function listen(el, state) {
  const at = (ev) => {
    const { t0, t1, m, w } = state.plot;
    const px = ev.clientX - el.getBoundingClientRect().left;
    return t0 + ((px - m.left) / w) * (t1 - t0);
  };
  const leave = () => {
    state.at = undefined;
    for (const c of [".cross", ".tip"]) el.querySelector(c).hidden = true;
    el.querySelector(".vol.on")?.classList.remove("on");
  };
  el.addEventListener("pointermove", (ev) => hover(el, state, at(ev)));
  el.addEventListener("pointerdown", (ev) => hover(el, state, at(ev)));
  el.addEventListener("pointerleave", leave);
  el.addEventListener("pointercancel", leave);
  el.addEventListener("blur", leave);
  el.addEventListener("keydown", (ev) => {
    const step = { ArrowLeft: -2, ArrowRight: 2 }[ev.key];
    if (!step || !state.model.points.length) return;
    ev.preventDefault();
    hover(el, state, (state.at ?? state.model.points.at(-1)[0]) + step * MIN);
  });
}

function hover(el, state, t) {
  const { model, plot } = state;
  const { points } = model;
  if (!points.length) return;
  t = Math.min(Math.max(t, points[0][0]), points.at(-1)[0]);
  state.at = t;
  const px = plot.m.left + ((t - plot.t0) / (plot.t1 - plot.t0)) * plot.w;
  const cross = el.querySelector(".cross");
  const tip = el.querySelector(".tip");
  cross.hidden = tip.hidden = false;
  cross.style.transform = `translateX(${px}px)`;

  tip.textContent = "";
  const add = (cls, text, parent = tip) => {
    const node = document.createElement("div");
    node.className = cls;
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const near = model.clock.findLast((c) => c[0] <= t);
  add("tip-time", near ? `${periodName(near[1])} ${near[2]}` : "Kickoff");
  const now = percents(chanceAt(points, t));
  [[model.away, model.colors.away], [model.home, model.colors.home]].forEach(([team, color], i) => {
    const row = add("tip-row", "");
    add("tip-key", "", row).style.background = color;
    add("tip-value", now[i], row);
    add("tip-name", team.name, row);
  });
  const reach = ((plot.t1 - plot.t0) / plot.w) * 14;
  const e = model.events.filter((v) => v.t && Math.abs(v.t - t) < reach).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
  if (e) add("tip-event", `${e.team === model.away.id ? model.away.abbr : model.home.abbr} · ${e.label}`);
  const { traded } = plot;
  const bar = traded.list.find((b) => t >= b.from && t < b.from + traded.step);
  el.querySelector(".vol.on")?.classList.remove("on");
  if (bar) el.querySelector(`.vol[data-i="${bar.i}"]`)?.classList.add("on");
  if (traded.list.length) add("tip-traded", `${dollars(bar?.usd ?? 0)} traded in ${traded.minutes} min`);
  const wide = tip.offsetWidth;
  tip.style.transform = `translateX(${Math.min(Math.max(px + (px > plot.W / 2 ? -wide - 12 : 12), 0), plot.W - wide)}px)`;
}
