import { describe, expect, it } from 'vitest';
import {
  getInlinePrefillHint,
  mergeSearchSuggestions,
  searchLocalCatalog
} from '../src/core/catalog-search.js';
import { SP500_COUNT, STOCK_CATALOG } from '../src/data/stock-catalog.js';

describe('S&P 500+ Stock Catalog & Instant Pre-Fill Search', () => {
  it('contains all 500+ S&P 500 constituents plus flagship ETFs and ADRs', () => {
    expect(SP500_COUNT).toBeGreaterThanOrEqual(500);
    expect(STOCK_CATALOG.length).toBeGreaterThanOrEqual(580);
  });

  it('ranks exact ticker and prefix matches first, including dotted class shares (BRK.B -> BRK-B)', () => {
    const emptyHeld = new Set<string>();

    const aapl = searchLocalCatalog('AAPL', emptyHeld);
    expect(aapl[0].symbol).toBe('AAPL');

    const brk = searchLocalCatalog('BRK.B', emptyHeld);
    expect(brk[0].symbol).toBe('BRK-B');

    const costco = searchLocalCatalog('Costco', emptyHeld);
    expect(costco[0].symbol).toBe('COST');

    const alphabet = searchLocalCatalog('Alphabet', emptyHeld);
    expect(['GOOG', 'GOOGL']).toContain(alphabet[0].symbol);
  });

  it('generates clean pre-fill hint and deduplicates local + Yahoo remote results', () => {
    const local = searchLocalCatalog('NV', new Set(['NVDA']));
    expect(local[0].symbol).toBe('NVDA');
    expect(local[0].inPortfolio).toBe(true);
    expect(getInlinePrefillHint('NV', local[0])).toContain('NVDA');

    const merged = mergeSearchSuggestions(local, [
      { ...local[0], source: 'yahoo' },
      {
        symbol: 'NVTS',
        name: 'Navitas Semiconductor Corp.',
        sector: 'Technology',
        industry: 'Semiconductors',
        country: 'US',
        isSp500: false,
        source: 'yahoo',
        inPortfolio: false
      }
    ]);
    const nvdaCount = merged.filter((m) => m.symbol === 'NVDA').length;
    expect(nvdaCount).toBe(1);
    expect(merged.some((m) => m.symbol === 'NVTS')).toBe(true);
  });
});
