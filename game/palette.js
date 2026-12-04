// The look of the atlas: gold ink on night-blue paper, cream lettering, and a colour for each
// kind of news (burn orange, drift blue, scan teal, warning red). One place for every colour
// and typeface so the chart, the HUD and the screens agree.

export const INK = {
  paper: '#0b1222',
  paperDeep: '#060a15',
  paperLight: '#16203a',
  gold: '#e0bb6c',
  goldDim: 'rgba(224,187,108,0.55)',
  goldFaint: 'rgba(224,187,108,0.16)',
  cream: '#f3e7c8',
  creamDim: 'rgba(243,231,200,0.62)',
  burn: '#ff9d42',
  drift: '#78c8ff',
  scan: '#5ff0d2',
  warn: '#ff6a55',
  good: '#8ff0a4',
  panel: 'rgba(9,14,28,0.86)',
  panelEdge: 'rgba(224,187,108,0.65)',
  veil: '#c26bff',
  storm: '#7fe6ff',
};

export const FONT = {
  serif: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
  mono: 'Menlo, "DejaVu Sans Mono", Consolas, monospace',
};

export function font(size, { italic = false, bold = false, mono = false } = {}) {
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${mono ? FONT.mono : FONT.serif}`;
}

/** Draws a gold-ruled instrument panel with a title tab, the HUD's one frame style. */
export function drawPanel(ctx, x, y, w, h, title, accent = INK.gold) {
  ctx.save();
  ctx.fillStyle = INK.panel;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = INK.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.strokeStyle = 'rgba(224,187,108,0.25)';
  ctx.strokeRect(x + 4.5, y + 4.5, w - 9, h - 9);
  // Corner ticks, like the frame of an old chart.
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  const t = 9;
  for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * t, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * t);
    ctx.stroke();
  }
  if (title) {
    ctx.font = font(13, { bold: true });
    const tw = ctx.measureText(title).width + 18;
    ctx.fillStyle = accent;
    ctx.fillRect(x + 10, y - 9, tw, 18);
    ctx.fillStyle = INK.paperDeep;
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + 19, y);
  }
  ctx.restore();
}

/** Text wrapped to a width; returns the lines. */
export function wrapText(ctx, text, width) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const tryLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(tryLine).width > width && line) {
      lines.push(line);
      line = word;
    } else line = tryLine;
  }
  if (line) lines.push(line);
  return lines;
}

/** A horizontal gauge with a label and a value, used for fuel, hull and days. */
export function drawGauge(ctx, x, y, w, label, fraction, valueText, color, warnBelow = 0.25) {
  ctx.save();
  const low = fraction < warnBelow;
  ctx.font = font(12, { bold: true });
  ctx.fillStyle = low ? INK.warn : INK.goldDim;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(label, x, y + 11);
  ctx.font = font(19, { bold: true, mono: true });
  ctx.fillStyle = low ? INK.warn : INK.cream;
  ctx.textAlign = 'right';
  ctx.fillText(valueText, x + w, y + 14);
  ctx.textAlign = 'left';
  const by = y + 20;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(x, by, w, 7);
  ctx.fillStyle = low ? INK.warn : color;
  ctx.fillRect(x, by, Math.max(0, Math.min(1, fraction)) * w, 7);
  ctx.strokeStyle = INK.goldDim;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, by + 0.5, w - 1, 6);
  for (let i = 1; i < 10; i++) {
    ctx.fillStyle = 'rgba(6,10,21,0.7)';
    ctx.fillRect(x + (w * i) / 10, by, 1, 7);
  }
  ctx.restore();
}
