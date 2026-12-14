#!/usr/bin/env node
/**
 * Generates src/data/stock-catalog.ts from the authoritative S&P 500 constituents
 * dataset plus comprehensive Canadian S&P/TSX 60 & TSX Composite equities (both TSX .TO
 * in CAD and US NYSE/NASDAQ dual listings in USD), flagship US & Canadian ETFs, and global ADRs.
 *
 * Usage: node scripts/generate-sp500.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_FILE = resolve(__dirname, '../src/data/stock-catalog.ts');
const CSV_URL = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv';

/**
 * Dual-listed Canadian companies: each entry automatically generates BOTH
 * the Toronto Stock Exchange (.TO, CAD) listing AND the US (NYSE/NASDAQ, USD) listing,
 * linked via dualSymbol so search shows both and logos resolve accurately without US ticker collisions!
 *
 * Tuple: [tsxSymbol, usSymbol, usExchange, companyName, sector, industry]
 */
const CANADIAN_DUAL_LISTED = [
  // Telecom & Media
  ['T.TO', 'TU', 'NYSE', 'TELUS Corp.', 'Communication Services', 'Integrated Telecommunication Services'],
  ['BCE.TO', 'BCE', 'NYSE', 'BCE Inc.', 'Communication Services', 'Integrated Telecommunication Services'],
  ['RCI-B.TO', 'RCI', 'NYSE', 'Rogers Communications Inc.', 'Communication Services', 'Wireless Telecommunication Services'],
  // Big Banks & Financials
  ['RY.TO', 'RY', 'NYSE', 'Royal Bank of Canada', 'Financials', 'Diversified Banks'],
  ['TD.TO', 'TD', 'NYSE', 'Toronto-Dominion Bank', 'Financials', 'Diversified Banks'],
  ['BMO.TO', 'BMO', 'NYSE', 'Bank of Montreal', 'Financials', 'Diversified Banks'],
  ['BNS.TO', 'BNS', 'NYSE', 'Bank of Nova Scotia (Scotiabank)', 'Financials', 'Diversified Banks'],
  ['CM.TO', 'CM', 'NYSE', 'Canadian Imperial Bank of Commerce (CIBC)', 'Financials', 'Diversified Banks'],
  ['MFC.TO', 'MFC', 'NYSE', 'Manulife Financial Corp.', 'Financials', 'Life & Health Insurance'],
  ['SLF.TO', 'SLF', 'NYSE', 'Sun Life Financial Inc.', 'Financials', 'Life & Health Insurance'],
  ['BN.TO', 'BN', 'NYSE', 'Brookfield Corp.', 'Financials', 'Asset Management & Custody Banks'],
  ['BAM.TO', 'BAM', 'NYSE', 'Brookfield Asset Management Ltd.', 'Financials', 'Asset Management & Custody Banks'],
  ['BBU-UN.TO', 'BBU', 'NYSE', 'Brookfield Business Partners LP', 'Industrials', 'Industrial Conglomerates'],
  // Energy & Pipelines
  ['ENB.TO', 'ENB', 'NYSE', 'Enbridge Inc.', 'Energy', 'Oil & Gas Storage & Transportation'],
  ['TRP.TO', 'TRP', 'NYSE', 'TC Energy Corp.', 'Energy', 'Oil & Gas Storage & Transportation'],
  ['PPL.TO', 'PBA', 'NYSE', 'Pembina Pipeline Corp.', 'Energy', 'Oil & Gas Storage & Transportation'],
  ['CNQ.TO', 'CNQ', 'NYSE', 'Canadian Natural Resources Ltd.', 'Energy', 'Oil & Gas Exploration & Production'],
  ['SU.TO', 'SU', 'NYSE', 'Suncor Energy Inc.', 'Energy', 'Integrated Oil & Gas'],
  ['CVE.TO', 'CVE', 'NYSE', 'Cenovus Energy Inc.', 'Energy', 'Integrated Oil & Gas'],
  ['IMO.TO', 'IMO', 'NYSE American', 'Imperial Oil Ltd.', 'Energy', 'Integrated Oil & Gas'],
  ['OVV.TO', 'OVV', 'NYSE', 'Ovintiv Inc.', 'Energy', 'Oil & Gas Exploration & Production'],
  ['BTE.TO', 'BTE', 'NYSE', 'Baytex Energy Corp.', 'Energy', 'Oil & Gas Exploration & Production'],
  ['VET.TO', 'VET', 'NYSE', 'Vermilion Energy Inc.', 'Energy', 'Oil & Gas Exploration & Production'],
  ['CCO.TO', 'CCJ', 'NYSE', 'Cameco Corp.', 'Energy', 'Uranium & Nuclear Fuel'],
  ['NXE.TO', 'NXE', 'NYSE', 'NexGen Energy Ltd.', 'Energy', 'Uranium & Nuclear Fuel'],
  // Technology & Software
  ['SHOP.TO', 'SHOP', 'NYSE', 'Shopify Inc.', 'Information Technology', 'Internet Services & Infrastructure'],
  ['GIB-A.TO', 'GIB', 'NYSE', 'CGI Inc.', 'Information Technology', 'IT Consulting & Other Services'],
  ['OTEX.TO', 'OTEX', 'NASDAQ', 'Open Text Corp.', 'Information Technology', 'Application Software'],
  ['CLS.TO', 'CLS', 'NYSE', 'Celestica Inc.', 'Information Technology', 'Electronic Manufacturing Services'],
  ['DSG.TO', 'DSGX', 'NASDAQ', 'Descartes Systems Group Inc.', 'Information Technology', 'Application Software'],
  ['BB.TO', 'BB', 'NYSE', 'BlackBerry Ltd.', 'Information Technology', 'Systems Software'],
  ['LSPD.TO', 'LSPD', 'NYSE', 'Lightspeed Commerce Inc.', 'Information Technology', 'Application Software'],
  ['DOO.TO', 'DOOO', 'NASDAQ', 'BRP Inc.', 'Consumer Discretionary', 'Leisure Products'],
  // Rails, Industrials & Professional Services
  ['CNR.TO', 'CNI', 'NYSE', 'Canadian National Railway Co.', 'Industrials', 'Rail Transportation'],
  ['CP.TO', 'CP', 'NYSE', 'Canadian Pacific Kansas City Ltd.', 'Industrials', 'Rail Transportation'],
  ['TRI.TO', 'TRI', 'NYSE', 'Thomson Reuters Corp.', 'Industrials', 'Research & Consulting Services'],
  ['WCN.TO', 'WCN', 'NYSE', 'Waste Connections Inc.', 'Industrials', 'Environmental & Facilities Services'],
  ['STN.TO', 'STN', 'NYSE', 'Stantec Inc.', 'Industrials', 'Construction & Engineering'],
  ['TFII.TO', 'TFII', 'NYSE', 'TFI International Inc.', 'Industrials', 'Cargo Ground Transportation'],
  ['CAE.TO', 'CAE', 'NYSE', 'CAE Inc.', 'Industrials', 'Aerospace & Defense'],
  ['RBA.TO', 'RBA', 'NYSE', 'RB Global Inc. (Ritchie Bros.)', 'Industrials', 'Diversified Support Services'],
  ['GFL.TO', 'GFL', 'NYSE', 'GFL Environmental Inc.', 'Industrials', 'Environmental & Facilities Services'],
  // Utilities & Infrastructure
  ['FTS.TO', 'FTS', 'NYSE', 'Fortis Inc.', 'Utilities', 'Electric Utilities'],
  ['AQN.TO', 'AQN', 'NYSE', 'Algonquin Power & Utilities Corp.', 'Utilities', 'Multi-Utilities'],
  ['BIP-UN.TO', 'BIP', 'NYSE', 'Brookfield Infrastructure Partners LP', 'Utilities', 'Multi-Utilities'],
  ['BEP-UN.TO', 'BEP', 'NYSE', 'Brookfield Renewable Partners LP', 'Utilities', 'Renewable Electricity'],
  // Mining, Gold, Fertilizers & Materials
  ['AEM.TO', 'AEM', 'NYSE', 'Agnico Eagle Mines Ltd.', 'Materials', 'Gold'],
  ['ABX.TO', 'GOLD', 'NYSE', 'Barrick Gold Corp.', 'Materials', 'Gold'],
  ['FNV.TO', 'FNV', 'NYSE', 'Franco-Nevada Corp.', 'Materials', 'Gold'],
  ['WPM.TO', 'WPM', 'NYSE', 'Wheaton Precious Metals Corp.', 'Materials', 'Gold'],
  ['K.TO', 'KGC', 'NYSE', 'Kinross Gold Corp.', 'Materials', 'Gold'],
  ['AGI.TO', 'AGI', 'NYSE', 'Alamos Gold Inc.', 'Materials', 'Gold'],
  ['PAAS.TO', 'PAAS', 'NYSE', 'Pan American Silver Corp.', 'Materials', 'Silver'],
  ['BTO.TO', 'BTG', 'NYSE American', 'B2Gold Corp.', 'Materials', 'Gold'],
  ['EQX.TO', 'EQX', 'NYSE American', 'Equinox Gold Corp.', 'Materials', 'Gold'],
  ['NTR.TO', 'NTR', 'NYSE', 'Nutrien Ltd.', 'Materials', 'Fertilizers & Agricultural Chemicals'],
  ['TECK-B.TO', 'TECK', 'NYSE', 'Teck Resources Ltd.', 'Materials', 'Diversified Metals & Mining'],
  ['HBM.TO', 'HBM', 'NYSE', 'Hudbay Minerals Inc.', 'Materials', 'Copper'],
  ['WFG.TO', 'WFG', 'NYSE', 'West Fraser Timber Co. Ltd.', 'Materials', 'Forest Products'],
  ['CCL-B.TO', 'CCDBF', 'OTC', 'CCL Industries Inc.', 'Materials', 'Metal, Glass & Plastic Containers'],
  ['MX.TO', 'MEOH', 'NASDAQ', 'Methanex Corp.', 'Materials', 'Commodity Chemicals'],
  // Consumer, Retail & Auto
  ['QSR.TO', 'QSR', 'NYSE', 'Restaurant Brands International Inc. (Tim Hortons)', 'Consumer Discretionary', 'Restaurants'],
  ['MG.TO', 'MGA', 'NYSE', 'Magna International Inc.', 'Consumer Discretionary', 'Automotive Parts & Equipment'],
  ['GIL.TO', 'GIL', 'NYSE', 'Gildan Activewear Inc.', 'Consumer Discretionary', 'Apparel, Accessories & Luxury Goods'],
  ['GOOS.TO', 'GOOS', 'NYSE', 'Canada Goose Holdings Inc.', 'Consumer Discretionary', 'Apparel, Accessories & Luxury Goods'],
  // Health Care & Real Estate
  ['BHC.TO', 'BHC', 'NYSE', 'Bausch Health Companies Inc.', 'Health Care', 'Pharmaceuticals'],
  ['TLRY.TO', 'TLRY', 'NASDAQ', 'Tilray Brands Inc.', 'Health Care', 'Pharmaceuticals'],
  ['FSV.TO', 'FSV', 'NASDAQ', 'FirstService Corp.', 'Real Estate', 'Real Estate Services'],
  ['CIGI.TO', 'CIGI', 'NASDAQ', 'Colliers International Group Inc.', 'Real Estate', 'Real Estate Services']
];

