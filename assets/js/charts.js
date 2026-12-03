// Small SVG/HTML charts. Colour roles: home = blue, away = orange, draw = neutral gray
// (diverging pair + neutral midpoint); magnitude = single-hue accent ramp.
import { esc, pct, f2 } from './core.js';

export function probBar(pH, pD, pA, H, A) {
  const w = (x) => `${Math.max(1.5, x * 100)}%`;
  return `<div class="pbar" role="img" aria-label="1 ${pct(pH)}, X ${pct(pD)}, 2 ${pct(pA)}">
    <div class="h" style="width:${w(pH)}" data-tip="${esc(H)}: ${pct(pH)}"></div><div class="d" style="width:${w(pD)}" data-tip="Remis: ${pct(pD)}"></div><div class="a" style="width:${w(pA)}" data-tip="${esc(A)}: ${pct(pA)}"></div></div>
    <div class="legend"><span><i class="dot" style="background:var(--home)"></i>1 <b>${pct(pH)}</b></span><span><i class="dot" style="background:var(--draw)"></i>X <b>${pct(pD)}</b></span><span><i class="dot" style="background:var(--away)"></i>2 <b>${pct(pA)}</b></span></div>`;
}

export function goalDist(home, away, H, A) {
  const W = 340, Ht = 150, pad = 22, n = home.length, gw = (W - pad) / n, bw = Math.min(16, gw / 2 - 3);
  const max = Math.max(...home, ...away) || 1;
  const y = (p) => Ht - 20 - (p / max) * (Ht - 36);
  let bars = '';
  for (let i = 0; i < n; i++) {
    const x = pad + i * gw + gw / 2;
    for (const [p, col, dx, nm] of [[home[i], 'var(--home)', -bw - 1, H], [away[i], 'var(--away)', 1, A]]) {
      const yy = y(p), h = Ht - 20 - yy;
      bars += `<rect x="${x + dx}" y="${yy}" width="${bw}" height="${Math.max(0, h)}" rx="3" fill="${col}" data-tip="${esc(nm)} – ${i}${i === n - 1 ? '+' : ''} gol: ${pct(p)}"><title>${esc(nm)} ${i} gole: ${pct(p)}</title></rect>`;
    }
    bars += `<text x="${x}" y="${Ht - 5}" text-anchor="middle">${i}</text>`;
  }
  return `<div class="tip-host"><svg class="chart" viewBox="0 0 ${W} ${Ht}" width="100%" role="img" aria-label="Rozkład goli"><line x1="${pad}" x2="${W}" y1="${Ht - 20}" y2="${Ht - 20}" stroke="var(--line2)"/>${bars}</svg></div>
  <div class="legend" style="justify-content:center;gap:16px"><span><i class="dot" style="background:var(--home)"></i>${esc(H)}</span><span><i class="dot" style="background:var(--away)"></i>${esc(A)}</span></div>`;
}

export function heatmap(grid, H, A) {
  const n = Math.min(6, grid.length), cs = 44, off = 26, W = off + n * cs, Ht = off + n * cs;
  const max = Math.max(...grid.slice(0, n).flatMap((r) => r.slice(0, n)));
  let cells = '';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const p = grid[i][j], o = 0.06 + 0.86 * (p / max);
    cells += `<rect x="${off + j * cs + 1}" y="${off + i * cs + 1}" width="${cs - 2}" height="${cs - 2}" rx="6" fill="var(--acc)" fill-opacity="${o.toFixed(3)}" data-tip="${i}:${j} – ${pct(p)}"><title>${i}:${j} ${pct(p)}</title></rect>`;
    cells += `<text x="${off + j * cs + cs / 2}" y="${off + i * cs + cs / 2 + 4}" text-anchor="middle" style="fill:${o > 0.55 ? '#06241d' : 'var(--t1)'};font-weight:650;font-size:11px">${(p * 100).toFixed(p >= 0.1 ? 0 : 1)}</text>`;
  }
  let axes = '';
  for (let k = 0; k < n; k++) {
    axes += `<text x="${off + k * cs + cs / 2}" y="16" text-anchor="middle">${k}</text><text x="12" y="${off + k * cs + cs / 2 + 4}" text-anchor="middle">${k}</text>`;
  }
  return `<div class="tip-host"><svg class="chart" viewBox="0 0 ${W} ${Ht}" width="100%" style="max-width:${W + 40}px;margin:0 auto" role="img" aria-label="Macierz wyników">${axes}${cells}</svg></div>
  <div class="note center" style="margin-top:6px">Wiersze: gole ${esc(H)} · kolumny: gole ${esc(A)} · wartości w %</div>`;
}

