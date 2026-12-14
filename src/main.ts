/**
 * True Stock Tracker — Atelier Portfolio & Market Valuation Application Controller
 */

import type {
  ChartRange,
  ChartStyle,
  DisplayCurrency,
  HoldingValuation,
  PortfolioHolding,
  PortfolioSummary,
  ScreenMode,
  SearchSuggestion,
  SortColumn,
  SortDirection,
  StockChartSeries,
  StockDetail,
  StockQuote,
  ThemeLevel
} from './core/types.js';
import {
  HOLDINGS_STORAGE_KEY,
  computePortfolioSummary,
  createSamplePortfolio,
  decodePortfolioHash,
  encodePortfolioHash,
  exportPortfolioCsv,
  inferAssetType,
  inferCurrency,
  loadHoldingsFromStorage,
  mutateHoldings,
  removeHolding,
  saveHoldingsToStorage,
  type PositionActionMode
} from './core/portfolio.js';
import {
  FX_SYMBOL_USDCAD,
  fetchLiveQuotes,
  fetchStockChart,
  fetchStockDetail,
  getApiBase,
  getLogoCandidates,
  loadCachedQuotes,
  loadCachedUsdCadRate,
  saveCachedQuotes,
  saveCachedUsdCadRate,
  searchRemoteSymbols,
  setApiBaseOverride
} from './core/market-api.js';
import {
  getInlinePrefillHint,
  mergeSearchSuggestions,
  searchLocalCatalog
} from './core/catalog-search.js';
import { evaluatePeBubble, getPeSpectrumPercent } from './core/pe-valuation.js';
import {
  countryFlag,
  escapeHtml,
  formatAvgCost,
  formatCompactMoney,
  formatCompactNumber,
  formatMarketTimestamp,
  formatMoney,
  formatPercent,
  formatPrice,
  formatShares,
  formatSignedMoney,
  formatSignedPercent,
  formatTimeShort,
  parseNumericInput
} from './core/format.js';
import { CANADIAN_COUNT, CATALOG_BY_SYMBOL, SP500_COUNT } from './data/stock-catalog.js';
import { StockChartInstance } from './charts/stock-chart.js';

const TONE_NAMES: Record<ThemeLevel, string> = {
  1: '1 · Alabaster',
  2: '2 · Pietra',
  3: '3 · Argilla',
  4: '4 · Graphite',
  5: '5 · Obsidian'
};

const AUTO_REFRESH_SECONDS = 30;
const AUTO_REFRESH_STORAGE_KEY = 'truestock:autoRefresh';
const PREFS_STORAGE_KEY = 'truestock:prefs:v1';

interface SavedUiPrefs {
  sortBy?: SortColumn;
  sortDir?: SortDirection;
  expandedRange?: ChartRange;
  expandedChartStyle?: ChartStyle;
  costEntryMode?: 'perShare' | 'total';
  displayCurrency?: DisplayCurrency;
}

function loadUiPrefs(): SavedUiPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SavedUiPrefs;
  } catch {
    return {};
  }
}

function saveUiPrefs(): void {
  try {
    const prefs: SavedUiPrefs = {
      sortBy: state.sortBy,
      sortDir: state.sortDir,
      expandedRange: state.expandedRange,
      expandedChartStyle: state.expandedChartStyle,
      costEntryMode: state.costEntryMode,
      displayCurrency: state.displayCurrency
    };
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

interface AppState {
  screen: ScreenMode;
  holdings: PortfolioHolding[];
  quotes: Map<string, StockQuote>;
  prevPrices: Map<string, number>;
  displayCurrency: DisplayCurrency;
  usdToCadRate: number;
  sortBy: SortColumn;
  sortDir: SortDirection;
  filterQuery: string;
  sectorFilter: string | null;
  expandedSymbol: string | null;
  expandedRange: ChartRange;
  expandedChartStyle: ChartStyle;
  expandedInfoTab: 'quote' | 'fundamentals';
  expandedSeries: StockChartSeries | null;
  expandedDetail: StockDetail | null;
  expandedLoadingChart: boolean;
  expandedLoadingDetail: boolean;
  expandedError: string | null;
  autoRefresh: boolean;
  countdown: number;
  isRefreshing: boolean;
  lastUpdatedAt: number | null;
  lastFeedSource: string;
  lastFeedError: string | null;
  // Screen 2 (Composer) state
  selectedSuggestion: SearchSuggestion | null;
  selectedQuote: StockQuote | null;
  composerMode: PositionActionMode;
  costEntryMode: 'perShare' | 'total';
  suggestions: SearchSuggestion[];
  activeSuggestionIdx: number;
  dropdownOpen: boolean;
}

const state: AppState = {
  screen: 'portfolio',
  holdings: [],
  quotes: new Map(),
  prevPrices: new Map(),
  displayCurrency: 'USD',
  usdToCadRate: 1.4,
  sortBy: 'marketValue',
  sortDir: 'desc',
  filterQuery: '',
  sectorFilter: null,
  expandedSymbol: null,
  expandedRange: '1mo',
  expandedChartStyle: 'area',
  expandedInfoTab: 'quote',
  expandedSeries: null,
  expandedDetail: null,
  expandedLoadingChart: false,
  expandedLoadingDetail: false,
  expandedError: null,
  autoRefresh: true,
  countdown: AUTO_REFRESH_SECONDS,
  isRefreshing: false,
  lastUpdatedAt: null,
  lastFeedSource: '',
  lastFeedError: null,
  selectedSuggestion: null,
  selectedQuote: null,
  composerMode: 'add',
  costEntryMode: 'perShare',
  suggestions: [],
  activeSuggestionIdx: -1,
  dropdownOpen: false
};

let activeChartInstance: StockChartInstance | null = null;
let countdownTimer: number | null = null;
let toastTimer: number | null = null;
let remoteSearchTimer: number | null = null;
let latestRemoteSearchToken = 0;

/* =========================================================================
   DOM Helper & Logo Builder
   ========================================================================= */

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function isDarkTheme(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function showToast(message: string): void {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

/**
 * Generates HTML for a circular micro-logo badge with cascading multi-CDN fallback
 * and an atelier monogram fallback if all CDNs miss.
 */
function renderMicroLogoHtml(symbol: string, size: 'md' | 'sm' = 'md'): string {
  const sym = symbol.trim().toUpperCase();
  const candidates = getLogoCandidates(sym);
  const first = candidates[0];
  const rest = candidates
    .slice(1)
    .map((c) => `${c.fit}:${c.cors ? '1' : '0'}:${c.url}`)
    .join('|');
  const monogram = escapeHtml(sym.replace(/[^A-Z0-9]/g, '').slice(0, 3) || '?');
  const cls = size === 'sm' ? 'micro-logo micro-logo-sm' : 'micro-logo';
  return `<span class="${cls}${first.fit === 'cover' ? ' is-cover' : ''}" data-logo-sym="${escapeHtml(sym)}" data-monogram="${monogram}">
    <img
      src="${escapeHtml(first.url)}"
      alt=""
      loading="lazy"
      decoding="async"
      ${first.cors ? 'crossorigin="anonymous"' : ''}
      data-fallbacks="${escapeHtml(rest)}"
      data-fallback-idx="0"
    />
  </span>`;
}

/**
 * Delegated image handlers:
 * - On error: smoothly cascade nvstly -> parqet -> fmp -> atelier monogram
 * - On load: for transparent contain logos (e.g. FMP), inspect average brightness
 *   so white-on-transparent logos automatically receive an obsidian plate instead of vanishing on white.
 */
function bindLogoErrorFallback(): void {
  document.addEventListener(
    'error',
    (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLImageElement)) return;
      const parent = target.closest('.micro-logo');
      if (!parent) return;
      const fallbacks = (target.dataset.fallbacks || '').split('|').filter(Boolean);
      const idx = Number(target.dataset.fallbackIdx || '0');
      if (idx < fallbacks.length) {
        const entry = fallbacks[idx];
        const firstSep = entry.indexOf(':');
        const secondSep = entry.indexOf(':', firstSep + 1);
        const fit = entry.slice(0, firstSep);
        const cors = entry.slice(firstSep + 1, secondSep) === '1';
        const nextUrl = entry.slice(secondSep + 1);
        target.dataset.fallbackIdx = String(idx + 1);
        parent.classList.toggle('is-cover', fit === 'cover');
        parent.classList.remove('is-dark-plate');
        if (cors) target.setAttribute('crossorigin', 'anonymous');
        else target.removeAttribute('crossorigin');
        target.src = nextUrl;
      } else {
        target.remove();
        parent.classList.remove('is-cover');
        parent.classList.add('is-monogram');
        parent.textContent = parent.getAttribute('data-monogram') || '•';
      }
    },
    true
  );

  document.addEventListener(
    'load',
    (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLImageElement)) return;
      const parent = target.closest('.micro-logo');
      if (!parent || !target.hasAttribute('crossorigin')) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 20;
        canvas.height = 20;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(target, 0, 0, 20, 20);
        const data = ctx.getImageData(0, 0, 20, 20).data;
        let opaqueCount = 0;
        let brightPixels = 0;
        let lumSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] > 50) {
            opaqueCount++;
            const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            lumSum += lum;
            if (lum > 218) brightPixels++;
          }
        }
        if (opaqueCount > 0) {
          const avgLum = lumSum / opaqueCount;
          const brightRatio = brightPixels / opaqueCount;
          // Auto-apply deep obsidian circular plate whenever artwork has predominantly white/silver glyphs
          // (e.g. white Apple, white AbbVie ring, white Amazon "a" + orange smile)
          if (avgLum > 198 || brightRatio > 0.45) {
            parent.classList.add('is-dark-plate');
          }
        }
      } catch {
        // ignore cross-origin tainted canvases
      }
    },
    true
  );
}

function renderPeBubbleHtml(
  pe: number | null,
  sector: string,
  industry: string,
  small = false
): string {
  const b = evaluatePeBubble(pe, sector, industry, isDarkTheme());
  const cls = small ? 'pe-bubble pe-bubble-sm' : 'pe-bubble';
  return `<span class="${cls}" title="${escapeHtml(b.tooltip)}" style="background:${b.bgColor};border-color:${b.borderColor};color:${b.textColor}">${escapeHtml(b.label)}</span>`;
}

function highlightMatch(text: string, query: string): string {
  const safe = escapeHtml(text);
  const q = query.trim();
  if (!q) return safe;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return safe;
  return (
    escapeHtml(text.slice(0, idx)) +
    `<mark class="ac-match">${escapeHtml(text.slice(idx, idx + q.length))}</mark>` +
    escapeHtml(text.slice(idx + q.length))
  );
}

/* =========================================================================
   Theme (5-Scale Luminance), Suite Switcher & Wide Layout
   ========================================================================= */

function getThemeLevel(): ThemeLevel {
  const raw = document.documentElement.getAttribute('data-theme-level');
  if (raw === '1' || raw === '2' || raw === '3' || raw === '4' || raw === '5') {
    return Number(raw) as ThemeLevel;
  }
  return isDarkTheme() ? 5 : 2;
}

