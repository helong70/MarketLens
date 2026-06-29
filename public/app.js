const chartGrid = document.querySelector("#chartGrid");
const tooltip = document.querySelector("#tooltip");
const emptyState = document.querySelector("#emptyState");
const seriesList = document.querySelector("#seriesList");
const dataMeta = document.querySelector("#dataMeta");
const rangePreset = document.querySelector("#rangePreset");
const timeUnit = document.querySelector("#timeUnit");
const valueMode = document.querySelector("#valueMode");
const resetZoom = document.querySelector("#resetZoom");
const sidebarToggle = document.querySelector("#sidebarToggle");
const sidebarClose = document.querySelector("#sidebarClose");
const sidePanel = document.querySelector("#sidePanel");
const sidebarBackdrop = document.querySelector("#sidebarBackdrop");
const addSymbolForm = document.querySelector("#addSymbolForm");
const addSymbolInput = document.querySelector("#addSymbolInput");
const addSymbolButton = document.querySelector("#addSymbolButton");
const addSymbolStatus = document.querySelector("#addSymbolStatus");

const customSymbolStorageKey = "indexCompare.customSymbols.v1";
const customDataStartDate = "1900-01-01";
const colorPalette = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#be123c", "#4f46e5"];

const chart = {
  dataset: null,
  selected: new Set(),
  mode: "normalized",
  unit: "day",
  rangePreset: "1y",
  startDate: "",
  viewStart: 0,
  viewEnd: 1,
  hover: null,
  dragging: false,
  touchMode: "",
  hideExtremesForSymbol: "",
  suppressMouseUntil: 0,
  dragStartX: 0,
  dragStartView: [0, 1],
  canvases: new Map(),
  displaySeries: new Map(),
  timeline: []
};

const defaultControls = {
  rangePreset: "3y",
  unit: "day",
  mode: "normalized"
};

const numberFormat = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 2
});

const percentFormat = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero"
});

const unitLabels = {
  day: "日",
  week: "周",
  month: "月",
  year: "年"
};

const rangeLabels = {
  "1d": "近1日",
  "7d": "近7天",
  "1mo": "近1月",
  "1y": "1年",
  "3y": "3年",
  "5y": "5年",
  "10y": "10年",
  all: "成立"
};

function displaySymbol(symbol) {
  return symbol.startsWith("^") ? symbol.slice(1) : symbol;
}

function normalizeSymbolInput(value) {
  return String(value || "").trim().toUpperCase();
}

function setAddSymbolStatus(message = "", type = "") {
  if (!addSymbolStatus) return;
  addSymbolStatus.textContent = message;
  addSymbolStatus.classList.toggle("is-error", type === "error");
  addSymbolStatus.classList.toggle("is-success", type === "success");
}

function getStoredCustomSymbols() {
  try {
    const parsed = JSON.parse(localStorage.getItem(customSymbolStorageKey) || "[]");
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(normalizeSymbolInput).filter(Boolean))];
  } catch {
    return [];
  }
}

function saveStoredCustomSymbols(symbols) {
  try {
    localStorage.setItem(customSymbolStorageKey, JSON.stringify([...new Set(symbols.map(normalizeSymbolInput).filter(Boolean))]));
  } catch {
    setAddSymbolStatus("已添加，但当前环境无法保存到本机。", "error");
  }
}

function dateToUnixSeconds(dateString, endOfDay = false) {
  const suffix = endOfDay ? "T23:59:59Z" : "T00:00:00Z";
  return Math.floor(Date.parse(`${dateString}${suffix}`) / 1000);
}

function getNextSeriesColor() {
  return colorPalette[chart.dataset.series.length % colorPalette.length];
}

function getPlot(width, height) {
  const left = chart.mode === "price" ? 74 : 68;
  const right = 22;
  const top = 18;
  const bottom = 42;

  return {
    left,
    right,
    top,
    bottom,
    width: Math.max(1, width - left - right),
    height: Math.max(1, height - top - bottom)
  };
}

function resizeCanvas(canvas) {
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function updateGestureLayer(canvas, gestureLayer) {
  if (!gestureLayer) return;

  const rect = canvas.getBoundingClientRect();
  const plot = getPlot(rect.width, rect.height);
  gestureLayer.style.left = `${plot.left}px`;
  gestureLayer.style.top = `${plot.top}px`;
  gestureLayer.style.right = `${plot.right}px`;
  gestureLayer.style.bottom = `${plot.bottom}px`;
}

function resizeAllCanvases() {
  chart.canvases.forEach(({ canvas, gestureLayer }) => {
    resizeCanvas(canvas);
    updateGestureLayer(canvas, gestureLayer);
  });
  drawAll();
}

function createSeriesControls() {
  seriesList.innerHTML = "";
  const selectAll = chart.selected.size === 0;
  chart.dataset.series.forEach((series) => {
    if (selectAll) {
      chart.selected.add(series.symbol);
    }

    const label = document.createElement("label");
    label.className = "series-item";
    label.style.setProperty("--series-color", series.color);

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = chart.selected.has(series.symbol);
    checkbox.value = series.symbol;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        chart.selected.add(series.symbol);
      } else {
        chart.selected.delete(series.symbol);
      }
      renderChartCards(false);
    });

    const content = document.createElement("div");
    content.innerHTML = `
      <div class="series-name">
        <span class="swatch"></span>
        <span class="symbol"></span>
      </div>
      <div class="series-meta"></div>
    `;
    content.querySelector(".symbol").textContent = displaySymbol(series.symbol);
    content.querySelector(".series-meta").textContent = `${series.name}${series.exchange ? ` · ${series.exchange}` : ""}`;

    label.append(checkbox, content);
    seriesList.append(label);
  });
}

