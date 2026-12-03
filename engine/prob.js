// Probability toolkit: Poisson, Dixon-Coles, negative binomial, samplers.

export function poissonArr(lam, max) {
  const out = new Array(max + 1);
  out[0] = Math.exp(-lam);
  for (let k = 1; k <= max; k++) out[k] = (out[k - 1] * lam) / k;
  return out;
}

export function dcTau(i, j, l, m, rho) {
  if (i === 0 && j === 0) return 1 - l * m * rho;
  if (i === 0 && j === 1) return 1 + l * rho;
  if (i === 1 && j === 0) return 1 + m * rho;
  if (i === 1 && j === 1) return 1 - rho;
  return 1;
}

// Joint score grid with Dixon-Coles low-score correction. grid[h][a]
export function scoreGrid(lh, la, rho = 0, max = 10) {
  const ph = poissonArr(lh, max), pa = poissonArr(la, max);
  const g = [];
  let tot = 0;
  for (let i = 0; i <= max; i++) {
    g.push(new Array(max + 1));
    for (let j = 0; j <= max; j++) {
      const v = Math.max(0, ph[i] * pa[j] * dcTau(i, j, lh, la, rho));
      g[i][j] = v;
      tot += v;
    }
  }
  for (let i = 0; i <= max; i++) for (let j = 0; j <= max; j++) g[i][j] /= tot;
  return g;
}

export function gridProb(g, pred) {
  let p = 0;
  for (let i = 0; i < g.length; i++) for (let j = 0; j < g[i].length; j++) if (pred(i, j)) p += g[i][j];
  return p;
}

// Negative binomial pmf with mean m and size r (variance m + m²/r). r=Infinity -> Poisson.
export function nbArr(m, r, max) {
  if (!isFinite(r) || r > 1e5) return poissonArr(m, max);
  const out = new Array(max + 1);
  const p = m / (r + m);
  out[0] = Math.pow(r / (r + m), r);
  for (let k = 0; k < max; k++) out[k + 1] = (out[k] * (k + r) * p) / (k + 1);
  return out;
}
export const nbSize = (mean, variance) => (variance > mean * 1.02 ? (mean * mean) / (variance - mean) : Infinity);

export function convolve(a, b) {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) if (a[i]) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
  return out;
}
// distribution of (X - Y) as map offset -> prob
export function diffDist(a, b) {
  const off = b.length - 1;
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i - j + off] += a[i] * b[j];
  return { p: out, off };
}
export const tailOver = (arr, line) => arr.reduce((s, p, k) => (k > line ? s + p : s), 0);
export const distMean = (arr) => arr.reduce((s, p, k) => s + p * k, 0);
export function distQuantile(arr, q) {
  let c = 0;
  for (let k = 0; k < arr.length; k++) { c += arr[k]; if (c >= q) return k; }
  return arr.length - 1;
}

// --- samplers ---
export function gauss(R) {
  let u = 0, v = 0;
  while (u === 0) u = R();
  while (v === 0) v = R();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function gammaSample(R, shape) {
  if (shape < 1) return gammaSample(R, shape + 1) * Math.pow(R(), 1 / shape);
  const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = gauss(R); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = R();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
export function poissonSample(R, lam) {
  if (lam <= 0) return 0;
  if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * gauss(R)));
  const L = Math.exp(-lam);
  let k = 0, p = 1;
  do { k++; p *= R(); } while (p > L);
  return k - 1;
}
export function nbSample(R, m, r) {
  if (!isFinite(r) || r > 1e5) return poissonSample(R, m);
  return poissonSample(R, (gammaSample(R, r) * m) / r);
}
