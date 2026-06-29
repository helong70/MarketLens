import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outFile = path.join(rootDir, "public", "data", "stocks.json");
const defaultNvmeOutFile = "D:\\nvme\\index_compare\\stocks.json";
const defaultConfigFile = path.join(rootDir, "config.symbols.json");

const colorPalette = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#be123c", "#4f46e5"];

const args = process.argv.slice(2);
const options = {
  range: "max",
  interval: "1d",
  start: "",
  end: "",
  config: defaultConfigFile,
  nvmeOut: process.env.NVME_DATA_FILE || defaultNvmeOutFile,
  symbols: []
};

for (const arg of args) {
  if (arg.startsWith("--range=")) {
    options.range = arg.slice("--range=".length);
  } else if (arg.startsWith("--interval=")) {
    options.interval = arg.slice("--interval=".length);
  } else if (arg.startsWith("--start=")) {
    options.start = arg.slice("--start=".length);
  } else if (arg.startsWith("--end=")) {
    options.end = arg.slice("--end=".length);
  } else if (arg.startsWith("--config=")) {
    options.config = path.resolve(rootDir, arg.slice("--config=".length));
  } else if (arg.startsWith("--nvme-out=")) {
    options.nvmeOut = path.resolve(rootDir, arg.slice("--nvme-out=".length));
  } else if (arg === "--no-nvme") {
    options.nvmeOut = "";
  } else if (arg.startsWith("--symbols=")) {
    options.symbols.push(...arg.slice("--symbols=".length).split(","));
  } else if (!arg.startsWith("--")) {
    options.symbols.push(arg);
  }
}

if (process.env.SYMBOLS) {
  options.symbols.push(...process.env.SYMBOLS.split(","));
}

async function readSymbolConfig(configFile) {
  const raw = await readFile(configFile, "utf8");
  const parsed = JSON.parse(raw);
  const entries = Array.isArray(parsed) ? parsed : parsed.symbols;

  if (!Array.isArray(entries)) {
    throw new Error(`Invalid symbol config: ${configFile}. Expected an array or { "symbols": [...] }.`);
  }

  return entries
    .map((entry) => {
      if (typeof entry === "string") {
        return { symbol: entry.trim(), name: "" };
      }
      return {
        symbol: String(entry.symbol || "").trim(),
        name: String(entry.name || "").trim(),
        start: String(entry.start || "").trim()
      };
    })
    .filter((entry) => entry.symbol);
}

const configEntries = options.symbols.length
  ? options.symbols.map((symbol) => ({ symbol: symbol.trim(), name: "" })).filter((entry) => entry.symbol)
  : await readSymbolConfig(options.config);

const symbolAliases = new Map(configEntries
  .filter((entry) => entry.name)
  .map((entry) => [entry.symbol, entry.name]));
const symbolStartDates = new Map(configEntries
  .filter((entry) => entry.start)
  .map((entry) => [entry.symbol, entry.start]));

const symbols = [...new Set(configEntries.map((entry) => entry.symbol))];

if (!symbols.length) {
  throw new Error("No symbols provided.");
}

const maxHistoryStart = "1900-01-01";

function dateToUnixSeconds(dateString, endOfDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw new Error(`Invalid date "${dateString}". Use YYYY-MM-DD.`);
  }

  const suffix = endOfDay ? "T23:59:59Z" : "T00:00:00Z";
  const timestamp = Date.parse(`${dateString}${suffix}`);
  if (Number.isNaN(timestamp)) {
    throw new Error(`Invalid date "${dateString}". Use YYYY-MM-DD.`);
  }
  return Math.floor(timestamp / 1000);
}