function enrichDataset(dataset) {
  dataset.series.forEach((series) => {
    series.points = series.points
      .filter((point) => point.date && Number.isFinite(point.close))
      .sort((a, b) => a.date.localeCompare(b.date));
    series.firstDate = series.points[0]?.date || "";
    series.lastDate = series.points.length ? series.points[series.points.length - 1].date : "";
  });

  dataset.allDates = [...new Set(dataset.series.flatMap((series) => series.points.map((point) => point.date)))].sort();
  return dataset;
}

async function fetchSymbolSeries(symbol) {
  const period1 = String(dateToUnixSeconds(customDataStartDate));
  const period2 = String(Math.floor(Date.now() / 1000));
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`);
  url.searchParams.set("period1", period1);
  url.searchParams.set("period2", period2);
  url.searchParams.set("interval", "1d");
  url.searchParams.set("events", "history");
  url.searchParams.set("includeAdjustedClose", "true");

  let payload = null;
  const nativeBridge = window.IndexCompareBridge;
  if (nativeBridge && typeof nativeBridge.fetchYahooChart === "function") {
    const raw = nativeBridge.fetchYahooChart(symbol, period1, period2);
    payload = JSON.parse(raw);
    if (payload?.error) {
      throw new Error(payload.error);
    }
  } else {
    const response = await fetch(url.toString(), {
      cache: "no-store",
      headers: {
        "accept": "application/json"
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    payload = await response.json();
  }

  const result = payload?.chart?.result?.[0];
  const yahooError = payload?.chart?.error;
  if (yahooError) {
    throw new Error(yahooError.description || yahooError.code || "代码无效");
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
    throw new Error("没有返回行情数据");
  }

  return {
    symbol,
    name: meta.longName || meta.shortName || symbol,
    currency: meta.currency || "",
    exchange: meta.fullExchangeName || meta.exchangeName || "",
    color: getNextSeriesColor(),
    custom: true,
    points
  };
}

function addSeries(series, { persist = false } = {}) {
  const symbol = normalizeSymbolInput(series.symbol);
  const existing = chart.dataset.series.find((item) => normalizeSymbolInput(item.symbol) === symbol);
  if (existing) {
    chart.selected.add(existing.symbol);
    createSeriesControls();
    renderChartCards(false);
    return { added: false, series: existing };
  }

  const nextSeries = {
    ...series,
    symbol,
    color: series.color || getNextSeriesColor()
  };
  chart.dataset.series.push(nextSeries);
  enrichDataset(chart.dataset);
  chart.selected.add(nextSeries.symbol);
  if (persist) {
    saveStoredCustomSymbols([...getStoredCustomSymbols(), nextSeries.symbol]);
  }
  updateStartDateFromPreset();
  updateMetaText();
  createSeriesControls();
  renderChartCards(true);
  return { added: true, series: nextSeries };
}

async function addSymbolByInput(symbol, { persist = true, quiet = false } = {}) {
  const normalized = normalizeSymbolInput(symbol);
  if (!normalized) {
    setAddSymbolStatus("请输入股票代码。", "error");
    return null;
  }

  const existing = chart.dataset.series.find((series) => normalizeSymbolInput(series.symbol) === normalized);
  if (existing) {
    chart.selected.add(existing.symbol);
    createSeriesControls();
    renderChartCards(false);
    if (!quiet) {
      setAddSymbolStatus(`${displaySymbol(existing.symbol)} 已在列表中。`, "success");
    }
    return existing;
  }

  if (!quiet) {
    setAddSymbolStatus(`正在拉取 ${displaySymbol(normalized)}...`);
  }
  const series = await fetchSymbolSeries(normalized);
  addSeries(series, { persist });
  if (!quiet) {
    setAddSymbolStatus(`已添加 ${displaySymbol(series.symbol)}。`, "success");
  }
  return series;
}

async function loadStoredCustomSymbols() {
  const symbols = getStoredCustomSymbols();
  if (!symbols.length) return;

  const failures = [];
  for (const symbol of symbols) {
    try {
      await addSymbolByInput(symbol, { persist: false, quiet: true });
    } catch (error) {
      failures.push(`${displaySymbol(symbol)}：${error.message}`);
    }
  }

  if (failures.length) {
    setAddSymbolStatus(`部分自定义代码加载失败：${failures.join("；")}`, "error");
  }
}

function subtractRange(dateString, preset) {
  if (preset === "all") return "";

  const date = new Date(`${dateString}T00:00:00Z`);
  if (preset === "1d") {
    date.setUTCDate(date.getUTCDate() - 1);
  } else if (preset === "7d") {
    date.setUTCDate(date.getUTCDate() - 7);
  } else if (preset === "1mo") {
    date.setUTCMonth(date.getUTCMonth() - 1);
  } else if (preset.endsWith("y")) {
    date.setUTCFullYear(date.getUTCFullYear() - Number.parseInt(preset, 10));
  }

  return date.toISOString().slice(0, 10);
}

function updateStartDateFromPreset() {
  const lastDate = chart.dataset.allDates.length ? chart.dataset.allDates[chart.dataset.allDates.length - 1] : "";
  chart.startDate = lastDate ? subtractRange(lastDate, chart.rangePreset) : "";
}

function applyRangePresetView() {
  if (!chart.timeline.length) {
    chart.viewStart = 0;
    chart.viewEnd = 1;
    return;
  }

  if (chart.rangePreset === "all" || !chart.startDate) {
    chart.viewStart = 0;
    chart.viewEnd = 1;
    return;
  }

  const maxIndex = Math.max(1, chart.timeline.length - 1);
  const startIndex = chart.timeline.findIndex((date) => date >= chart.startDate);
  chart.viewStart = Math.max(0, (startIndex < 0 ? 0 : startIndex) / maxIndex);
  chart.viewEnd = 1;
}

function getActiveSeries() {
  return chart.dataset.series.filter((series) => chart.selected.has(series.symbol));
}

function getPeriodKey(dateString, unit) {
  if (unit === "day") return dateString;
  if (unit === "month") return dateString.slice(0, 7);
  if (unit === "year") return dateString.slice(0, 4);

  const date = new Date(`${dateString}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

function aggregateSeries(series) {
  const buckets = [];

  for (const point of series.points) {
    const key = getPeriodKey(point.date, chart.unit);
    const current = buckets.length ? buckets[buckets.length - 1] : null;
    if (current && current.key === key) {
      current.date = point.date;
      current.close = point.close;
      current.volume = point.volume;
    } else {
      buckets.push({
        key,
        date: point.date,
        close: point.close,
        volume: point.volume
      });
    }
  }

  return {
    series,
    values: buckets,
    rawFirstDate: series.firstDate,
    firstAvailableDate: buckets[0]?.date || "",
    startBeforeListing: Boolean(chart.startDate && series.firstDate && series.firstDate > chart.startDate)
  };
}

function rebuildDisplayData() {
  chart.displaySeries.clear();
  const timelineSet = new Set();
  const displays = getActiveSeries().map(aggregateSeries);

  displays.forEach((display) => {
    display.values.forEach((point) => timelineSet.add(point.date));
  });

  chart.timeline = [...timelineSet].sort();
  const timelineIndex = new Map(chart.timeline.map((date, index) => [date, index]));

  displays.forEach((display) => {
    display.values = display.values.map((point) => ({
      ...point,
      timelineIndex: timelineIndex.get(point.date)
    }));
    display.byTimelineIndex = new Map(display.values.map((point) => [point.timelineIndex, point]));
    chart.displaySeries.set(display.series.symbol, display);
  });
}

function getVisibleRange() {
  const maxIndex = Math.max(0, chart.timeline.length - 1);
  const start = Math.floor(chart.viewStart * maxIndex);
  const end = Math.ceil(chart.viewEnd * maxIndex);
  return [Math.max(0, start), Math.min(maxIndex, end)];
}

function getVisibleBasePoint(display, start, end) {
  return display.values.find((point) => {
    return point.timelineIndex >= start && point.timelineIndex <= end && Number.isFinite(point.close);
  }) || null;
}

function valueForPoint(point, baseClose) {
  if (chart.mode === "normalized") {
    return baseClose ? ((point.close / baseClose) - 1) * 100 : 0;
  }
  return point.close;
}

function getVisibleValues(display, start, end, baseClose) {
  return display.values
    .filter((point) => point.timelineIndex >= start && point.timelineIndex <= end)
    .map((point) => valueForPoint(point, baseClose))
    .filter(Number.isFinite);
}

function xForIndex(index, start, end, plot) {
  if (end === start) return plot.left;
  return plot.left + ((index - start) / (end - start)) * plot.width;
}

function yForValue(value, min, max, plot) {
  if (max === min) return plot.top + plot.height / 2;
  return plot.top + (1 - ((value - min) / (max - min))) * plot.height;
}

function valueForY(y, min, max, plot) {
  const ratio = 1 - ((y - plot.top) / plot.height);
  return min + ratio * (max - min);
}

function formatValue(value) {
  if (chart.mode === "normalized") {
    return `${percentFormat.format(value)}%`;
  }
  return numberFormat.format(value);
}

function formatPointValue(value) {
  if (Math.abs(value) >= 10000) {
    return numberFormat.format(Math.round(value));
  }
  return numberFormat.format(value);
}

function formatXAxisLabel(index, start) {
  const date = chart.timeline[index];
  if (!date) return "";

  const previousDate = index > start ? chart.timeline[index - 1] : "";
  const year = date.slice(0, 4);
  const previousYear = previousDate.slice(0, 4);
  const isYearSwitch = index === start || year !== previousYear;

  if (chart.unit === "year" || isYearSwitch) {
    return year;
  }
  if (chart.unit === "month") {
    return date.slice(5, 7);
  }
  return date.slice(5);
}

function updateMetaText() {
  if (!chart.dataset) return;
  const generatedAt = new Date(chart.dataset.meta.generatedAt);
  dataMeta.textContent = `${chart.dataset.series.length} 条曲线 · ${rangeLabels[chart.rangePreset]} / ${unitLabels[chart.unit]} · 数据更新于 ${generatedAt.toLocaleString("zh-CN")}`;
}

function drawGrid(ctx, min, max, start, end, plot) {
  ctx.save();
  ctx.strokeStyle = "#e7ebf2";
  ctx.fillStyle = "#667085";
  ctx.lineWidth = 1;
  ctx.font = "12px Inter, Segoe UI, sans-serif";
  ctx.textBaseline = "middle";

  const yTicks = 4;
  for (let tick = 0; tick <= yTicks; tick += 1) {
    const y = plot.top + (tick / yTicks) * plot.height;
    const value = valueForY(y, min, max, plot);
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.left + plot.width, y);
    ctx.stroke();
    ctx.fillText(formatValue(value), 10, y);
  }

  const xTicks = Math.min(5, Math.max(2, end - start + 1));
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let tick = 0; tick < xTicks; tick += 1) {
    const index = Math.round(start + ((end - start) * tick) / (xTicks - 1 || 1));
    const x = xForIndex(index, start, end, plot);
    ctx.beginPath();
    ctx.moveTo(x, plot.top);
    ctx.lineTo(x, plot.top + plot.height);
    ctx.stroke();
    ctx.fillText(formatXAxisLabel(index, start), x, plot.top + plot.height + 12);
  }

  ctx.strokeStyle = "#cfd6e3";
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.width, plot.height);
  ctx.stroke();
  ctx.restore();
}

