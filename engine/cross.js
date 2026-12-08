// Cross-league ratings for European cups.
// Each team keeps its domestic attack/defence ratings; league strength offsets
// (log-goal scale, Premier League = 0) put both leagues on one scale. The
// offsets are an approximation based on long-run European results of each
// league's clubs – stated as such wherever a cup analysis is shown.
export const LEAGUE_STRENGTH = {
  E0: 0, SP1: -0.1, I1: -0.15, D1: -0.15, F1: -0.3, P1: -0.42, N1: -0.5, B1: -0.55,
  T1: -0.6, SC0: -0.75, G1: -0.72, POL: -0.85, E1: -0.55, D2: -0.6, I2: -0.7, SP2: -0.65, F2: -0.75,
};
// How strongly league strength moves each statistic (goals fully, corners half,
// discipline stats not at all).
const SCALE = { g: 1, xg: 1, st: 0.9, s: 0.8, c: 0.5 };

function scaleMap(R, d, k, side) {
  const out = {};
  const f = Math.exp((k * d) / 2);
  for (const [t, v] of Object.entries(R[side] || {})) out[t] = side === 'att' ? v * f : v / f;
  return out;
}
function mergeR(RA, RB, dA, dB, key, same) {
  if (!RA || !RB) return null;
  if (same) return RA;
  const k = SCALE[key] ?? 0;
  return {
    muH: (RA.muH + RB.muH) / 2, muA: (RA.muA + RB.muA) / 2,
    att: { ...scaleMap(RB, dB, k, 'att'), ...scaleMap(RA, dA, k, 'att') },
    def: { ...scaleMap(RB, dB, k, 'def'), ...scaleMap(RA, dA, k, 'def') },
    n: { ...(RB.n || {}), ...(RA.n || {}) }, wt: { ...(RB.wt || {}), ...(RA.wt || {}) },
    rows: (RA.rows || 0) + (RB.rows || 0),
    _rows: RA._rows && RB._rows ? RA._rows.concat(RB._rows) : RA._rows || RB._rows,
  };
}
export function strengthOf(div) { return LEAGUE_STRENGTH[div] ?? -0.8; }

// FA/FB: domestic fits of the home/away team's leagues.
export function mergeFits(FA, FB, divA, divB) {
  const same = divA === divB;
  const dA = strengthOf(divA), dB = strengthOf(divB);
  const R = {};
  for (const k of new Set([...Object.keys(FA.R), ...Object.keys(FB.R)])) {
    const m = mergeR(FA.R[k], FB.R[k], dA, dB, k, same);
    if (m) R[k] = m;
  }
  const cov = {};
  for (const k of Object.keys(FA.cov)) cov[k] = same ? FA.cov[k] : Math.min(FA.cov[k] ?? 0, FB.cov?.[k] ?? 0);
  return { R, rho: same ? FA.rho : (FA.rho + FB.rho) / 2, cov, win: same ? FA.win : FA.win.concat(FB.win), cross: { divs: [divA, divB], delta: Math.round((dA - dB) * 100) / 100 } };
}
