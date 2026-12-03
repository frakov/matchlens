// Time-decayed multiplicative attack/defence ratings (Maher-type model with
// Bayesian shrinkage towards league average). Works for any per-team count stat:
// goals, xG, shots, shots on target, corners, fouls, cards.
import { dcTau } from './prob.js';

const DAY = 86400000;

export function fitRatings(matches, getH, getA, opts = {}) {
  const { refTs = Date.now(), halfLife = 150, k = 4, iters = 40, minRows = 30 } = opts;
  const rows = [];
  for (const m of matches) {
    if (!m.played || m.ts >= refTs) continue;
    const h = getH(m), a = getA(m);
    if (h == null || a == null || !isFinite(h) || !isFinite(a)) continue;
    const age = (refTs - m.ts) / DAY;
    rows.push({ H: m.home, A: m.away, h, a, w: Math.pow(0.5, age / halfLife), ts: m.ts });
  }
  if (rows.length < minRows) return null;
  let sw = 0, sh = 0, sa = 0;
  for (const r of rows) { sw += r.w; sh += r.w * r.h; sa += r.w * r.a; }
  const muH = sh / sw, muA = sa / sw, mbar = (muH + muA) / 2;
  if (!(muH > 0 && muA > 0)) return null;
  const teams = new Set();
  rows.forEach((r) => { teams.add(r.H); teams.add(r.A); });
  const att = {}, def = {}, n = {}, wt = {};
  for (const t of teams) { att[t] = 1; def[t] = 1; n[t] = 0; wt[t] = 0; }
  for (const r of rows) { n[r.H]++; n[r.A]++; wt[r.H] += r.w; wt[r.A] += r.w; }
  for (let it = 0; it < iters; it++) {
    const nA = {}, dA = {}, nD = {}, dD = {};
    for (const t of teams) { nA[t] = dA[t] = nD[t] = dD[t] = 0; }
    for (const r of rows) {
      nA[r.H] += r.w * r.h; dA[r.H] += r.w * muH * def[r.A];
      nA[r.A] += r.w * r.a; dA[r.A] += r.w * muA * def[r.H];
      nD[r.H] += r.w * r.a; dD[r.H] += r.w * muA * att[r.A];
      nD[r.A] += r.w * r.h; dD[r.A] += r.w * muH * att[r.H];
    }
    let lg = 0;
    for (const t of teams) {
      att[t] = (nA[t] + k * mbar) / (dA[t] + k * mbar);
      def[t] = (nD[t] + k * mbar) / (dD[t] + k * mbar);
      lg += Math.log(att[t]);
    }
    const g = Math.exp(lg / teams.size);
    for (const t of teams) { att[t] /= g; def[t] *= g; }
  }
  return { muH, muA, att, def, n, wt, rows: rows.length };
}

export function expectPair(R, home, away) {
  if (!R) return null;
  const aH = R.att[home] ?? 1, dH = R.def[home] ?? 1, aA = R.att[away] ?? 1, dA = R.def[away] ?? 1;
  return [R.muH * aH * dA, R.muA * aA * dH];
}

// Fit Dixon-Coles rho on goals given a goals rating model (grid search, in-sample).
export function fitRho(R) {
  if (!R || !R._rows) return -0.05;
  let best = -0.05, bestLL = -Infinity;
  for (let rho = -0.2; rho <= 0.1001; rho += 0.01) {
    let ll = 0, ok = true;
    for (const r of R._rows) {
      if (r.h > 1 || r.a > 1) continue;
      const [l, m] = expectPair(R, r.H, r.A);
      const t = dcTau(r.h, r.a, l, m, rho);
      if (t <= 0) { ok = false; break; }
      ll += r.w * Math.log(t);
    }
    if (ok && ll > bestLL) { bestLL = ll; best = rho; }
  }
  return Math.round(best * 100) / 100;
}

export function fitRatingsWithRows(matches, getH, getA, opts) {
  const R = fitRatings(matches, getH, getA, opts);
  if (!R) return null;
  // keep weighted rows (needed for rho fit) without storing on the hot path
  const refTs = opts?.refTs ?? Date.now();
  const hl = opts?.halfLife ?? 150;
  R._rows = matches
    .filter((m) => m.played && m.ts < refTs && getH(m) != null && getA(m) != null)
    .map((m) => ({ H: m.home, A: m.away, h: getH(m), a: getA(m), w: Math.pow(0.5, (refTs - m.ts) / DAY / hl) }));
  return R;
}
