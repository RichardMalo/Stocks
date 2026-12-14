/**
 * True Stock Tracker — Instant Pre-Fill Autocomplete Search Engine
 * Searches all 503+ S&P 500 constituents + 88 ETFs/ADRs locally in <1ms,
 * and seamlessly merges live Yahoo Finance search hits for global coverage.
 */

import type { SearchSuggestion } from './types.js';
import { STOCK_CATALOG } from '../data/stock-catalog.js';

interface ScoredEntry {
  score: number;
  suggestion: SearchSuggestion;
}

/**
 * Instant local search across the 590+ built-in S&P 500, ADR & ETF catalog.
 */
export function searchLocalCatalog(
  rawQuery: string,
  heldSymbols: ReadonlySet<string>,
  limit = 12
): SearchSuggestion[] {
  const q = rawQuery.trim();
  const qUpper = q.toUpperCase();
  const qNorm = qUpper.replace(/\./g, '-');
  const qLower = q.toLowerCase();

  // When query is empty, show curated popular blue-chips & ETFs for instant discovery
  if (!q) {
    const popular = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA', 'BRK-B', 'COST', 'JPM', 'VOO', 'QQQ'];
    const bySym = new Map(STOCK_CATALOG.map((c) => [c.symbol, c]));
    return popular
      .map((sym) => bySym.get(sym))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .slice(0, limit)
      .map((item) => ({
        ...item,
        source: 'catalog' as const,
        inPortfolio: heldSymbols.has(item.symbol)
      }));
  }

  const scored: ScoredEntry[] = [];

  for (const item of STOCK_CATALOG) {
    const sym = item.symbol;
    const symDot = sym.replace(/-/g, '.');
    const nameLower = item.name.toLowerCase();
    const sectorLower = item.sector.toLowerCase();
    const industryLower = item.industry.toLowerCase();

    let score = 0;

    if (sym === qUpper || sym === qNorm || symDot === qUpper) {
      score = 1200;
    } else if (sym.startsWith(qUpper) || sym.startsWith(qNorm) || symDot.startsWith(qUpper)) {
      score = 900 - sym.length * 4;
    } else if (nameLower.startsWith(qLower)) {
      score = 720;
    } else if (
      nameLower.includes(` ${qLower}`) ||
      nameLower.includes(`-${qLower}`) ||
      nameLower.includes(`.${qLower}`)
    ) {
      score = 540;
    } else if (sym.includes(qUpper) || sym.includes(qNorm)) {
      score = 420;
    } else if (nameLower.includes(qLower)) {
      score = 320;
    } else if (industryLower.includes(qLower) || sectorLower.includes(qLower)) {
      score = 160;
    }

    if (score > 0) {
      if (item.isSp500) score += 25;
      if (heldSymbols.has(sym)) score += 10;
      scored.push({
        score,
        suggestion: {
          ...item,
          source: 'catalog',
          inPortfolio: heldSymbols.has(sym)
        }
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.suggestion.symbol.localeCompare(b.suggestion.symbol));
  return scored.slice(0, limit).map((s) => s.suggestion);
}

/**
 * Merges instant local matches with asynchronous Yahoo Finance search hits without duplicates.
 */
export function mergeSearchSuggestions(
  local: readonly SearchSuggestion[],
  remote: readonly SearchSuggestion[],
  limit = 14
): SearchSuggestion[] {
  const seen = new Set<string>();
  const merged: SearchSuggestion[] = [];

  for (const item of local) {
    if (!seen.has(item.symbol)) {
      seen.add(item.symbol);
      merged.push(item);
    }
  }
  for (const item of remote) {
    if (!seen.has(item.symbol)) {
      seen.add(item.symbol);
      merged.push(item);
    }
  }

  return merged.slice(0, limit);
}

/**
 * Returns the inline ghost pre-fill suffix (e.g. typing "AAP" suggests "L — Apple Inc.")
 * for crisp terminal/atelier pre-fill assistance.
 */
export function getInlinePrefillHint(
  query: string,
  topSuggestion: SearchSuggestion | undefined
): string {
  const q = query.trim();
  if (!q || !topSuggestion) return '';
  const sym = topSuggestion.symbol;
  if (sym.startsWith(q.toUpperCase()) && sym.length >= q.length) {
    return `${sym} — ${topSuggestion.name}`;
  }
  return `${sym} — ${topSuggestion.name}`;
}
