import { readFile, mkdir, writeFile } from "node:fs/promises";
import worker from "./worker.mjs";

const original = "https://fuel-price-window-cn.a1617802082.chatgpt.site/";
const markets = {
  brent: ["BZ=F", "DCOILBRENTEU"],
  wti: ["CL=F", "DCOILWTICO"],
  jet: ["DJFUELUSGULF"],
  fx: ["CNY=X", "DEXCHUS"],
};
const htmlSource = await readFile(new URL("./index.html", import.meta.url), "utf8");

async function officialBaseline() {
  const benchmarks = JSON.parse(await readFile(new URL("./benchmarks.json", import.meta.url), "utf8"));
  const { gas, air } = benchmarks;
  const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    new Date(date).toISOString().slice(0, 10) === date;
  if (!validDate(gas?.effectiveDate) || !validDate(air?.effectiveDate) ||
      ![gas.prices?.["92"], gas.prices?.["95"], air.calA, air.calB].every(n => Number.isFinite(n) && n > 0) ||
      ![air.shortFee, air.longFee].every(n => Number.isFinite(n) && n >= 0) ||
      !Number.isFinite(gas.carry) || Math.abs(gas.carry) >= 50 ||
      (gas.carryDate != null && (!validDate(gas.carryDate) || gas.carryDate < gas.effectiveDate)) ||
      (gas.carry !== 0 && !gas.carryDate)) {
    throw new Error("Invalid domestic benchmark data in benchmarks.json");
  }
  return benchmarks;
}

async function readQuote(response, market) {
  if (!response.ok) throw new Error("HTTP " + response.status);
  const csv = await response.text();
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (!markets[market].includes(header.split(",")[1]?.trim()) ||
      !lines.some(line => /^\d{4}-\d{2}-\d{2},\d+(\.\d+)?\s*$/.test(line))) {
    throw new Error("Invalid quote data for " + market);
  }
  return {
    csv,
    source: response.headers.get("X-Quote-Source") || "fred",
    time: response.headers.get("X-Quote-Time") || "",
  };
}

async function collect(market) {
  const url = new URL("/api/quotes", original);
  url.searchParams.set("market", market);
  try {
    return await readQuote(await worker.fetch(new Request(url)), market);
  } catch (error) {
    console.warn(market + ": upstream unavailable, trying the existing site's quote endpoint.");
    try {
      return await readQuote(await fetch(url, { signal: AbortSignal.timeout(20000) }), market);
    } catch {
      console.warn(market + ": retrying the primary source in 5 seconds");
      await new Promise(resolve => setTimeout(resolve, 5000));
      return readQuote(await worker.fetch(new Request(url)), market);
    }
  }
}

const [baseline, quotes] = await Promise.all([
  officialBaseline(),
  Promise.all(Object.keys(markets).map(async market => [market, await collect(market)])),
]);
const benchmarks = baseline;
const injected = JSON.stringify({ benchmarks }).replaceAll("<", "\\u003c");
const html = htmlSource.replace("</head>", "<script>window.__SITE_DATA__=" + injected + ";</script>\n</head>");
const dist = new URL("./dist/", import.meta.url);
await mkdir(dist, { recursive: true });
await Promise.all([
  writeFile(new URL("benchmarks.json", dist), JSON.stringify(benchmarks)),
  writeFile(new URL("index.html", dist), html),
  writeFile(new URL("quotes.json", dist), JSON.stringify({
    collectedAt: new Date().toISOString(),
    markets: Object.fromEntries(quotes),
  })),
]);
console.log("Built GitHub Pages with all four market feeds.");
