# NFL Odds

Every NFL game of the week with live scores and each team's chance to win.
It works on phones, iPads and laptops, and needs no server or API keys.

- **Games:** the whole week, with win odds for every game. Upcoming games also show the weather and the spread.
- **Live games:** a page to leave open. Score, time left, win odds, last play and a graph for every live game.
- **One game:** tap any game for a bigger graph, the big moments and every play.
- **Graphs:** each team's chance to win since kickoff, with faint bars along the bottom for the money traded.
- **Settings:** a TV delay so nothing is spoiled, keep the screen on, and data saver.

## Run it on your computer

```bash
python serve.py
```

Open the address it prints. A phone or iPad on the same Wi-Fi can use the second address.

## Change it

Plain JavaScript, HTML and CSS. There is nothing to build or install.

| File | What it does |
|---|---|
| `js/data.js` | Reads scores, plays and odds |
| `js/app.js` | Loads data on a schedule. Refresh speeds are at the top |
| `js/feed.js` | Follows new trades for the volume bars |
| `js/delay.js` | Holds back live news to match your TV |
| `js/views.js` | Builds what you see |
| `js/chart.js` | Draws the graphs |
| `js/colors.js` | Picks team colors that are easy to see and tell apart |
| `style.css` | Colors and layout |
| `sw.js` | Lets the app open quickly from the Home Screen |

After changing `index.html`, `style.css` or anything in `js/`, run this so visitors get all the new files together:

```bash
node stamp.mjs
```

## Test it

```bash
node --test
```

## Publish it

1. Merge the work into `main`.
2. Make the repository public.
3. In Settings → Pages, choose "Deploy from a branch", then `main` and `/ (root)`.

## Data

Scores, plays, weather and spreads come from ESPN's public but undocumented feed, which could change without notice.
Win odds and trading volume come from Polymarket. A 62% chance means a share that pays $1 costs about 62 cents.
The volume bars skip trades under $100. New trades appear right away for live graphs on screen, which uses roughly 200 MB an hour for one busy game.
With data saver on, the bars update every 5 minutes instead.
The Barlow Condensed font (`fonts/`) is under the SIL Open Font License.
