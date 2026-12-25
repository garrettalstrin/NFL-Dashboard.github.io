// TV delay. Everything that arrives about a live game waits in line here, so the
// dashboard never gives away a play before the person's TV shows it.

/** Runs each job `seconds` after it was added, in order. */
export function delayLine(now = Date.now) {
  const jobs = [];
  return {
    seconds: 0,
    add(run) {
      if (!this.seconds && !jobs.length) run();
      else jobs.push([now(), run]);
    },
    flush() {
      while (jobs.length && now() - jobs[0][0] >= this.seconds * 1000) jobs.shift()[1]();
    },
    get waiting() { return jobs.length; },
  };
}

/** Could news about this game give something away? Long-finished games cannot. */
export const canSpoil = (g, now = Date.now()) => g.state === "in" || (g.state === "post" && now - (g.start ?? 0) < 6 * 36e5);

const blank = (t) => ({ ...t, score: "–", record: "", winner: false, quarters: [] });
/** A stand-in for a live game when the page opens and nothing old enough is known yet. */
export const held = (g) => ({
  ...g, state: "in", held: true, detail: "Live", halftime: false, period: 0, clock: "", spread: "",
  away: blank(g.away), home: blank(g.home), ball: "", down: "", yard: null, toGo: null,
  redZone: false, lastPlay: "", timeouts: { away: null, home: null },
});

/** The newest list, but with live games left exactly as they are on screen. */
export const holdBack = (games, onScreen, now) =>
  games.map((g) => (canSpoil(g, now) ? onScreen(g.id) ?? held(g) : g));
