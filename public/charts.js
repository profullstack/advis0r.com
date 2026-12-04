/* Price, RSI and MACD panes (TradingView lightweight-charts), shared by the
   app's stock detail (app.js) and the server-rendered /crypto/<PAIR> pages.
   Classic script: its functions are globals. Load after
   /vendor/lightweight-charts.js and before app.js. */
function sma(vals, period) {
  const out = new Array(vals.length).fill(null);
  let sum = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i];
    if (i >= period) sum -= vals[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}
function rsiSeries(vals, period = 14) {
  const out = new Array(vals.length).fill(null);
  if (vals.length <= period) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= period; i++) { const d = vals[i] - vals[i - 1]; d >= 0 ? (g += d) : (l -= d); }
  let ag = g / period, al = l / period;
  out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  for (let i = period + 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    ag = (ag * (period - 1) + Math.max(d, 0)) / period;
    al = (al * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}
function emaSeries(vals, period) {
  const out = new Array(vals.length).fill(null);
  if (vals.length < period) return out;
  const k = 2 / (period + 1);
  let prev = vals.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < vals.length; i++) { prev = vals[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}
function bollinger(vals, period = 20, mult = 2) {
  const upper = new Array(vals.length).fill(null), mid = new Array(vals.length).fill(null), lower = new Array(vals.length).fill(null);
  for (let i = period - 1; i < vals.length; i++) {
    const slice = vals.slice(i - period + 1, i + 1);
    const m = slice.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - m) ** 2, 0) / period);
    mid[i] = m; upper[i] = m + mult * sd; lower[i] = m - mult * sd;
  }
  return { upper, mid, lower };
}
function macdSeries(vals, fast = 12, slow = 26, signal = 9) {
  const ef = emaSeries(vals, fast), es = emaSeries(vals, slow);
  const macd = vals.map((_, i) => (ef[i] == null || es[i] == null ? null : ef[i] - es[i]));
  const idx = [], line = [];
  macd.forEach((v, i) => { if (v != null) { idx.push(i); line.push(v); } });
  const sigVals = emaSeries(line, signal);
  const sig = new Array(vals.length).fill(null);
  idx.forEach((origI, j) => { if (sigVals[j] != null) sig[origI] = sigVals[j]; });
  const hist = vals.map((_, i) => (macd[i] == null || sig[i] == null ? null : macd[i] - sig[i]));
  return { macd, signal: sig, hist };
}

/* Volume profile: volume traded by price bucket, distributed across each bar's
   high-low range. Returns bins + POC (point of control) + value area (70%). */
function volumeProfile(bars, buckets = 24) {
  const lo = Math.min(...bars.map((b) => b.l));
  const hi = Math.max(...bars.map((b) => b.h));
  if (!(hi > lo)) return { bins: [], poc: null, vaHigh: null, vaLow: null, maxVol: 0 };
  const step = (hi - lo) / buckets;
  const bins = Array.from({ length: buckets }, (_, i) => ({ low: lo + i * step, high: lo + (i + 1) * step, mid: lo + (i + 0.5) * step, volume: 0 }));
  for (const b of bars) {
    const spanLo = Math.max(lo, b.l), spanHi = Math.min(hi, b.h);
    const first = Math.max(0, Math.min(buckets - 1, Math.floor((spanLo - lo) / step)));
    const last = Math.max(0, Math.min(buckets - 1, Math.floor((spanHi - lo) / step)));
    const n = last - first + 1;
    const per = (b.v || 0) / n;
    for (let i = first; i <= last; i++) bins[i].volume += per;
  }
  let pocIdx = 0;
  bins.forEach((bn, i) => { if (bn.volume > bins[pocIdx].volume) pocIdx = i; });
  const total = bins.reduce((a, b) => a + b.volume, 0);
  // Value area = 70% of volume expanding out from POC.
  const order = [pocIdx];
  let acc = bins[pocIdx].volume, loI = pocIdx, hiI = pocIdx;
  while (acc < total * 0.7 && (loI > 0 || hiI < buckets - 1)) {
    const below = loI > 0 ? bins[loI - 1].volume : -1;
    const above = hiI < buckets - 1 ? bins[hiI + 1].volume : -1;
    if (above >= below) { hiI++; acc += bins[hiI].volume; order.push(hiI); }
    else { loI--; acc += bins[loI].volume; order.push(loI); }
  }
  return { bins, poc: bins[pocIdx].mid, vaHigh: bins[hiI].high, vaLow: bins[loI].low, maxVol: bins[pocIdx].volume };
}

