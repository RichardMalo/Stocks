/**
 * True Stock Tracker — Optional Cloudflare Worker Proxy for Static Hosting (GitHub Pages / truemortgagemath.com)
 *
 * When True Stock Tracker is hosted on a static site like GitHub Pages, browsers cannot call
 * Yahoo Finance directly due to CORS. Deploy this lightweight Worker on Cloudflare's free tier
 * (100,000 requests/day) and set `VITE_MARKET_API_BASE=https://your-worker.workers.dev`
 * (or paste the URL in Settings -> Data Source) for full live quotes, charts, and fundamentals.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
let cachedSession = null;

async function getSession(force = false) {
  if (!force && cachedSession && Date.now() - cachedSession.at < 20 * 60 * 1000) {
    return cachedSession;
  }
  const r1 = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual' });
  const rawCookie = r1.headers.get('set-cookie') || '';
  const cookie = rawCookie
    .split(/,(?=[^;]+=[^;]+)/)
    .map((p) => p.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
  const r2 = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', {
    headers: { 'User-Agent': UA, Cookie: cookie }
  });
  if (!r2.ok) throw new Error(`Crumb error ${r2.status}`);
  const crumb = (await r2.text()).trim();
  cachedSession = { cookie, crumb, at: Date.now() };
  return cachedSession;
}

async function yahooAuth(makeUrl) {
  let s = await getSession(false);
  let r = await fetch(makeUrl(s.crumb), { headers: { 'User-Agent': UA, Cookie: s.cookie } });
  if (r.status === 401 || r.status === 403) {
    s = await getSession(true);
    r = await fetch(makeUrl(s.crumb), { headers: { 'User-Agent': UA, Cookie: s.cookie } });
  }
  return r;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Cache-Control': 'public, max-age=15'
    }
  });
}

function cleanSym(s) {
  return (s || '').trim().toUpperCase().replace(/[^A-Z0-9.\-^=]/g, '').slice(0, 16);
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return json({ ok: true });
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/market/quotes') {
        const syms = [...new Set((url.searchParams.get('symbols') || '').split(',').map(cleanSym).filter(Boolean))].slice(0, 80);
        if (!syms.length) return json({ quotes: [], timestamp: Date.now() });
        const r = await yahooAuth((c) => `https://query2.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(syms.join(','))}&crumb=${encodeURIComponent(c)}`);
        const d = await r.json();
        return json({ quotes: d.quoteResponse?.result ?? [], source: 'yahoo-v7', timestamp: Date.now() });
      }
      if (url.pathname === '/api/market/chart') {
        const symbol = cleanSym(url.searchParams.get('symbol'));
        const range = url.searchParams.get('range') || '1mo';
        const interval = url.searchParams.get('interval') || '1d';
        const yRange = range === '3y' ? '5y' : range;
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(yRange)}&interval=${encodeURIComponent(interval)}&includePrePost=false`, { headers: { 'User-Agent': UA } });
        return json({ chart: await r.json(), requestedRange: range, timestamp: Date.now() }, r.status);
      }
      if (url.pathname === '/api/market/detail') {
        const symbol = cleanSym(url.searchParams.get('symbol'));
        const modules = 'price,summaryDetail,defaultKeyStatistics,financialData,assetProfile,recommendationTrend';
        const r = await yahooAuth((c) => `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(c)}`);
        return json({ detail: await r.json(), timestamp: Date.now() }, r.status);
      }
      if (url.pathname === '/api/market/search') {
        const q = (url.searchParams.get('q') || '').trim().slice(0, 64);
        const r = await fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`, { headers: { 'User-Agent': UA } });
        const d = await r.json();
        return json({ quotes: d.quotes ?? [] });
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      return json({ error: e?.message || 'Proxy error' }, 502);
    }
  }
};
