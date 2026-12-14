/**
 * True Stock Tracker — Market Data Transport (Yahoo Finance via Vite/Worker proxy + resilient caching)
 */

import type {
  AnalystConsensus,
  ChartPoint,
  ChartRange,
  SearchSuggestion,
  StockChartSeries,
  StockDetail,
  StockQuote
} from './types.js';
import { CATALOG_BY_SYMBOL } from '../data/stock-catalog.js';

const QUOTE_CACHE_KEY = 'truestock:quoteCache:v1';
const FX_CACHE_KEY = 'truestock:fxUsdCad:v1';
const API_BASE_KEY = 'truestock:apiBase';

export const DEFAULT_USD_CAD_RATE = 1.4;
export const FX_SYMBOL_USDCAD = 'USDCAD=X';

export function loadCachedUsdCadRate(): number {
  try {
    const raw = localStorage.getItem(FX_CACHE_KEY);
    if (!raw) return DEFAULT_USD_CAD_RATE;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0.8 && val < 2.2 ? val : DEFAULT_USD_CAD_RATE;
  } catch {
    return DEFAULT_USD_CAD_RATE;
  }
}

export function saveCachedUsdCadRate(rate: number): void {
  if (!Number.isFinite(rate) || rate <= 0.8 || rate >= 2.2) return;
  try {
    localStorage.setItem(FX_CACHE_KEY, rate.toFixed(5));
  } catch {
    // ignore
  }
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const chartCache = new Map<string, CacheEntry<StockChartSeries>>();
const detailCache = new Map<string, CacheEntry<StockDetail>>();

export function getApiBase(): string {
  try {
    const override = localStorage.getItem(API_BASE_KEY);
    if (override && override.trim()) {
      return override.trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore storage errors
  }
  const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_MARKET_API_BASE;
  return envBase ? envBase.trim().replace(/\/+$/, '') : '';
}

export function setApiBaseOverride(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(API_BASE_KEY, clean);
    } else {
      localStorage.removeItem(API_BASE_KEY);
    }
  } catch {
    // ignore
  }
}