function applyThemeLevel(lvl: ThemeLevel, persist = true): void {
  const dark = lvl >= 4;
  document.documentElement.setAttribute('data-theme-level', String(lvl));
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');

  if (persist) {
    try {
      localStorage.setItem('truemortgage:theme', String(lvl));
      localStorage.setItem('truestock:theme', String(lvl));
    } catch {
      // ignore
    }
  }

  $('theme-popover-label').textContent = TONE_NAMES[lvl];
  document.querySelectorAll<HTMLButtonElement>('.theme-dot').forEach((btn) => {
    const active = Number(btn.dataset.themeOpt) === lvl;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  renderAll();
  activeChartInstance?.redraw();
}

function setupHeaderControls(): void {
  // Suite Switcher
  const switcher = $('brand-switcher');
  const trigger = $('brand-trigger');
  const suiteBtn = $('btn-suite-menu');
  const suitePopover = $('suite-popover');

  const setSuiteOpen = (open: boolean) => {
    switcher.classList.toggle('is-open', open);
    suitePopover.hidden = !open;
    suiteBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    setSuiteOpen(suitePopover.hidden);
    setThemeOpen(false);
  });

  // Theme Popover
  const themeBtn = $('btn-theme');
  const themePopover = $('theme-popover');

  const setThemeOpen = (open: boolean) => {
    themePopover.hidden = !open;
    themeBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  themeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setThemeOpen(themePopover.hidden);
    setSuiteOpen(false);
  });

  document.querySelectorAll<HTMLButtonElement>('.theme-dot').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lvl = Number(btn.dataset.themeOpt) as ThemeLevel;
      applyThemeLevel(lvl, true);
    });
  });

  document.addEventListener('click', (e) => {
    const target = e.target as Node;
    if (!switcher.contains(target)) setSuiteOpen(false);
    if (!$('theme-control').contains(target)) setThemeOpen(false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setSuiteOpen(false);
      setThemeOpen(false);
    }
  });

  // Wide Studio Layout Toggle
  const wideBtn = $('btn-layout-wide');
  const syncWideBtn = () => {
    const wide = document.documentElement.getAttribute('data-layout') === 'wide';
    wideBtn.setAttribute('aria-pressed', wide ? 'true' : 'false');
    wideBtn.title = wide ? 'Return to standard atelier width' : 'Switch to wide studio layout';
  };
  syncWideBtn();

  wideBtn.addEventListener('click', () => {
    const wide = document.documentElement.getAttribute('data-layout') === 'wide';
    if (wide) {
      document.documentElement.removeAttribute('data-layout');
      try {
        localStorage.removeItem('truemortgage:layout');
        localStorage.removeItem('truestock:layout');
      } catch {
        // ignore
      }
    } else {
      document.documentElement.setAttribute('data-layout', 'wide');
      try {
        localStorage.setItem('truemortgage:layout', 'wide');
        localStorage.setItem('truestock:layout', 'wide');
      } catch {
        // ignore
      }
    }
    syncWideBtn();
    window.setTimeout(() => activeChartInstance?.redraw(), 260);
  });

  // Print Statement
  $('btn-print').addEventListener('click', () => {
    window.print();
  });

  // Private Share Portfolio Link
  $('btn-share').addEventListener('click', async () => {
    if (state.holdings.length === 0) {
      showToast('Add at least one stock before sharing.');
      return;
    }
    const hash = encodePortfolioHash(state.holdings);
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Private portfolio link copied to clipboard.');
    } catch {
      window.location.hash = hash;
      showToast('Portfolio link updated in address bar.');
    }
  });

  // Header Refresh Button
  $('btn-refresh-header').addEventListener('click', () => {
    void refreshPortfolioQuotes(true);
  });

  applyThemeLevel(getThemeLevel(), false);
}

/* =========================================================================
   Screen Switching (Portfolio <-> Add / Subtract Stocks)
   ========================================================================= */

function switchScreen(mode: ScreenMode, prefillSymbol?: string, preferredPosMode?: PositionActionMode): void {
  state.screen = mode;
  const isPortfolio = mode === 'portfolio';
  $('screen-portfolio').hidden = !isPortfolio;
  $('screen-manage').hidden = isPortfolio;

  $('tab-screen-portfolio').classList.toggle('active', isPortfolio);
  $('tab-screen-portfolio').setAttribute('aria-selected', isPortfolio ? 'true' : 'false');
  $('tab-screen-manage').classList.toggle('active', !isPortfolio);
  $('tab-screen-manage').setAttribute('aria-selected', !isPortfolio ? 'true' : 'false');

  if (!isPortfolio) {
    renderDeskList();
    if (prefillSymbol) {
      selectStockForComposer(prefillSymbol, preferredPosMode);
    } else if (!window.matchMedia('(max-width: 760px)').matches) {
      window.setTimeout(() => $('in-stock-search').focus(), 40);
    }
  } else {
    renderPortfolioScreen();
  }
}

/* =========================================================================
   Live Quote Refresh & 30-Second Auto-Refresh Loop
   ========================================================================= */

function updateFeedStatusUI(): void {
  const dot = $('feed-dot');
  const txt = $('feed-text');
  const cd = $('auto-refresh-countdown');
  const refreshBtn = $('btn-refresh-header');

  refreshBtn.classList.toggle('is-loading', state.isRefreshing);
  dot.classList.remove('is-live', 'is-syncing', 'is-warn');

  if (state.isRefreshing) {
    dot.classList.add('is-syncing');
    txt.textContent = 'Refreshing live market quotes…';
  } else if (state.lastFeedError) {
    dot.classList.add('is-warn');
    txt.textContent = state.lastUpdatedAt
      ? `Cached prices (${formatTimeShort(state.lastUpdatedAt)}) · Offline fallback`
      : state.lastFeedError;
  } else if (state.lastUpdatedAt) {
    dot.classList.add('is-live');
    const provider = state.lastFeedSource.startsWith('yahoo') ? 'Yahoo Finance' : 'Live Market Feed';
    txt.textContent = `Live · ${provider} · ${formatTimeShort(state.lastUpdatedAt)}`;
  } else if (state.holdings.length === 0) {
    txt.textContent = 'Live Market Feed Ready';
  } else {
    txt.textContent = 'Awaiting live quote…';
  }

  cd.textContent = state.autoRefresh ? `${state.countdown}s` : 'Off';
  cd.style.opacity = state.autoRefresh ? '1' : '0.45';
}

async function refreshPortfolioQuotes(manual = false): Promise<void> {
  const symbols = new Set(state.holdings.map((h) => h.symbol.toUpperCase()));
  if (state.selectedSuggestion) symbols.add(state.selectedSuggestion.symbol.toUpperCase());

  if (symbols.size === 0) {
    state.lastUpdatedAt = Date.now();
    state.lastFeedError = null;
    updateFeedStatusUI();
    return;
  }

  if (state.isRefreshing) return;
  state.isRefreshing = true;
  updateFeedStatusUI();

  // Snapshot previous prices for subtle tick flash animations
  for (const [sym, q] of state.quotes.entries()) {
    state.prevPrices.set(sym, q.price);
  }

  // Always fetch live USD/CAD FX rate alongside North American stock quotes
  symbols.add(FX_SYMBOL_USDCAD);

  try {
    const res = await fetchLiveQuotes(Array.from(symbols));
    for (const q of res.quotes) {
      const symKey = q.symbol.toUpperCase();
      if (symKey === FX_SYMBOL_USDCAD && q.price > 0.8 && q.price < 2.2) {
        state.usdToCadRate = q.price;
        saveCachedUsdCadRate(q.price);
        continue;
      }
      state.quotes.set(symKey, q);
    }
    saveCachedQuotes(state.quotes);

    // Enrich holdings with better exchange/name/currency/last-known price and persist client-side
    let mutated = false;
    for (const h of state.holdings) {
      const q = state.quotes.get(h.symbol.toUpperCase());
      if (q) {
        if (!h.exchange && q.exchange) {
          h.exchange = q.exchange;
          mutated = true;
        }
        if (q.currency && h.currency !== q.currency) {
          h.currency = q.currency;
          mutated = true;
        }
        if (h.name === h.symbol && q.name && q.name !== h.symbol) {
          h.name = q.name;
          mutated = true;
        }
        if (q.price > 0 && h.manualPrice !== q.price) {
          h.manualPrice = q.price;
          mutated = true;
        }
      }
    }
    if (mutated) saveHoldingsToStorage(state.holdings);

    if (state.selectedSuggestion) {
      const selQ = state.quotes.get(state.selectedSuggestion.symbol.toUpperCase());
      if (selQ) state.selectedQuote = selQ;
    }

    state.lastUpdatedAt = res.timestamp;
    state.lastFeedSource = res.source;
    state.lastFeedError = null;
    state.countdown = AUTO_REFRESH_SECONDS;
    const stockQuoteCount = res.quotes.filter((q) => q.symbol.toUpperCase() !== FX_SYMBOL_USDCAD).length;
    if (manual) showToast(`Updated ${stockQuoteCount} live stock quotes.`);
  } catch (err) {
    state.lastFeedError = err instanceof Error ? err.message : 'Unable to reach market feed';
    if (manual) showToast('Could not reach live quote proxy — displaying cached/manual prices.');
  } finally {
    state.isRefreshing = false;
    updateFeedStatusUI();
    renderAll(true);
  }
}

function startAutoRefreshClock(): void {
  if (countdownTimer !== null) window.clearInterval(countdownTimer);
  countdownTimer = window.setInterval(() => {
    if (!state.autoRefresh || document.hidden || state.holdings.length === 0) return;
    state.countdown -= 1;
    if (state.countdown <= 0) {
      state.countdown = AUTO_REFRESH_SECONDS;
      void refreshPortfolioQuotes(false);
    }
    updateFeedStatusUI();
  }, 1000);
}

/* =========================================================================
   Portfolio Screen Rendering & Expandable Downward Drawer
   ========================================================================= */

function getCurrentSummary(): PortfolioSummary {
  return computePortfolioSummary(state.holdings, state.quotes, {
    isDark: isDarkTheme(),
    sortBy: state.sortBy,
    sortDir: state.sortDir,
    displayCurrency: state.displayCurrency,
    usdToCadRate: state.usdToCadRate
  });
}

