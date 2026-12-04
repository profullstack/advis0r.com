// /crypto/<PAIR>: upgrade the server-rendered sparkline to the same candlestick,
// RSI and MACD panes the stock view draws (mountCharts in /charts.js).
(() => {
  const data = document.getElementById("pair-bars");
  const price = document.getElementById("lwc-price");
  if (!data || !price || !window.LightweightCharts || typeof mountCharts !== "function") return;
  let bars;
  try { bars = JSON.parse(data.textContent || "[]"); } catch { return; }
  if (!Array.isArray(bars) || bars.length < 2) return;
  price.innerHTML = "";
  document.body.classList.add("charts-ready");
  mountCharts(bars);
})();
