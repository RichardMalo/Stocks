/**
 * True Stock Tracker — Portfolio Valuation, Position Math & Persistence
 *
 * Pure, deterministic calculations for:
 *   • Adding / Subtracting / Setting shares with accurate weighted-average cost basis
 *   • Market Value, Book Cost, Unrealized Gain/Loss ($ & %), Today's P&L, Portfolio Weight %
 *   • Earnings-weighted Portfolio P/E (harmonic earnings yield)
 *   • Sector Allocation breakdown
 *   • Private URL hash sharing & CSV export
 */

import type {
  AssetType,
  DisplayCurrency,
  HoldingValuation,
  PortfolioHolding,
  PortfolioSummary,
  SectorAllocation,
  SortColumn,
  SortDirection,
  StockQuote
} from './types.js';
import { CATALOG_BY_SYMBOL } from '../data/stock-catalog.js';
import { evaluatePeBubble } from './pe-valuation.js';
import { csvEscape } from './format.js';

export const HOLDINGS_STORAGE_KEY = 'truestock:holdings:v2';

export function inferCurrency(symbol: string, explicit?: string): string {
  if (explicit && explicit.length === 3) return explicit.toUpperCase();
  const sym = symbol.trim().toUpperCase();
  const cat = CATALOG_BY_SYMBOL.get(sym);
  if (cat?.currency) return cat.currency;
  if (sym.endsWith('.TO') || sym.endsWith('.V') || sym.endsWith('.NE')) return 'CAD';
  if (sym.endsWith('.L')) return 'GBP';
  if (sym.endsWith('.AX')) return 'AUD';
  return 'USD';
}

export function getFxMultiplier(
  fromCurrency: string,
  toCurrency: DisplayCurrency,
  usdToCadRate: number
): number {
  const from = (fromCurrency || 'USD').toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return 1;
  const safeRate = Number.isFinite(usdToCadRate) && usdToCadRate > 0.5 ? usdToCadRate : 1.4;
  if (from === 'USD' && to === 'CAD') return safeRate;
  if (from === 'CAD' && to === 'USD') return 1 / safeRate;
  return 1;
}

export function inferAssetType(opts: {
  assetType?: AssetType;
  isEtf?: boolean;
  sector?: string;
  name?: string;
}): AssetType {
  if (opts.assetType) return opts.assetType;
  if (opts.isEtf || opts.sector === 'ETF') return 'ETF';
  if (opts.name && /\bETF\b/i.test(opts.name)) return 'ETF';
  if (opts.name && /\bADR\b/i.test(opts.name)) return 'ADR';
  if (opts.name && /\bFund\b/i.test(opts.name)) return 'Fund';
  return 'Stock';
}

export type PositionActionMode = 'add' | 'subtract' | 'set';

export interface PositionMutationInput {
  symbol: string;
  name?: string;
  assetType?: AssetType;
  currency?: string;
  shares: number;
  avgCost: number | null;
  mode: PositionActionMode;
  sector?: string;
  industry?: string;
  country?: string;
  exchange?: string;
  manualPrice?: number;
}

export interface PositionMutationResult {
  holdings: PortfolioHolding[];
  action: 'added' | 'increased' | 'decreased' | 'updated' | 'removed' | 'noop';
  symbol: string;
  resultingShares: number;
}

/**
 * Applies an Add, Subtract, or Set position adjustment immutably.
 * - `add`: increases shares & calculates weighted-average cost basis.
 * - `subtract`: decreases shares (keeping cost basis per share intact); removes holding if <= 0.
 * - `set`: sets exact shares & avgCost; removes holding if <= 0.
 */
