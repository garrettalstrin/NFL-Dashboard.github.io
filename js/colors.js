// Picks two team colors that show up on the dark background and can be told
// apart, including by people who are color-blind.

export const SURFACE = "#1c1d1b"; // the same as --card in style.css
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toRgb = (hex) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
const toHex = (rgb) => "#" + rgb.map((c) => Math.round(gam(Math.min(1, Math.max(0, c))) * 255).toString(16).padStart(2, "0")).join("");

function lab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function unlab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const luminance = (hex) => toRgb(hex).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// Red-green color blindness (Machado et al., full strength).
const BLIND = [
  [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
];
const see = (rgb, m) => m.map((row) => Math.max(0, row.reduce((s, k, i) => s + k * rgb[i], 0)));
const gap = (a, b) => 100 * Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

/** 1 or more means the pair is easy to tell apart. */
export function separation(a, b) {
  const [x, y] = [toRgb(a), toRgb(b)];
  return Math.min(gap(x, y) / 15, ...BLIND.map((m) => gap(see(x, m), see(y, m)) / 8));
}

/** Lighten until the color is at least 3:1 against the card, keeping its hue. */
function lift(hex, extra = 0) {
  let [L, a, b] = lab(toRgb(hex));
  L += extra;
  let out = toHex(unlab([L, a, b]));
  while (contrast(out, SURFACE) < 3.2 && L < 0.95) {
    L += 0.02;
    out = toHex(unlab([L, a, b]));
  }
  return out;
}

const clean = (c) => (/^[0-9a-f]{6}$/i.test(c) ? `#${c.toLowerCase()}` : null);
function options(team) {
  const list = team.colors.map(clean).filter(Boolean);
  const vivid = (c) => Math.hypot(...lab(toRgb(c)).slice(1)) > 0.035;
  const sorted = [...list.filter(vivid), ...list.filter((c) => !vivid(c))];
  return sorted.length ? sorted : ["#9a9c96"];
}

const cache = new Map();
/** Returns { away, home } line colors, plus ink colors for text on top of them. */
export function teamColors(game) {
  const key = game.away.abbr + game.home.abbr;
  if (cache.has(key)) return cache.get(key);
  const A = options(game.away);
  const H = options(game.home);
  let best = null;
  // First choices first, unless they are so dark that lightening them would wash
  // them out (navy turns gray). Accept the first pair that is clearly different.
  const fade = (c) => 5 * (lab(toRgb(lift(c)))[0] - lab(toRgb(c))[0]);
  const pairs = [];
  for (const extra of [0, 0.14, 0.24, 0.34])
    A.forEach((a, i) => H.forEach((h, j) => {
      const cost = i + j + fade(a) + fade(h) + extra * 20;
      pairs.push([cost, lift(a), lift(h, extra)], [cost + 0.1, lift(a, extra), lift(h)]);
    }));
  pairs.sort((p, q) => p[0] - q[0]);
  for (const [, away, home] of pairs) {
    const score = separation(away, home);
    if (!best || score > best.score) best = { away, home, score };
    if (score >= 1) {
      best = { away, home, score };
      break;
    }
  }
  const ink = (c) => (contrast(c, "#000000") >= contrast(c, "#ffffff") ? "#000000" : "#ffffff");
  const result = { ...best, awayInk: ink(best.away), homeInk: ink(best.home) };
  cache.set(key, result);
  return result;
}
