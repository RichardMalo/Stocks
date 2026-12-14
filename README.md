# True Stock Tracker

> **An Atelier-Grade, Private North American Equity Portfolio Tracker**  
> *Minimalist Luxury | High Horology Precision | 503 S&P 500 + 236 Canadian (TSX & Dual-Listed) + Live USD/CAD FX | 100% Client-Side Privacy*

---

### 🌐 **LIVE PREVIEW:**
## 🚀 [**Launch True Stock Tracker**](https://richardmalo.github.io/Stocks/)
> **Direct URL:** [https://richardmalo.github.io/Stocks/](https://richardmalo.github.io/Stocks/)  
> **GitHub Repository:** [https://github.com/RichardMalo/Stocks](https://github.com/RichardMalo/Stocks)

---

Built in the exact **Prada-Grade Atelier Design System** of **True Mortgage Math (MTG5)** and **TrueWealth**, ready to run standalone today and drop seamlessly into the Atelier Financial Suite (`/stocks/`) later.

---

## Key Features

- **Starts Clean & Remembers Everything Locally**
  - First launch begins with an empty portfolio (`0 Holdings`). Every stock symbol, company name, asset type (`Stock` / `ETF` / `ADR` / `Fund`), share quantity, average cost, cached quote, and UI preference is saved privately in `localStorage` on your device — zero accounts, tracking, or cloud storage.
- **Dual-Screen Atelier Workflow**
  - **Portfolio Screen**: Executive Obsidian Hero card (Market Value, Today's Change), 3-Column Metrics strip (Book Cost, Unrealized Gain/Loss, Earnings-Weighted Portfolio P/E & Dividend Yield), clickable Sector Allocation ribbon, and a clean sortable Holdings Ledger with circular micro-logos, inline SVG country flags, and zero trading clutter.
  - **Add / Subtract Stocks Screen**: Dedicated position composer with instant pre-fill autocomplete across **503+ S&P 500 stocks**, **88+ flagship ETFs & global ADRs**, plus live Yahoo Finance search for any ticker worldwide. Supports `+ Add Shares` (auto-computes weighted average cost), `− Subtract Shares`, `Set Exact`, fractional shares, per-share or total-dollar cost entry, and an Active Holdings Quick-Adjust Desk with 1-click `−`/`+` steppers.
- **Industry-Relative P/E Ratio Bubbles**
  - Every holding displays its trailing P/E inside a sleek pill bubble (e.g., `P/E 14.2`) smoothly color-scaled relative to its exact GICS Sub-Industry / Sector average: **Rich Emerald → Grayish-Green** (Low), **Architectural Gray** (Average), **Grayish-Red → Deep Couture Crimson** (High), with hover tooltips and a visual Valuation Spectrum bar inside the Fundamentals tab.
- **Expandable Downward Stock Intelligence & Retina Canvas Charting**
  - Clicking any stock row opens a downward detail drawer pulling live Yahoo Finance data on demand:
  - Zero-dependency HiDPI HTML5 Canvas chart with **Line**, **Area**, and **OHLC Candlestick** modes, synchronized **Volume histogram**, optional **Avg Cost** reference line, `1D` through `MAX` timeframes, and interactive crosshair OHLCV scrubbing.
  - Tabbed **Quote** (Bid/Ask, Open/Prev Close, Volume vs Avg, Day & 52-Week range bars, Market Cap, tri-color Analyst Consensus meter & Mean Price Target) and **Fundamentals** (P/E Spectrum, Forward P/E, PEG, EPS, P/B, Dividend Yield, Beta, Margins, ROE, Revenue Growth, Company Overview).
- **Live Prices with Manual & Auto 30s Refresh — Works Out-of-the-Box on GitHub Pages!**
  - On static hosting (like GitHub Pages), automatically uses native browser CORS feeds (TradingView US, Canada & Forex scanners + CNBC Harmony OHLCV charts) with **zero API keys and zero backend setup**.
  - In local Vite development (`npm run dev` / `npm run preview`) or when paired with the optional `worker/yahoo-proxy.js` Cloudflare Worker, seamlessly uses Yahoo Finance (`v7/quote`, `v8/chart`, `v10/quoteSummary`, `v1/search`) with automatic fallback to the direct CORS feeds.
- **Full MTG5 Atelier Parity**
  - 5-Scale Luminance Tone Selector (`1 · Alabaster`, `2 · Pietra`, `3 · Argilla`, `4 · Graphite`, `5 · Obsidian`) synced via shared `localStorage` keys.
  - Atelier Suite Switcher, Wide Studio Layout toggle, private URL hash sharing, CSV export, and `@media print` executive statement mode.

---

## Development

```bash
npm install
npm run dev       # Starts on http://localhost:5174 with live Yahoo Finance proxy
npm test          # Runs Vitest unit test suite
npm run build     # Type-checks and builds production bundle into dist/
npm run preview   # Serves production build with live Yahoo Finance proxy
```

## GitHub Pages Live Preview Setup

This repository includes `.github/workflows/ci.yml` to build and deploy `dist/` automatically to GitHub Pages on every push to `main`:
1. In your GitHub repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Once the workflow finishes, your live preview is available at [https://richardmalo.github.io/Stocks/](https://richardmalo.github.io/Stocks/).
3. *(Optional for live Yahoo quotes on static GitHub Pages)* Deploy `worker/yahoo-proxy.js` to Cloudflare Workers (free tier) and paste its URL under **Add / Subtract Stocks → Data Source** (or set `VITE_MARKET_API_BASE`).