function drawSeries(ctx, display, start, end, min, max, plot, baseClose) {
  ctx.save();
  ctx.strokeStyle = display.series.color;
  ctx.lineWidth = 2.25;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();

  let drawing = false;
  let pointCount = 0;
  let lastX = 0;
  let lastY = 0;
  display.values.forEach((point) => {
    if (point.timelineIndex < start || point.timelineIndex > end) return;
    const value = valueForPoint(point, baseClose);
    if (!Number.isFinite(value)) return;

    const x = xForIndex(point.timelineIndex, start, end, plot);
    const y = yForValue(value, min, max, plot);
    pointCount += 1;
    lastX = x;
    lastY = y;
    if (!drawing) {
      ctx.moveTo(x, y);
      drawing = true;
    } else {
      ctx.lineTo(x, y);
    }
  });

  ctx.stroke();
  if (pointCount === 1) {
    ctx.fillStyle = display.series.color;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function getVisibleExtremes(display, start, end, baseClose) {
  const visible = display.values.filter((point) => {
    const value = valueForPoint(point, baseClose);
    return point.timelineIndex >= start && point.timelineIndex <= end && Number.isFinite(value);
  });

  if (!visible.length) {
    return { high: null, low: null };
  }

  return visible.reduce((extremes, point) => {
    const value = valueForPoint(point, baseClose);
    if (!extremes.high || value > valueForPoint(extremes.high, baseClose)) {
      extremes.high = point;
    }
    if (!extremes.low || value < valueForPoint(extremes.low, baseClose)) {
      extremes.low = point;
    }
    return extremes;
  }, { high: null, low: null });
}

function drawExtremeLabel(ctx, point, label, color, start, end, min, max, plot, preferAbove, baseClose) {
  if (!point) return;

  const value = valueForPoint(point, baseClose);
  const x = xForIndex(point.timelineIndex, start, end, plot);
  const y = yForValue(value, min, max, plot);
  const isCompact = plot.width < 520 || plot.height < 260;
  const text = isCompact
    ? `${label} ${formatPointValue(point.close)}`
    : `${label} ${formatValue(value)} · ${formatPointValue(point.close)}`;
  const metrics = ctx.measureText(text);
  const paddingX = 7;
  const labelWidth = metrics.width + paddingX * 2;
  const labelHeight = isCompact ? 20 : 22;
  const dotRadius = isCompact ? 3.5 : 4;

  let labelX = x + 8;
  if (labelX + labelWidth > plot.left + plot.width) {
    labelX = x - labelWidth - 8;
  }
  labelX = Math.max(plot.left + 4, Math.min(labelX, plot.left + plot.width - labelWidth - 4));

  let labelY = preferAbove ? y - labelHeight - 8 : y + 8;
  if (labelY < plot.top + 4) {
    labelY = y + 8;
  }
  if (labelY + labelHeight > plot.top + plot.height - 4) {
    labelY = y - labelHeight - 8;
  }

  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.strokeStyle = "rgba(23, 32, 51, 0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(labelX, labelY, labelWidth, labelHeight, 6);
  } else {
    ctx.rect(labelX, labelY, labelWidth, labelHeight);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.font = `${isCompact ? 11 : 12}px Inter, Segoe UI, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(text, labelX + paddingX, labelY + labelHeight / 2);
  ctx.restore();
}

function drawExtremes(ctx, display, start, end, min, max, plot, baseClose) {
  const { high, low } = getVisibleExtremes(display, start, end, baseClose);
  if (!high || !low) return;

  drawExtremeLabel(ctx, high, "最高", "#dc2626", start, end, min, max, plot, true, baseClose);
  if (low !== high) {
    drawExtremeLabel(ctx, low, "最低", "#2563eb", start, end, min, max, plot, false, baseClose);
  }
}

function findNearestPoint(display, targetIndex, start, end) {
  let nearest = null;
  let nearestDistance = Infinity;

  display.values.forEach((point) => {
    if (point.timelineIndex < start || point.timelineIndex > end) return;
    const distance = Math.abs(point.timelineIndex - targetIndex);
    if (distance < nearestDistance) {
      nearest = point;
      nearestDistance = distance;
    }
  });

  return nearest;
}

function getLastVisiblePoint(display, start, end) {
  for (let index = display.values.length - 1; index >= 0; index -= 1) {
    const point = display.values[index];
    if (point.timelineIndex >= start && point.timelineIndex <= end && Number.isFinite(point.close)) {
      return point;
    }
  }
  return null;
}

function drawHover(ctx, canvas, display, start, end, min, max, plot, baseClose) {
  if (!chart.hover || chart.hover.symbol !== display.series.symbol) return;

  const ratio = (chart.hover.x - plot.left) / plot.width;
  if (ratio < 0 || ratio > 1) return;

  const targetIndex = Math.max(start, Math.min(end, Math.round(start + ratio * (end - start))));
  const point = findNearestPoint(display, targetIndex, start, end);
  const value = point ? valueForPoint(point, baseClose) : NaN;
  if (!point || !Number.isFinite(value)) {
    return;
  }

  const x = xForIndex(point.timelineIndex, start, end, plot);
  const y = yForValue(value, min, max, plot);

  ctx.save();
  ctx.strokeStyle = "#475467";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x, plot.top);
  ctx.lineTo(x, plot.top + plot.height);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = display.series.color;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  updateChartNote(display, point, value);
}

function drawEmptyCanvas(ctx, width, height, message) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#667085";
  ctx.font = "13px Inter, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(message, width / 2, height / 2);
  ctx.restore();
}

function drawOne(display, canvas) {
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const plot = getPlot(width, height);
  const [start, end] = getVisibleRange();
  const basePoint = getVisibleBasePoint(display, start, end);
  const baseClose = basePoint?.close || 0;
  const values = getVisibleValues(display, start, end, baseClose);
  updateChartBaseNote(display, basePoint);

  ctx.clearRect(0, 0, width, height);
  if (!values.length || !baseClose) {
    drawEmptyCanvas(ctx, width, height, "所选开始日期之后没有可用数据");
    return;
  }

  let min = Math.min(...values);
  let max = Math.max(...values);
  const padding = Math.max((max - min) * 0.12, chart.mode === "normalized" ? 1 : Math.abs(max) * 0.01);
  min -= padding;
  max += padding;

  drawGrid(ctx, min, max, start, end, plot);
  drawSeries(ctx, display, start, end, min, max, plot, baseClose);
  if (chart.hideExtremesForSymbol !== display.series.symbol) {
    drawExtremes(ctx, display, start, end, min, max, plot, baseClose);
  }
  updatePersistentChartNote(display, start, end, baseClose);
  drawHover(ctx, canvas, display, start, end, min, max, plot, baseClose);
}

function drawAll() {
  if (!chart.dataset) return;
  tooltip.hidden = true;

  chart.canvases.forEach(({ display, canvas, gestureLayer }) => {
    updateGestureLayer(canvas, gestureLayer);
    drawOne(display, canvas);
  });
}

function getChartNote(display) {
  if (!display.values.length) {
    return "所选区间之后没有可用数据。";
  }
  const [start, end] = getVisibleRange();
  const basePoint = getVisibleBasePoint(display, start, end);
  if (basePoint) {
    return `基准日：${basePoint.date}。`;
  }
  return `基准日：${display.firstAvailableDate}。`;
}

function updateChartNote(display, point, value = 0) {
  const entry = chart.canvases.get(display.series.symbol);
  if (!entry?.note) return;

  const live = entry.note.querySelector(".chart-note-live");
  if (!live) return;

  if (!point) {
    return;
  }

  entry.lastPoint = point;
  entry.lastValue = value;
  live.classList.remove("is-up", "is-down", "is-flat");
  live.classList.add(value > 0 ? "is-up" : value < 0 ? "is-down" : "is-flat");
  live.textContent = `${point.date} · ${formatValue(value)} · 点数 ${formatPointValue(point.close)}`;
}

function updatePersistentChartNote(display, start, end, baseClose) {
  const entry = chart.canvases.get(display.series.symbol);
  if (!entry?.note || !baseClose) return;

  let point = entry.lastPoint;
  if (!point || point.timelineIndex < start || point.timelineIndex > end) {
    point = getLastVisiblePoint(display, start, end);
  }
  if (!point) return;

  updateChartNote(display, point, valueForPoint(point, baseClose));
}

function updateChartBaseNote(display, basePoint) {
  const entry = chart.canvases.get(display.series.symbol);
  if (!entry?.note || !basePoint) return;

  const base = entry.note.querySelector(".chart-note-base");
  if (base) {
    base.textContent = `基准日：${basePoint.date}。`;
  }
}

function renderChartCards(resetRange = false) {
  rebuildDisplayData();
  if (resetRange) {
    applyRangePresetView();
  }
  chartGrid.innerHTML = "";
  chart.canvases.clear();
  chart.hover = null;
  chart.hideExtremesForSymbol = "";
  tooltip.hidden = true;

  const activeSeries = getActiveSeries();
  emptyState.hidden = activeSeries.length > 0;

  activeSeries.forEach((series) => {
    const display = chart.displaySeries.get(series.symbol);
    const card = document.createElement("article");
    card.className = "chart-card";
    card.style.setProperty("--series-color", series.color);

    const header = document.createElement("header");
    header.className = "chart-header";

    const title = document.createElement("div");
    title.className = "chart-title";
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    const symbol = document.createElement("span");
    symbol.textContent = displaySymbol(series.symbol);
    title.append(swatch, symbol);

    const subtitle = document.createElement("div");
    subtitle.className = "chart-subtitle";
    subtitle.textContent = `${series.name}${series.currency ? ` · ${series.currency}` : ""}`;
    header.append(title, subtitle);

    const note = document.createElement("div");
    note.className = "chart-note";
    note.innerHTML = `
      <span class="chart-note-base"></span>
      <span class="chart-note-live"></span>
    `;
    note.querySelector(".chart-note-base").textContent = getChartNote(display);

    const canvasWrap = document.createElement("div");
    canvasWrap.className = "chart-canvas-wrap";
    const canvas = document.createElement("canvas");
    canvas.className = "chart-canvas";
    canvas.setAttribute("aria-label", `${displaySymbol(series.symbol)} 股票曲线图`);
    const gestureLayer = document.createElement("div");
    gestureLayer.className = "chart-gesture-layer";
    gestureLayer.setAttribute("aria-hidden", "true");
    canvasWrap.append(canvas, gestureLayer);

    wireCanvas(gestureLayer, canvas, series);
    card.append(header, note, canvasWrap);
    chartGrid.append(card);
    chart.canvases.set(series.symbol, { display, canvas, gestureLayer, note, lastPoint: null, lastValue: 0 });
    resizeCanvas(canvas);
    updateGestureLayer(canvas, gestureLayer);
  });

  drawAll();
}

function resetView() {
  chart.viewStart = 0;
  chart.viewEnd = 1;
  chart.hover = null;
  chart.hideExtremesForSymbol = "";
  drawAll();
}

function resetControls() {
  chart.rangePreset = defaultControls.rangePreset;
  chart.unit = defaultControls.unit;
  chart.mode = defaultControls.mode;
  rangePreset.value = chart.rangePreset;
  timeUnit.value = chart.unit;
  valueMode.value = chart.mode;
  updateStartDateFromPreset();
  updateMetaText();
  chart.hover = null;
  chart.hideExtremesForSymbol = "";
  renderChartCards(true);
}

function moveView(deltaRatio) {
  const width = chart.viewEnd - chart.viewStart;
  let start = chart.viewStart + deltaRatio;
  let end = chart.viewEnd + deltaRatio;

  if (start < 0) {
    start = 0;
    end = width;
  }
  if (end > 1) {
    end = 1;
    start = 1 - width;
  }

  chart.viewStart = Math.max(0, start);
  chart.viewEnd = Math.min(1, end);
}

function setViewWindow(start, end) {
  const width = Math.max(0.04, Math.min(1, end - start));
  let nextStart = start;
  let nextEnd = end;

  if (nextStart < 0) {
    nextStart = 0;
    nextEnd = width;
  }
  if (nextEnd > 1) {
    nextEnd = 1;
    nextStart = 1 - width;
  }

  chart.viewStart = Math.max(0, nextStart);
  chart.viewEnd = Math.min(1, nextEnd);
}

function zoomAt(canvas, clientX, direction) {
  const rect = canvas.getBoundingClientRect();
  const plot = getPlot(rect.width, rect.height);
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left - plot.left) / plot.width));
  const currentWidth = chart.viewEnd - chart.viewStart;
  const nextWidth = Math.max(0.04, Math.min(1, currentWidth * (direction > 0 ? 1.18 : 0.82)));
  const anchor = chart.viewStart + ratio * currentWidth;
  let start = anchor - ratio * nextWidth;
  let end = start + nextWidth;

  if (start < 0) {
    start = 0;
    end = nextWidth;
  }
  if (end > 1) {
    end = 1;
    start = 1 - nextWidth;
  }

  chart.viewStart = Math.max(0, start);
  chart.viewEnd = Math.min(1, end);
  drawAll();
}

function isInsidePlot(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const plot = getPlot(rect.width, rect.height);
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  return x >= plot.left && x <= plot.left + plot.width && y >= plot.top && y <= plot.top + plot.height;
}

function isInsidePlotTouch(canvas, touches) {
  if (!touches.length) return false;
  for (let index = 0; index < touches.length; index += 1) {
    if (!isInsidePlot(canvas, touches[index].clientX, touches[index].clientY)) {
      return false;
    }
  }
  return true;
}

function getTouchMetrics(canvas, touches) {
  const rect = canvas.getBoundingClientRect();
  const first = touches[0];
  const second = touches[1];
  const firstX = first.clientX - rect.left;
  const firstY = first.clientY - rect.top;

  if (!second) {
    return {
      rect,
      x: firstX,
      y: firstY,
      clientX: first.clientX,
      midX: firstX,
      distance: 0
    };
  }

  const secondX = second.clientX - rect.left;
  const secondY = second.clientY - rect.top;
  return {
    rect,
    x: firstX,
    y: firstY,
    clientX: first.clientX,
    midX: (firstX + secondX) / 2,
    midY: (firstY + secondY) / 2,
    distance: Math.hypot(secondX - firstX, secondY - firstY)
  };
}

function setHoverFromX(series, x, canvas) {
  const rect = canvas.getBoundingClientRect();
  chart.hover = {
    symbol: series.symbol,
    x: Math.max(0, Math.min(rect.width, x))
  };
}

const gestureConfig = {
  filterMs: 70,
  singleConfirmMs: 120,
  longPressMs: 380,
  longPressCancelPx: 18,
  verticalScrollPx: 10,
  twoZoomPx: 14,
  lowPass: 0.38
};

function lowPass(previous, next) {
  return previous + (next - previous) * gestureConfig.lowPass;
}

function suppressMouseEvents() {
  chart.suppressMouseUntil = Date.now() + 700;
}

function clearLongPressTimer(touchState) {
  if (touchState.longPressTimer) {
    clearTimeout(touchState.longPressTimer);
    touchState.longPressTimer = 0;
  }
}

function scheduleLongPressPan(target, touchState) {
  clearLongPressTimer(touchState);
  touchState.longPressTimer = setTimeout(() => {
    if (touchState.mode !== "single-pending" || touchState.hadTwoTouches || touchState.longPressCanceled) return;
    touchState.mode = "long-pan";
    chart.touchMode = "long-pan";
    touchState.startView = [chart.viewStart, chart.viewEnd];
    chart.hover = null;
    target.classList.add("dragging");
    drawAll();
  }, gestureConfig.longPressMs);
}

function beginTouchGesture(target, canvas, series, touches, touchState, timeStamp) {
  const metrics = getTouchMetrics(canvas, touches);
  const plot = getPlot(metrics.rect.width, metrics.rect.height);
  const anchorRatio = Math.max(0, Math.min(1, (metrics.midX - plot.left) / plot.width));

  chart.touchMode = touches.length >= 2 ? "two-pending" : "single-pending";
  touchState.mode = chart.touchMode;
  touchState.startTime = timeStamp;
  touchState.startX = metrics.x;
  touchState.startY = metrics.y;
  touchState.startMidX = metrics.midX;
  touchState.filteredMidX = metrics.midX;
  touchState.startDistance = Math.max(1, metrics.distance);
  touchState.filteredDistance = Math.max(1, metrics.distance);
  touchState.startAnchorRatio = anchorRatio;
  touchState.startView = [chart.viewStart, chart.viewEnd];
  if (touches.length >= 2) {
    clearLongPressTimer(touchState);
    touchState.hadTwoTouches = true;
    chart.hover = null;
    chart.hideExtremesForSymbol = "";
  } else {
    touchState.hadTwoTouches = false;
    touchState.longPressCanceled = false;
    setHoverFromX(series, metrics.x, canvas);
    scheduleLongPressPan(target, touchState);
  }

  return metrics;
}

function wireCanvas(target, canvas, series) {
  const touchState = {
    mode: "idle",
    startTime: 0,
    startX: 0,
    startY: 0,
    startMidX: 0,
    filteredMidX: 0,
    startDistance: 1,
    filteredDistance: 1,
    startAnchorRatio: 0,
    startView: [0, 1],
    hadTwoTouches: false,
    longPressTimer: 0,
    longPressCanceled: false,
    ignoreUntilEnd: false
  };

  target.addEventListener("mousemove", (event) => {
    if (Date.now() < chart.suppressMouseUntil) return;

    const rect = canvas.getBoundingClientRect();
    const plot = getPlot(rect.width, rect.height);

    if (chart.dragging) {
      chart.hover = null;
      chart.hideExtremesForSymbol = "";
      const dx = event.clientX - chart.dragStartX;
      const width = chart.dragStartView[1] - chart.dragStartView[0];
      const deltaRatio = -(dx / plot.width) * width;
      chart.viewStart = chart.dragStartView[0];
      chart.viewEnd = chart.dragStartView[1];
      moveView(deltaRatio);
    } else {
      chart.hover = {
        symbol: series.symbol,
        x: event.clientX - rect.left
      };
      chart.hideExtremesForSymbol = series.symbol;
    }

    drawAll();
  });

  target.addEventListener("mouseleave", () => {
    chart.hover = null;
    chart.hideExtremesForSymbol = "";
    chart.dragging = false;
    target.classList.remove("dragging");
    tooltip.hidden = true;
    drawAll();
  });

  target.addEventListener("mousedown", (event) => {
    if (Date.now() < chart.suppressMouseUntil) return;

    event.preventDefault();
    chart.dragging = true;
    chart.dragStartX = event.clientX;
    chart.dragStartView = [chart.viewStart, chart.viewEnd];
    chart.hover = null;
    chart.hideExtremesForSymbol = "";
    target.classList.add("dragging");
    drawAll();
  });

  target.addEventListener("wheel", (event) => {
    if (!isInsidePlot(canvas, event.clientX, event.clientY)) {
      return;
    }
    event.preventDefault();
    zoomAt(canvas, event.clientX, event.deltaY);
  }, { passive: false });

  target.addEventListener("touchstart", (event) => {
    if (!event.touches.length) return;
    touchState.ignoreUntilEnd = !isInsidePlotTouch(canvas, event.touches);
    if (touchState.ignoreUntilEnd) {
      return;
    }

    suppressMouseEvents();

    if (touchState.mode === "locked") {
      return;
    }

    beginTouchGesture(target, canvas, series, event.touches, touchState, event.timeStamp);
    if (event.touches.length >= 2) {
      event.preventDefault();
    }

    drawAll();
  }, { passive: false });

  target.addEventListener("touchmove", (event) => {
    if (!event.touches.length) return;
    if (touchState.ignoreUntilEnd) {
      return;
    }
    suppressMouseEvents();

    const metrics = getTouchMetrics(canvas, event.touches);
    const plot = getPlot(metrics.rect.width, metrics.rect.height);
    const elapsed = event.timeStamp - touchState.startTime;

    if (event.touches.length >= 2) {
      event.preventDefault();

      if (!["two-pending", "two-zoom"].includes(touchState.mode)) {
        beginTouchGesture(target, canvas, series, event.touches, touchState, event.timeStamp);
        drawAll();
        return;
      }

      touchState.filteredMidX = lowPass(touchState.filteredMidX, metrics.midX);
      touchState.filteredDistance = lowPass(touchState.filteredDistance, Math.max(1, metrics.distance));

      const startWidth = touchState.startView[1] - touchState.startView[0];
      const midDelta = touchState.filteredMidX - touchState.startMidX;
      const distanceDelta = touchState.filteredDistance - touchState.startDistance;
      const absMidDelta = Math.abs(midDelta);
      const absDistanceDelta = Math.abs(distanceDelta);

      if (touchState.mode === "two-pending") {
        const enoughTime = elapsed >= gestureConfig.filterMs;
        const strongZoom = absDistanceDelta >= gestureConfig.twoZoomPx * 1.8;

        if (!enoughTime && !strongZoom) {
          chart.hover = null;
          chart.hideExtremesForSymbol = "";
          drawAll();
          return;
        }

        if (absDistanceDelta >= gestureConfig.twoZoomPx && absDistanceDelta > absMidDelta * 0.75) {
          touchState.mode = "two-zoom";
          chart.touchMode = "two-zoom";
        } else {
          chart.hover = null;
          chart.hideExtremesForSymbol = "";
          drawAll();
          return;
        }
      }

      if (touchState.mode === "two-zoom") {
        const scale = Math.max(0.25, Math.min(4, touchState.filteredDistance / touchState.startDistance));
        const nextWidth = Math.max(0.04, Math.min(1, startWidth / scale));
        const anchor = touchState.startView[0] + touchState.startAnchorRatio * startWidth;
        const start = anchor - touchState.startAnchorRatio * nextWidth;
        const end = start + nextWidth;
        setViewWindow(start, end);
      }

      chart.hover = null;
      chart.hideExtremesForSymbol = "";
    } else {
      if (touchState.mode === "locked" || touchState.hadTwoTouches) {
        return;
      }

      if (!["single-pending", "inspect", "long-pan"].includes(touchState.mode)) {
        beginTouchGesture(target, canvas, series, event.touches, touchState, event.timeStamp);
      }

      const startWidth = touchState.startView[1] - touchState.startView[0];
      const xDelta = metrics.x - touchState.startX;
      const yDelta = metrics.y - touchState.startY;
      const absXDelta = Math.abs(xDelta);
      const absYDelta = Math.abs(yDelta);
      const moveDistance = Math.hypot(xDelta, yDelta);

      if (
        touchState.mode === "single-pending" &&
        absYDelta >= gestureConfig.verticalScrollPx &&
        absYDelta > absXDelta * 1.15
      ) {
        touchState.ignoreUntilEnd = true;
        touchState.mode = "scroll";
        chart.touchMode = "";
        chart.hover = null;
        chart.hideExtremesForSymbol = "";
        clearLongPressTimer(touchState);
        target.classList.remove("dragging");
        drawAll();
        return;
      }

      if (touchState.mode === "single-pending" && moveDistance >= gestureConfig.longPressCancelPx) {
        touchState.longPressCanceled = true;
        clearLongPressTimer(touchState);
      }

      if (touchState.mode === "single-pending") {
        const confirmedSingle = elapsed >= gestureConfig.singleConfirmMs;
        const longPressed = elapsed >= gestureConfig.longPressMs && !touchState.longPressCanceled;
        if (longPressed) {
          event.preventDefault();
          clearLongPressTimer(touchState);
          touchState.mode = "long-pan";
          chart.touchMode = "long-pan";
          touchState.startView = [chart.viewStart, chart.viewEnd];
          chart.hover = null;
          chart.hideExtremesForSymbol = "";
          target.classList.add("dragging");
        }
        if (!confirmedSingle) {
          setHoverFromX(series, touchState.startX, canvas);
          drawAll();
          return;
        }

        if (touchState.mode === "single-pending") {
          event.preventDefault();
          clearLongPressTimer(touchState);
          chart.touchMode = "inspect";
          touchState.mode = "inspect";
          setHoverFromX(series, metrics.x, canvas);
          chart.hideExtremesForSymbol = series.symbol;
          drawAll();
          return;
        }
      }

      if (touchState.mode === "inspect") {
        event.preventDefault();
        setHoverFromX(series, metrics.x, canvas);
        chart.hideExtremesForSymbol = series.symbol;
        drawAll();
        return;
      }

      if (touchState.mode === "long-pan") {
        event.preventDefault();
        const panDelta = -(xDelta / plot.width) * startWidth;
        setViewWindow(touchState.startView[0] + panDelta, touchState.startView[1] + panDelta);
        chart.hover = null;
        chart.hideExtremesForSymbol = "";
      }
    }

    drawAll();
  }, { passive: false });

  target.addEventListener("touchend", (event) => {
    if (touchState.ignoreUntilEnd) {
      if (!event.touches.length) {
        touchState.ignoreUntilEnd = false;
      }
      return;
    }

    suppressMouseEvents();

    if (event.touches.length >= 2) {
      return;
    }

    if (["two-pending", "two-zoom", "locked"].includes(touchState.mode) && event.touches.length > 0) {
      clearLongPressTimer(touchState);
      touchState.mode = "locked";
      chart.touchMode = "locked";
      return;
    }

    if (event.touches.length === 1) {
      clearLongPressTimer(touchState);
      const metrics = getTouchMetrics(canvas, event.touches);
      beginTouchGesture(target, canvas, series, event.touches, touchState, event.timeStamp);
      setHoverFromX(series, metrics.x, canvas);
      chart.hideExtremesForSymbol = "";
      drawAll();
      return;
    }

    chart.touchMode = "";
    touchState.mode = "idle";
    touchState.hadTwoTouches = false;
    touchState.longPressCanceled = false;
    touchState.ignoreUntilEnd = false;
    clearLongPressTimer(touchState);
    chart.hideExtremesForSymbol = "";
    target.classList.remove("dragging");
  }, { passive: true });
}

window.addEventListener("mouseup", () => {
  const wasDragging = chart.dragging;
  chart.dragging = false;
  document.querySelectorAll(".chart-gesture-layer.dragging").forEach((gestureLayer) => {
    gestureLayer.classList.remove("dragging");
  });
  if (wasDragging) {
    chart.hideExtremesForSymbol = "";
    drawAll();
  }
});

function setSidebarOpen(open) {
  sidePanel.classList.toggle("is-open", open);
  sidePanel.setAttribute("aria-hidden", open ? "false" : "true");
  sidebarToggle.setAttribute("aria-expanded", open ? "true" : "false");
  sidebarToggle.setAttribute("aria-label", open ? "收起侧栏" : "展开侧栏");
  sidebarToggle.title = open ? "收起侧栏" : "展开侧栏";
  sidebarBackdrop.hidden = !open;
  document.body.classList.toggle("sidebar-open", open);
}

sidebarToggle.addEventListener("click", () => {
  setSidebarOpen(!sidePanel.classList.contains("is-open"));
});

sidebarClose.addEventListener("click", () => {
  setSidebarOpen(false);
});

sidebarBackdrop.addEventListener("click", () => {
  setSidebarOpen(false);
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && sidePanel.classList.contains("is-open")) {
    setSidebarOpen(false);
  }
});

rangePreset.addEventListener("change", () => {
  chart.rangePreset = rangePreset.value;
  updateStartDateFromPreset();
  updateMetaText();
  chart.hover = null;
  chart.hideExtremesForSymbol = "";
  renderChartCards(true);
});

timeUnit.addEventListener("change", () => {
  chart.unit = timeUnit.value;
  updateMetaText();
  chart.hover = null;
  chart.hideExtremesForSymbol = "";
  renderChartCards(true);
});

valueMode.addEventListener("change", () => {
  chart.mode = valueMode.value;
  drawAll();
});

resetZoom.addEventListener("click", resetControls);
window.addEventListener("resize", resizeAllCanvases);

addSymbolForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!chart.dataset) return;

  const symbol = normalizeSymbolInput(addSymbolInput.value);
  addSymbolButton.disabled = true;
  try {
    await addSymbolByInput(symbol);
    addSymbolInput.value = "";
  } catch (error) {
    setAddSymbolStatus(`${displaySymbol(symbol || "代码")} 添加失败：${error.message}`, "error");
  } finally {
    addSymbolButton.disabled = false;
    addSymbolInput.focus();
  }
});

function readJsonWithXhr(url) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", url, true);
    request.overrideMimeType("application/json");
    request.onload = () => {
      if ((request.status >= 200 && request.status < 300) || request.status === 0) {
        try {
          resolve(JSON.parse(request.responseText));
        } catch (error) {
          reject(new Error(`数据 JSON 解析失败：${error.message}`));
        }
      } else {
        reject(new Error(`数据读取失败：HTTP ${request.status}`));
      }
    };
    request.onerror = () => reject(new Error("数据读取失败：Android WebView 无法读取本地 JSON"));
    request.send();
  });
}

async function readStockData() {
  try {
    const response = await fetch("./data/stocks.json", { cache: "no-store" });
    if (response.ok) {
      return response.json();
    }
  } catch {
    // Android WebView may block fetch() for file:///android_asset. XHR works there.
  }

  return readJsonWithXhr("./data/stocks.json");
}

async function loadData() {
  chart.dataset = enrichDataset(await readStockData());
  chart.rangePreset = rangePreset.value;
  updateStartDateFromPreset();
  updateMetaText();
  createSeriesControls();
  renderChartCards(true);
  await loadStoredCustomSymbols();
}

loadData().catch((error) => {
  dataMeta.textContent = error.message;
  emptyState.hidden = false;
  emptyState.textContent = error.message;
});
