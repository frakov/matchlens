// Lightweight prediction used for lists/dashboard (no Monte Carlo, few markets).
import { goalLambdas } from './model.js';
import { expectPair } from './ratings.js';
import { scoreGrid, gridProb } from './prob.js';
import { noVig } from './odds.js';
import { round } from './util.js';

export function quickPredict(F, home, away, odds) {
  const gl = goalLambdas(F, home, away);
  if (!gl) return null;
  const g = scoreGrid(gl.lam[0], gl.lam[1], F.rho, 10);
  const P = (fn) => gridProb(g, fn);
  const p = { H: P((i, j) => i > j), D: P((i, j) => i === j), A: P((i, j) => i < j), O25: P((i, j) => i + j > 2.5), BTTS: P((i, j) => i > 0 && j > 0) };
  const c = F.R.c ? expectPair(F.R.c, home, away) : null;
  const k = F.R.k ? expectPair(F.R.k, home, away) : null;
  const s = F.R.s ? expectPair(F.R.s, home, away) : null;
  const edges = [];
  const evOf = (id, label, pm, set, best, idx) => {
    if (!best || !(best > 1)) return;
    const q = set ? noVig(set)?.[idx] : null;
    const pb = q != null ? 0.5 * pm + 0.5 * q : pm;
    edges.push({ id, label, p: round(pm, 4), mkt: q != null ? round(q, 4) : null, odds: best, ev: round(Math.min(pb * best - 1, pm * best - 1), 4), evRaw: round(pm * best - 1, 4), diverge: q != null ? round(pm - q, 4) : null });
  };
  const x = odds?.x12, ou = odds?.ou25;
  if (x?.max || x?.avg) ['H', 'D', 'A'].forEach((sel, i) => evOf(`1x2_${sel}`, sel === 'H' ? '1' : sel === 'D' ? 'X' : '2', p[sel], x.pin || x.avg, (x.max || x.avg)[i], i));
  if (ou?.max || ou?.avg) {
    evOf('ou_2.5_O', 'Over 2.5', p.O25, ou.pin || ou.avg, (ou.max || ou.avg)[0], 0);
    evOf('ou_2.5_U', 'Under 2.5', 1 - p.O25, ou.pin || ou.avg, (ou.max || ou.avg)[1], 1);
  }
  const bestEdge = edges.filter((e) => Math.abs(e.diverge ?? 0) <= 0.12).sort((a, b) => b.ev - a.ev)[0] || null;
  const games = Math.min(F.R.g.n[home] || 0, F.R.g.n[away] || 0);
  const cov = F.cov;
  const dataScore = Math.round(Math.min(1, games / 20) * 45 + (cov.xg * 2 + cov.s + cov.c + cov.k) / 5 * 35 + (odds ? 20 : 0));
  return {
    lam: gl.lam.map((v) => round(v, 2)), pH: round(p.H, 4), pD: round(p.D, 4), pA: round(p.A, 4), o25: round(p.O25, 4), btts: round(p.BTTS, 4),
    corners: c ? round(c[0] + c[1], 1) : null, cards: k ? round(k[0] + k[1], 1) : null, shots: s ? round(s[0] + s[1], 1) : null,
    edges, bestEdge, games, dataScore,
  };
}
