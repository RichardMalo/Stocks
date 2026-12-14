# True Stock Tracker

> **An Atelier-Grade, Private Equity Portfolio Tracker**  
> *Minimalist Luxury | High Horology Precision | 503+ S&P 500 + Global Tickers | 100% Client-Side Privacy*

Built in the exact **Prada-Grade Atelier Design System** of **True Mortgage Math (MTG5)** and **TrueWealth**, ready to run standalone today and drop seamlessly into the Atelier Financial Suite (`/stocks/`) later.

---

## Key Features

- **Dual-Screen Atelier Workflow**
  - **Portfolio Screen**: Executive Obsidian Hero card (Market Value, Today's Change), 3-Column Metrics strip (Book Cost, Unrealized Gain/Loss, Earnings-Weighted Portfolio P/E & Dividend Yield), clickable Sector Allocation ribbon, and a clean sortable Holdings Ledger with circular micro-logos and zero trading clutter.
  - **Add / Subtract Stocks Screen**: Dedicated position composer with instant pre-fill autocomplete across **503+ S&P 500 stocks**, **88+ flagship ETFs & global ADRs**, plus live Yahoo Finance search for any ticker worldwide. Supports `+ Add Shares` (auto-computes weighted average cost), `− Subtract Shares`, `Set Exact`, fractional shares, per-share or total-dollar cost entry, and an Active Holdings Quick-Adjust Desk with 1-click `−`/`+` steppers.
- **Industry-Relative P/E Ratio Bubbles**
  - Every holding displays its trailing P/E inside a sleek pill bubble (e.g., `P/E 14.2`) smoothly color-scaled relative to its exact GICS Sub-Industry / Sector average: **Rich Emerald → Grayish-Green** (Low), **Architectural Gray** (Average), **Grayish-Red → Deep Couture Crimson** (High), with hover tooltips and a visual Valuation Spectrum bar inside the Fundamentals tab.
- **Expandable Downward Stock Intelligence & Retina Canvas Charting**
  - Clicking any stock row opens a downward detail drawer pulling live Yahoo Finance data on demand:
  - Zero-dependency HiDPI HTML5 Canvas chart with **Line**, **Area**, and **OHLC Candlestick** modes, synchronized **Volume histogram**, optional **Avg Cost** reference line, `1D` through `MAX` timeframes, and interactive crosshair OHLCV scrubbing.
  - Tabbed **Quote** (Bid/Ask, Open/Prev Close, Volume vs Avg, Day & 52-Week range bars, Market Cap, tri-color Analyst Consensus meter & Mean Price Target) and **Fundamentals** (P/E Spectrum, Forward P/E, PEG, EPS, P/B, Dividend Yield, Beta, Margins, ROE, Revenue Growth, Company Overview).
- **Live Prices with Manual & Auto 30s Refresh**
  - Built-in Vite server proxy (`/api/market/*`) connects cleanly to Yahoo Finance (`v7/quote`, `v8/chart`, `v10/quoteSummary`, `v1/search`) with automatic session cookie/crumb handling in both `npm run dev` and `npm run preview`.
  - Includes `worker/yahoo-proxy.js` — a zero-dependency Cloudflare Worker ready to deploy on Cloudflare's free tier when integrating into a static GitHub Pages host like `truemortgagemath.com/stocks/`.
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
