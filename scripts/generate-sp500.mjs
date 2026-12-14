#!/usr/bin/env node
/**
 * Generates src/data/stock-catalog.ts from the authoritative S&P 500 constituents
 * dataset plus curated flagship ETFs, ADRs, and major equities.
 *
 * Usage: node scripts/generate-sp500.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_FILE = resolve(__dirname, '../src/data/stock-catalog.ts');
const CSV_URL = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv';

/** Curated additional equities, ADRs, Canadian blue-chips, and flagship ETFs */
const EXTRAS = [
  // Global ADRs & international leaders (including screenshot examples)
  ['AZN', 'AstraZeneca PLC ADR', 'Health Care', 'Pharmaceuticals', 'GB', 'NASDAQ', false],
  ['BHP', 'BHP Group Ltd. ADR', 'Materials', 'Diversified Metals & Mining', 'AU', 'NYSE', false],
  ['RIO', 'Rio Tinto PLC ADR', 'Materials', 'Diversified Metals & Mining', 'GB', 'NYSE', false],
  ['TSM', 'Taiwan Semiconductor Mfg. ADR', 'Information Technology', 'Semiconductors', 'TW', 'NYSE', false],
  ['ASML', 'ASML Holding N.V.', 'Information Technology', 'Semiconductor Materials & Equipment', 'NL', 'NASDAQ', false],
  ['NVO', 'Novo Nordisk A/S ADR', 'Health Care', 'Pharmaceuticals', 'DK', 'NYSE', false],
  ['SAP', 'SAP SE ADR', 'Information Technology', 'Application Software', 'DE', 'NYSE', false],
  ['SONY', 'Sony Group Corp. ADR', 'Consumer Discretionary', 'Consumer Electronics', 'JP', 'NYSE', false],
  ['TM', 'Toyota Motor Corp. ADR', 'Consumer Discretionary', 'Automobile Manufacturers', 'JP', 'NYSE', false],
  ['SHEL', 'Shell PLC ADR', 'Energy', 'Integrated Oil & Gas', 'GB', 'NYSE', false],
  ['BP', 'BP PLC ADR', 'Energy', 'Integrated Oil & Gas', 'GB', 'NYSE', false],
  ['UL', 'Unilever PLC ADR', 'Consumer Staples', 'Personal Care Products', 'GB', 'NYSE', false],
  ['HSBC', 'HSBC Holdings PLC ADR', 'Financials', 'Diversified Banks', 'GB', 'NYSE', false],
  ['NVS', 'Novartis AG ADR', 'Health Care', 'Pharmaceuticals', 'CH', 'NYSE', false],
  ['GSK', 'GSK PLC ADR', 'Health Care', 'Pharmaceuticals', 'GB', 'NYSE', false],
  ['SNY', 'Sanofi ADR', 'Health Care', 'Pharmaceuticals', 'FR', 'NASDAQ', false],
  ['TTE', 'TotalEnergies SE ADR', 'Energy', 'Integrated Oil & Gas', 'FR', 'NYSE', false],
  ['VALE', 'Vale S.A. ADR', 'Materials', 'Diversified Metals & Mining', 'BR', 'NYSE', false],
  ['ARM', 'Arm Holdings PLC ADR', 'Information Technology', 'Semiconductors', 'GB', 'NASDAQ', false],
  ['MELI', 'MercadoLibre Inc.', 'Consumer Discretionary', 'Broadline Retail', 'UY', 'NASDAQ', false],
  ['BABA', 'Alibaba Group Holding ADR', 'Consumer Discretionary', 'Broadline Retail', 'CN', 'NYSE', false],
  ['PDD', 'PDD Holdings Inc. ADR', 'Consumer Discretionary', 'Broadline Retail', 'CN', 'NASDAQ', false],
  ['NU', 'Nu Holdings Ltd.', 'Financials', 'Diversified Banks', 'BR', 'NYSE', false],
  ['SE', 'Sea Ltd. ADR', 'Communication Services', 'Interactive Home Entertainment', 'SG', 'NYSE', false],
  ['SPOT', 'Spotify Technology S.A.', 'Communication Services', 'Movies & Entertainment', 'SE', 'NYSE', false],
  ['FERG', 'Ferguson Enterprises Inc.', 'Industrials', 'Trading Companies & Distributors', 'US', 'NYSE', false],
  // Canadian US-listed & TSX leaders
  ['SHOP', 'Shopify Inc.', 'Information Technology', 'Internet Services & Infrastructure', 'CA', 'NYSE', false],
  ['RY', 'Royal Bank of Canada', 'Financials', 'Diversified Banks', 'CA', 'NYSE', false],
  ['TD', 'Toronto-Dominion Bank', 'Financials', 'Diversified Banks', 'CA', 'NYSE', false],
  ['BMO', 'Bank of Montreal', 'Financials', 'Diversified Banks', 'CA', 'NYSE', false],
  ['BNS', 'Bank of Nova Scotia', 'Financials', 'Diversified Banks', 'CA', 'NYSE', false],
  ['CM', 'Canadian Imperial Bank of Commerce', 'Financials', 'Diversified Banks', 'CA', 'NYSE', false],
  ['ENB', 'Enbridge Inc.', 'Energy', 'Oil & Gas Storage & Transportation', 'CA', 'NYSE', false],
  ['CNQ', 'Canadian Natural Resources', 'Energy', 'Oil & Gas Exploration & Production', 'CA', 'NYSE', false],
  ['SU', 'Suncor Energy Inc.', 'Energy', 'Integrated Oil & Gas', 'CA', 'NYSE', false],
  ['CP', 'Canadian Pacific Kansas City', 'Industrials', 'Rail Transportation', 'CA', 'NYSE', false],
  ['CNI', 'Canadian National Railway', 'Industrials', 'Rail Transportation', 'CA', 'NYSE', false],
  ['BCE', 'BCE Inc.', 'Communication Services', 'Integrated Telecommunication Services', 'CA', 'NYSE', false],
  ['MFC', 'Manulife Financial Corp.', 'Financials', 'Life & Health Insurance', 'CA', 'NYSE', false],
  // Popular US Growth / Tech / Mid-Large Caps outside S&P 500
  ['SNOW', 'Snowflake Inc.', 'Information Technology', 'Internet Services & Infrastructure', 'US', 'NYSE', false],
  ['NET', 'Cloudflare Inc.', 'Information Technology', 'Internet Services & Infrastructure', 'US', 'NYSE', false],
  ['ZS', 'Zscaler Inc.', 'Information Technology', 'Systems Software', 'US', 'NASDAQ', false],
  ['RDDT', 'Reddit Inc.', 'Communication Services', 'Interactive Media & Services', 'US', 'NYSE', false],
  ['RKLB', 'Rocket Lab USA Inc.', 'Industrials', 'Aerospace & Defense', 'US', 'NASDAQ', false],
  ['SOFI', 'SoFi Technologies Inc.', 'Financials', 'Consumer Finance', 'US', 'NASDAQ', false],
  ['MSTR', 'Strategy Inc.', 'Information Technology', 'Application Software', 'US', 'NASDAQ', false],
  ['RIVN', 'Rivian Automotive Inc.', 'Consumer Discretionary', 'Automobile Manufacturers', 'US', 'NASDAQ', false],
  ['OKLO', 'Oklo Inc.', 'Utilities', 'Independent Power Producers & Energy Traders', 'US', 'NYSE', false],
  ['SMR', 'NuScale Power Corp.', 'Industrials', 'Electrical Components & Equipment', 'US', 'NYSE', false],
  ['IONQ', 'IonQ Inc.', 'Information Technology', 'Technology Hardware, Storage & Peripherals', 'US', 'NYSE', false],
  ['HIMS', 'Hims & Hers Health Inc.', 'Health Care', 'Health Care Services', 'US', 'NYSE', false],
  ['DUOL', 'Duolingo Inc.', 'Consumer Discretionary', 'Education Services', 'US', 'NASDAQ', false],
  ['DKNG', 'DraftKings Inc.', 'Consumer Discretionary', 'Casinos & Gaming', 'US', 'NASDAQ', false],
  ['ROKU', 'Roku Inc.', 'Communication Services', 'Movies & Entertainment', 'US', 'NASDAQ', false],
  ['MRVL', 'Marvell Technology Inc.', 'Information Technology', 'Semiconductors', 'US', 'NASDAQ', false],
  ['TEAM', 'Atlassian Corp.', 'Information Technology', 'Application Software', 'US', 'NASDAQ', false],
  ['PINS', 'Pinterest Inc.', 'Communication Services', 'Interactive Media & Services', 'US', 'NYSE', false],
  ['SNAP', 'Snap Inc.', 'Communication Services', 'Interactive Media & Services', 'US', 'NYSE', false],
  ['U', 'Unity Software Inc.', 'Information Technology', 'Application Software', 'US', 'NYSE', false],
  // Flagship ETFs & Index Funds
  ['SPY', 'SPDR S&P 500 ETF Trust', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', false],
  ['VOO', 'Vanguard S&P 500 ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', false],
  ['IVV', 'iShares Core S&P 500 ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', false],
  ['VTI', 'Vanguard Total Stock Market ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', false],
  ['QQQ', 'Invesco QQQ Trust (NASDAQ-100)', 'ETF', 'Technology & Growth ETF', 'US', 'NASDAQ', false],
  ['QQQM', 'Invesco NASDAQ 100 ETF', 'ETF', 'Technology & Growth ETF', 'US', 'NASDAQ', false],
  ['DIA', 'SPDR Dow Jones Industrial Avg ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', false],
  ['IWM', 'iShares Russell 2000 ETF', 'ETF', 'Small-Cap Index ETF', 'US', 'NYSE Arca', false],
  ['SCHD', 'Schwab U.S. Dividend Equity ETF', 'ETF', 'Dividend Equity ETF', 'US', 'NYSE Arca', false],
  ['VIG', 'Vanguard Dividend Appreciation ETF', 'ETF', 'Dividend Equity ETF', 'US', 'NYSE Arca', false],
  ['VYM', 'Vanguard High Dividend Yield ETF', 'ETF', 'Dividend Equity ETF', 'US', 'NYSE Arca', false],
  ['JEPI', 'JPMorgan Equity Premium Income ETF', 'ETF', 'Income Equity ETF', 'US', 'NYSE Arca', false],
  ['JEPQ', 'JPMorgan Nasdaq Equity Premium ETF', 'ETF', 'Income Equity ETF', 'US', 'NASDAQ', false],
  ['BOTZ', 'Global X Robotics & AI ETF', 'ETF', 'Thematic AI & Robotics ETF', 'US', 'NASDAQ', false],
  ['SMH', 'VanEck Semiconductor ETF', 'ETF', 'Semiconductor Sector ETF', 'US', 'NASDAQ', false],
  ['SOXX', 'iShares Semiconductor ETF', 'ETF', 'Semiconductor Sector ETF', 'US', 'NASDAQ', false],
  ['XLK', 'Technology Select Sector SPDR', 'ETF', 'Technology Sector ETF', 'US', 'NYSE Arca', false],
  ['XLF', 'Financial Select Sector SPDR', 'ETF', 'Financials Sector ETF', 'US', 'NYSE Arca', false],
  ['XLE', 'Energy Select Sector SPDR', 'ETF', 'Energy Sector ETF', 'US', 'NYSE Arca', false],
  ['XLV', 'Health Care Select Sector SPDR', 'ETF', 'Health Care Sector ETF', 'US', 'NYSE Arca', false],
  ['ARKK', 'ARK Innovation ETF', 'ETF', 'Thematic Innovation ETF', 'US', 'NYSE Arca', false],
  ['VXUS', 'Vanguard Total International ETF', 'ETF', 'International Equity ETF', 'US', 'NASDAQ', false],
  ['VEA', 'Vanguard FTSE Developed Markets ETF', 'ETF', 'International Equity ETF', 'US', 'NYSE Arca', false],
  ['VWO', 'Vanguard FTSE Emerging Markets ETF', 'ETF', 'Emerging Markets ETF', 'US', 'NYSE Arca', false],
  ['BND', 'Vanguard Total Bond Market ETF', 'ETF', 'Fixed Income ETF', 'US', 'NASDAQ', false],
  ['TLT', 'iShares 20+ Year Treasury Bond ETF', 'ETF', 'Treasury Bond ETF', 'US', 'NASDAQ', false],
  ['GLD', 'SPDR Gold Shares', 'ETF', 'Commodities ETF', 'US', 'NYSE Arca', false],
  ['SLV', 'iShares Silver Trust', 'ETF', 'Commodities ETF', 'US', 'NYSE Arca', false],
  ['IBIT', 'iShares Bitcoin Trust ETF', 'ETF', 'Digital Asset ETF', 'US', 'NASDAQ', false],
  ['VFV.TO', 'Vanguard S&P 500 Index ETF (CAD)', 'ETF', 'Broad Market Index ETF', 'CA', 'TSX', false],
  ['XEQT.TO', 'iShares Core Equity ETF Portfolio', 'ETF', 'All-Equity Index ETF', 'CA', 'TSX', false],
  ['VEQT.TO', 'Vanguard All-Equity ETF Portfolio', 'ETF', 'All-Equity Index ETF', 'CA', 'TSX', false]
];

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

async function main() {
  const res = await fetch(CSV_URL, { headers: { 'User-Agent': 'TrueStockTracker/1.0' } });
  if (!res.ok) throw new Error(`Failed to fetch S&P 500 CSV: ${res.status}`);
  const csv = await res.text();
  const lines = csv.trim().split(/\r?\n/);

  const seen = new Set();
  const records = [];

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCsvLine(lines[i]);
    const rawSym = cols[0];
    const name = cols[1];
    const sector = cols[2] || 'Other';
    const subIndustry = cols[3] || sector;
    if (!rawSym || !name) continue;
    // Yahoo Finance uses hyphens for class shares (BRK-B, BF-B)
    const symbol = rawSym.replace(/\./g, '-').toUpperCase();
    if (seen.has(symbol)) continue;
    seen.add(symbol);
    records.push([symbol, name, sector, subIndustry, 'US', '', true]);
  }

  for (const extra of EXTRAS) {
    const sym = String(extra[0]).toUpperCase();
    if (seen.has(sym)) continue;
    seen.add(sym);
    records.push(extra);
  }

  records.sort((a, b) => String(a[0]).localeCompare(String(b[0])));

  const sp500Count = records.filter((r) => r[6] === true).length;

  const linesOut = [
    '/**',
    ' * True Stock Tracker — Curated Equity & ETF Catalog',
    ` * Contains ${sp500Count} S&P 500 constituents + ${records.length - sp500Count} major ETFs, ADRs & blue-chips (${records.length} total).`,
    ' * Auto-generated by scripts/generate-sp500.mjs. Live Yahoo Finance search extends this to all global tickers.',
    ' */',
    '',
    'import type { StockCatalogEntry } from \'../core/types.js\';',
    '',
    'type CompactRow = readonly [',
    '  symbol: string,',
    '  name: string,',
    '  sector: string,',
    '  industry: string,',
    '  country: string,',
    '  exchange: string,',
    '  isSp500: 0 | 1',
    '];',
    '',
    'const RAW_CATALOG: readonly CompactRow[] = [',
    ...records.map(
      ([sym, name, sector, sub, country, exch, isSp]) =>
        `  [${JSON.stringify(sym)}, ${JSON.stringify(name)}, ${JSON.stringify(sector)}, ${JSON.stringify(sub)}, ${JSON.stringify(country)}, ${JSON.stringify(exch)}, ${isSp ? 1 : 0}],`
    ),
    '];',
    '',
    'export const STOCK_CATALOG: readonly StockCatalogEntry[] = RAW_CATALOG.map(',
    '  ([symbol, name, sector, industry, country, exchange, isSp500]) => ({',
    '    symbol,',
    '    name,',
    '    sector,',
    '    industry,',
    '    country,',
    '    exchange: exchange || undefined,',
    '    isSp500: isSp500 === 1,',
    '    isEtf: sector === \'ETF\'',
    '  })',
    ');',
    '',
    'export const CATALOG_BY_SYMBOL: ReadonlyMap<string, StockCatalogEntry> = new Map(',
    '  STOCK_CATALOG.map((item) => [item.symbol, item])',
    ');',
    '',
    `export const SP500_COUNT = ${sp500Count};`,
    ''
  ];

  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, linesOut.join('\n'), 'utf8');
  console.log(`Generated ${OUT_FILE}: ${records.length} entries (${sp500Count} S&P 500 + ${records.length - sp500Count} extras).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