function renderPortfolioScreen(flashPriceTicks = false): void {
  const summary = getCurrentSummary();
  const dispCur = summary.displayCurrency;
  $('tab-count-badge').textContent = String(summary.holdingCount);

  // Sync USD / CAD Display Currency Switcher
  document.querySelectorAll<HTMLButtonElement>('[data-display-cur]').forEach((btn) => {
    const active = btn.dataset.displayCur === dispCur;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  // Hero Card
  $('out-market-value').textContent = formatMoney(summary.totalMarketValue, dispCur, 2);
  $('out-currency-tag').textContent = dispCur;
  $('out-holdings-pill').textContent = `${summary.holdingCount} ${summary.holdingCount === 1 ? 'Holding' : 'Holdings'}`;

  const fxPill = $('out-fx-pill');
  if (summary.hasMixedCurrencies || dispCur === 'CAD') {
    fxPill.hidden = false;
    fxPill.textContent = `FX 1 USD = ${summary.usdToCadRate.toFixed(3)} CAD`;
  } else {
    fxPill.hidden = true;
  }

  const dayPill = $('out-day-pill');
  dayPill.textContent = `Today ${formatSignedMoney(summary.totalDayChange, dispCur)} (${formatSignedPercent(summary.totalDayChangePct)})`;
  dayPill.classList.toggle('is-negative', summary.totalDayChange < -0.005);

  if (summary.holdingCount === 0) {
    $('out-hero-sub').textContent = 'Add stocks from the S&P 500, Canadian TSX (.TO), or any North American exchange to track live value.';
  } else if (summary.topWinner && summary.topLoser && summary.holdingCount > 1) {
    const winPct = summary.topWinner.unrealizedGainLossPct ?? summary.topWinner.dayChangePercent;
    $('out-hero-sub').textContent = `Top performer: ${summary.topWinner.holding.symbol} (${formatSignedPercent(winPct)}) · Click any row to open interactive chart & fundamentals.`;
  } else {
    $('out-hero-sub').textContent = 'Click any stock row to expand its live chart, volume, fundamentals, and analyst consensus.';
  }

  $('out-print-meta').textContent = `Generated ${formatMarketTimestamp(Date.now())} · ${summary.holdingCount} holdings (${dispCur}) · Source: Yahoo Finance`;

  // 3 Executive Metric Cards
  const totalShares = state.holdings.reduce((acc, h) => acc + h.shares, 0);
  $('out-book-cost').textContent = summary.hasAnyBookCost ? formatMoney(summary.totalBookCost, dispCur) : '—';
  $('out-book-cost-sub').textContent = summary.hasAnyBookCost
    ? `${formatShares(totalShares)} total shares across ${summary.holdingCount} tickers`
    : 'Enter Avg Cost to track cost basis';

  const glEl = $('out-unrealized-gl');
  const glPctEl = $('out-unrealized-pct');
  glEl.classList.remove('is-gain', 'is-loss');
  if (summary.hasAnyBookCost) {
    glEl.textContent = formatSignedMoney(summary.totalUnrealizedGainLoss, dispCur);
    if (summary.totalUnrealizedGainLoss > 0.005) glEl.classList.add('is-gain');
    else if (summary.totalUnrealizedGainLoss < -0.005) glEl.classList.add('is-loss');
    glPctEl.textContent = `${formatSignedPercent(summary.totalUnrealizedGainLossPct)} unrealized return`;
  } else {
    glEl.textContent = '—';
    glPctEl.textContent = 'Add average cost to see gain/loss';
  }

  // Portfolio P/E & Dividend Yield Card
  const peSlot = $('out-portfolio-pe-bubble');
  const b = summary.weightedPEBubble;
  peSlot.innerHTML = `<span class="pe-bubble pe-bubble-sm" title="${escapeHtml(b.tooltip)}" style="background:${b.bgColor};border-color:${b.borderColor};color:${b.textColor}">${escapeHtml(b.label)}</span>`;
  $('out-div-yield').textContent =
    summary.weightedDividendYield !== null ? `${summary.weightedDividendYield.toFixed(2)}% Yield` : summary.weightedPE !== null ? `${summary.weightedPE.toFixed(1)}× P/E` : '—';
  $('out-portfolio-pe-sub').textContent =
    summary.weightedPE !== null
      ? `${b.tierText} (S&P 500 avg ~${b.benchmarkPE.toFixed(0)}×)`
      : 'Earnings-weighted vs S&P 500';

  // Sector Allocation Ribbon
  renderAllocationRibbon(summary);

  // Holdings Table or Empty State
  const isEmpty = summary.holdingCount === 0;
  $('holdings-table-wrap').hidden = isEmpty;
  $('empty-state').hidden = !isEmpty;
  if (isEmpty) {
    destroyExpandedChart();
    return;
  }

  updateSortHeaders();
  renderHoldingsTable(summary, flashPriceTicks);
}

function renderAllocationRibbon(summary: PortfolioSummary): void {
  const card = $('allocation-card');
  if (summary.sectorAllocations.length === 0 || summary.totalMarketValue <= 0) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $('btn-clear-sector').hidden = !state.sectorFilter;
  $('allocation-sub').textContent = state.sectorFilter
    ? `Filtering by ${state.sectorFilter}`
    : `${summary.sectorAllocations.length} ${summary.sectorAllocations.length === 1 ? 'sector' : 'sectors'} · click any pill to filter`;

  const bar = $('allocation-bar');
  bar.innerHTML = summary.sectorAllocations
    .map((sec) => {
      const dimmed = state.sectorFilter && state.sectorFilter !== sec.sector ? ' is-dimmed' : '';
      return `<div class="alloc-seg${dimmed}" data-sector-filter="${escapeHtml(sec.sector)}" style="width:${sec.weightPct.toFixed(2)}%;background:${sec.color}" title="${escapeHtml(sec.sector)}: ${sec.weightPct.toFixed(1)}% (${formatMoney(sec.marketValue, summary.displayCurrency, 0)})"></div>`;
    })
    .join('');

  const legend = $('allocation-legend');
  legend.innerHTML = summary.sectorAllocations
    .map((sec) => {
      const active = state.sectorFilter === sec.sector ? ' is-active' : '';
      return `<button type="button" class="alloc-chip${active}" data-sector-filter="${escapeHtml(sec.sector)}">
        <span class="alloc-chip-dot" style="background:${sec.color}"></span>
        <span>${escapeHtml(sec.sector)}</span>
        <strong>${sec.weightPct.toFixed(1)}%</strong>
      </button>`;
    })
    .join('');
}

const MOBILE_SORT_LABELS: Record<SortColumn, string> = {
  marketValue: 'Mkt Value',
  gainLoss: 'Gain / Loss',
  gainLossPct: 'Return %',
  price: 'Price',
  pe: 'P/E Ratio',
  weight: '% Portfolio',
  shares: 'Quantity',
  avgCost: 'Avg Cost',
  bookCost: 'Book Cost',
  symbol: 'Name (A–Z)'
};

function updateSortHeaders(): void {
  document.querySelectorAll<HTMLButtonElement>('.sort-btn').forEach((btn) => {
    const col = btn.dataset.sort as SortColumn;
    const isSorted = col === state.sortBy;
    btn.classList.toggle('is-sorted', isSorted);
    const arrow = btn.querySelector('.sort-arrow');
    if (arrow) {
      arrow.textContent = isSorted ? (state.sortDir === 'asc' ? '▲' : '▼') : '⇅';
    }
  });

  const currentLbl = document.getElementById('mobile-sort-current');
  if (currentLbl) {
    currentLbl.textContent = MOBILE_SORT_LABELS[state.sortBy] ?? 'Mkt Value';
  }
  document.querySelectorAll<HTMLButtonElement>('[data-mobile-sort]').forEach((opt) => {
    const active = opt.dataset.mobileSort === state.sortBy;
    opt.classList.toggle('active', active);
    opt.setAttribute('aria-checked', active ? 'true' : 'false');
  });
  const dirIcon = document.getElementById('mobile-sort-dir-icon');
  if (dirIcon) {
    dirIcon.textContent = state.sortDir === 'asc' ? '▲' : '▼';
  }
  const dirBtn = document.getElementById('btn-mobile-sort-dir');
  if (dirBtn) {
    const label = state.sortDir === 'asc' ? 'Ascending (low to high)' : 'Descending (high to low)';
    dirBtn.title = label;
    dirBtn.setAttribute('aria-label', `Sort direction: ${label}. Click to toggle.`);
  }
}

function renderHoldingsTable(summary: PortfolioSummary, flashPriceTicks: boolean): void {
  const tbody = $('holdings-tbody');
  const q = state.filterQuery.trim().toLowerCase();

  const filtered = summary.rows.filter((r) => {
    if (state.sectorFilter && r.holding.sector !== state.sectorFilter) return false;
    if (!q) return true;
    return (
      r.holding.symbol.toLowerCase().includes(q) ||
      r.holding.name.toLowerCase().includes(q) ||
      r.holding.sector.toLowerCase().includes(q) ||
      r.holding.industry.toLowerCase().includes(q)
    );
  });

  const countEl = document.getElementById('mobile-sort-count');
  if (countEl) {
    const total = summary.rows.length;
    countEl.textContent =
      filtered.length === total
        ? `${total} ${total === 1 ? 'Holding' : 'Holdings'}`
        : `${filtered.length} of ${total} Holdings`;
  }

  if (filtered.length === 0) {
    destroyExpandedChart();
    tbody.innerHTML = `<tr class="empty-filter-row"><td colspan="9" style="text-align:center;padding:28px;color:var(--muted);font-size:0.84rem;">No tracked holdings match your current filter.</td></tr>`;
    return;
  }

  // If the expanded symbol is still visible, preserve chart canvas cleanly by updating rows or re-mounting chart after innerHTML
  destroyExpandedChart();

  const htmlParts: string[] = [];

  for (const row of filtered) {
    const sym = row.holding.symbol;
    const isExpanded = state.expandedSymbol === sym;
    const prevPrice = state.prevPrices.get(sym);
    let flashCls = '';
    if (flashPriceTicks && prevPrice && row.price > 0 && Math.abs(row.price - prevPrice) > 0.0001) {
      flashCls = row.price > prevPrice ? ' flash-up' : ' flash-down';
    }

    const dayCls = row.dayChangePercent > 0.001 ? 'is-up' : row.dayChangePercent < -0.001 ? 'is-down' : 'val-muted';
    const glCls =
      row.unrealizedGainLoss === null
        ? 'val-muted'
        : row.unrealizedGainLoss > 0.005
        ? 'is-up'
        : row.unrealizedGainLoss < -0.005
        ? 'is-down'
        : 'val-muted';

    const pe = row.peBubble;
    const currency = row.nativeCurrency;
    const showCurBadge = summary.hasMixedCurrencies || currency !== summary.displayCurrency;
    const curBadgeHtml = showCurBadge
      ? `<span class="cur-pill${currency === 'CAD' ? ' is-cad' : ''}" title="Trades in ${escapeHtml(currency)}">${escapeHtml(currency)}</span>`
      : '';
    const convertedHint =
      currency !== summary.displayCurrency
        ? `title="≈ ${formatMoney(row.marketValueDisplay, summary.displayCurrency)} ${summary.displayCurrency}"`
        : '';

    const glHtml =
      row.unrealizedGainLoss !== null
        ? `<div class="gl-stack">
             <span class="gl-amt ${glCls}">${formatSignedMoney(row.unrealizedGainLoss, currency)}</span>
             <span class="gl-pct ${glCls}">${formatSignedPercent(row.unrealizedGainLossPct)}</span>
           </div>`
        : `<span class="val-muted">—</span>`;

    htmlParts.push(`
      <tr class="holding-row${isExpanded ? ' is-expanded' : ''}${flashCls}" data-symbol="${escapeHtml(sym)}" tabindex="0" aria-expanded="${isExpanded ? 'true' : 'false'}">
        <td class="col-name">
          <div class="cell-identity">
            <span class="expand-caret" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor">
                <path d="M3 1.8l6.8 4.2L3 10.2V1.8z" />
              </svg>
            </span>
            ${renderMicroLogoHtml(sym, 'md')}
            <div class="identity-text">
              <span class="ticker-line">
                <span class="country-flag" aria-hidden="true">${countryFlag(row.holding.country)}</span>
                <span class="ticker-sym">${escapeHtml(sym)}</span>
                ${curBadgeHtml}
                ${row.holding.assetType !== 'Stock' ? `<span class="asset-type-pill">${escapeHtml(row.holding.assetType)}</span>` : ''}
              </span>
              <span class="company-sub" title="${escapeHtml(row.holding.name)}">${escapeHtml(row.holding.name)}</span>
            </div>
          </div>
        </td>
        <td class="col-pe" data-label="Valuation">
          <span class="pe-bubble" title="${escapeHtml(pe.tooltip)}" style="background:${pe.bgColor};border-color:${pe.borderColor};color:${pe.textColor}">${escapeHtml(pe.label)}</span>
        </td>
        <td class="col-qty num" data-label="Qty">${formatShares(row.holding.shares)}</td>
        <td class="col-price num" data-label="Price">
          <div class="price-stack">
            <span class="price-main">${formatPrice(row.price, currency)}</span>
            <span class="price-sub ${dayCls}">${row.quote ? formatSignedPercent(row.dayChangePercent) : row.priceSource === 'manual' ? 'Manual' : '—'}</span>
          </div>
        </td>
        <td class="col-avg num hide-sm" data-label="Avg Cost">${formatAvgCost(row.holding.avgCost, currency)}</td>
        <td class="col-mkt num val-strong" data-label="Mkt Value" ${convertedHint}>${formatMoney(row.marketValue, currency)}</td>
        <td class="col-book num hide-md" data-label="Book Cost">${row.bookCost !== null ? formatMoney(row.bookCost, currency) : '<span class="val-muted">—</span>'}</td>
        <td class="col-gl num" data-label="Gain / Loss">${glHtml}</td>
        <td class="col-weight num hide-sm" data-label="Weight">
          <div class="weight-cell">
            <span>${formatPercent(row.weightPct, 2)}</span>
            <span class="weight-bar-track" aria-hidden="true">
              <span class="weight-bar-fill" style="width:${Math.min(100, row.weightPct).toFixed(1)}%"></span>
            </span>
          </div>
        </td>
      </tr>
    `);

    if (isExpanded) {
      htmlParts.push(renderExpandedDrawerRowHtml(row));
    }
  }

  tbody.innerHTML = htmlParts.join('');

  if (state.expandedSymbol) {
    const expandedRow = filtered.find((r) => r.holding.symbol === state.expandedSymbol);
    if (expandedRow) {
      mountExpandedChartIfReady(expandedRow);
    }
  }
}

function renderRangeMeterHtml(
  label: string,
  low: number | null,
  high: number | null,
  current: number,
  currency: string
): string {
  if (low === null || high === null || high <= low) {
    return `<div class="info-ledger-row">
      <span class="info-ledger-key">${label}</span>
      <span class="info-ledger-val">—</span>
    </div>`;
  }
  const pct = Math.max(2, Math.min(98, ((current - low) / (high - low)) * 100));
  return `<div class="range-meter-block">
    <div class="range-meter-top">
      <span class="info-ledger-key">${label}</span>
      <span class="info-ledger-val">${formatPrice(low, currency)} – ${formatPrice(high, currency)}</span>
    </div>
    <div class="range-meter-track" aria-hidden="true">
      <div class="range-meter-fill" style="width:${pct.toFixed(1)}%"></div>
      <div class="range-meter-dot" style="left:${pct.toFixed(1)}%"></div>
    </div>
  </div>`;
}

function renderExpandedDrawerRowHtml(row: HoldingValuation): string {
  const sym = row.holding.symbol;
  const q = row.quote;
  const d = state.expandedDetail && state.expandedDetail.symbol === sym ? state.expandedDetail : null;
  const currency = d?.currency || q?.currency || 'USD';
  const exchange = d?.exchange || q?.exchange || row.holding.exchange || 'US';
  const sector = d?.sector || row.holding.sector;
  const industry = d?.industry || row.holding.industry;
  const fullName = d?.longName || row.holding.name;

  const ranges: Array<[ChartRange, string]> = [
    ['1d', '1D'],
    ['5d', '5D'],
    ['1mo', '1M'],
    ['3mo', '3M'],
    ['6mo', '6M'],
    ['ytd', 'YTD'],
    ['1y', '1Y'],
    ['3y', '3Y'],
    ['5y', '5Y'],
    ['max', 'MAX']
  ];

  const styles: Array<[ChartStyle, string]> = [
    ['line', 'Line'],
    ['area', 'Area'],
    ['candle', 'Candle']
  ];

  // Period return readout
  let periodReadoutHtml = `<span class="chart-readout-period">Interactive price &amp; volume</span>`;
  if (state.expandedSeries && state.expandedSeries.symbol === sym && state.expandedSeries.points.length >= 2) {
    const pts = state.expandedSeries.points;
    const base =
      state.expandedSeries.range === '1d' && state.expandedSeries.previousClose
        ? state.expandedSeries.previousClose
        : pts[0].close;
    const last = pts[pts.length - 1].close;
    const diff = last - base;
    const pct = base > 0 ? (diff / base) * 100 : 0;
    const cls = diff >= 0 ? 'is-up' : 'is-down';
    periodReadoutHtml = `<span class="chart-readout-period ${cls}">${state.expandedRange.toUpperCase()} Change: ${formatSignedMoney(diff, currency)} (${formatSignedPercent(pct)})</span>`;
  } else if (state.expandedError) {
    periodReadoutHtml = `<span class="is-down">${escapeHtml(state.expandedError)}</span>`;
  }

  // Right Panel Content (Quote vs Fundamentals)
  const price = row.price;
  const dayChg = q?.dayChange ?? 0;
  const dayPct = q?.dayChangePercent ?? 0;
  const chgCls = dayChg > 0.0001 ? 'is-up' : dayChg < -0.0001 ? 'is-down' : 'val-muted';

  const openVal = d?.open ?? q?.open ?? null;
  const prevClose = d?.previousClose ?? q?.previousClose ?? null;
  const vol = d?.volume ?? q?.volume ?? null;
  const avgVol = d?.averageVolume ?? q?.averageVolume ?? null;
  const dayLow = d?.dayLow ?? q?.dayLow ?? null;
  const dayHigh = d?.dayHigh ?? q?.dayHigh ?? null;
  const w52Low = d?.fiftyTwoWeekLow ?? q?.fiftyTwoWeekLow ?? null;
  const w52High = d?.fiftyTwoWeekHigh ?? q?.fiftyTwoWeekHigh ?? null;
  const mktCap = d?.marketCap ?? q?.marketCap ?? null;
  const bid = d?.bid ?? q?.bid ?? null;
  const bidSize = d?.bidSize ?? q?.bidSize ?? null;
  const ask = d?.ask ?? q?.ask ?? null;
  const askSize = d?.askSize ?? q?.askSize ?? null;
  const trailingPE = d?.trailingPE ?? q?.trailingPE ?? null;
  const forwardPE = d?.forwardPE ?? q?.forwardPE ?? null;
  const divYield = d?.dividendYield ?? q?.dividendYield ?? null;

  let volQualHtml = '';
  if (vol !== null && avgVol !== null && avgVol > 0) {
    const above = vol >= avgVol;
    volQualHtml = `<span class="vol-badge ${above ? 'is-up' : 'val-muted'}">(${above ? 'Above Avg' : 'Below Avg'})</span>`;
  }

  // Analyst Consensus Block
  let analystHtml = '';
  if (d?.analyst && d.analyst.total > 0) {
    const a = d.analyst;
    const sellCount = a.sell + a.strongSell;
    const buyCount = a.buy + a.strongBuy;
    const pointerPct = Math.max(5, Math.min(95, a.score * 100));
    const upside =
      a.targetMeanPrice && price > 0 ? ((a.targetMeanPrice - price) / price) * 100 : null;
    analystHtml = `
      <div class="analyst-card">
        <div class="analyst-head">
          <span class="analyst-eye">Analyst Consensus</span>
          <span class="analyst-overall">${escapeHtml(a.overallLabel)}</span>
        </div>
        <div class="analyst-bar-wrap">
          <span class="analyst-pointer" style="left:${pointerPct.toFixed(1)}%" aria-hidden="true"></span>
          <div class="analyst-bar" aria-hidden="true">
            <span class="analyst-seg-sell"></span>
            <span class="analyst-seg-hold"></span>
            <span class="analyst-seg-buy"></span>
          </div>
        </div>
        <div class="analyst-counts">
          <span>Sell ${sellCount}</span>
          <span>Hold ${a.hold}</span>
          <span>Buy ${buyCount}</span>
          <span><strong>${a.total}</strong> analysts</span>
        </div>
        ${
          a.targetMeanPrice
            ? `<div class="analyst-target">
                 <span>Mean Price Target</span>
                 <strong>${formatPrice(a.targetMeanPrice, currency)} ${upside !== null ? `<span class="${upside >= 0 ? 'is-up' : 'is-down'}">(${formatSignedPercent(upside, 1)})</span>` : ''}</strong>
               </div>`
            : ''
        }
      </div>
    `;
  } else if (state.expandedLoadingDetail) {
    analystHtml = `<div class="analyst-card"><span style="font-size:0.74rem;color:var(--muted);">Loading Yahoo Finance fundamentals &amp; analyst consensus…</span></div>`;
  }

  // Quote Tab HTML
  const quoteTabHtml = `
    <div class="quote-hero-row">
      <span class="quote-hero-price">${formatPrice(price, currency)}</span>
      <span class="quote-hero-change ${chgCls}">${formatSignedMoney(dayChg, currency)} (${formatSignedPercent(dayPct)})</span>
    </div>
    <div class="info-ledger">
      ${
        bid !== null
          ? `<div class="info-ledger-row">
               <span class="info-ledger-key">Bid / Size</span>
               <span class="info-ledger-val">${formatPrice(bid, currency)}${bidSize ? ` × ${bidSize}` : ''}</span>
             </div>`
          : ''
      }
      ${
        ask !== null
          ? `<div class="info-ledger-row">
               <span class="info-ledger-key">Ask / Size</span>
               <span class="info-ledger-val">${formatPrice(ask, currency)}${askSize ? ` × ${askSize}` : ''}</span>
             </div>`
          : ''
      }
      <div class="info-ledger-row">
        <span class="info-ledger-key">Open / Prev Close</span>
        <span class="info-ledger-val">${formatPrice(openVal, currency)} / ${formatPrice(prevClose, currency)}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">Volume</span>
        <span class="info-ledger-val">${formatCompactNumber(vol)}${volQualHtml}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">Market Cap</span>
        <span class="info-ledger-val">${formatCompactMoney(mktCap, currency)}</span>
      </div>
      ${renderRangeMeterHtml('Day Range', dayLow, dayHigh, price, currency)}
      ${renderRangeMeterHtml('52-Week Range', w52Low, w52High, price, currency)}
    </div>
    ${analystHtml}
    <div class="quote-timestamp">
      ${q?.marketTime ? `As of ${formatMarketTimestamp(q.marketTime)} · ${state.lastFeedSource.startsWith('yahoo') ? 'Yahoo Finance' : 'Live Market Data'}` : 'Live Market Data'}
    </div>
  `;

  // Fundamentals Tab HTML
  const peEval = evaluatePeBubble(trailingPE, sector, industry, isDarkTheme());
  const pinPct = getPeSpectrumPercent(trailingPE, peEval.benchmarkPE);
  const fundamentalsTabHtml = `
    <div class="pe-spectrum-card">
      <div class="pe-spectrum-head">
        <span class="pe-spectrum-title">P/E vs ${escapeHtml(peEval.benchmarkLabel)}</span>
        <span class="pe-bubble pe-bubble-sm" style="background:${peEval.bgColor};border-color:${peEval.borderColor};color:${peEval.textColor}">${escapeHtml(peEval.label)}</span>
      </div>
      <div class="pe-spectrum-track" aria-hidden="true">
        <span class="pe-spectrum-mid" title="Industry Avg ~${peEval.benchmarkPE.toFixed(1)}"></span>
        ${trailingPE !== null && trailingPE > 0 ? `<span class="pe-spectrum-pin" style="left:${pinPct}%"></span>` : ''}
      </div>
      <div class="pe-spectrum-scale">
        <span>Low (&lt;${(peEval.benchmarkPE * 0.65).toFixed(0)}×)</span>
        <span>Avg ~${peEval.benchmarkPE.toFixed(0)}×</span>
        <span>High (&gt;${(peEval.benchmarkPE * 1.45).toFixed(0)}×)</span>
      </div>
    </div>
    <div class="info-ledger">
      <div class="info-ledger-row">
        <span class="info-ledger-key">Trailing / Forward P/E</span>
        <span class="info-ledger-val">${trailingPE ? trailingPE.toFixed(2) : '—'} / ${forwardPE ? forwardPE.toFixed(2) : '—'}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">EPS (TTM) / PEG</span>
        <span class="info-ledger-val">${d?.epsTTM !== null && d?.epsTTM !== undefined ? formatPrice(d.epsTTM, currency) : q?.epsTTM ? formatPrice(q.epsTTM, currency) : '—'} / ${d?.pegRatio ? d.pegRatio.toFixed(2) : '—'}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">Price / Book · Price / Sales</span>
        <span class="info-ledger-val">${(d?.priceToBook ?? q?.priceToBook) ? (d?.priceToBook ?? q?.priceToBook)!.toFixed(2) : '—'} · ${d?.priceToSales ? d.priceToSales.toFixed(2) : '—'}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">Dividend Yield · Beta</span>
        <span class="info-ledger-val">${divYield ? `${divYield.toFixed(2)}%` : '—'} · ${d?.beta ? d.beta.toFixed(2) : '—'}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">Profit / Operating Margin</span>
        <span class="info-ledger-val">${d?.profitMargins !== null && d?.profitMargins !== undefined ? `${d.profitMargins.toFixed(1)}%` : '—'} / ${d?.operatingMargins !== null && d?.operatingMargins !== undefined ? `${d.operatingMargins.toFixed(1)}%` : '—'}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">ROE · Revenue Growth</span>
        <span class="info-ledger-val">${d?.returnOnEquity !== null && d?.returnOnEquity !== undefined ? `${d.returnOnEquity.toFixed(1)}%` : '—'} · ${d?.revenueGrowth !== null && d?.revenueGrowth !== undefined ? formatSignedPercent(d.revenueGrowth, 1) : '—'}</span>
      </div>
      <div class="info-ledger-row">
        <span class="info-ledger-key">Enterprise Value</span>
        <span class="info-ledger-val">${formatCompactMoney(d?.enterpriseValue, currency)}</span>
      </div>
    </div>
    ${d?.summary ? `<p class="company-overview-box" title="${escapeHtml(d.summary)}">${escapeHtml(d.summary)}</p>` : ''}
  `;

  return `
    <tr class="detail-row" data-detail-for="${escapeHtml(sym)}">
      <td colspan="9">
        <div class="detail-drawer">
          <div class="detail-header">
            <div class="detail-title-group">
              <span class="detail-title">${escapeHtml(fullName)}</span>
              <span class="detail-exchange">${escapeHtml(exchange)} : ${escapeHtml(sym)}</span>
              <span class="detail-sector-tag">${escapeHtml(sector)}${industry && industry !== sector ? ` · ${escapeHtml(industry)}` : ''}</span>
            </div>
            <div class="detail-header-actions">
              <button type="button" class="btn-subtle" data-drawer-adjust="${escapeHtml(sym)}">Adjust Shares (+/−)</button>
              <button type="button" class="btn-subtle" data-drawer-close="1" aria-label="Collapse stock details">Close</button>
            </div>
          </div>

          <div class="detail-grid">
            <div class="detail-chart-pane">
              <div class="chart-controls-bar">
                <div class="range-pills" role="group" aria-label="Chart time period">
                  ${ranges
                    .map(
                      ([rVal, rLbl]) =>
                        `<button type="button" class="range-btn${state.expandedRange === rVal ? ' active' : ''}" data-chart-range="${rVal}">${rLbl}</button>`
                    )
                    .join('')}
                </div>
                <div class="chart-style-group" role="group" aria-label="Chart display type">
                  ${styles
                    .map(
                      ([sVal, sLbl]) =>
                        `<button type="button" class="style-btn${state.expandedChartStyle === sVal ? ' active' : ''}" data-chart-style="${sVal}">${sLbl}</button>`
                    )
                    .join('')}
                </div>
              </div>

              <div class="chart-readout-strip">
                ${periodReadoutHtml}
                <div class="chart-readout-ohlcv" id="chart-hover-ohlcv">Hover or drag across chart to inspect OHLCV</div>
              </div>

              <div class="chart-canvas-stage">
                <div id="expanded-chart-mount" style="width:100%;height:100%;"></div>
                ${
                  state.expandedLoadingChart
                    ? `<div class="chart-loading-overlay"><span class="mini-spinner"></span><span>Loading ${state.expandedRange.toUpperCase()} chart…</span></div>`
                    : ''
                }
              </div>

              <div class="detail-position-foot">
                <span>Your Position: <strong>${formatShares(row.holding.shares)} shares</strong></span>
                <span>Avg Cost: <strong>${formatAvgCost(row.holding.avgCost, currency)}</strong></span>
                <span>Book Cost: <strong>${row.bookCost !== null ? formatMoney(row.bookCost, currency) : '—'}</strong></span>
                <span>Portfolio Weight: <strong>${formatPercent(row.weightPct, 2)}</strong></span>
              </div>
            </div>

            <div class="detail-info-pane">
              <div class="info-tabs" role="tablist">
                <button type="button" class="info-tab-btn${state.expandedInfoTab === 'quote' ? ' active' : ''}" data-info-tab="quote" role="tab" aria-selected="${state.expandedInfoTab === 'quote'}">Quote</button>
                <button type="button" class="info-tab-btn${state.expandedInfoTab === 'fundamentals' ? ' active' : ''}" data-info-tab="fundamentals" role="tab" aria-selected="${state.expandedInfoTab === 'fundamentals'}">Fundamentals</button>
              </div>
              <div class="info-tab-panel">
                ${state.expandedInfoTab === 'quote' ? quoteTabHtml : fundamentalsTabHtml}
              </div>
            </div>
          </div>
        </div>
      </td>
    </tr>
  `;
}

function destroyExpandedChart(): void {
  if (activeChartInstance) {
    activeChartInstance.destroy();
    activeChartInstance = null;
  }
}

function mountExpandedChartIfReady(row: HoldingValuation): void {
  const mount = document.getElementById('expanded-chart-mount');
  if (!mount) return;
  if (!state.expandedSeries || state.expandedSeries.symbol !== row.holding.symbol) return;

  const hoverEl = document.getElementById('chart-hover-ohlcv');
  const currency = state.expandedSeries.currency || row.quote?.currency || 'USD';

  activeChartInstance = new StockChartInstance(mount, {
    series: state.expandedSeries,
    style: state.expandedChartStyle,
    avgCost: row.holding.avgCost,
    onHover: (info) => {
      if (!hoverEl) return;
      if (!info) {
        hoverEl.textContent = 'Hover or drag across chart to inspect OHLCV';
        return;
      }
      const p = info.point;
      hoverEl.innerHTML = `
        <span><strong>${escapeHtml(info.dateLabel)}</strong></span>
        <span>O ${formatPrice(p.open, currency)}</span>
        <span>H ${formatPrice(p.high, currency)}</span>
        <span>L ${formatPrice(p.low, currency)}</span>
        <span>C <strong>${formatPrice(p.close, currency)}</strong></span>
        <span>Vol ${formatCompactNumber(p.volume)}</span>
      `;
    }
  });
}

async function toggleExpandSymbol(symbol: string): Promise<void> {
  const sym = symbol.toUpperCase();
  if (state.expandedSymbol === sym) {
    state.expandedSymbol = null;
    destroyExpandedChart();
    renderPortfolioScreen();
    return;
  }

  state.expandedSymbol = sym;
  state.expandedSeries = null;
  state.expandedDetail = null;
  state.expandedError = null;
  state.expandedLoadingChart = true;
  state.expandedLoadingDetail = true;
  renderPortfolioScreen();

  // Fetch chart and fundamentals in parallel on opening!
  void loadExpandedChart(sym, state.expandedRange);
  void loadExpandedDetail(sym);
}

async function loadExpandedChart(symbol: string, range: ChartRange): Promise<void> {
  state.expandedRange = range;
  state.expandedLoadingChart = true;
  state.expandedError = null;
  renderPortfolioScreen();

  try {
    const series = await fetchStockChart(symbol, range);
    if (state.expandedSymbol !== symbol || state.expandedRange !== range) return;
    state.expandedSeries = series;
  } catch (err) {
    if (state.expandedSymbol !== symbol) return;
    state.expandedError = err instanceof Error ? err.message : 'Chart data unavailable';
  } finally {
    if (state.expandedSymbol === symbol && state.expandedRange === range) {
      state.expandedLoadingChart = false;
      renderPortfolioScreen();
    }
  }
}

async function loadExpandedDetail(symbol: string): Promise<void> {
  state.expandedLoadingDetail = true;
  try {
    const detail = await fetchStockDetail(symbol);
    if (state.expandedSymbol !== symbol) return;
    state.expandedDetail = detail;

    // Enrich holding's sector & industry if improved by live Yahoo profile
    const h = state.holdings.find((item) => item.symbol === symbol);
    if (h && detail.sector && detail.sector !== 'Other' && h.sector === 'Other') {
      h.sector = detail.sector;
      h.industry = detail.industry;
      saveHoldingsToStorage(state.holdings);
    }
  } catch {
    // Graceful fallback: Quote tab already displays all v7 quote fields
  } finally {
    if (state.expandedSymbol === symbol) {
      state.expandedLoadingDetail = false;
      renderPortfolioScreen();
    }
  }
}

/* =========================================================================
   SCREEN 2: Add / Subtract Stocks Composer & Instant Autocomplete
   ========================================================================= */

function getHeldSymbolsSet(): Set<string> {
  return new Set(state.holdings.map((h) => h.symbol.toUpperCase()));
}

function updateAutocomplete(query: string, openDropdown = true): void {
  const held = getHeldSymbolsSet();
  const local = searchLocalCatalog(query, held, 12);
  state.suggestions = local;
  state.activeSuggestionIdx = local.length > 0 ? 0 : -1;
  state.dropdownOpen = openDropdown;
  renderAutocompleteDropdown(query);

  // Trigger debounced Yahoo Finance global search when user types >= 2 chars
  if (remoteSearchTimer !== null) window.clearTimeout(remoteSearchTimer);
  const trimmed = query.trim();
  if (trimmed.length >= 2) {
    const token = ++latestRemoteSearchToken;
    remoteSearchTimer = window.setTimeout(async () => {
      const remote = await searchRemoteSymbols(trimmed, getHeldSymbolsSet());
      if (token !== latestRemoteSearchToken) return;
      if (!state.dropdownOpen) return;
      state.suggestions = mergeSearchSuggestions(searchLocalCatalog(trimmed, getHeldSymbolsSet(), 10), remote, 14);
      if (state.activeSuggestionIdx >= state.suggestions.length) {
        state.activeSuggestionIdx = state.suggestions.length > 0 ? 0 : -1;
      }
      renderAutocompleteDropdown(trimmed);
    }, 200);
  }
}

function renderAutocompleteDropdown(query: string): void {
  const dropdown = $('autocomplete-list');
  const input = $<HTMLInputElement>('in-stock-search');
  const prefillEl = $('prefill-hint');
  const prefillTxt = $('prefill-hint-text');

  $('btn-search-clear').hidden = !query.trim();

  const top = state.suggestions[0];
  const hint = getInlinePrefillHint(query, top);
  if (hint && query.trim() && (!state.selectedSuggestion || state.selectedSuggestion.symbol !== top?.symbol)) {
    prefillTxt.textContent = hint;
    prefillEl.hidden = false;
  } else {
    prefillEl.hidden = true;
  }

  if (!state.dropdownOpen) {
    dropdown.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    return;
  }

  dropdown.hidden = false;
  input.setAttribute('aria-expanded', 'true');

  if (state.suggestions.length === 0) {
    dropdown.innerHTML = `<div class="ac-empty">No matches yet for "${escapeHtml(query)}". Press Enter to look up exact ticker on Yahoo Finance.</div>`;
    return;
  }

  dropdown.innerHTML = state.suggestions
    .map((item, idx) => {
      const active = idx === state.activeSuggestionIdx ? ' is-active' : '';
      const exchBadge = item.isTsx
        ? `<span class="ac-tsx-badge">${escapeHtml(item.exchange || 'TSX')} · CAD</span>`
        : item.isSp500
        ? `<span class="ac-sp-badge">S&amp;P 500</span>`
        : item.exchange
        ? `<span class="ac-sp-badge">${escapeHtml(item.exchange)}${item.currency ? ` · ${escapeHtml(item.currency)}` : ''}</span>`
        : '';
      return `
        <button type="button" class="ac-item${active}" role="option" id="ac-opt-${idx}" aria-selected="${idx === state.activeSuggestionIdx}" data-ac-idx="${idx}">
          ${renderMicroLogoHtml(item.symbol, 'sm')}
          <span class="ac-body">
            <span class="ac-top">
              <span class="country-flag" aria-hidden="true">${countryFlag(item.country)}</span>
              <span class="ac-sym">${highlightMatch(item.symbol, query)}</span>
              ${exchBadge}
              ${item.isEtf ? `<span class="ac-sp-badge">ETF</span>` : ''}
              ${item.inPortfolio ? `<span class="ac-held-badge">Held</span>` : ''}
            </span>
            <span class="ac-name">${highlightMatch(item.name, query)}</span>
          </span>
          <span class="ac-sector">${escapeHtml(item.sector)}</span>
        </button>
      `;
    })
    .join('');
}

async function selectStockForComposer(
  symbolOrSuggestion: string | SearchSuggestion,
  preferredMode?: PositionActionMode
): Promise<void> {
  const held = getHeldSymbolsSet();
  let suggestion: SearchSuggestion;
  if (typeof symbolOrSuggestion === 'string') {
    const rawSym = symbolOrSuggestion.trim().toUpperCase();
    // Preserve exchange suffixes (.TO, .V, .NE, .L, .AX) while normalizing US class-share dots (BRK.B -> BRK-B)
    const sym = /\.(TO|V|NE|L|AX|PA|DE)$/.test(rawSym) ? rawSym : rawSym.replace(/\./g, '-');
    const existing = state.holdings.find((h) => h.symbol === sym);
    const cat = CATALOG_BY_SYMBOL.get(sym);
    const isTsx = Boolean(cat?.isTsx) || /\.(TO|V|NE)$/.test(sym);
    suggestion = {
      symbol: sym,
      name: existing?.name || cat?.name || sym,
      sector: existing?.sector || cat?.sector || 'Other',
      industry: existing?.industry || cat?.industry || 'General',
      country: existing?.country || cat?.country || (isTsx ? 'CA' : 'US'),
      exchange: existing?.exchange || cat?.exchange || (isTsx ? 'TSX' : undefined),
      currency: existing?.currency || cat?.currency || inferCurrency(sym),
      isSp500: Boolean(cat?.isSp500),
      isTsx,
      isEtf: Boolean(cat?.isEtf),
      dualSymbol: cat?.dualSymbol,
      source: 'catalog',
      inPortfolio: held.has(sym)
    };
  } else {
    suggestion = symbolOrSuggestion;
  }

  state.selectedSuggestion = suggestion;
  state.selectedQuote = state.quotes.get(suggestion.symbol) ?? null;
  state.dropdownOpen = false;

  const searchInput = $<HTMLInputElement>('in-stock-search');
  searchInput.value = `${suggestion.symbol} — ${suggestion.name}`;
  $('autocomplete-list').hidden = true;
  $('prefill-hint').hidden = true;
  $('btn-search-clear').hidden = false;

  const existing = state.holdings.find((h) => h.symbol === suggestion.symbol);
  if (preferredMode) {
    setComposerMode(preferredMode);
  } else {
    setComposerMode('add');
  }

  // Pre-fill existing avgCost in Set Exact mode for ergonomic editing
  if (state.composerMode === 'set' && existing) {
    $<HTMLInputElement>('in-shares').value = String(existing.shares);
    $<HTMLInputElement>('in-cost').value = existing.avgCost !== null ? String(existing.avgCost) : '';
  } else {
    $<HTMLInputElement>('in-shares').value = '';
    if (state.composerMode === 'add' && state.selectedQuote) {
      $<HTMLInputElement>('in-cost').placeholder = `Live: ${state.selectedQuote.price.toFixed(2)} (optional)`;
    }
  }

  renderSelectedStockBanner();
  renderComposerPreview();
  window.setTimeout(() => $<HTMLInputElement>('in-shares').focus(), 20);

  // Fetch fresh live quote for the selected ticker immediately
  try {
    const res = await fetchLiveQuotes([suggestion.symbol]);
    const q = res.quotes[0];
    if (q && state.selectedSuggestion?.symbol === suggestion.symbol) {
      state.quotes.set(q.symbol.toUpperCase(), q);
      saveCachedQuotes(state.quotes);
      state.selectedQuote = q;
      if (suggestion.name === suggestion.symbol && q.name) {
        state.selectedSuggestion = { ...suggestion, name: q.name, exchange: q.exchange };
      }
      renderSelectedStockBanner();
      renderComposerPreview();
    }
  } catch {
    // Offline fallback handled cleanly in banner
  }
}

function setComposerMode(mode: PositionActionMode): void {
  state.composerMode = mode;
  document.querySelectorAll<HTMLButtonElement>('[data-pos-mode]').forEach((btn) => {
    const active = btn.dataset.posMode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  const sharesLabel = $('label-shares');
  const costGroup = $('cost-field-group');
  const pillsContainer = $('shares-quick-pills');

  if (mode === 'add') {
    sharesLabel.textContent = 'Shares to add';
    costGroup.hidden = false;
    pillsContainer.innerHTML = [1, 5, 10, 25, 50, 100]
      .map((n) => `<button type="button" class="micro-pill" data-quick-qty="${n}">+${n}</button>`)
      .join('');
  } else if (mode === 'subtract') {
    sharesLabel.textContent = 'Shares to subtract';
    costGroup.hidden = true;
    pillsContainer.innerHTML = [
      ['1', '−1'],
      ['5', '−5'],
      ['10', '−10'],
      ['25%', '−25%'],
      ['50%', '−50%'],
      ['100%', 'All']
    ]
      .map(([v, lbl]) => `<button type="button" class="micro-pill" data-quick-sub="${v}">${lbl}</button>`)
      .join('');
  } else {
    sharesLabel.textContent = 'Exact shares held';
    costGroup.hidden = false;
    pillsContainer.innerHTML = [10, 25, 50, 100, 250]
      .map((n) => `<button type="button" class="micro-pill" data-quick-qty="${n}">${n}</button>`)
      .join('');
    const existing = state.selectedSuggestion
      ? state.holdings.find((h) => h.symbol === state.selectedSuggestion!.symbol)
      : null;
    if (existing && !$<HTMLInputElement>('in-shares').value) {
      $<HTMLInputElement>('in-shares').value = String(existing.shares);
      if (existing.avgCost !== null) $<HTMLInputElement>('in-cost').value = String(existing.avgCost);
    }
  }

  renderComposerPreview();
}

function renderSelectedStockBanner(): void {
  const banner = $('selected-stock-banner');
  const note = $('existing-holding-note');
  const sel = state.selectedSuggestion;

  if (!sel) {
    banner.hidden = true;
    note.hidden = true;
    return;
  }

  banner.hidden = false;
  $('selected-logo-slot').innerHTML = renderMicroLogoHtml(sel.symbol, 'md');
  $('selected-flag').innerHTML = countryFlag(sel.country);
  $('selected-symbol').textContent = sel.symbol;
  $('selected-name').textContent = sel.name;
  const q = state.selectedQuote ?? state.quotes.get(sel.symbol) ?? null;
  const selCur = q?.currency || sel.currency || inferCurrency(sel.symbol);
  const exchTag = sel.exchange ? `${sel.exchange} · ${selCur}` : selCur;
  $('selected-sector').textContent = `${exchTag} · ${sel.sector}${sel.industry && sel.industry !== sel.sector ? ` · ${sel.industry}` : ''}`;
  $('selected-pe-slot').innerHTML = renderPeBubbleHtml(q?.trailingPE ?? null, sel.sector, sel.industry, true);

  if (q && q.price > 0) {
    $('selected-price').textContent = `${formatPrice(q.price, selCur)} ${selCur}`;
    const chgEl = $('selected-change');
    chgEl.textContent = `${formatSignedMoney(q.dayChange, selCur)} (${formatSignedPercent(q.dayChangePercent)}) today`;
    chgEl.className = `selected-change ${q.dayChange >= 0 ? 'is-up' : 'is-down'}`;
  } else {
    $('selected-price').textContent = '—';
    $('selected-change').textContent = `Trades in ${selCur} · Live quote pending`;
    $('selected-change').className = 'selected-change';
  }

  const existing = state.holdings.find((h) => h.symbol === sel.symbol);
  if (existing) {
    const val = (q?.price ?? existing.manualPrice ?? existing.avgCost ?? 0) * existing.shares;
    note.hidden = false;
    note.innerHTML = `Currently in portfolio: <strong>${formatShares(existing.shares)} shares</strong>${existing.avgCost !== null ? ` · Avg cost <strong>${formatAvgCost(existing.avgCost, selCur)}</strong>` : ''}${val > 0 ? ` · Value <strong>${formatMoney(val, selCur)} ${selCur}</strong>` : ''}`;
  } else {
    note.hidden = true;
  }
}

function computeComposerAvgCost(shares: number): number | null {
  const rawCost = parseNumericInput($<HTMLInputElement>('in-cost').value);
  if (!Number.isFinite(rawCost) || rawCost <= 0) return null;
  if (state.costEntryMode === 'total') {
    return shares > 0 ? rawCost / shares : null;
  }
  return rawCost;
}

function renderComposerPreview(): void {
  const preview = $('composer-preview');
  const submitBtn = $<HTMLButtonElement>('btn-submit-position');
  const sel = state.selectedSuggestion;

  submitBtn.classList.toggle('is-subtract', state.composerMode === 'subtract');

  if (!sel) {
    preview.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Select a Stock Above';
    return;
  }

  const existing = state.holdings.find((h) => h.symbol === sel.symbol);
  const sharesInput = parseNumericInput($<HTMLInputElement>('in-shares').value);
  const validShares = Number.isFinite(sharesInput) && sharesInput > 0;
  const livePrice = state.selectedQuote?.price ?? state.quotes.get(sel.symbol)?.price ?? existing?.manualPrice ?? 0;

  if (state.composerMode === 'subtract' && !existing) {
    preview.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = `${sel.symbol} is not in your portfolio`;
    return;
  }

  if (!validShares && state.composerMode !== 'set') {
    preview.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent =
      state.composerMode === 'add'
        ? `Enter Shares to Add (${sel.symbol})`
        : `Enter Shares to Subtract (${sel.symbol})`;
    return;
  }

  const sharesVal = validShares ? sharesInput : 0;
  const avgCostVal = state.composerMode === 'subtract' ? null : computeComposerAvgCost(sharesVal);
  const simulated = mutateHoldings(state.holdings, {
    symbol: sel.symbol,
    name: sel.name,
    shares: sharesVal,
    avgCost: avgCostVal,
    mode: state.composerMode,
    sector: sel.sector,
    industry: sel.industry,
    country: sel.country,
    exchange: sel.exchange
  });

  const nextHolding = simulated.holdings.find((h) => h.symbol === sel.symbol);
  const resultingShares = nextHolding?.shares ?? 0;
  const resultingAvg = nextHolding?.avgCost ?? null;
  const selCur = state.selectedQuote?.currency || sel.currency || inferCurrency(sel.symbol);
  const estVal = resultingShares * (livePrice || resultingAvg || 0);

  preview.hidden = false;
  $('prev-qty').textContent = resultingShares > 0 ? `${formatShares(resultingShares)} sh` : 'Removed (0)';
  $('prev-avg').textContent = formatAvgCost(resultingAvg, selCur);
  $('prev-val').textContent = resultingShares > 0 ? `${formatMoney(estVal, selCur)} ${selCur}` : '$0.00';

  submitBtn.disabled = false;
  if (state.composerMode === 'add') {
    submitBtn.textContent = existing
      ? `Add +${formatShares(sharesVal)} Shares to ${sel.symbol}`
      : `Add ${formatShares(sharesVal)} Shares of ${sel.symbol}`;
  } else if (state.composerMode === 'subtract') {
    submitBtn.textContent =
      resultingShares <= 0
        ? `Remove All ${sel.symbol} Shares`
        : `Subtract −${formatShares(sharesVal)} Shares of ${sel.symbol}`;
  } else {
    submitBtn.textContent =
      resultingShares <= 0
        ? `Remove ${sel.symbol} Position`
        : `Set ${sel.symbol} to ${formatShares(sharesVal)} Shares`;
  }
}

function renderDeskList(): void {
  const summary = getCurrentSummary();
  $('desk-count').textContent = String(summary.holdingCount);
  $('desk-total-pill').textContent = `${formatMoney(summary.totalMarketValue, summary.displayCurrency)} ${summary.displayCurrency}`;

  const list = $('desk-list');
  if (summary.rows.length === 0) {
    list.innerHTML = `<div class="desk-empty">No stocks tracked yet. Use the search box on the left to add any US (S&amp;P 500) or Canadian (TSX .TO / dual-listed) stock or ETF.</div>`;
    return;
  }

  list.innerHTML = summary.rows
    .map((r) => {
      const sym = r.holding.symbol;
      const cur = r.nativeCurrency;
      const pe = r.peBubble;
      return `
        <div class="desk-row" data-desk-sym="${escapeHtml(sym)}">
          <div class="desk-row-left">
            ${renderMicroLogoHtml(sym, 'sm')}
            <div class="desk-row-info">
              <div class="desk-row-sym-line">
                <span class="country-flag" aria-hidden="true">${countryFlag(r.holding.country)}</span>
                <span class="desk-row-sym">${escapeHtml(sym)}</span>
                <span class="cur-pill${cur === 'CAD' ? ' is-cad' : ''}">${escapeHtml(cur)}</span>
                <span class="pe-bubble pe-bubble-sm" style="background:${pe.bgColor};border-color:${pe.borderColor};color:${pe.textColor}">${escapeHtml(pe.label)}</span>
              </div>
              <div class="desk-row-sub">
                ${formatMoney(r.marketValue, cur)} · ${formatPrice(r.price, cur)}${r.holding.avgCost !== null ? ` · Avg ${formatAvgCost(r.holding.avgCost, cur)}` : ''}
              </div>
            </div>
          </div>
          <div class="desk-row-controls">
            <div class="desk-qty-stepper" aria-label="Quick adjust ${escapeHtml(sym)} shares">
              <button type="button" class="step-btn" data-desk-step="-1" data-sym="${escapeHtml(sym)}" title="Subtract 1 share">−</button>
              <span class="step-qty">${formatShares(r.holding.shares)}</span>
              <button type="button" class="step-btn" data-desk-step="1" data-sym="${escapeHtml(sym)}" title="Add 1 share">+</button>
            </div>
            <button type="button" class="desk-icon-btn" data-desk-edit="${escapeHtml(sym)}" title="Edit or subtract ${escapeHtml(sym)} in composer">✎</button>
            <button type="button" class="desk-icon-btn is-remove" data-desk-remove="${escapeHtml(sym)}" title="Remove ${escapeHtml(sym)} from portfolio">×</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderAll(flashPriceTicks = false): void {
  renderPortfolioScreen(flashPriceTicks);
  if (state.screen === 'manage') {
    renderSelectedStockBanner();
    renderComposerPreview();
    renderDeskList();
  }
}

function syncCostModeLabels(): void {
  const isTotal = state.costEntryMode === 'total';
  $('label-cost').innerHTML = isTotal
    ? 'Total amount invested <span class="opt-tag">(optional)</span>'
    : 'Average cost per share <span class="opt-tag">(optional)</span>';
  $('btn-cost-mode-toggle').textContent = isTotal ? 'Enter per-share' : 'Enter total $';
  $<HTMLInputElement>('in-cost').placeholder = isTotal ? 'e.g. 5,000.00' : 'e.g. 220.50 (or leave blank)';
}

/* =========================================================================
   Event Binding
   ========================================================================= */

function bindEvents(): void {
  // Display Currency Switch (USD <-> CAD)
  document.querySelectorAll<HTMLButtonElement>('[data-display-cur]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cur = btn.dataset.displayCur as DisplayCurrency;
      if (cur !== 'USD' && cur !== 'CAD') return;
      state.displayCurrency = cur;
      saveUiPrefs();
      renderAll();
      showToast(`Portfolio totals switched to ${cur}.`);
    });
  });

  // Screen Switcher
  document.querySelectorAll<HTMLButtonElement>('[data-screen]').forEach((btn) => {
    btn.addEventListener('click', () => switchScreen(btn.dataset.screen as ScreenMode));
  });

  $('btn-hero-manage').addEventListener('click', () => switchScreen('manage'));
  $('btn-table-add').addEventListener('click', () => switchScreen('manage'));
  $('btn-empty-add').addEventListener('click', () => switchScreen('manage'));
  $('btn-back-portfolio').addEventListener('click', () => switchScreen('portfolio'));

  // Auto-Refresh 30s Switch
  const autoToggle = $<HTMLInputElement>('toggle-auto-refresh');
  autoToggle.checked = state.autoRefresh;
  autoToggle.addEventListener('change', () => {
    state.autoRefresh = autoToggle.checked;
    state.countdown = AUTO_REFRESH_SECONDS;
    try {
      localStorage.setItem(AUTO_REFRESH_STORAGE_KEY, state.autoRefresh ? '1' : '0');
    } catch {
      // ignore
    }
    updateFeedStatusUI();
    showToast(state.autoRefresh ? 'Auto-refresh enabled (every 30s).' : 'Auto-refresh paused.');
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.autoRefresh && state.holdings.length > 0) {
      if (!state.lastUpdatedAt || Date.now() - state.lastUpdatedAt > 28_000) {
        void refreshPortfolioQuotes(false);
      }
    }
  });

  // Portfolio Filter & Sector Allocation Filter
  $<HTMLInputElement>('in-portfolio-filter').addEventListener('input', (e) => {
    state.filterQuery = (e.target as HTMLInputElement).value;
    renderPortfolioScreen();
  });

  $('allocation-card').addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-sector-filter]');
    if (!target) return;
    const sec = target.dataset.sectorFilter || null;
    state.sectorFilter = state.sectorFilter === sec ? null : sec;
    renderPortfolioScreen();
  });

  $('btn-clear-sector').addEventListener('click', () => {
    state.sectorFilter = null;
    renderPortfolioScreen();
  });

  // Sortable Table Headers (Desktop) & Mobile Sort Bar
  document.querySelectorAll<HTMLButtonElement>('.sort-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = btn.dataset.sort as SortColumn;
      if (state.sortBy === col) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortBy = col;
        state.sortDir = col === 'symbol' ? 'asc' : 'desc';
      }
      saveUiPrefs();
      renderPortfolioScreen();
    });
  });

  const mobileSortWrap = $('mobile-sort-menu-wrap');
  const mobileSortBtn = $('btn-mobile-sort');
  const mobileSortPopover = $('mobile-sort-popover');

  const setMobileSortOpen = (open: boolean) => {
    mobileSortWrap.classList.toggle('is-open', open);
    mobileSortPopover.hidden = !open;
    mobileSortBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  mobileSortBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMobileSortOpen(mobileSortPopover.hidden);
  });

  mobileSortPopover.addEventListener('click', (e) => {
    const opt = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mobile-sort]');
    if (!opt || !opt.dataset.mobileSort) return;
    const col = opt.dataset.mobileSort as SortColumn;
    if (state.sortBy === col) {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortBy = col;
      state.sortDir = col === 'symbol' ? 'asc' : 'desc';
    }
    setMobileSortOpen(false);
    saveUiPrefs();
    renderPortfolioScreen();
  });

  document.addEventListener('click', (e) => {
    if (!mobileSortWrap.contains(e.target as Node)) {
      setMobileSortOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setMobileSortOpen(false);
    }
  });

  $('btn-mobile-sort-dir').addEventListener('click', () => {
    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    saveUiPrefs();
    renderPortfolioScreen();
  });

  // Holdings Table Row Click (Expand/Collapse) & Expanded Drawer Controls
  $('holdings-tbody').addEventListener('click', (e) => {
    const target = e.target as HTMLElement;

    const rangeBtn = target.closest<HTMLButtonElement>('[data-chart-range]');
    if (rangeBtn && state.expandedSymbol) {
      state.expandedRange = rangeBtn.dataset.chartRange as ChartRange;
      saveUiPrefs();
      void loadExpandedChart(state.expandedSymbol, state.expandedRange);
      return;
    }

    const styleBtn = target.closest<HTMLButtonElement>('[data-chart-style]');
    if (styleBtn && state.expandedSymbol) {
      state.expandedChartStyle = styleBtn.dataset.chartStyle as ChartStyle;
      saveUiPrefs();
      renderPortfolioScreen();
      return;
    }

    const tabBtn = target.closest<HTMLButtonElement>('[data-info-tab]');
    if (tabBtn) {
      state.expandedInfoTab = tabBtn.dataset.infoTab as 'quote' | 'fundamentals';
      renderPortfolioScreen();
      return;
    }

    const adjustBtn = target.closest<HTMLButtonElement>('[data-drawer-adjust]');
    if (adjustBtn) {
      switchScreen('manage', adjustBtn.dataset.drawerAdjust, 'set');
      return;
    }

    if (target.closest('[data-drawer-close]')) {
      state.expandedSymbol = null;
      destroyExpandedChart();
      renderPortfolioScreen();
      return;
    }

    const rowEl = target.closest<HTMLTableRowElement>('tr.holding-row');
    if (rowEl && rowEl.dataset.symbol) {
      void toggleExpandSymbol(rowEl.dataset.symbol);
    }
  });

  $('holdings-tbody').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const rowEl = (e.target as HTMLElement).closest<HTMLTableRowElement>('tr.holding-row');
    if (rowEl && rowEl.dataset.symbol) {
      e.preventDefault();
      void toggleExpandSymbol(rowEl.dataset.symbol);
    }
  });

  // CSV Export
  $('btn-csv').addEventListener('click', () => {
    const summary = getCurrentSummary();
    if (summary.holdingCount === 0) {
      showToast('No holdings to export.');
      return;
    }
    const csv = exportPortfolioCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `true-stock-tracker-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported portfolio CSV.');
  });

  // Sample Portfolio Buttons
  const loadSample = () => {
    state.holdings = createSamplePortfolio();
    saveHoldingsToStorage(state.holdings);
    state.expandedSymbol = null;
    state.sectorFilter = null;
    renderAll();
    void refreshPortfolioQuotes(false);
    showToast('Loaded sample portfolio of 10 equities & ETFs.');
  };
  $('btn-empty-sample').addEventListener('click', loadSample);
  $('btn-load-sample').addEventListener('click', loadSample);

  $('btn-clear-all').addEventListener('click', () => {
    if (state.holdings.length === 0) return;
    state.holdings = [];
    saveHoldingsToStorage(state.holdings);
    state.expandedSymbol = null;
    state.sectorFilter = null;
    renderAll();
    showToast('Cleared all tracked positions.');
  });

  // ================= SCREEN 2: AUTOCOMPLETE & COMPOSER =================

  const searchInput = $<HTMLInputElement>('in-stock-search');

  searchInput.addEventListener('focus', () => {
    const val = searchInput.value;
    // If input currently holds "AAPL — Apple Inc.", show clean suggestions on focus without erasing until typed
    const queryForList = state.selectedSuggestion && val.startsWith(`${state.selectedSuggestion.symbol} —`) ? '' : val;
    updateAutocomplete(queryForList, true);
  });

  const onSearchChange = () => {
    const q = searchInput.value;
    if (state.selectedSuggestion && !q.toUpperCase().startsWith(state.selectedSuggestion.symbol)) {
      state.selectedSuggestion = null;
      state.selectedQuote = null;
      renderSelectedStockBanner();
      renderComposerPreview();
    }
    updateAutocomplete(q, true);
  };
  searchInput.addEventListener('input', onSearchChange);
  searchInput.addEventListener('change', onSearchChange);

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!state.dropdownOpen) updateAutocomplete(searchInput.value, true);
      if (state.suggestions.length > 0) {
        state.activeSuggestionIdx = (state.activeSuggestionIdx + 1) % state.suggestions.length;
        renderAutocompleteDropdown(searchInput.value);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (state.suggestions.length > 0) {
        state.activeSuggestionIdx =
          (state.activeSuggestionIdx - 1 + state.suggestions.length) % state.suggestions.length;
        renderAutocompleteDropdown(searchInput.value);
      }
    } else if (e.key === 'Tab' && state.suggestions.length > 0 && state.dropdownOpen) {
      e.preventDefault();
      const pick = state.suggestions[Math.max(0, state.activeSuggestionIdx)];
      if (pick) void selectStockForComposer(pick);
    } else if (e.key === 'Enter' && state.dropdownOpen) {
      e.preventDefault();
      const pick = state.suggestions[Math.max(0, state.activeSuggestionIdx)];
      if (pick) {
        void selectStockForComposer(pick);
      } else if (searchInput.value.trim()) {
        // Direct custom ticker lookup (e.g. any obscure global Yahoo ticker)
        void selectStockForComposer(searchInput.value.trim().split(/\s+/)[0]);
      }
    } else if (e.key === 'Escape') {
      state.dropdownOpen = false;
      $('autocomplete-list').hidden = true;
    }
  });

  $('autocomplete-list').addEventListener('mousedown', (e) => {
    // Use mousedown so selection happens before input blur
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ac-idx]');
    if (!btn) return;
    e.preventDefault();
    const item = state.suggestions[Number(btn.dataset.acIdx)];
    if (item) void selectStockForComposer(item);
  });

  $('prefill-hint').addEventListener('click', () => {
    const pick = state.suggestions[0];
    if (pick) void selectStockForComposer(pick);
  });

  document.addEventListener('click', (e) => {
    if (!$('autocomplete-shell').contains(e.target as Node)) {
      state.dropdownOpen = false;
      $('autocomplete-list').hidden = true;
    }
  });

  $('btn-search-clear').addEventListener('click', () => {
    searchInput.value = '';
    state.selectedSuggestion = null;
    state.selectedQuote = null;
    renderSelectedStockBanner();
    renderComposerPreview();
    updateAutocomplete('', true);
    searchInput.focus();
  });

  // Quick S&P 500 Pick Pills
  document.querySelectorAll<HTMLButtonElement>('[data-quick-sym]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.quickSym) void selectStockForComposer(btn.dataset.quickSym);
    });
  });

  // Composer Mode Switcher (Add / Subtract / Set)
  document.querySelectorAll<HTMLButtonElement>('[data-pos-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setComposerMode(btn.dataset.posMode as PositionActionMode);
    });
  });

  // Quick Share Quantity Pills
  $('shares-quick-pills').addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const qtyBtn = target.closest<HTMLButtonElement>('[data-quick-qty]');
    if (qtyBtn) {
      const n = Number(qtyBtn.dataset.quickQty);
      const cur = parseNumericInput($<HTMLInputElement>('in-shares').value);
      const nextVal = state.composerMode === 'add' && Number.isFinite(cur) && cur > 0 ? cur + n : n;
      $<HTMLInputElement>('in-shares').value = String(nextVal);
      renderComposerPreview();
      return;
    }
    const subBtn = target.closest<HTMLButtonElement>('[data-quick-sub]');
    if (subBtn && state.selectedSuggestion) {
      const existing = state.holdings.find((h) => h.symbol === state.selectedSuggestion!.symbol);
      const raw = subBtn.dataset.quickSub || '';
      if (raw.endsWith('%')) {
        if (!existing) return;
        const pct = Number(raw.replace('%', '')) / 100;
        const amt = Math.round(existing.shares * pct * 10000) / 10000;
        $<HTMLInputElement>('in-shares').value = String(amt);
      } else {
        const n = Number(raw);
        const cur = parseNumericInput($<HTMLInputElement>('in-shares').value);
        const nextVal = Number.isFinite(cur) && cur > 0 ? cur + n : n;
        $<HTMLInputElement>('in-shares').value = String(existing ? Math.min(existing.shares, nextVal) : nextVal);
      }
      renderComposerPreview();
    }
  });

  // Cost Basis Mode Toggle (Per Share vs Total Book Cost) & Use Live Price
  $('btn-cost-mode-toggle').addEventListener('click', () => {
    state.costEntryMode = state.costEntryMode === 'perShare' ? 'total' : 'perShare';
    syncCostModeLabels();
    saveUiPrefs();
    renderComposerPreview();
  });

  $('btn-fill-live-price').addEventListener('click', () => {
    const sel = state.selectedSuggestion;
    const q = sel ? state.selectedQuote ?? state.quotes.get(sel.symbol) : null;
    if (!q || q.price <= 0) {
      showToast('No live price available yet for this ticker.');
      return;
    }
    const shares = parseNumericInput($<HTMLInputElement>('in-shares').value);
    if (state.costEntryMode === 'total' && Number.isFinite(shares) && shares > 0) {
      $<HTMLInputElement>('in-cost').value = (q.price * shares).toFixed(2);
    } else {
      state.costEntryMode = 'perShare';
      syncCostModeLabels();
      saveUiPrefs();
      $<HTMLInputElement>('in-cost').value = q.price.toFixed(2);
    }
    renderComposerPreview();
  });

  $<HTMLInputElement>('in-shares').addEventListener('input', renderComposerPreview);
  $<HTMLInputElement>('in-cost').addEventListener('input', renderComposerPreview);

  // Composer Form Submit
  $('position-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const sel = state.selectedSuggestion;
    if (!sel) return;

    const sharesVal = parseNumericInput($<HTMLInputElement>('in-shares').value);
    const cleanShares = Number.isFinite(sharesVal) ? sharesVal : 0;
    const avgCostVal = state.composerMode === 'subtract' ? null : computeComposerAvgCost(cleanShares);

    const res = mutateHoldings(state.holdings, {
      symbol: sel.symbol,
      name: sel.name,
      assetType: inferAssetType({ isEtf: sel.isEtf, sector: sel.sector, name: sel.name }),
      currency: state.selectedQuote?.currency || sel.currency || inferCurrency(sel.symbol),
      shares: cleanShares,
      avgCost: avgCostVal,
      mode: state.composerMode,
      sector: sel.sector,
      industry: sel.industry,
      country: sel.country,
      exchange: sel.exchange,
      manualPrice: state.selectedQuote?.price
    });

    if (res.action === 'noop') return;

    state.holdings = res.holdings;
    saveHoldingsToStorage(state.holdings);

    if (res.action === 'removed' && state.expandedSymbol === sel.symbol) {
      state.expandedSymbol = null;
    }

    const verb =
      res.action === 'added'
        ? `Added ${formatShares(res.resultingShares)} shares of ${sel.symbol}.`
        : res.action === 'increased'
        ? `Increased ${sel.symbol} to ${formatShares(res.resultingShares)} shares.`
        : res.action === 'decreased'
        ? `Reduced ${sel.symbol} to ${formatShares(res.resultingShares)} shares.`
        : res.action === 'updated'
        ? `Updated ${sel.symbol} to ${formatShares(res.resultingShares)} shares.`
        : `Removed ${sel.symbol} from portfolio.`;

    showToast(verb);
    $<HTMLInputElement>('in-shares').value = '';
    $<HTMLInputElement>('in-cost').value = '';
    renderAll();
    void refreshPortfolioQuotes(false);
  });

  // Active Holdings Desk Steppers, Edit & Remove
  $('desk-list').addEventListener('click', (e) => {
    const target = e.target as HTMLElement;

    const stepBtn = target.closest<HTMLButtonElement>('[data-desk-step]');
    if (stepBtn && stepBtn.dataset.sym) {
      const sym = stepBtn.dataset.sym;
      const delta = Number(stepBtn.dataset.deskStep);
      const existing = state.holdings.find((h) => h.symbol === sym);
      if (!existing) return;
      const res = mutateHoldings(state.holdings, {
        symbol: sym,
        shares: Math.abs(delta),
        avgCost: existing.avgCost,
        mode: delta > 0 ? 'add' : 'subtract'
      });
      state.holdings = res.holdings;
      saveHoldingsToStorage(state.holdings);
      renderAll();
      return;
    }

    const editBtn = target.closest<HTMLButtonElement>('[data-desk-edit]');
    if (editBtn && editBtn.dataset.deskEdit) {
      void selectStockForComposer(editBtn.dataset.deskEdit, 'set');
      return;
    }

    const remBtn = target.closest<HTMLButtonElement>('[data-desk-remove]');
    if (remBtn && remBtn.dataset.deskRemove) {
      const sym = remBtn.dataset.deskRemove;
      state.holdings = removeHolding(state.holdings, sym);
      saveHoldingsToStorage(state.holdings);
      if (state.expandedSymbol === sym) state.expandedSymbol = null;
      renderAll();
      showToast(`Removed ${sym} from portfolio.`);
    }
  });

  // Optional Data Source Config Drawer
  $('btn-open-settings').addEventListener('click', () => {
    const drawer = $('datasource-drawer');
    drawer.hidden = !drawer.hidden;
    if (!drawer.hidden) {
      $<HTMLInputElement>('in-api-base').value = getApiBase();
    }
  });

  $('btn-close-settings').addEventListener('click', () => {
    $('datasource-drawer').hidden = true;
  });

  $('btn-save-api-base').addEventListener('click', () => {
    const val = $<HTMLInputElement>('in-api-base').value;
    setApiBaseOverride(val);
    $('datasource-drawer').hidden = true;
    showToast(val.trim() ? 'Saved custom market proxy URL.' : 'Reset to local market proxy.');
    void refreshPortfolioQuotes(true);
  });
}

