// The win-chance graph: one line per team, starting at kickoff, with a badge
// where something big happened. Drawn as SVG.
import { chanceAt, esc, percents, periodName } from "./data.js";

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
  const key = [width, height, model.points.length, last, model.events.length, model.periods.length, model.live].join();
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
  return `Chance to win since kickoff. ${away.name} ${a}, ${home.name} ${h}. Use the left and right arrow keys to look back.`;
}

function build(model, W, H) {
  const { away, home, colors, events, periods, live } = model;
  const m = { top: 14, right: live ? 46 : 70, bottom: 22, left: 34 };
  const [t0, t1] = range(model);
  const w = W - m.left - m.right;
  const h = H - m.top - m.bottom;
  const x = (t) => m.left + ((t - t0) / (t1 - t0)) * w;
  const y = (p) => m.top + (1 - p) * h;
  const f = (n) => n.toFixed(1);
  const points = thin(model.points);
  let out = "";

  // Grid
  for (const p of h > 170 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]) {
    out += `<line class="${p === 0.5 ? "mid" : "grid"}" x1="${m.left}" x2="${W - m.right}" y1="${f(y(p))}" y2="${f(y(p))}"/>`;
    out += `<text class="tick" x="${m.left - 6}" y="${f(y(p) + 4)}" text-anchor="end">${p * 100}%</text>`;
  }
  let labelled = -99;
  const starts = [{ n: 1, t: t0 }, ...periods.filter((p) => p.n > 1)];
  for (const { n, t } of starts) {
    const at = x(t);
    if (n > 1) out += `<line class="grid" x1="${f(at)}" x2="${f(at)}" y1="${m.top}" y2="${m.top + h}"/>`;
    if (at - labelled > 34 && at < W - m.right - 14) {
      out += `<text class="tick" x="${f(at + (n > 1 ? 4 : 0))}" y="${H - 5}">${periodName(n)}</text>`;
      labelled = at;
    }
  }

  if (points.length) {
    const line = (flip) => points.map(([t, p], i) => `${i ? "L" : "M"}${f(x(t))} ${f(y(flip ? 1 - p : p))}`).join("");
    const [lt, lp] = points.at(-1);
    const id = `c${model.id}`;
    // A wash of the leading team's color, between its line and 50%.
    out += `<clipPath id="${id}"><rect x="${m.left}" y="${m.top}" width="${w}" height="${h / 2}"/></clipPath>`;
    for (const [flip, color] of [[false, colors.away], [true, colors.home]])
      out += `<path clip-path="url(#${id})" fill="${color}" fill-opacity=".16" d="${line(flip)}L${f(x(lt))} ${f(y(0.5))}L${f(x(points[0][0]))} ${f(y(0.5))}Z"/>`;
    for (const [flip, color] of [[false, colors.away], [true, colors.home]])
      out += `<path class="line" stroke="${color}" d="${line(flip)}"/>`;

    // Badges sit on the line of the team the play was good for.
    const used = [];
    for (const e of events) {
      const p = e.t && chanceAt(points, Math.max(e.t + 45e3, points[0][0]));
      if (p === null || p === undefined || e.code === "MISS" && w < 420) continue;
      const mine = e.team === away.id;
      const cx = Math.min(Math.max(x(e.t), m.left + 12), W - m.right - 8);
      let cy = y(mine ? p : 1 - p);
      const clash = () => used.some(([ux, uy]) => Math.abs(ux - cx) < 25 && Math.abs(uy - cy) < 20);
      const dir = cy > m.top + h / 2 ? -1 : 1;
      for (let i = 0; i < 6 && clash(); i++) cy += dir * 20;
      cy = Math.min(Math.max(cy, m.top + 8), m.top + h - 8);
      used.push([cx, cy]);
      out += badge(e, cx, cy, mine ? colors.away : colors.home, mine ? colors.awayInk : colors.homeInk);
    }

    // Where things stand now
    const [a, b] = percents(lp);
    let ya = y(lp);
    let yb = y(1 - lp);
    const px = x(lt);
    out += `<circle class="dot" cx="${f(px)}" cy="${f(ya)}" r="5" fill="${colors.away}"/><circle class="dot" cx="${f(px)}" cy="${f(yb)}" r="5" fill="${colors.home}"/>`;
    if (Math.abs(ya - yb) < 18) [ya, yb] = ya <= yb ? [y(0.5) - 9, y(0.5) + 9] : [y(0.5) + 9, y(0.5) - 9];
    for (const [team, text, at] of [[away, a, ya], [home, b, yb]])
      out += `<text class="end" x="${f(px + 11)}" y="${f(at + 5)}">${esc(team.abbr)}${live ? "" : ` ${esc(text)}`}</text>`;
  } else {
    out += `<text class="none" x="${m.left + w / 2}" y="${m.top + h / 2 - 8}" text-anchor="middle">Loading the graph…</text>`;
  }
  return { svg: `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${out}</svg>`, t0, t1, m, w, h, W };
}

function badge(e, cx, cy, fill, ink) {
  const f = (n) => n.toFixed(1);
  if (e.code === "MISS")
    return `<g class="badge"><circle cx="${f(cx)}" cy="${f(cy)}" r="7" fill="#141c2b" stroke="${fill}" stroke-width="2"/><path d="M${f(cx - 2.5)} ${f(cy - 2.5)}l5 5m0-5l-5 5" stroke="#f3f6fb" stroke-width="1.5"/></g>`;
  const wide = e.code.length > 2 ? 27 : 22;
  // Scores are pills. Turnovers have square corners and a white edge.
  const take = e.code === "INT" || e.code === "FUM" || e.code === "DN";
  return `<g class="badge"><rect x="${f(cx - wide / 2)}" y="${f(cy - 8)}" width="${wide}" height="16" rx="${take ? 3 : 8}" fill="${fill}"${take ? ' stroke="#fff" stroke-width="1.5"' : ""}/><text x="${f(cx)}" y="${f(cy + 3.8)}" text-anchor="middle" fill="${ink}">${e.code}</text></g>`;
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
  const wide = tip.offsetWidth;
  tip.style.transform = `translateX(${Math.min(Math.max(px + (px > plot.W / 2 ? -wide - 12 : 12), 0), plot.W - wide)}px)`;
}
