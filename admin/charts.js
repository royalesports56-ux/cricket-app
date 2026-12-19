/* Wicketly Admin Control Center — Lightweight Inline SVG Charts */
(function (global) {
  "use strict";

  const esc = (v) => global.AdminData.escapeHtml(v);

  function formatCompact(n) {
    const val = Number(n || 0);
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(val >= 100000 ? 0 : 1)}k`;
    return String(val);
  }

  function renderAreaLineChart(data, options = {}) {
    if (!Array.isArray(data) || !data.length) {
      return `<div class="empty-state"><p>No sample series available.</p></div>`;
    }
    const w = 520;
    const h = 190;
    const padL = 42;
    const padR = 14;
    const padT = 14;
    const padB = 28;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const stroke = options.stroke || "#1d4ed8";
    const fill = options.fill || "rgba(29, 78, 216, 0.10)";
    const maxRaw = Math.max(...data.map((d) => Number(d.value || 0)), 1);
    const maxVal = options.maxVal || Math.ceil(maxRaw * 1.18);

    const pts = data.map((d, idx) => {
      const x = padL + (data.length === 1 ? innerW / 2 : (idx / (data.length - 1)) * innerW);
      const y = padT + innerH - (Number(d.value || 0) / maxVal) * innerH;
      return { x, y, label: d.label, value: Number(d.value || 0) };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(padT + innerH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

    const gridSteps = [0, 0.5, 1];
    const gridSvg = gridSteps
      .map((t) => {
        const y = padT + innerH - t * innerH;
        const val = Math.round(t * maxVal);
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />
          <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#64748b">${esc(formatCompact(val))}</text>
        `;
      })
      .join("");

    const labelsSvg = pts
      .map((p) => `<text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-family="Public Sans, sans-serif" font-size="11" fill="#64748b">${esc(p.label)}</text>`)
      .join("");

    const dotsSvg = pts
      .map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="#ffffff" stroke="${stroke}" stroke-width="2"><title>${esc(p.label)}: ${esc(p.value.toLocaleString())}${options.unit ? " " + esc(options.unit) : ""}</title></circle>`)
      .join("");

    return `
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(options.ariaLabel || "Chart")}">
        ${gridSvg}
        <path d="${areaPath}" fill="${fill}" />
        <path d="${linePath}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
        ${dotsSvg}
        ${labelsSvg}
      </svg>
    `;
  }

  function renderGroupedBarChart(data, seriesA, seriesB, options = {}) {
    if (!Array.isArray(data) || !data.length) {
      return `<div class="empty-state"><p>No sample series available.</p></div>`;
    }
    const w = 520;
    const h = 190;
    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 28;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxRaw = Math.max(
      ...data.map((d) => Math.max(Number(d[seriesA.key] || 0), Number(d[seriesB.key] || 0))),
      1
    );
    const maxVal = options.maxVal || Math.ceil(maxRaw * 1.15);

    const gridSvg = [0, 0.5, 1]
      .map((t) => {
        const y = padT + innerH - t * innerH;
        const val = Math.round(t * maxVal);
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />
          <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#64748b">${esc(val)}${options.suffix || ""}</text>
        `;
      })
      .join("");

    const slotW = innerW / data.length;
    const barW = Math.min(20, Math.max(8, slotW * 0.28));
    const barsSvg = data
      .map((d, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const vA = Number(d[seriesA.key] || 0);
        const vB = Number(d[seriesB.key] || 0);
        const hA = Math.max(2, (vA / maxVal) * innerH);
        const hB = Math.max(2, (vB / maxVal) * innerH);
        const yA = padT + innerH - hA;
        const yB = padT + innerH - hB;
        return `
          <rect x="${(cx - barW - 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${barW}" height="${hA.toFixed(1)}" rx="3" fill="${seriesA.color}"><title>${esc(d.label)} · ${esc(seriesA.label)}: ${esc(vA)}${options.suffix || ""}</title></rect>
          <rect x="${(cx + 2).toFixed(1)}" y="${yB.toFixed(1)}" width="${barW}" height="${hB.toFixed(1)}" rx="3" fill="${seriesB.color}"><title>${esc(d.label)} · ${esc(seriesB.label)}: ${esc(vB)}${options.suffix || ""}</title></rect>
          <text x="${cx.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-family="Public Sans, sans-serif" font-size="11" fill="#64748b">${esc(d.label)}</text>
        `;
      })
      .join("");

    return `
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(options.ariaLabel || "Bar chart")}">
        ${gridSvg}
        ${barsSvg}
      </svg>
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:${seriesA.color}"></span>${esc(seriesA.label)}</span>
        <span class="legend-item"><span class="legend-swatch" style="background:${seriesB.color}"></span>${esc(seriesB.label)}</span>
      </div>
    `;
  }

  function renderMeter(label, valueText, pct, tone = "accent") {
    const safePct = Math.max(0, Math.min(100, Number(pct || 0)));
    return `
      <div class="meter-row">
        <div class="meter-head">
          <span>${esc(label)}</span>
          <span class="mono" style="font-weight:600;color:var(--text)">${esc(valueText)}</span>
        </div>
        <div class="meter-track">
          <div class="meter-fill is-${esc(tone)}" style="transform:scaleX(${(safePct / 100).toFixed(3)})"></div>
        </div>
      </div>
    `;
  }

  global.AdminCharts = {
    renderAreaLineChart,
    renderGroupedBarChart,
    renderMeter,
    formatCompact
  };
})(window);