/* =========================================================================
   Bootstrap
   ========================================================================= */

function init(): void {
  $('catalog-count-pill').textContent = `${SP500_COUNT} US · ${CANADIAN_COUNT} CA · Global`;
  bindLogoErrorFallback();
  setupHeaderControls();

  // Restore user preferences (auto-refresh, sort order, chart style/range, cost entry mode, display currency)
  try {
    const savedAuto = localStorage.getItem(AUTO_REFRESH_STORAGE_KEY);
    if (savedAuto === '0') state.autoRefresh = false;
  } catch {
    // ignore
  }
  const prefs = loadUiPrefs();
  if (prefs.sortBy) state.sortBy = prefs.sortBy;
  if (prefs.sortDir) state.sortDir = prefs.sortDir;
  if (prefs.expandedRange) state.expandedRange = prefs.expandedRange;
  if (prefs.expandedChartStyle) state.expandedChartStyle = prefs.expandedChartStyle;
  if (prefs.costEntryMode) state.costEntryMode = prefs.costEntryMode;
  if (prefs.displayCurrency === 'USD' || prefs.displayCurrency === 'CAD') {
    state.displayCurrency = prefs.displayCurrency;
  }

  // Load cached quotes & USD/CAD FX rate immediately for zero-latency first paint
  state.quotes = loadCachedQuotes();
  state.usdToCadRate = loadCachedUsdCadRate();

  // Priority: URL shared portfolio hash -> LocalStorage -> Empty Portfolio on first launch
  const fromHash = decodePortfolioHash(window.location.hash);
  if (fromHash && fromHash.length > 0) {
    state.holdings = fromHash;
    saveHoldingsToStorage(state.holdings);
    showToast(`Loaded shared portfolio (${fromHash.length} holdings).`);
  } else {
    const stored = loadHoldingsFromStorage();
    state.holdings = stored !== null ? stored : [];
  }

  // Keep open tabs synchronized if user edits portfolio in another tab on the same device
  window.addEventListener('storage', (ev) => {
    if (ev.key === HOLDINGS_STORAGE_KEY) {
      const updated = loadHoldingsFromStorage();
      if (updated !== null) {
        state.holdings = updated;
        renderAll();
        void refreshPortfolioQuotes(false);
      }
    }
  });

  setComposerMode('add');
  syncCostModeLabels();
  bindEvents();
  updateFeedStatusUI();
  renderAll();
  startAutoRefreshClock();

  // Immediately fetch live prices on launch if portfolio has holdings
  if (state.holdings.length > 0) {
    void refreshPortfolioQuotes(false);
  }
}

init();