async function fetchChart(symbol) {
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`);
  const shouldUseExplicitPeriod = options.start || options.range.toLowerCase() === "max";
  if (shouldUseExplicitPeriod) {
    const startDate = options.start || symbolStartDates.get(symbol) || maxHistoryStart;
    url.searchParams.set("period1", String(dateToUnixSeconds(startDate)));
    url.searchParams.set("period2", String(options.end ? dateToUnixSeconds(options.end, true) : Math.floor(Date.now() / 1000)));
  } else {
    url.searchParams.set("range", options.range);
  }
  url.searchParams.set("interval", options.interval);
  url.searchParams.set("events", "history");
  url.searchParams.set("includeAdjustedClose", "true");

  const response = await fetch(url, {
    headers: {
      "accept": "application/json",
      "user-agent": "Mozilla/5.0 index-compare data fetcher"
    }
  });

  if (!response.ok) {
    throw new Error(`${symbol}: HTTP ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  const result = payload?.chart?.result?.[0];
  const yahooError = payload?.chart?.error;

  if (yahooError) {
    throw new Error(`${symbol}: ${yahooError.description || yahooError.code}`);
  }

  const timestamps = result?.timestamp || [];
  const quote = result?.indicators?.quote?.[0] || {};
  const adjusted = result?.indicators?.adjclose?.[0]?.adjclose || [];
  const closes = adjusted.length ? adjusted : quote.close || [];
  const meta = result?.meta || {};

  const points = timestamps
    .map((timestamp, index) => ({
      date: new Date(timestamp * 1000).toISOString().slice(0, 10),
      close: typeof closes[index] === "number" ? Number(closes[index].toFixed(4)) : null,
      open: typeof quote.open?.[index] === "number" ? Number(quote.open[index].toFixed(4)) : null,
      high: typeof quote.high?.[index] === "number" ? Number(quote.high[index].toFixed(4)) : null,
      low: typeof quote.low?.[index] === "number" ? Number(quote.low[index].toFixed(4)) : null,
      volume: typeof quote.volume?.[index] === "number" ? quote.volume[index] : null
    }))
    .filter((point) => point.close !== null);

  if (!points.length) {
    throw new Error(`${symbol}: no price data returned`);
  }

  return {
    symbol,
    name: symbolAliases.get(symbol) || meta.longName || meta.shortName || symbol,
    currency: meta.currency || "",
    exchange: meta.fullExchangeName || meta.exchangeName || "",
    color: colorPalette[0],
    points
  };
}

const startedAt = new Date();
console.log(`Fetching ${symbols.join(", ")} (${options.range}, ${options.interval})...`);

const settled = await Promise.allSettled(symbols.map(fetchChart));
const series = [];
const errors = [];

settled.forEach((item, index) => {
  if (item.status === "fulfilled") {
    series.push({
      ...item.value,
      color: colorPalette[index % colorPalette.length]
    });
  } else {
    errors.push({
      symbol: symbols[index],
      message: item.reason?.message || String(item.reason)
    });
  }
});

if (!series.length) {
  throw new Error(`No symbols fetched successfully:\n${errors.map((error) => `- ${error.symbol}: ${error.message}`).join("\n")}`);
}

const allDates = [...new Set(series.flatMap((item) => item.points.map((point) => point.date)))].sort();
const dataset = {
  meta: {
    source: "Yahoo Finance chart API",
    generatedAt: startedAt.toISOString(),
    range: options.start ? "" : options.range,
    start: options.start || (options.range.toLowerCase() === "max" ? maxHistoryStart : ""),
    end: options.end,
    interval: options.interval,
    symbols,
    errors
  },
  dates: allDates,
  series
};

const outputJson = `${JSON.stringify(dataset, null, 2)}\n`;
const outputFiles = [outFile];

if (options.nvmeOut) {
  outputFiles.push(options.nvmeOut);
}

for (const file of outputFiles) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, outputJson, "utf8");
}

console.log(`Wrote ${path.relative(rootDir, outFile)} with ${series.length} series.`);
if (options.nvmeOut) {
  console.log(`Mirrored data to ${options.nvmeOut}.`);
}
if (errors.length) {
  console.warn("Some symbols failed:");
  for (const error of errors) {
    console.warn(`- ${error.symbol}: ${error.message}`);
  }
}