export function loadCachedQuotes(): Map<string, StockQuote> {
  const map = new Map<string, StockQuote>();
  try {
    const raw = localStorage.getItem(QUOTE_CACHE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, StockQuote>;
    for (const [sym, q] of Object.entries(parsed)) {
      if (q && typeof q.price === 'number' && Number.isFinite(q.price) && q.price > 0) {
        map.set(sym.toUpperCase(), q);
      }
    }
  } catch {
    // ignore malformed cache
  }
  return map;
}

export function saveCachedQuotes(quotes: Map<string, StockQuote>): void {
  try {
    const obj: Record<string, StockQuote> = {};
    for (const [sym, q] of quotes.entries()) {
      obj[sym] = q;
    }
    localStorage.setItem(QUOTE_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

function numOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object' && 'raw' in v) {
    const raw = (v as { raw?: unknown }).raw;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  }
  return null;
}

function normalizeDividendYield(raw: number | null): number | null {
  if (raw === null || raw <= 0) return null;
  // Yahoo v7 sometimes sends 0.33 (percent) or 0.0033 (decimal); v10 sends 0.0033 (decimal)
  // For stocks/ETFs, yields are realistically 0.05% .. 25%. If < 0.25 assume decimal -> * 100.
  // Wait: Yahoo v7 trailingAnnualDividendYield is decimal (e.g., 0.0033), whereas dividendYield in v7 can be 0.33 (%).
  // We handle each field explicitly where read.
  return raw;
}

function parseV7Quote(raw: Record<string, unknown>, now: number): StockQuote | null {
  const symbol = String(raw.symbol || '').toUpperCase();
  const price = numOrNull(raw.regularMarketPrice);
  if (!symbol || price === null || price <= 0) return null;

  const catalog = CATALOG_BY_SYMBOL.get(symbol);
  const prevClose = numOrNull(raw.regularMarketPreviousClose);
  const change =
    numOrNull(raw.regularMarketChange) ??
    (prevClose !== null ? price - prevClose : 0);
  const changePct =
    numOrNull(raw.regularMarketChangePercent) ??
    (prevClose && prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0);

  // Yahoo v7 trailingAnnualDividendYield is a decimal ratio (e.g. 0.0033 = 0.33%).
  // Yahoo v7 dividendYield is already in percentage points (e.g. 0.33 = 0.33%).
  let divYieldPct: number | null = null;
  const trailingDivDec = numOrNull(raw.trailingAnnualDividendYield);
  const divYieldField = numOrNull(raw.dividendYield);
  if (trailingDivDec !== null && trailingDivDec > 0 && trailingDivDec < 0.35) {
    divYieldPct = trailingDivDec * 100;
  } else if (divYieldField !== null && divYieldField > 0) {
    divYieldPct = divYieldField < 0.25 ? divYieldField * 100 : divYieldField;
  }

  return {
    symbol,
    name: String(raw.longName || raw.shortName || catalog?.name || symbol),
    exchange: String(raw.fullExchangeName || raw.exchange || catalog?.exchange || 'US'),
    currency: String(raw.currency || 'USD'),
    price,
    previousClose: prevClose,
    open: numOrNull(raw.regularMarketOpen),
    dayChange: change,
    dayChangePercent: changePct,
    dayHigh: numOrNull(raw.regularMarketDayHigh),
    dayLow: numOrNull(raw.regularMarketDayLow),
    fiftyTwoWeekHigh: numOrNull(raw.fiftyTwoWeekHigh),
    fiftyTwoWeekLow: numOrNull(raw.fiftyTwoWeekLow),
    volume: numOrNull(raw.regularMarketVolume),
    averageVolume: numOrNull(raw.averageDailyVolume3Month) ?? numOrNull(raw.averageDailyVolume10Day),
    marketCap: numOrNull(raw.marketCap),
    trailingPE: numOrNull(raw.trailingPE),
    forwardPE: numOrNull(raw.forwardPE),
    epsTTM: numOrNull(raw.epsTrailingTwelveMonths),
    dividendYield: normalizeDividendYield(divYieldPct),
    priceToBook: numOrNull(raw.priceToBook),
    bid: numOrNull(raw.bid),
    bidSize: numOrNull(raw.bidSize),
    ask: numOrNull(raw.ask),
    askSize: numOrNull(raw.askSize),
    marketTime: numOrNull(raw.regularMarketTime),
    fetchedAt: now
  };
}

export interface QuotesFetchResult {
  quotes: StockQuote[];
  source: string;
  timestamp: number;
}

export async function fetchLiveQuotes(symbols: string[]): Promise<QuotesFetchResult> {
  const clean = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
  if (clean.length === 0) {
    return { quotes: [], source: 'empty', timestamp: Date.now() };
  }

  const base = getApiBase();
  const url = `${base}/api/market/quotes?symbols=${encodeURIComponent(clean.join(','))}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw new Error(`Quote service returned HTTP ${res.status}`);
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Market API proxy unavailable on static host (configure proxy URL in Settings)');
  }
  const data = (await res.json()) as {
    quotes?: Array<Record<string, unknown>>;
    source?: string;
    timestamp?: number;
  };
  const now = data.timestamp ?? Date.now();
  const quotes = (data.quotes ?? [])
    .map((q) => parseV7Quote(q, now))
    .filter((q): q is StockQuote => q !== null);

  return {
    quotes,
    source: data.source ?? 'yahoo',
    timestamp: now
  };
}

export function getDefaultIntervalForRange(range: ChartRange): string {
  switch (range) {
    case '1d':
      return '5m';
    case '5d':
      return '15m';
    case '1mo':
    case '3mo':
    case '6mo':
    case 'ytd':
    case '1y':
      return '1d';
    case '3y':
    case '5y':
      return '1wk';
    case 'max':
      return '1mo';
  }
}

export async function fetchStockChart(
  symbol: string,
  range: ChartRange,
  intervalOverride?: string
): Promise<StockChartSeries> {
  const sym = symbol.trim().toUpperCase();
  const interval = intervalOverride || getDefaultIntervalForRange(range);
  const cacheKey = `${sym}|${range}|${interval}`;
  const cached = chartCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const base = getApiBase();
  const url = `${base}/api/market/chart?symbol=${encodeURIComponent(sym)}&range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw new Error(`Chart fetch failed (${res.status})`);
  }
  const body = (await res.json()) as {
    chart?: {
      chart?: {
        result?: Array<{
          meta?: Record<string, unknown>;
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
  };

  const result = body.chart?.chart?.result?.[0];
  if (!result || !result.timestamp || !result.indicators?.quote?.[0]) {
    throw new Error(`No chart data returned for ${sym}`);
  }

  const timestamps = result.timestamp;
  const q = result.indicators.quote[0];
  const opens = q.open ?? [];
  const highs = q.high ?? [];
  const lows = q.low ?? [];
  const closes = q.close ?? [];
  const volumes = q.volume ?? [];

  let points: ChartPoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i];
    if (close === null || close === undefined || !Number.isFinite(close) || close <= 0) continue;
    const open = opens[i] !== null && opens[i] !== undefined && Number.isFinite(opens[i]!) ? opens[i]! : close;
    const high = highs[i] !== null && highs[i] !== undefined && Number.isFinite(highs[i]!) ? highs[i]! : Math.max(open, close);
    const low = lows[i] !== null && lows[i] !== undefined && Number.isFinite(lows[i]!) ? lows[i]! : Math.min(open, close);
    const vol = volumes[i] !== null && volumes[i] !== undefined && Number.isFinite(volumes[i]!) ? Math.max(0, volumes[i]!) : 0;
    points.push({ time: timestamps[i], open, high, low, close, volume: vol });
  }

  // Trim exact 3-year window when 5y was fetched from Yahoo
  if (range === '3y' && points.length > 10) {
    const cutoff = Math.floor(Date.now() / 1000) - 3 * 365.25 * 86400;
    const trimmed = points.filter((p) => p.time >= cutoff);
    if (trimmed.length >= 10) points = trimmed;
  }

  const meta = result.meta ?? {};
  const series: StockChartSeries = {
    symbol: sym,
    range,
    interval,
    currency: String(meta.currency || 'USD'),
    previousClose: numOrNull(meta.chartPreviousClose) ?? numOrNull(meta.previousClose),
    points,
    fetchedAt: Date.now()
  };

  const ttlMs = range === '1d' ? 45_000 : 4 * 60_000;
  chartCache.set(cacheKey, { data: series, expiresAt: Date.now() + ttlMs });
  return series;
}

function buildAnalystConsensus(
  recTrendRaw: Record<string, unknown> | undefined,
  finDataRaw: Record<string, unknown> | undefined
): AnalystConsensus | null {
  const trends = (recTrendRaw?.trend as Array<Record<string, unknown>> | undefined) ?? [];
  const current = trends[0];
  const strongBuy = Number(current?.strongBuy ?? 0) || 0;
  const buy = Number(current?.buy ?? 0) || 0;
  const hold = Number(current?.hold ?? 0) || 0;
  const sell = Number(current?.sell ?? 0) || 0;
  const strongSell = Number(current?.strongSell ?? 0) || 0;
  const total = strongBuy + buy + hold + sell + strongSell;

  const targetMeanPrice = numOrNull(finDataRaw?.targetMeanPrice);
  const targetHighPrice = numOrNull(finDataRaw?.targetHighPrice);
  const targetLowPrice = numOrNull(finDataRaw?.targetLowPrice);

  if (total === 0 && targetMeanPrice === null) return null;

  const weightedSum = strongBuy * 1.0 + buy * 0.78 + hold * 0.5 + sell * 0.22 + strongSell * 0.0;
  const score = total > 0 ? weightedSum / total : 0.5;

  const rawKey = String(finDataRaw?.recommendationKey || '').toLowerCase();
  const labelMap: Record<string, string> = {
    strong_buy: 'Strong Buy',
    buy: 'Buy',
    outperform: 'Outperform',
    hold: 'Hold',
    underperform: 'Underperform',
    sell: 'Sell',
    strong_sell: 'Strong Sell'
  };
  let overallLabel = labelMap[rawKey];
  if (!overallLabel) {
    if (score >= 0.8) overallLabel = 'Strong Buy';
    else if (score >= 0.62) overallLabel = 'Buy';
    else if (score >= 0.38) overallLabel = 'Hold';
    else if (score >= 0.2) overallLabel = 'Underperform';
    else overallLabel = 'Sell';
  }

  return {
    strongBuy,
    buy,
    hold,
    sell,
    strongSell,
    total,
    overallLabel,
    score,
    targetMeanPrice,
    targetHighPrice,
    targetLowPrice
  };
}

export async function fetchStockDetail(symbol: string): Promise<StockDetail> {
  const sym = symbol.trim().toUpperCase();
  const cached = detailCache.get(sym);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const base = getApiBase();
  const url = `${base}/api/market/detail?symbol=${encodeURIComponent(sym)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw new Error(`Detail fetch failed (${res.status})`);
  }

  const body = (await res.json()) as {
    detail?: {
      quoteSummary?: {
        result?: Array<Record<string, Record<string, unknown>>>;
      };
    };
  };

  const r = body.detail?.quoteSummary?.result?.[0];
  if (!r) {
    throw new Error(`No fundamental profile returned for ${sym}`);
  }

  const priceObj = r.price ?? {};
  const sd = r.summaryDetail ?? {};
  const ks = r.defaultKeyStatistics ?? {};
  const fd = r.financialData ?? {};
  const ap = r.assetProfile ?? {};
  const rt = r.recommendationTrend;
  const catalog = CATALOG_BY_SYMBOL.get(sym);

  const divDec = numOrNull(sd.dividendYield) ?? numOrNull(sd.trailingAnnualDividendYield);
  const divYieldPct = divDec !== null && divDec > 0 ? divDec * 100 : null;

  const detail: StockDetail = {
    symbol: sym,
    longName: String(priceObj.longName || priceObj.shortName || catalog?.name || sym),
    exchange: String(priceObj.exchangeName || catalog?.exchange || 'US'),
    currency: String(priceObj.currency || 'USD'),
    sector: String(ap.sector || catalog?.sector || 'Other'),
    industry: String(ap.industry || catalog?.industry || 'General'),
    website: typeof ap.website === 'string' ? ap.website : null,
    summary: typeof ap.longBusinessSummary === 'string' ? ap.longBusinessSummary : null,
    trailingPE: numOrNull(sd.trailingPE),
    forwardPE: numOrNull(sd.forwardPE) ?? numOrNull(ks.forwardPE),
    pegRatio: numOrNull(ks.pegRatio),
    epsTTM: numOrNull(ks.trailingEps),
    priceToBook: numOrNull(ks.priceToBook),
    priceToSales: numOrNull(sd.priceToSalesTrailing12Months),
    marketCap: numOrNull(sd.marketCap) ?? numOrNull(priceObj.marketCap),
    enterpriseValue: numOrNull(ks.enterpriseValue),
    dividendYield: divYieldPct,
    dividendRate: numOrNull(sd.dividendRate),
    beta: numOrNull(sd.beta) ?? numOrNull(ks.beta),
    profitMargins: numOrNull(fd.profitMargins) !== null ? numOrNull(fd.profitMargins)! * 100 : null,
    operatingMargins: numOrNull(fd.operatingMargins) !== null ? numOrNull(fd.operatingMargins)! * 100 : null,
    returnOnEquity: numOrNull(fd.returnOnEquity) !== null ? numOrNull(fd.returnOnEquity)! * 100 : null,
    revenueGrowth: numOrNull(fd.revenueGrowth) !== null ? numOrNull(fd.revenueGrowth)! * 100 : null,
    totalRevenue: numOrNull(fd.totalRevenue),
    fiftyTwoWeekHigh: numOrNull(sd.fiftyTwoWeekHigh),
    fiftyTwoWeekLow: numOrNull(sd.fiftyTwoWeekLow),
    open: numOrNull(sd.open) ?? numOrNull(priceObj.regularMarketOpen),
    previousClose: numOrNull(sd.previousClose) ?? numOrNull(priceObj.regularMarketPreviousClose),
    dayHigh: numOrNull(sd.dayHigh) ?? numOrNull(priceObj.regularMarketDayHigh),
    dayLow: numOrNull(sd.dayLow) ?? numOrNull(priceObj.regularMarketDayLow),
    volume: numOrNull(sd.volume) ?? numOrNull(priceObj.regularMarketVolume),
    averageVolume: numOrNull(sd.averageVolume) ?? numOrNull(sd.averageDailyVolume10Day),
    bid: numOrNull(sd.bid),
    bidSize: numOrNull(sd.bidSize),
    ask: numOrNull(sd.ask),
    askSize: numOrNull(sd.askSize),
    analyst: buildAnalystConsensus(rt, fd),
    fetchedAt: Date.now()
  };

  detailCache.set(sym, { data: detail, expiresAt: Date.now() + 8 * 60_000 });
  return detail;
}

export async function searchRemoteSymbols(
  query: string,
  heldSymbols: ReadonlySet<string>
): Promise<SearchSuggestion[]> {
  const q = query.trim();
  if (q.length < 1) return [];
  try {
    const base = getApiBase();
    const res = await fetch(`${base}/api/market/search?q=${encodeURIComponent(q)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { quotes?: Array<Record<string, unknown>> };
    const out: SearchSuggestion[] = [];
    for (const item of data.quotes ?? []) {
      const symbol = String(item.symbol || '').toUpperCase();
      const qType = String(item.quoteType || '').toUpperCase();
      if (!symbol || !['EQUITY', 'ETF', 'MUTUALFUND', 'ADR'].includes(qType)) continue;
      const cat = CATALOG_BY_SYMBOL.get(symbol);
      const exchange = String(item.exchDisp || item.exchange || cat?.exchange || '');
      const country =
        cat?.country ??
        (symbol.endsWith('.TO') || symbol.endsWith('.V')
          ? 'CA'
          : symbol.endsWith('.L')
          ? 'GB'
          : symbol.endsWith('.AX')
          ? 'AU'
          : 'US');
      const isTsx = symbol.endsWith('.TO') || symbol.endsWith('.V') || symbol.endsWith('.NE');
      const currency =
        cat?.currency ??
        (isTsx ? 'CAD' : 'USD');
      out.push({
        symbol,
        name: String(item.longname || item.shortname || cat?.name || symbol),
        sector: String(item.sectorDisp || item.sector || cat?.sector || (qType === 'ETF' ? 'ETF' : 'Equity')),
        industry: String(item.industryDisp || item.industry || cat?.industry || qType),
        country,
        exchange,
        currency,
        isSp500: Boolean(cat?.isSp500),
        isTsx: Boolean(cat?.isTsx) || isTsx,
        isEtf: qType === 'ETF' || Boolean(cat?.isEtf),
        dualSymbol: cat?.dualSymbol,
        source: 'yahoo',
        inPortfolio: heldSymbols.has(symbol)
      });
    }
    return out;
  } catch {
    return [];
  }
}

export interface LogoCandidate {
  url: string;
  fit: 'cover' | 'contain';
  cors?: boolean;
}

/**
 * Returns ordered high-coverage micro-logo CDN candidates for a stock ticker.
 * 1. nvstly ticker_icons: full-bleed circular/app-style brand badges (crisp navy ABBV, black AAPL, orange AMZN, etc.)
 * 2. parqet: crisp brand marks for ETFs/ADRs/class shares (BOTZ, BRK-B, VOO)
 * 3. financialmodelingprep: wide-coverage fallback (with luminance check for white-on-transparent logos)
 */
/**
 * Returns ordered high-coverage micro-logo CDN candidates for a stock ticker.
 *
 * IMPORTANT: Canadian TSX tickers (e.g. T.TO = TELUS, L.TO = Loblaw, H.TO = Hydro One,
 * SAP.TO = Saputo) MUST NOT strip `.TO` into a colliding US symbol (T = AT&T, L = Loews, SAP = SAP SE).
 * - For suffixed TSX/international symbols (.TO, .V, .NE, .L, .AX): query exact symbol on Parqet & FMP,
 *   and also use verified `dualSymbol` (e.g. T.TO -> TU, CNR.TO -> CNI, ABX.TO -> GOLD) when present.
 * - For US / dual-listed US symbols (AAPL, GOOGL, TU, RY, SHOP): use nvstly -> parqet -> fmp.
 */
export function getLogoCandidates(symbol: string): LogoCandidate[] {
  const sym = symbol.trim().toUpperCase();
  const cat = CATALOG_BY_SYMBOL.get(sym);
  const hasExchangeSuffix = /\.(TO|V|NE|L|AX|PA|DE|HK|T)$/.test(sym);

  if (hasExchangeSuffix) {
    const out: LogoCandidate[] = [];
    // If we have a verified US dual-listed ticker (e.g. T.TO -> TU, RY.TO -> RY, CNR.TO -> CNI),
    // nvstly gives crisp full-res brand marks with CORS luminance protection!
    if (cat?.dualSymbol && !cat.dualSymbol.includes('.')) {
      const dualDot = cat.dualSymbol.replace(/-/g, '.');
      out.push({
        url: `https://raw.githubusercontent.com/nvstly/icons/main/ticker_icons/${encodeURIComponent(dualDot)}.png`,
        fit: 'contain',
        cors: true
      });
    }
    // Parqet and FMP both support full TSX symbols (e.g. L.TO, CSU.TO, DOL.TO, VFV.TO, XEQT.TO) natively!
    out.push({
      url: `https://assets.parqet.com/logos/symbol/${encodeURIComponent(sym)}?format=png`,
      fit: 'contain',
      cors: false
    });
    out.push({
      url: `https://financialmodelingprep.com/image-stock/${encodeURIComponent(sym)}.png`,
      fit: 'contain',
      cors: true
    });
    return out;
  }

  const dotSym = sym.replace(/-/g, '.');
  return [
    {
      url: `https://raw.githubusercontent.com/nvstly/icons/main/ticker_icons/${encodeURIComponent(dotSym)}.png`,
      fit: 'contain',
      cors: true
    },
    {
      url: `https://assets.parqet.com/logos/symbol/${encodeURIComponent(sym)}?format=png`,
      fit: 'contain',
      cors: false
    },
    {
      url: `https://financialmodelingprep.com/image-stock/${encodeURIComponent(dotSym)}.png`,
      fit: 'contain',
      cors: true
    }
  ];
}
