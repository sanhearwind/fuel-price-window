const fredSeries = { brent: "DCOILBRENTEU", wti: "DCOILWTICO", jet: "DJFUELUSGULF", fx: "DEXCHUS" };
const yahooSeries = {
  brent: { symbol: "BZ=F", range: "3mo", digits: 2, minRows: 20, maxAge: 60 },
  wti: { symbol: "CL=F", range: "3mo", digits: 2, minRows: 20, maxAge: 60 },
  fx: { symbol: "CNY=X", range: "3mo", digits: 4, minRows: 1, maxAge: 300 },
};
const quoteCache = new Map();
const shanghaiDate = ms => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date(ms));
const shanghaiDateTime = ms => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
}).format(new Date(ms));

async function fetchYahooSeries({ symbol, range, digits, minRows, maxAge }) {
  const response = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`,
    {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      signal: AbortSignal.timeout(7000),
    },
  );
  if (!response.ok) throw Error("Yahoo quote unavailable");
  const payload = await response.json();
  const result = payload?.chart?.result?.[0];
  const timestamps = result?.timestamp;
  const closes = result?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(timestamps) || !Array.isArray(closes)) throw Error("Invalid Yahoo payload");
  const rows = new Map();
  for (let i = 0; i < timestamps.length; i++) {
    const close = Number(closes[i]);
    if (!Number.isFinite(close) || close <= 0) continue;
    rows.set(shanghaiDate(timestamps[i] * 1000), close);
  }
  const metaPrice = Number(result?.meta?.regularMarketPrice);
  const metaTime = Number(result?.meta?.regularMarketTime);
  if (Number.isFinite(metaPrice) && metaPrice > 0 && Number.isFinite(metaTime) && metaTime > 0) {
    rows.set(shanghaiDate(metaTime * 1000), metaPrice);
  }
  if (rows.size < minRows) throw Error("Insufficient Yahoo rows");
  const lines = [`observation_date,${symbol}`, ...[...rows.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, price]) => `${date},${price.toFixed(digits)}`)];
  const quoteTime = Number.isFinite(metaTime) && metaTime > 0
    ? shanghaiDateTime(metaTime * 1000)
    : [...rows.keys()].sort().at(-1);
  return {
    body: lines.join("\n") + "\n",
    maxAge,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": `public, max-age=${maxAge}, s-maxage=${maxAge}`,
      "X-Quote-Source": "yahoo",
      "X-Quote-Time": quoteTime,
    },
  };
}

async function fetchFred(market) {
  const id = fredSeries[market];
  const source = new URL("https://fred.stlouisfed.org/graph/fredgraph.csv");
  source.searchParams.set("id", id);
  const lookbackDays = market === "jet" || market === "fx" ? 95 : 75;
  const since = new Date(Date.now() - lookbackDays * 86400000).toISOString().slice(0, 10);
  source.searchParams.set("cosd", since);
  const response = await fetch(source, { signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw Error("Quote source unavailable");
  const csv = await response.text();
  if (csv.split(/\r?\n/, 1)[0].split(",")[1]?.trim() !== id) {
    throw Error("Invalid upstream CSV");
  }
  const maxAge = 600;
  return {
    body: csv,
    maxAge,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": `public, max-age=${maxAge}, s-maxage=${maxAge}`,
      "X-Quote-Source": "fred",
    },
  };
}

async function loadQuote(market) {
  const now = Date.now();
  const cached = quoteCache.get(market);
  if (cached && cached.expires > now) return cached;
  try {
    let result;
    if (Object.hasOwn(yahooSeries, market)) {
      try {
        result = await fetchYahooSeries(yahooSeries[market]);
      } catch (error) {
        if (Object.hasOwn(fredSeries, market)) result = await fetchFred(market);
        else throw error;
      }
    } else {
      result = await fetchFred(market);
    }
    const entry = { body: result.body, headers: result.headers, expires: now + result.maxAge * 1000 };
    quoteCache.set(market, entry);
    return entry;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/quotes") return new Response("Not found", { status: 404 });
    const market = url.searchParams.get("market");
    if (!Object.hasOwn(fredSeries, market) && !Object.hasOwn(yahooSeries, market)) {
      return new Response("Unknown market", { status: 400 });
    }
    try {
      const entry = await loadQuote(market);
      return new Response(entry.body, { headers: entry.headers });
    } catch {
      return new Response("Quote source unavailable", { status: 502 });
    }
  },
};
