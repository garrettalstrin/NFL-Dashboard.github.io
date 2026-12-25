# NFL Dashboard

Every NFL game of the week with live scores, plays and Polymarket prices.
It works on phones, iPads and laptops, and needs no server or API keys.

## Run it on your computer

```bash
python serve.py
```

Open the address it prints. A phone or iPad on the same Wi-Fi can use the second address.

Turn on **Data saver** at the top when you are on cellular. Prices then refresh every
15 seconds instead of streaming. Each device remembers its own choice.

## Change it

The app is Python. [MicroPython](https://micropython.org) runs it inside the web browser.

| File | What it does |
|---|---|
| `app/config.py` | Settings: refresh speeds and market groups |
| `app/espn.py` | Reads scores and plays |
| `app/polymarket.py` | Finds markets, tracks prices, picks the main lines |
| `app/views.py` | Builds what you see |
| `app/main.py` | Loads data on a schedule and handles taps |
| `app/browser.py` | Talks to the web browser |
| `style.css` | Colors and layout |
| `boot.js` | Starts Python (the only JavaScript written for this project) |

MicroPython is a smaller Python, so packages such as `pandas` or `requests` are not available in `app/`.

## Test it

```bash
python -m pip install pytest
```

```bash
python -m pytest
```

## Publish it

1. Merge the work into `main`.
2. Make the repository public.
3. In Settings → Pages, choose "Deploy from a branch", then `main` and `/ (root)`.

## Data

Scores come from ESPN's public but undocumented feed, which could change without notice.
Prices come from Polymarket's public API. MicroPython (`vendor/micropython`) is MIT licensed.