/* Support/resistance from swing pivots, clustered into price zones and ranked
   by touch count. Classified vs the last close. */
function supportResistance(bars, w = 5, maxLevels = 6) {
  const piv = [];
  for (let i = w; i < bars.length - w; i++) {
    const seg = bars.slice(i - w, i + w + 1);
    if (bars[i].h >= Math.max(...seg.map((b) => b.h))) piv.push(bars[i].h);
    if (bars[i].l <= Math.min(...seg.map((b) => b.l))) piv.push(bars[i].l);
  }
  if (!piv.length) return [];
  const last = bars[bars.length - 1].c;
  const tol = last * 0.02; // cluster within 2%
  piv.sort((a, b) => a - b);
  const clusters = [];
  for (const p of piv) {
    const c = clusters[clusters.length - 1];
    if (c && p - c.sum / c.count <= tol) { c.sum += p; c.count++; }
    else clusters.push({ sum: p, count: 1 });
  }
  return clusters
    .map((c) => ({ price: c.sum / c.count, touches: c.count }))
    .filter((l) => l.touches >= 2 && Math.abs(l.price - last) / last > 0.01)
    .sort((a, b) => b.touches - a.touches)
    .slice(0, maxLevels)
    .map((l) => ({ ...l, type: l.price >= last ? "R" : "S" }));
}
/* Professional candlestick + volume + SMA charts via TradingView
   lightweight-charts (same library b1dz uses). */
const LWC = window.LightweightCharts;
let liveCharts = [];
function destroyCharts() {
  for (const c of liveCharts) { try { c.remove(); } catch {} }
  liveCharts = [];
}
const chartColors = {
  text: "#8a97a8", grid: "rgba(63,63,70,0.28)", border: "rgba(82,82,91,0.55)",
};
function baseChart(el, height) {
  const chart = LWC.createChart(el, {
    height,
    width: el.clientWidth || 700,
    layout: { background: { type: LWC.ColorType.Solid, color: "transparent" }, textColor: chartColors.text, fontFamily: "ui-monospace, monospace" },
    grid: { vertLines: { color: chartColors.grid }, horzLines: { color: chartColors.grid } },
    rightPriceScale: { borderColor: chartColors.border },
    timeScale: { borderColor: chartColors.border, timeVisible: false, secondsVisible: false },
    crosshair: { mode: LWC.CrosshairMode ? LWC.CrosshairMode.Normal : 0 },
    handleScale: true, handleScroll: true,
  });
  liveCharts.push(chart);
  const ro = new ResizeObserver(() => { try { chart.applyOptions({ width: el.clientWidth }); } catch {} });
  ro.observe(el);
  return chart;
}