/**
 * Pure TSX / TSXV Canadian Blue Chips (traded primarily in CAD on Toronto Stock Exchange)
 * Tuple: [symbol, name, sector, industry, exchange]
 */
const CANADIAN_TSX_ONLY = [
  ['CSU.TO', 'Constellation Software Inc.', 'Information Technology', 'Application Software', 'TSX'],
  ['TOI.V', 'Topicus.com Inc.', 'Information Technology', 'Application Software', 'TSXV'],
  ['LMN.V', 'Lumine Group Inc.', 'Information Technology', 'Application Software', 'TSXV'],
  ['KXS.TO', 'Kinaxis Inc.', 'Information Technology', 'Application Software', 'TSX'],
  ['ENGH.TO', 'Enghouse Systems Ltd.', 'Information Technology', 'Application Software', 'TSX'],
  ['NA.TO', 'National Bank of Canada', 'Financials', 'Diversified Banks', 'TSX'],
  ['IFC.TO', 'Intact Financial Corp.', 'Financials', 'Property & Casualty Insurance', 'TSX'],
  ['FFH.TO', 'Fairfax Financial Holdings Ltd.', 'Financials', 'Property & Casualty Insurance', 'TSX'],
  ['POW.TO', 'Power Corporation of Canada', 'Financials', 'Life & Health Insurance', 'TSX'],
  ['GWO.TO', 'Great-West Lifeco Inc.', 'Financials', 'Life & Health Insurance', 'TSX'],
  ['IAG.TO', 'iA Financial Corp. Inc.', 'Financials', 'Life & Health Insurance', 'TSX'],
  ['X.TO', 'TMX Group Ltd.', 'Financials', 'Financial Exchanges & Data', 'TSX'],
  ['EQB.TO', 'EQB Inc. (Equitable Bank)', 'Financials', 'Regional Banks', 'TSX'],
  ['GSY.TO', 'goeasy Ltd.', 'Financials', 'Consumer Finance', 'TSX'],
  ['IGM.TO', 'IGM Financial Inc.', 'Financials', 'Asset Management & Custody Banks', 'TSX'],
  ['ONEX.TO', 'Onex Corp.', 'Financials', 'Asset Management & Custody Banks', 'TSX'],
  ['ATD.TO', 'Alimentation Couche-Tard Inc.', 'Consumer Staples', 'Food Retail', 'TSX'],
  ['L.TO', 'Loblaw Companies Ltd.', 'Consumer Staples', 'Food Retail', 'TSX'],
  ['DOL.TO', 'Dollarama Inc.', 'Consumer Discretionary', 'Broadline Retail', 'TSX'],
  ['MRU.TO', 'Metro Inc.', 'Consumer Staples', 'Food Retail', 'TSX'],
  ['EMP-A.TO', 'Empire Company Ltd. (Sobeys)', 'Consumer Staples', 'Food Retail', 'TSX'],
  ['WN.TO', 'George Weston Ltd.', 'Consumer Staples', 'Food Retail', 'TSX'],
  ['SAP.TO', 'Saputo Inc.', 'Consumer Staples', 'Packaged Foods & Meats', 'TSX'],
  ['CTC-A.TO', 'Canadian Tire Corp. Ltd.', 'Consumer Discretionary', 'Broadline Retail', 'TSX'],
  ['ATZ.TO', 'Aritzia Inc.', 'Consumer Discretionary', 'Apparel Retail', 'TSX'],
  ['QBR-B.TO', 'Quebecor Inc.', 'Communication Services', 'Integrated Telecommunication Services', 'TSX'],
  ['CCA.TO', 'Cogeco Communications Inc.', 'Communication Services', 'Cable & Satellite', 'TSX'],
  ['EMA.TO', 'Emera Inc.', 'Utilities', 'Electric Utilities', 'TSX'],
  ['H.TO', 'Hydro One Ltd.', 'Utilities', 'Electric Utilities', 'TSX'],
  ['CU.TO', 'Canadian Utilities Ltd.', 'Utilities', 'Multi-Utilities', 'TSX'],
  ['ACO-X.TO', 'ATCO Ltd.', 'Utilities', 'Multi-Utilities', 'TSX'],
  ['CPX.TO', 'Capital Power Corp.', 'Utilities', 'Independent Power Producers & Energy Traders', 'TSX'],
  ['TA.TO', 'TransAlta Corp.', 'Utilities', 'Independent Power Producers & Energy Traders', 'TSX'],
  ['NPI.TO', 'Northland Power Inc.', 'Utilities', 'Renewable Electricity', 'TSX'],
  ['TOU.TO', 'Tourmaline Oil Corp.', 'Energy', 'Oil & Gas Exploration & Production', 'TSX'],
  ['ARX.TO', 'ARC Resources Ltd.', 'Energy', 'Oil & Gas Exploration & Production', 'TSX'],
  ['KEY.TO', 'Keyera Corp.', 'Energy', 'Oil & Gas Storage & Transportation', 'TSX'],
  ['ALA.TO', 'AltaGas Ltd.', 'Energy', 'Oil & Gas Storage & Transportation', 'TSX'],
  ['GEI.TO', 'Gibson Energy Inc.', 'Energy', 'Oil & Gas Storage & Transportation', 'TSX'],
  ['WCP.TO', 'Whitecap Resources Inc.', 'Energy', 'Oil & Gas Exploration & Production', 'TSX'],
  ['PXT.TO', 'Parex Resources Inc.', 'Energy', 'Oil & Gas Exploration & Production', 'TSX'],
  ['PSK.TO', 'PrairieSky Royalty Ltd.', 'Energy', 'Oil & Gas Exploration & Production', 'TSX'],
  ['WSP.TO', 'WSP Global Inc.', 'Industrials', 'Construction & Engineering', 'TSX'],
  ['TIH.TO', 'Toromont Industries Ltd.', 'Industrials', 'Trading Companies & Distributors', 'TSX'],
  ['AC.TO', 'Air Canada', 'Industrials', 'Passenger Airlines', 'TSX'],
  ['BBD-B.TO', 'Bombardier Inc.', 'Industrials', 'Aerospace & Defense', 'TSX'],
  ['BYD.TO', 'Boyd Group Services Inc.', 'Industrials', 'Diversified Support Services', 'TSX'],
  ['FTT.TO', 'Finning International Inc.', 'Industrials', 'Trading Companies & Distributors', 'TSX'],
  ['SJ.TO', 'Stella-Jones Inc.', 'Materials', 'Forest Products', 'TSX'],
  ['FM.TO', 'First Quantum Minerals Ltd.', 'Materials', 'Copper', 'TSX'],
  ['IVN.TO', 'Ivanhoe Mines Ltd.', 'Materials', 'Diversified Metals & Mining', 'TSX'],
  ['LUN.TO', 'Lundin Mining Corp.', 'Materials', 'Diversified Metals & Mining', 'TSX'],
  ['CAR-UN.TO', 'Canadian Apartment Properties REIT (CAPREIT)', 'Real Estate', 'Multi-Family Residential REITs', 'TSX'],
  ['REI-UN.TO', 'RioCan Real Estate Investment Trust', 'Real Estate', 'Retail REITs', 'TSX'],
  ['SRU-UN.TO', 'SmartCentres Real Estate Investment Trust', 'Real Estate', 'Retail REITs', 'TSX'],
  ['GRT-UN.TO', 'Granite Real Estate Investment Trust', 'Real Estate', 'Industrial REITs', 'TSX'],
  ['CHP-UN.TO', 'Choice Properties REIT', 'Real Estate', 'Retail REITs', 'TSX'],
  ['HR-UN.TO', 'H&R Real Estate Investment Trust', 'Real Estate', 'Diversified REITs', 'TSX'],
  ['AP-UN.TO', 'Allied Properties REIT', 'Real Estate', 'Office REITs', 'TSX'],
  ['NWH-UN.TO', 'NorthWest Healthcare Properties REIT', 'Real Estate', 'Health Care REITs', 'TSX'],
  ['SIA.TO', 'Sienna Senior Living Inc.', 'Health Care', 'Health Care Facilities', 'TSX'],
  ['WELL.TO', 'WELL Health Technologies Corp.', 'Health Care', 'Health Care Technology', 'TSX']
];