export function mutateHoldings(
  current: readonly PortfolioHolding[],
  input: PositionMutationInput
): PositionMutationResult {
  const symbol = input.symbol.trim().toUpperCase();
  if (!symbol || !Number.isFinite(input.shares) || input.shares < 0) {
    return { holdings: [...current], action: 'noop', symbol, resultingShares: 0 };
  }

  const catalog = CATALOG_BY_SYMBOL.get(symbol);
  const idx = current.findIndex((h) => h.symbol.toUpperCase() === symbol);
  const existing = idx >= 0 ? current[idx] : null;
  const next = current.map((h) => ({ ...h }));

  const cleanCost =
    input.avgCost !== null && Number.isFinite(input.avgCost) && input.avgCost > 0
      ? Math.round(input.avgCost * 10000) / 10000
      : null;

  const cleanShares = Math.round(input.shares * 10000) / 10000;

  if (input.mode === 'subtract') {
    if (!existing || cleanShares <= 0) {
      return { holdings: next, action: 'noop', symbol, resultingShares: existing?.shares ?? 0 };
    }
    const remaining = Math.round((existing.shares - cleanShares) * 10000) / 10000;
    if (remaining <= 0.00005) {
      next.splice(idx, 1);
      return { holdings: next, action: 'removed', symbol, resultingShares: 0 };
    }
    next[idx] = { ...existing, shares: remaining, updatedAt: Date.now() };
    return { holdings: next, action: 'decreased', symbol, resultingShares: remaining };
  }

  const resolvedName = input.name || existing?.name || catalog?.name || symbol;
  const resolvedSector = input.sector || existing?.sector || catalog?.sector || 'Other';
  const resolvedCurrency = inferCurrency(symbol, input.currency || existing?.currency);
  const resolvedAssetType = inferAssetType({
    assetType: input.assetType ?? existing?.assetType,
    isEtf: catalog?.isEtf,
    sector: resolvedSector,
    name: resolvedName
  });

  if (input.mode === 'set') {
    if (cleanShares <= 0.00005) {
      if (existing) {
        next.splice(idx, 1);
        return { holdings: next, action: 'removed', symbol, resultingShares: 0 };
      }
      return { holdings: next, action: 'noop', symbol, resultingShares: 0 };
    }
    if (existing) {
      next[idx] = {
        ...existing,
        shares: cleanShares,
        avgCost: cleanCost,
        name: resolvedName,
        assetType: resolvedAssetType,
        currency: resolvedCurrency,
        sector: resolvedSector,
        industry: input.industry || existing.industry,
        country: input.country || existing.country,
        exchange: input.exchange || existing.exchange,
        manualPrice: input.manualPrice ?? existing.manualPrice,
        updatedAt: Date.now()
      };
      return { holdings: next, action: 'updated', symbol, resultingShares: cleanShares };
    }
    const now = Date.now();
    next.push({
      symbol,
      name: resolvedName,
      assetType: resolvedAssetType,
      currency: resolvedCurrency,
      shares: cleanShares,
      avgCost: cleanCost,
      sector: resolvedSector,
      industry: input.industry || catalog?.industry || 'General',
      country: input.country || catalog?.country || 'US',
      exchange: input.exchange || catalog?.exchange,
      manualPrice: input.manualPrice,
      addedAt: now,
      updatedAt: now
    });
    return { holdings: next, action: 'added', symbol, resultingShares: cleanShares };
  }

  // mode === 'add'
  if (cleanShares <= 0.00005) {
    return { holdings: next, action: 'noop', symbol, resultingShares: existing?.shares ?? 0 };
  }

  if (existing) {
    const newTotalShares = Math.round((existing.shares + cleanShares) * 10000) / 10000;
    let newAvgCost: number | null = existing.avgCost;
    if (existing.avgCost !== null && cleanCost !== null) {
      const totalCost = existing.shares * existing.avgCost + cleanShares * cleanCost;
      newAvgCost = Math.round((totalCost / newTotalShares) * 10000) / 10000;
    } else if (existing.avgCost === null && cleanCost !== null) {
      newAvgCost = cleanCost;
    }
    next[idx] = {
      ...existing,
      shares: newTotalShares,
      avgCost: newAvgCost,
      name: resolvedName,
      assetType: resolvedAssetType,
      currency: resolvedCurrency,
      sector: resolvedSector,
      industry: input.industry || existing.industry,
      exchange: input.exchange || existing.exchange,
      manualPrice: input.manualPrice ?? existing.manualPrice,
      updatedAt: Date.now()
    };
    return { holdings: next, action: 'increased', symbol, resultingShares: newTotalShares };
  }

  const now = Date.now();
  next.push({
    symbol,
    name: resolvedName,
    assetType: resolvedAssetType,
    currency: resolvedCurrency,
    shares: cleanShares,
    avgCost: cleanCost,
    sector: resolvedSector,
    industry: input.industry || catalog?.industry || 'General',
    country: input.country || catalog?.country || 'US',
    exchange: input.exchange || catalog?.exchange,
    manualPrice: input.manualPrice,
    addedAt: now,
    updatedAt: now
  });
  return { holdings: next, action: 'added', symbol, resultingShares: cleanShares };
}