export function distBars(dist, { mean, lines = [], label = '' } = {}) {
  const W = 340, Ht = 120, pad = 6, n = dist.length, bw = (W - pad * 2) / n;
  const max = Math.max(...dist) || 1;
  let s = '';
  dist.forEach((p, k) => {
    const h = (p / max) * (Ht - 30), x = pad + k * bw;
    s += `<rect x="${x + 1}" y="${Ht - 18 - h}" width="${Math.max(1, bw - 2)}" height="${h}" rx="2" fill="var(--acc)" fill-opacity="${k === Math.round(mean) ? 0.95 : 0.45}" data-tip="${label} = ${k}: ${pct(p)}"><title>${k}: ${pct(p)}</title></rect>`;
    if (n <= 16 || k % (n > 40 ? 5 : 2) === 0) s += `<text x="${x + bw / 2}" y="${Ht - 5}" text-anchor="middle">${k}</text>`;
  });
  for (const L of lines) {
    const x = pad + (L + 0.5) * bw;
    s += `<line x1="${x}" x2="${x}" y1="6" y2="${Ht - 18}" stroke="var(--t2)" stroke-dasharray="3 3"/><text x="${x + 3}" y="12" class="lbl">${L}</text>`;
  }
  return `<div class="tip-host"><svg class="chart" viewBox="0 0 ${W} ${Ht}" width="100%" role="img" aria-label="Rozkład ${esc(label)}">${s}</svg></div>`;
}

export function spark(points, { w = 120, h = 34 } = {}) {
  if (!points || points.length < 2) return '';
  const min = Math.min(...points), max = Math.max(...points), r = max - min || 1;
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((v - min) / r) * (h - 6)).toFixed(1)}`).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${d}" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round"/></svg>`;
}

export function calibPlot(bins, label) {
  const S = 230, p = 40;
  const X = (v) => p + v * (S - p - 8), Y = (v) => S - p - v * (S - p - 8);
  let s = `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" stroke="var(--line2)" stroke-dasharray="4 4"/>`;
  s += `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(0)}" stroke="var(--line2)"/><line x1="${X(0)}" y1="${Y(0)}" x2="${X(0)}" y2="${Y(1)}" stroke="var(--line2)"/>`;
  for (const t of [0, 0.5, 1]) s += `<text x="${X(t)}" y="${S - 10}" text-anchor="middle">${t * 100}%</text><text x="${p - 6}" y="${Y(t) + 4}" text-anchor="end">${t * 100}%</text>`;
  for (const b of bins) {
    const r = Math.max(4, Math.min(10, Math.sqrt(b.n)));
    s += `<circle cx="${X(b.pred)}" cy="${Y(b.obs)}" r="${r}" fill="var(--acc)" fill-opacity="0.85" stroke="var(--s1)" stroke-width="2" data-tip="${b.bin}: model ${pct(b.pred)}, faktycznie ${pct(b.obs)} (n=${b.n})"><title>${b.bin}: ${pct(b.pred)} vs ${pct(b.obs)} (n=${b.n})</title></circle>`;
  }
  return `<div class="tip-host"><svg class="chart" viewBox="0 0 ${S} ${S}" width="100%" style="max-width:260px" role="img" aria-label="Kalibracja ${esc(label)}">${s}</svg></div><div class="note center">${esc(label)} · oś X: prognoza, oś Y: częstość faktyczna</div>`;
}

export function cmp(label, a, b, { fmt = (x) => f2(x), higherBetter = true } = {}) {
  if (a == null && b == null) return '';
  const A = a ?? 0, B = b ?? 0, t = A + B || 1;
  return `<div class="cmp"><div class="lbl">${esc(label)}</div><div class="lv">${a == null ? '—' : fmt(a)}</div>
    <div class="bars"><div style="width:${(A / t) * 100}%;background:var(--home);opacity:${(higherBetter ? A >= B : A <= B) ? 1 : 0.45}"></div><div style="width:${(B / t) * 100}%;background:var(--away);opacity:${(higherBetter ? B >= A : B <= A) ? 1 : 0.45}"></div></div>
    <div class="rv">${b == null ? '—' : fmt(b)}</div></div>`;
}