function mountPriceChart(bars) {
  const el = document.getElementById("lwc-price");
  if (!el || !LWC) return null;
  if (bars.length < 2) { el.outerHTML = `<div class="chart-empty">No price history available.</div>`; return null; }
  const candles = bars.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c }));
  const closes = bars.map((b) => b.c);
  const s20 = sma(closes, 20), s50 = sma(closes, 50);
  const chart = baseChart(el, 320);

  const candleSeries = chart.addSeries(LWC.CandlestickSeries, {
    upColor: "#22c55e", downColor: "#ef4444", borderVisible: false,
    wickUpColor: "#86efac", wickDownColor: "#fca5a5",
  });
  candleSeries.setData(candles);

  const volSeries = chart.addSeries(LWC.HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" } });
  volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  volSeries.setData(bars.map((b) => ({ time: b.t, value: b.v || 0, color: b.c >= b.o ? "rgba(34,197,94,0.45)" : "rgba(248,113,113,0.45)" })));

  const overlay = (arr, opts) => {
    const series = chart.addSeries(LWC.LineSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...opts });
    series.setData(bars.map((b, i) => (arr[i] == null ? null : { time: b.t, value: arr[i] })).filter(Boolean));
  };

  // Bollinger Bands (20, 2): translucent upper/lower rails (middle = SMA20).
  const bb = bollinger(closes, 20, 2);
  overlay(bb.upper, { color: "rgba(150,160,190,0.85)", lineWidth: 1 });
  overlay(bb.lower, { color: "rgba(150,160,190,0.85)", lineWidth: 1 });

  overlay(s20, { color: "#4c8dff" });
  overlay(s50, { color: "#ffb454" });

  // Support / resistance levels as horizontal price lines.
  for (const lvl of supportResistance(bars)) {
    candleSeries.createPriceLine({
      price: lvl.price,
      color: lvl.type === "R" ? "rgba(248,113,113,0.55)" : "rgba(34,197,94,0.55)",
      lineWidth: 1,
      lineStyle: 0,
      axisLabelVisible: true,
      title: `${lvl.type}·${lvl.touches}`,
    });
  }

  chart.timeScale().fitContent();

  // Volume profile: horizontal volume-by-price bars on an overlay canvas,
  // aligned to the price axis via priceToCoordinate. POC line drawn too.
  const vp = volumeProfile(bars, 26);
  if (vp.bins.length) {
    if (vp.poc != null) {
      candleSeries.createPriceLine({ price: vp.poc, color: "rgba(255,180,84,0.8)", lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "POC" });
    }
    const canvas = document.createElement("canvas");
    canvas.className = "vp-overlay";
    el.appendChild(canvas);
    const drawVP = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = w + "px"; canvas.style.height = h + "px";
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const maxBar = w * 0.28; // profile occupies left ~28%
      for (const bin of vp.bins) {
        const yTop = candleSeries.priceToCoordinate(bin.high);
        const yBot = candleSeries.priceToCoordinate(bin.low);
        if (yTop == null || yBot == null) continue;
        const bh = Math.max(1, Math.abs(yBot - yTop) - 1);
        const bw = (bin.volume / vp.maxVol) * maxBar;
        const inVA = bin.mid <= vp.vaHigh && bin.mid >= vp.vaLow;
        const isPoc = Math.abs(bin.mid - vp.poc) < (bin.high - bin.low);
        ctx.fillStyle = isPoc ? "rgba(255,180,84,0.55)" : inVA ? "rgba(76,141,255,0.34)" : "rgba(120,130,160,0.22)";
        ctx.fillRect(0, Math.min(yTop, yBot), bw, bh);
      }
    };
    requestAnimationFrame(drawVP);
    chart.timeScale().subscribeVisibleLogicalRangeChange(drawVP);
    new ResizeObserver(drawVP).observe(el);
  }

  return { chart, series: candleSeries, valueByTime: new Map(bars.map((b) => [b.t, b.c])), fallback: bars[bars.length - 1].c };
}