export function removeHolding(current: readonly PortfolioHolding[], symbol: string): PortfolioHolding[] {
  const sym = symbol.trim().toUpperCase();
  return current.filter((h) => h.symbol.toUpperCase() !== sym);
}

const SECTOR_PALETTE: Readonly<Record<string, string>> = {
  'Information Technology': '#2563eb',
  'Communication Services': '#0891b2',
  'Consumer Discretionary': '#7c3aed',
  'Consumer Staples': '#059669',
  'Health Care': '#0d9488',
  Financials: '#4f46e5',
  Industrials: '#d97706',
  Energy: '#ea580c',
  Materials: '#b45309',
  Utilities: '#64748b',
  'Real Estate': '#db2777',
  ETF: '#046c4e',
  Other: '#6b7280'
};

export function getSectorColor(sector: string): string {
  return SECTOR_PALETTE[sector] ?? '#64748b';
}

export function computePortfolioSummary(
  holdings: readonly PortfolioHolding[],
  quotes: ReadonlyMap<string, StockQuote>,
  options: {
    isDark: boolean;
    sortBy: SortColumn;
    sortDir: SortDirection;
    displayCurrency?: DisplayCurrency;
    usdToCadRate?: number;
    liveTimestampCutoff?: number;
  }
): PortfolioSummary {
  const {
    isDark,
    sortBy,
    sortDir,
    displayCurrency = 'USD',
    usdToCadRate = 1.4,
    liveTimestampCutoff = Date.now() - 5 * 60_000
  } = options;

  let totalMarketValue = 0;
  let totalBookCost = 0;
  let hasAnyBookCost = false;
  let totalDayChange = 0;
  let totalPrevCloseValue = 0;
  let peWeightedMarketVal = 0;
  let peWeightedEarnings = 0;
  let divWeightedIncome = 0;
  let divWeightedValue = 0;
  const seenCurrencies = new Set<string>();

  const rawRows: HoldingValuation[] = holdings.map((holding) => {
    const sym = holding.symbol.toUpperCase();
    const quote = quotes.get(sym) ?? null;
    const nativeCurrency = inferCurrency(sym, quote?.currency || holding.currency);
    seenCurrencies.add(nativeCurrency);
    const fxRateToDisplay = getFxMultiplier(nativeCurrency, displayCurrency, usdToCadRate);

    let price = 0;
    let priceSource: HoldingValuation['priceSource'] = 'none';
    if (quote && quote.price > 0) {
      price = quote.price;
      priceSource = quote.fetchedAt >= liveTimestampCutoff ? 'live' : 'cached';
    } else if (holding.manualPrice && holding.manualPrice > 0) {
      price = holding.manualPrice;
      priceSource = 'manual';
    } else if (holding.avgCost && holding.avgCost > 0) {
      price = holding.avgCost;
      priceSource = 'manual';
    }

    const dayChange = quote?.dayChange ?? 0;
    const dayChangePercent = quote?.dayChangePercent ?? 0;
    const dayGainLoss = dayChange * holding.shares;
    const dayGainLossDisplay = dayGainLoss * fxRateToDisplay;
    const marketValue = price * holding.shares;
    const marketValueDisplay = marketValue * fxRateToDisplay;

    const bookCost = holding.avgCost !== null && holding.avgCost > 0 ? holding.avgCost * holding.shares : null;
    const bookCostDisplay = bookCost !== null ? bookCost * fxRateToDisplay : null;
    const unrealizedGainLoss = bookCost !== null && price > 0 ? marketValue - bookCost : null;
    const unrealizedGainLossDisplay =
      unrealizedGainLoss !== null ? unrealizedGainLoss * fxRateToDisplay : null;
    const unrealizedGainLossPct =
      bookCost !== null && bookCost > 0 && unrealizedGainLoss !== null
        ? (unrealizedGainLoss / bookCost) * 100
        : null;

    const trailingPE = quote?.trailingPE ?? null;
    const peBubble = evaluatePeBubble(trailingPE, holding.sector, holding.industry, isDark);

    totalMarketValue += marketValueDisplay;
    totalDayChange += dayGainLossDisplay;
    const prevPrice = quote?.previousClose ?? (price > 0 ? price - dayChange : 0);
    if (prevPrice > 0) {
      totalPrevCloseValue += prevPrice * holding.shares * fxRateToDisplay;
    }

    if (bookCostDisplay !== null) {
      hasAnyBookCost = true;
      totalBookCost += bookCostDisplay;
    }

    // Harmonic earnings yield weighting for accurate portfolio P/E (in common display currency)
    if (trailingPE !== null && trailingPE > 0 && marketValueDisplay > 0) {
      peWeightedMarketVal += marketValueDisplay;
      peWeightedEarnings += marketValueDisplay / trailingPE;
    }

    if (quote?.dividendYield && quote.dividendYield > 0 && marketValueDisplay > 0) {
      divWeightedIncome += marketValueDisplay * (quote.dividendYield / 100);
      divWeightedValue += marketValueDisplay;
    }

    return {
      holding,
      quote,
      nativeCurrency,
      fxRateToDisplay,
      price,
      priceSource,
      dayChange,
      dayChangePercent,
      dayGainLoss,
      dayGainLossDisplay,
      marketValue,
      marketValueDisplay,
      bookCost,
      bookCostDisplay,
      unrealizedGainLoss,
      unrealizedGainLossDisplay,
      unrealizedGainLossPct,
      weightPct: 0,
      trailingPE,
      peBubble
    };
  });

  // Assign portfolio weights & sector allocations in common display currency
  const sectorMap = new Map<string, number>();
  for (const row of rawRows) {
    row.weightPct = totalMarketValue > 0 ? (row.marketValueDisplay / totalMarketValue) * 100 : 0;
    const sec = row.holding.sector || 'Other';
    sectorMap.set(sec, (sectorMap.get(sec) ?? 0) + row.marketValueDisplay);
  }

  const sectorAllocations: SectorAllocation[] = Array.from(sectorMap.entries())
    .map(([sector, marketValue]) => ({
      sector,
      marketValue,
      weightPct: totalMarketValue > 0 ? (marketValue / totalMarketValue) * 100 : 0,
      color: getSectorColor(sector)
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  // Portfolio unrealized gain/loss only across positions that have a cost basis
  let costedMarketVal = 0;
  for (const r of rawRows) {
    if (r.bookCostDisplay !== null) costedMarketVal += r.marketValueDisplay;
  }
  const totalUnrealizedGainLoss = hasAnyBookCost ? costedMarketVal - totalBookCost : 0;
  const totalUnrealizedGainLossPct =
    hasAnyBookCost && totalBookCost > 0 ? (totalUnrealizedGainLoss / totalBookCost) * 100 : 0;

  const totalDayChangePct = totalPrevCloseValue > 0 ? (totalDayChange / totalPrevCloseValue) * 100 : 0;

  const weightedPE =
    peWeightedEarnings > 0 && peWeightedMarketVal > 0
      ? peWeightedMarketVal / peWeightedEarnings
      : null;
  const weightedPEBubble = evaluatePeBubble(weightedPE, 'ETF', 'Market Index', isDark);

  const weightedDividendYield =
    divWeightedValue > 0 && totalMarketValue > 0
      ? (divWeightedIncome / totalMarketValue) * 100
      : null;

  // Winners & losers (by unrealized % when available, else day %)
  const rankedByPerf = [...rawRows].filter((r) => r.marketValueDisplay > 0);
  let topWinner: HoldingValuation | null = null;
  let topLoser: HoldingValuation | null = null;
  if (rankedByPerf.length > 0) {
    rankedByPerf.sort((a, b) => {
      const aVal = a.unrealizedGainLossPct ?? a.dayChangePercent;
      const bVal = b.unrealizedGainLossPct ?? b.dayChangePercent;
      return bVal - aVal;
    });
    topWinner = rankedByPerf[0];
    topLoser = rankedByPerf[rankedByPerf.length - 1];
  }

  // Sort rows according to user selection (currency-normalized for value columns)
  const dir = sortDir === 'asc' ? 1 : -1;
  const rows = [...rawRows].sort((a, b) => {
    switch (sortBy) {
      case 'symbol':
        return a.holding.symbol.localeCompare(b.holding.symbol) * dir;
      case 'pe': {
        const av = a.trailingPE ?? (sortDir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
        const bv = b.trailingPE ?? (sortDir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
        return (av - bv) * dir;
      }
      case 'shares':
        return (a.holding.shares - b.holding.shares) * dir;
      case 'price':
        return (a.price * a.fxRateToDisplay - b.price * b.fxRateToDisplay) * dir;
      case 'avgCost':
        return (((a.holding.avgCost ?? -1) * a.fxRateToDisplay) - ((b.holding.avgCost ?? -1) * b.fxRateToDisplay)) * dir;
      case 'marketValue':
        return (a.marketValueDisplay - b.marketValueDisplay) * dir;
      case 'bookCost':
        return ((a.bookCostDisplay ?? -1) - (b.bookCostDisplay ?? -1)) * dir;
      case 'gainLoss':
        return ((a.unrealizedGainLossDisplay ?? 0) - (b.unrealizedGainLossDisplay ?? 0)) * dir;
      case 'gainLossPct':
        return ((a.unrealizedGainLossPct ?? -9999) - (b.unrealizedGainLossPct ?? -9999)) * dir;
      case 'weight':
        return (a.weightPct - b.weightPct) * dir;
    }
  });

  const hasMixedCurrencies =
    seenCurrencies.size > 1 || (seenCurrencies.size === 1 && !seenCurrencies.has(displayCurrency));

  return {
    rows,
    displayCurrency,
    usdToCadRate,
    hasMixedCurrencies,
    totalMarketValue,
    totalBookCost,
    hasAnyBookCost,
    totalUnrealizedGainLoss,
    totalUnrealizedGainLossPct,
    totalDayChange,
    totalDayChangePct,
    weightedPE,
    weightedPEBubble,
    weightedDividendYield,
    holdingCount: holdings.length,
    sectorAllocations,
    topWinner,
    topLoser
  };
}

/**
 * Curated Starter Portfolio — showcases diverse sectors, micro logos, and the full
 * low (emerald) → average (gray) → high (crimson) industry P/E bubble spectrum.
 */
export function createSamplePortfolio(): PortfolioHolding[] {
  const seeds: Array<[symbol: string, shares: number, avgCost: number, fallbackPrice: number]> = [
    ['AAPL', 50, 218.65, 242.5],
    ['GOOGL', 80, 178.5, 191.2],
    ['AMZN', 60, 198.4, 214.8],
    ['COST', 15, 885.4, 962.0],
    ['RY.TO', 75, 152.0, 172.4],
    ['T.TO', 400, 22.1, 20.5],
    ['ENB.TO', 200, 51.4, 58.2],
    ['SHOP.TO', 40, 118.0, 148.5],
    ['VFV.TO', 60, 132.5, 148.0],
    ['ABBV', 25, 185.25, 192.4]
  ];

  const now = Date.now();
  return seeds.map(([symbol, shares, avgCost, fallbackPrice], i) => {
    const cat = CATALOG_BY_SYMBOL.get(symbol);
    const name = cat?.name ?? symbol;
    const sector = cat?.sector ?? 'Other';
    return {
      symbol,
      name,
      assetType: inferAssetType({ isEtf: cat?.isEtf, sector, name }),
      currency: inferCurrency(symbol, cat?.currency),
      shares,
      avgCost,
      sector,
      industry: cat?.industry ?? 'General',
      country: cat?.country ?? 'US',
      exchange: cat?.exchange,
      manualPrice: fallbackPrice,
      addedAt: now - (seeds.length - i) * 1000,
      updatedAt: now
    };
  });
}

const VALID_ASSET_TYPES = new Set<AssetType>(['Stock', 'ETF', 'ADR', 'Fund']);

export function serializeHoldings(holdings: readonly PortfolioHolding[]): string {
  return JSON.stringify(holdings);
}

export function deserializeHoldings(raw: string | null): PortfolioHolding[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((item) => item && typeof item.symbol === 'string' && typeof item.shares === 'number' && item.shares > 0)
      .map((item) => {
        const sym = String(item.symbol).trim().toUpperCase();
        const cat = CATALOG_BY_SYMBOL.get(sym);
        const name = String(item.name || cat?.name || sym);
        const sector = String(item.sector || cat?.sector || 'Other');
        const rawType = typeof item.assetType === 'string' ? (item.assetType as AssetType) : undefined;
        const assetType = rawType && VALID_ASSET_TYPES.has(rawType)
          ? rawType
          : inferAssetType({ isEtf: cat?.isEtf, sector, name });
        return {
          symbol: sym,
          name,
          assetType,
          currency: inferCurrency(sym, typeof item.currency === 'string' ? item.currency : undefined),
          shares: Number(item.shares),
          avgCost: typeof item.avgCost === 'number' && Number.isFinite(item.avgCost) && item.avgCost > 0 ? item.avgCost : null,
          sector,
          industry: String(item.industry || cat?.industry || 'General'),
          country: String(item.country || cat?.country || 'US'),
          exchange: item.exchange ? String(item.exchange) : cat?.exchange,
          manualPrice: typeof item.manualPrice === 'number' && item.manualPrice > 0 ? item.manualPrice : undefined,
          addedAt: typeof item.addedAt === 'number' ? item.addedAt : Date.now(),
          updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : undefined
        };
      });
  } catch {
    return null;
  }
}

export function loadHoldingsFromStorage(): PortfolioHolding[] | null {
  try {
    return deserializeHoldings(localStorage.getItem(HOLDINGS_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveHoldingsToStorage(holdings: readonly PortfolioHolding[]): void {
  try {
    localStorage.setItem(HOLDINGS_STORAGE_KEY, serializeHoldings(holdings));
  } catch {
    // ignore quota errors
  }
}

/**
 * Compact private URL hash codec: #p=AAPL:70:218.65,GOOGL:110:178.5
 */
export function encodePortfolioHash(holdings: readonly PortfolioHolding[]): string {
  const parts = holdings.map((h) => {
    const cost = h.avgCost !== null ? h.avgCost.toString() : '';
    return `${encodeURIComponent(h.symbol)}:${h.shares}${cost ? `:${cost}` : ''}`;
  });
  return `#p=${parts.join(',')}`;
}

export function decodePortfolioHash(hash: string): PortfolioHolding[] | null {
  const match = hash.match(/[#&?]p=([^&]+)/);
  if (!match || !match[1]) return null;
  const entries = match[1].split(',').filter(Boolean);
  if (entries.length === 0) return null;

  const now = Date.now();
  const out: PortfolioHolding[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const [rawSym, rawShares, rawCost] = entry.split(':');
    const symbol = decodeURIComponent(rawSym || '').trim().toUpperCase();
    const shares = Number(rawShares);
    const avgCost = rawCost !== undefined && rawCost !== '' ? Number(rawCost) : null;
    if (!symbol || !Number.isFinite(shares) || shares <= 0 || seen.has(symbol)) continue;
    seen.add(symbol);
    const cat = CATALOG_BY_SYMBOL.get(symbol);
    const name = cat?.name ?? symbol;
    const sector = cat?.sector ?? 'Other';
    out.push({
      symbol,
      name,
      assetType: inferAssetType({ isEtf: cat?.isEtf, sector, name }),
      currency: inferCurrency(symbol, cat?.currency),
      shares,
      avgCost: avgCost !== null && Number.isFinite(avgCost) && avgCost > 0 ? avgCost : null,
      sector,
      industry: cat?.industry ?? 'General',
      country: cat?.country ?? 'US',
      exchange: cat?.exchange,
      addedAt: now,
      updatedAt: now
    });
  }
  return out.length > 0 ? out : null;
}

export function exportPortfolioCsv(summary: PortfolioSummary): string {
  const header = [
    'Symbol',
    'Company',
    'Type',
    'Currency',
    'Sector',
    'Industry',
    'Shares',
    'Price',
    'Day Change %',
    'Avg Cost',
    'Market Value (Native)',
    `Market Value (${summary.displayCurrency})`,
    'Book Cost (Native)',
    'Unrealized Gain/Loss (Native)',
    'Unrealized Return %',
    'Portfolio Weight %',
    'Trailing P/E',
    'Industry Benchmark P/E',
    'P/E Relative Valuation'
  ];

  const lines = [header.map(csvEscape).join(',')];
  for (const r of summary.rows) {
    lines.push(
      [
        r.holding.symbol,
        r.holding.name,
        r.holding.assetType,
        r.nativeCurrency,
        r.holding.sector,
        r.holding.industry,
        r.holding.shares,
        r.price > 0 ? r.price.toFixed(2) : '',
        r.quote ? r.dayChangePercent.toFixed(2) : '',
        r.holding.avgCost !== null ? r.holding.avgCost.toFixed(4) : '',
        r.marketValue.toFixed(2),
        r.marketValueDisplay.toFixed(2),
        r.bookCost !== null ? r.bookCost.toFixed(2) : '',
        r.unrealizedGainLoss !== null ? r.unrealizedGainLoss.toFixed(2) : '',
        r.unrealizedGainLossPct !== null ? r.unrealizedGainLossPct.toFixed(2) : '',
        r.weightPct.toFixed(2),
        r.trailingPE !== null ? r.trailingPE.toFixed(2) : '',
        r.peBubble.benchmarkPE.toFixed(1),
        r.peBubble.tierText
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return lines.join('\r\n');
}
