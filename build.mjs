import { readFile, mkdir, writeFile } from "node:fs/promises";
import worker from "./worker.mjs";

const original = "https://fuel-price-window-cn.a1617802082.chatgpt.site/";
const markets = {
  brent: ["BZ=F", "DCOILBRENTEU"],
  wti: ["CL=F", "DCOILWTICO"],
  jet: ["DJFUELUSGULF"],
  fx: ["CNY=X", "DEXCHUS"],
};
const dates = /\d{4}-\d{2}-\d{2}/g;
const htmlSource = await readFile(new URL("./index.html", import.meta.url), "utf8");

function calendarFrom(html) {
  const holidays = html.match(/const mainlandHolidays = \[([\s\S]*?)\];/);
  const makeup = html.match(/const mainlandMakeupDays = new Set\(\[([\s\S]*?)\]\);/);
  const through = html.match(/const end = Date\.parse\("(\d{4}-\d{2}-\d{2})"\);/);
  if (!holidays || !makeup || !through) throw new Error("Missing tuning calendar");
  const ranges = (holidays[1].match(/\[\s*"\d{4}-\d{2}-\d{2}"\s*,\s*"\d{4}-\d{2}-\d{2}"\s*\]/g) ?? [])
    .map(range => range.match(dates));
  const workingWeekends = makeup[1].match(dates) ?? [];
  if (!ranges.length) throw new Error("Invalid tuning calendar");
  return { ranges, workingWeekends, through: through[1] };
}

async function officialBaseline() {
  const response = await fetch(original, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Official baseline mirror returned HTTP " + response.status);
  const html = await response.text();
  const config = html.match(/<script>window\.__BENCHMARKS__=([^\n]+);<\/script>/);
  if (!config) throw new Error("Missing domestic baseline");
  const benchmarks = JSON.parse(config[1]);
  if (!benchmarks.gas?.effectiveDate || !benchmarks.air?.effectiveDate) throw new Error("Invalid domestic baseline");
  return { benchmarks, calendar: calendarFrom(html) };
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
    return readQuote(await fetch(url, { signal: AbortSignal.timeout(20000) }), market);
  }
}

const [baseline, quotes] = await Promise.all([
  officialBaseline(),
  Promise.all(Object.keys(markets).map(async market => [market, await collect(market)])),
]);
const { benchmarks, calendar } = baseline;
const injected = JSON.stringify({ benchmarks, calendar }).replaceAll("<", "\\u003c");
const html = htmlSource.replace("</head>", "<script>window.__SITE_DATA__=" + injected + ";</script>\n</head>");
const dist = new URL("./dist/", import.meta.url);
await mkdir(dist, { recursive: true });
await Promise.all([
  writeFile(new URL("index.html", dist), html),
  writeFile(new URL("quotes.json", dist), JSON.stringify({
    collectedAt: new Date().toISOString(),
    markets: Object.fromEntries(quotes),
  })),
]);
console.log("Built GitHub Pages with all four market feeds.");