/**
 * Flagship Canadian TSX ETFs (CAD)
 * Tuple: [symbol, name, industry]
 */
const CANADIAN_ETFS = [
  ['XIU.TO', 'iShares S&P/TSX 60 Index ETF', 'Canadian Large-Cap Index ETF'],
  ['XIC.TO', 'iShares Core S&P/TSX Capped Composite ETF', 'Canadian Total Market ETF'],
  ['VCN.TO', 'Vanguard FTSE Canada All Cap Index ETF', 'Canadian Total Market ETF'],
  ['ZCN.TO', 'BMO S&P/TSX Capped Composite Index ETF', 'Canadian Total Market ETF'],
  ['HXT.TO', 'Global X S&P/TSX 60 Index Corporate Class ETF', 'Canadian Large-Cap Index ETF'],
  ['VFV.TO', 'Vanguard S&P 500 Index ETF (CAD)', 'Broad Market Index ETF'],
  ['VSP.TO', 'Vanguard S&P 500 Index ETF (CAD-Hedged)', 'Broad Market Index ETF'],
  ['ZSP.TO', 'BMO S&P 500 Index ETF (CAD)', 'Broad Market Index ETF'],
  ['XUS.TO', 'iShares Core S&P 500 Index ETF (CAD)', 'Broad Market Index ETF'],
  ['HXS.TO', 'Global X S&P 500 Index Corporate Class ETF', 'Broad Market Index ETF'],
  ['XEQT.TO', 'iShares Core Equity ETF Portfolio', 'All-Equity Global Index ETF'],
  ['VEQT.TO', 'Vanguard All-Equity ETF Portfolio', 'All-Equity Global Index ETF'],
  ['ZEQT.TO', 'BMO All-Equity ETF', 'All-Equity Global Index ETF'],
  ['XGRO.TO', 'iShares Core Growth ETF Portfolio (80/20)', 'Balanced Growth ETF'],
  ['VGRO.TO', 'Vanguard Growth ETF Portfolio (80/20)', 'Balanced Growth ETF'],
  ['XBAL.TO', 'iShares Core Balanced ETF Portfolio (60/40)', 'Balanced Allocation ETF'],
  ['VBAL.TO', 'Vanguard Balanced ETF Portfolio (60/40)', 'Balanced Allocation ETF'],
  ['VDY.TO', 'Vanguard FTSE Canadian High Dividend Yield ETF', 'Dividend Equity ETF'],
  ['XEI.TO', 'iShares S&P/TSX Composite High Dividend ETF', 'Dividend Equity ETF'],
  ['ZDV.TO', 'BMO Canadian Dividend ETF', 'Dividend Equity ETF'],
  ['XDIV.TO', 'iShares Core MSCI Canadian Quality Dividend ETF', 'Dividend Equity ETF'],
  ['ZEB.TO', 'BMO Equal Weight Banks Index ETF', 'Canadian Banks ETF'],
  ['ZWB.TO', 'BMO Covered Call Canadian Banks ETF', 'Income Equity ETF'],
  ['QQC.TO', 'Invesco NASDAQ 100 Index ETF (CAD)', 'Technology & Growth ETF'],
  ['ZNQ.TO', 'BMO NASDAQ 100 Equity Index ETF (CAD)', 'Technology & Growth ETF'],
  ['XQQ.TO', 'iShares NASDAQ 100 Index ETF (CAD-Hedged)', 'Technology & Growth ETF'],
  ['TEC.TO', 'TD Global Technology Leaders Index ETF', 'Technology Sector ETF'],
  ['CASH.TO', 'Global X High Interest Savings ETF', 'Cash & Money Market ETF'],
  ['CBIL.TO', 'Global X 0-3 Month T-Bill ETF', 'Treasury Bill ETF'],
  ['PSA.TO', 'Purpose High Interest Savings Fund', 'Cash & Money Market ETF'],
  ['ZAG.TO', 'BMO Aggregate Bond Index ETF', 'Fixed Income ETF'],
  ['XBB.TO', 'iShares Core Canadian Universe Bond Index ETF', 'Fixed Income ETF'],
  ['VAB.TO', 'Vanguard Canadian Aggregate Bond Index ETF', 'Fixed Income ETF'],
  ['XRE.TO', 'iShares S&P/TSX Capped REIT Index ETF', 'Real Estate ETF'],
  ['XEG.TO', 'iShares S&P/TSX Capped Energy Index ETF', 'Energy Sector ETF'],
  ['HDIV.TO', 'Hamilton Enhanced Multi-Sector Covered Call ETF', 'Income Equity ETF']
];