function mountMacdChart(bars) {
  const el = document.getElementById("lwc-macd");
  if (!el || !LWC || bars.length < 35) { if (el) el.outerHTML = ""; return null; }
  const closes = bars.map((b) => b.c);
  const { macd, signal, hist } = macdSeries(closes, 12, 26, 9);
  const chart = baseChart(el, 150);

  // Whitespace for nulls keeps the axis aligned with the other panes.
  const histSeries = chart.addSeries(LWC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
  histSeries.setData(bars.map((b, i) => (hist[i] == null ? { time: b.t } : { time: b.t, value: hist[i], color: hist[i] >= 0 ? "rgba(34,197,94,0.55)" : "rgba(248,113,113,0.55)" })));

  const macdLine = chart.addSeries(LWC.LineSeries, { color: "#4c8dff", lineWidth: 2, priceLineVisible: false, lastValueVisible: true });
  macdLine.setData(bars.map((b, i) => (macd[i] == null ? { time: b.t } : { time: b.t, value: macd[i] })));

  const sigLine = chart.addSeries(LWC.LineSeries, { color: "#ffb454", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  sigLine.setData(bars.map((b, i) => (signal[i] == null ? { time: b.t } : { time: b.t, value: signal[i] })));

  chart.timeScale().fitContent();
  return { chart, series: macdLine, valueByTime: new Map(bars.map((b, i) => [b.t, macd[i]])), fallback: 0 };
}

function mountRsiChart(bars) {
  const el = document.getElementById("lwc-rsi");
  if (!el || !LWC || bars.length < 15) { if (el) el.outerHTML = ""; return null; }
  const closes = bars.map((b) => b.c);
  const r = rsiSeries(closes);
  const chart = baseChart(el, 130);
  chart.applyOptions({ rightPriceScale: { borderColor: chartColors.border, autoScale: false, scaleMargins: { top: 0.1, bottom: 0.1 } } });
  const line = chart.addSeries(LWC.LineSeries, { color: "#c48dff", lineWidth: 2, priceLineVisible: false, lastValueVisible: true });
  // Whitespace ({time} with no value) for leading nulls keeps the time axis
  // identical to the price chart so synced zoom stays aligned.
  line.setData(bars.map((b, i) => (r[i] == null ? { time: b.t } : { time: b.t, value: r[i] })));
  line.createPriceLine({ price: 70, color: "rgba(248,113,113,.5)", lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "70" });
  line.createPriceLine({ price: 30, color: "rgba(34,197,94,.5)", lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "30" });
  chart.timeScale().fitContent();
  return { chart, series: line, valueByTime: new Map(bars.map((b, i) => [b.t, r[i]])), fallback: 50 };
}

/* Keep every pane's time axis locked together: zoom/pan one → all follow.
   Guarded by a range-diff check so the cross-updates don't loop. */
function syncTimeScales(charts) {
  const list = charts.filter(Boolean);
  for (const src of list) {
    src.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!range) return;
      for (const tgt of list) {
        if (tgt === src) continue;
        const ts = tgt.timeScale();
        const cur = ts.getVisibleLogicalRange();
        if (!cur || Math.abs(cur.from - range.from) > 0.4 || Math.abs(cur.to - range.to) > 0.4) {
          try { ts.setVisibleLogicalRange(range); } catch {}
        }
      }
    });
  }
}

function timeKey(t) {
  return typeof t === "string" ? t : `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

/* Synced crosshair: hovering any pane places the crosshair at the same time on
   every other pane (vertical line aligned; horizontal at that pane's own value).
   Guarded so programmatic placement doesn't re-trigger the sync. */
let chSyncing = false;
function syncCrosshair(panes) {
  for (const src of panes) {
    src.chart.subscribeCrosshairMove((param) => {
      if (chSyncing) return;
      chSyncing = true;
      try {
        if (!param.point || param.time == null) {
          for (const o of panes) if (o !== src) o.chart.clearCrosshairPosition();
        } else {
          const key = timeKey(param.time);
          for (const o of panes) {
            if (o === src) continue;
            const v = o.valueByTime.get(key);
            o.chart.setCrosshairPosition(v == null ? o.fallback : v, param.time, o.series);
          }
        }
      } finally {
        chSyncing = false;
      }
    });
  }
}

function mountCharts(bars) {
  destroyCharts();
  // Defer to next frame so the modal has laid out and containers have width.
  requestAnimationFrame(() => {
    const panes = [mountPriceChart(bars), mountMacdChart(bars), mountRsiChart(bars)].filter(Boolean);
    syncTimeScales(panes.map((p) => p.chart));
    syncCrosshair(panes);
  });
}