/** Curated additional US growth equities, US ETFs, and global ADRs */
const OTHER_EXTRAS = [
  // Global ADRs & international leaders (US-listed USD)
  ['AZN', 'AstraZeneca PLC ADR', 'Health Care', 'Pharmaceuticals', 'GB', 'NASDAQ', 'USD', false, false, ''],
  ['BHP', 'BHP Group Ltd. ADR', 'Materials', 'Diversified Metals & Mining', 'AU', 'NYSE', 'USD', false, false, ''],
  ['RIO', 'Rio Tinto PLC ADR', 'Materials', 'Diversified Metals & Mining', 'GB', 'NYSE', 'USD', false, false, ''],
  ['TSM', 'Taiwan Semiconductor Mfg. ADR', 'Information Technology', 'Semiconductors', 'TW', 'NYSE', 'USD', false, false, ''],
  ['ASML', 'ASML Holding N.V.', 'Information Technology', 'Semiconductor Materials & Equipment', 'NL', 'NASDAQ', 'USD', false, false, ''],
  ['NVO', 'Novo Nordisk A/S ADR', 'Health Care', 'Pharmaceuticals', 'DK', 'NYSE', 'USD', false, false, ''],
  ['SAP', 'SAP SE ADR', 'Information Technology', 'Application Software', 'DE', 'NYSE', 'USD', false, false, ''],
  ['SONY', 'Sony Group Corp. ADR', 'Consumer Discretionary', 'Consumer Electronics', 'JP', 'NYSE', 'USD', false, false, ''],
  ['TM', 'Toyota Motor Corp. ADR', 'Consumer Discretionary', 'Automobile Manufacturers', 'JP', 'NYSE', 'USD', false, false, ''],
  ['SHEL', 'Shell PLC ADR', 'Energy', 'Integrated Oil & Gas', 'GB', 'NYSE', 'USD', false, false, ''],
  ['BP', 'BP PLC ADR', 'Energy', 'Integrated Oil & Gas', 'GB', 'NYSE', 'USD', false, false, ''],
  ['UL', 'Unilever PLC ADR', 'Consumer Staples', 'Personal Care Products', 'GB', 'NYSE', 'USD', false, false, ''],
  ['HSBC', 'HSBC Holdings PLC ADR', 'Financials', 'Diversified Banks', 'GB', 'NYSE', 'USD', false, false, ''],
  ['NVS', 'Novartis AG ADR', 'Health Care', 'Pharmaceuticals', 'CH', 'NYSE', 'USD', false, false, ''],
  ['GSK', 'GSK PLC ADR', 'Health Care', 'Pharmaceuticals', 'GB', 'NYSE', 'USD', false, false, ''],
  ['SNY', 'Sanofi ADR', 'Health Care', 'Pharmaceuticals', 'FR', 'NASDAQ', 'USD', false, false, ''],
  ['TTE', 'TotalEnergies SE ADR', 'Energy', 'Integrated Oil & Gas', 'FR', 'NYSE', 'USD', false, false, ''],
  ['VALE', 'Vale S.A. ADR', 'Materials', 'Diversified Metals & Mining', 'BR', 'NYSE', 'USD', false, false, ''],
  ['ARM', 'Arm Holdings PLC ADR', 'Information Technology', 'Semiconductors', 'GB', 'NASDAQ', 'USD', false, false, ''],
  ['MELI', 'MercadoLibre Inc.', 'Consumer Discretionary', 'Broadline Retail', 'UY', 'NASDAQ', 'USD', false, false, ''],
  ['BABA', 'Alibaba Group Holding ADR', 'Consumer Discretionary', 'Broadline Retail', 'CN', 'NYSE', 'USD', false, false, ''],
  ['PDD', 'PDD Holdings Inc. ADR', 'Consumer Discretionary', 'Broadline Retail', 'CN', 'NASDAQ', 'USD', false, false, ''],
  ['NU', 'Nu Holdings Ltd.', 'Financials', 'Diversified Banks', 'BR', 'NYSE', 'USD', false, false, ''],
  ['SE', 'Sea Ltd. ADR', 'Communication Services', 'Interactive Home Entertainment', 'SG', 'NYSE', 'USD', false, false, ''],
  ['SPOT', 'Spotify Technology S.A.', 'Communication Services', 'Movies & Entertainment', 'SE', 'NYSE', 'USD', false, false, ''],
  ['FERG', 'Ferguson Enterprises Inc.', 'Industrials', 'Trading Companies & Distributors', 'US', 'NYSE', 'USD', false, false, ''],
  // Popular US Growth / Mid-Large Caps outside S&P 500
  ['SNOW', 'Snowflake Inc.', 'Information Technology', 'Internet Services & Infrastructure', 'US', 'NYSE', 'USD', false, false, ''],
  ['NET', 'Cloudflare Inc.', 'Information Technology', 'Internet Services & Infrastructure', 'US', 'NYSE', 'USD', false, false, ''],
  ['ZS', 'Zscaler Inc.', 'Information Technology', 'Systems Software', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['RDDT', 'Reddit Inc.', 'Communication Services', 'Interactive Media & Services', 'US', 'NYSE', 'USD', false, false, ''],
  ['RKLB', 'Rocket Lab USA Inc.', 'Industrials', 'Aerospace & Defense', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['SOFI', 'SoFi Technologies Inc.', 'Financials', 'Consumer Finance', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['MSTR', 'Strategy Inc.', 'Information Technology', 'Application Software', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['RIVN', 'Rivian Automotive Inc.', 'Consumer Discretionary', 'Automobile Manufacturers', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['OKLO', 'Oklo Inc.', 'Utilities', 'Independent Power Producers & Energy Traders', 'US', 'NYSE', 'USD', false, false, ''],
  ['SMR', 'NuScale Power Corp.', 'Industrials', 'Electrical Components & Equipment', 'US', 'NYSE', 'USD', false, false, ''],
  ['IONQ', 'IonQ Inc.', 'Information Technology', 'Technology Hardware, Storage & Peripherals', 'US', 'NYSE', 'USD', false, false, ''],
  ['HIMS', 'Hims & Hers Health Inc.', 'Health Care', 'Health Care Services', 'US', 'NYSE', 'USD', false, false, ''],
  ['DUOL', 'Duolingo Inc.', 'Consumer Discretionary', 'Education Services', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['DKNG', 'DraftKings Inc.', 'Consumer Discretionary', 'Casinos & Gaming', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['ROKU', 'Roku Inc.', 'Communication Services', 'Movies & Entertainment', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['MRVL', 'Marvell Technology Inc.', 'Information Technology', 'Semiconductors', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['TEAM', 'Atlassian Corp.', 'Information Technology', 'Application Software', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['PINS', 'Pinterest Inc.', 'Communication Services', 'Interactive Media & Services', 'US', 'NYSE', 'USD', false, false, ''],
  ['SNAP', 'Snap Inc.', 'Communication Services', 'Interactive Media & Services', 'US', 'NYSE', 'USD', false, false, ''],
  ['U', 'Unity Software Inc.', 'Information Technology', 'Application Software', 'US', 'NYSE', 'USD', false, false, ''],
  // Flagship US ETFs
  ['SPY', 'SPDR S&P 500 ETF Trust', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['VOO', 'Vanguard S&P 500 ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['IVV', 'iShares Core S&P 500 ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['VTI', 'Vanguard Total Stock Market ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['QQQ', 'Invesco QQQ Trust (NASDAQ-100)', 'ETF', 'Technology & Growth ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['QQQM', 'Invesco NASDAQ 100 ETF', 'ETF', 'Technology & Growth ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['DIA', 'SPDR Dow Jones Industrial Avg ETF', 'ETF', 'Broad Market Index ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['IWM', 'iShares Russell 2000 ETF', 'ETF', 'Small-Cap Index ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['SCHD', 'Schwab U.S. Dividend Equity ETF', 'ETF', 'Dividend Equity ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['VIG', 'Vanguard Dividend Appreciation ETF', 'ETF', 'Dividend Equity ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['VYM', 'Vanguard High Dividend Yield ETF', 'ETF', 'Dividend Equity ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['JEPI', 'JPMorgan Equity Premium Income ETF', 'ETF', 'Income Equity ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['JEPQ', 'JPMorgan Nasdaq Equity Premium ETF', 'ETF', 'Income Equity ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['BOTZ', 'Global X Robotics & AI ETF', 'ETF', 'Thematic AI & Robotics ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['SMH', 'VanEck Semiconductor ETF', 'ETF', 'Semiconductor Sector ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['SOXX', 'iShares Semiconductor ETF', 'ETF', 'Semiconductor Sector ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['XLK', 'Technology Select Sector SPDR', 'ETF', 'Technology Sector ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['XLF', 'Financial Select Sector SPDR', 'ETF', 'Financials Sector ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['XLE', 'Energy Select Sector SPDR', 'ETF', 'Energy Sector ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['XLV', 'Health Care Select Sector SPDR', 'ETF', 'Health Care Sector ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['ARKK', 'ARK Innovation ETF', 'ETF', 'Thematic Innovation ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['VXUS', 'Vanguard Total International ETF', 'ETF', 'International Equity ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['VEA', 'Vanguard FTSE Developed Markets ETF', 'ETF', 'International Equity ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['VWO', 'Vanguard FTSE Emerging Markets ETF', 'ETF', 'Emerging Markets ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['BND', 'Vanguard Total Bond Market ETF', 'ETF', 'Fixed Income ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['TLT', 'iShares 20+ Year Treasury Bond ETF', 'ETF', 'Treasury Bond ETF', 'US', 'NASDAQ', 'USD', false, false, ''],
  ['GLD', 'SPDR Gold Shares', 'ETF', 'Commodities ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['SLV', 'iShares Silver Trust', 'ETF', 'Commodities ETF', 'US', 'NYSE Arca', 'USD', false, false, ''],
  ['IBIT', 'iShares Bitcoin Trust ETF', 'ETF', 'Digital Asset ETF', 'US', 'NASDAQ', 'USD', false, false, '']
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
  // Tuple: [symbol, name, sector, industry, country, exchange, currency, isSp500, isTsx, dualSymbol]
  const records = [];

  const pushUnique = (row) => {
    const sym = String(row[0]).toUpperCase();
    if (seen.has(sym)) return;
    seen.add(sym);
    records.push(row);
  };

  // 1. S&P 500 US Constituents
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCsvLine(lines[i]);
    const rawSym = cols[0];
    const name = cols[1];
    const sector = cols[2] || 'Other';
    const subIndustry = cols[3] || sector;
    if (!rawSym || !name) continue;
    const symbol = rawSym.replace(/\./g, '-').toUpperCase();
    pushUnique([symbol, name, sector, subIndustry, 'US', '', 'USD', true, false, '']);
  }

  // 2. Canadian Dual-Listed Companies (BOTH TSX .TO in CAD and NYSE/NASDAQ in USD)
  for (const [tsxSym, usSym, usExch, name, sector, industry] of CANADIAN_DUAL_LISTED) {
    pushUnique([tsxSym.toUpperCase(), name, sector, industry, 'CA', 'TSX', 'CAD', false, true, usSym.toUpperCase()]);
    pushUnique([usSym.toUpperCase(), name, sector, industry, 'CA', usExch, 'USD', false, false, tsxSym.toUpperCase()]);
  }

  // 3. Pure TSX / TSXV Canadian Blue Chips (CAD)
  for (const [tsxSym, name, sector, industry, exch] of CANADIAN_TSX_ONLY) {
    pushUnique([tsxSym.toUpperCase(), name, sector, industry, 'CA', exch, 'CAD', false, true, '']);
  }

  // 4. Canadian TSX ETFs (CAD)
  for (const [etfSym, name, industry] of CANADIAN_ETFS) {
    pushUnique([etfSym.toUpperCase(), name, 'ETF', industry, 'CA', 'TSX', 'CAD', false, true, '']);
  }

  // 5. US Growth, US ETFs & Global ADRs
  for (const row of OTHER_EXTRAS) {
    pushUnique(row);
  }

  records.sort((a, b) => String(a[0]).localeCompare(String(b[0])));

  const sp500Count = records.filter((r) => r[7] === true).length;
  const canadianCount = records.filter((r) => r[4] === 'CA').length;
  const tsxCount = records.filter((r) => r[8] === true).length;

  const linesOut = [
    '/**',
    ' * True Stock Tracker — North American & Global Equity Catalog',
    ` * Contains ${sp500Count} S&P 500 US equities + ${canadianCount} Canadian listings (${tsxCount} TSX/TSXV + ${canadianCount - tsxCount} US dual-listed) + US ETFs & global ADRs (${records.length} total).`,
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
    '  currency: \'USD\' | \'CAD\',',
    '  isSp500: 0 | 1,',
    '  isTsx: 0 | 1,',
    '  dualSymbol: string',
    '];',
    '',
    'const RAW_CATALOG: readonly CompactRow[] = [',
    ...records.map(
      ([sym, name, sector, sub, country, exch, cur, isSp, isTsx, dual]) =>
        `  [${JSON.stringify(sym)}, ${JSON.stringify(name)}, ${JSON.stringify(sector)}, ${JSON.stringify(sub)}, ${JSON.stringify(country)}, ${JSON.stringify(exch)}, ${JSON.stringify(cur)}, ${isSp ? 1 : 0}, ${isTsx ? 1 : 0}, ${JSON.stringify(dual || '')}],`
    ),
    '];',
    '',
    'export const STOCK_CATALOG: readonly StockCatalogEntry[] = RAW_CATALOG.map(',
    '  ([symbol, name, sector, industry, country, exchange, currency, isSp500, isTsx, dualSymbol]) => ({',
    '    symbol,',
    '    name,',
    '    sector,',
    '    industry,',
    '    country,',
    '    exchange: exchange || undefined,',
    '    currency,',
    '    isSp500: isSp500 === 1,',
    '    isTsx: isTsx === 1,',
    '    isEtf: sector === \'ETF\',',
    '    dualSymbol: dualSymbol || undefined',
    '  })',
    ');',
    '',
    'export const CATALOG_BY_SYMBOL: ReadonlyMap<string, StockCatalogEntry> = new Map(',
    '  STOCK_CATALOG.map((item) => [item.symbol, item])',
    ');',
    '',
    `export const SP500_COUNT = ${sp500Count};`,
    `export const CANADIAN_COUNT = ${canadianCount};`,
    `export const TSX_COUNT = ${tsxCount};`,
    ''
  ];

  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, linesOut.join('\n'), 'utf8');
  console.log(
    `Generated ${OUT_FILE}: ${records.length} entries (${sp500Count} S&P 500, ${canadianCount} Canadian [${tsxCount} TSX/TSXV + ${canadianCount - tsxCount} US dual-listed]).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
