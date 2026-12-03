// In-play model: remaining expected goals from the pre-match model, conditioned on
// the current score and minute (and red cards when known).
import { poissonArr } from './prob.js';
import { round } from './util.js';

export function remainingLambda(lam, share1, minute) {
  const m = Math.max(0, Math.min(95, minute ?? 0));
  if (m >= 90) return lam * 0.04; // stoppage time
  if (m <= 45) return lam * (share1 * (45 - m) / 45 + (1 - share1)) + lam * 0.03;
  return lam * (1 - share1) * (90 - m) / 45 + lam * 0.03;
}

export function liveProbs({ lam, half, minute, score, red = [0, 0] }) {
  const s1h = half?.sH ?? 0.44, s1a = half?.sA ?? 0.44;
  let rh = remainingLambda(lam[0], s1h, minute), ra = remainingLambda(lam[1], s1a, minute);
  // a red card: ~25% fewer goals for the short-handed side, ~15% more for the opponent
  if (red[0]) { rh *= Math.pow(0.75, red[0]); ra *= Math.pow(1.15, red[0]); }
  if (red[1]) { ra *= Math.pow(0.75, red[1]); rh *= Math.pow(1.15, red[1]); }
  const N = 12, ph = poissonArr(rh, N), pa = poissonArr(ra, N);
  const [h0, a0] = score;
  let pH = 0, pD = 0, pA = 0, btts = 0;
  const tot = {};
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const p = ph[i] * pa[j], h = h0 + i, a = a0 + j;
    if (h > a) pH += p; else if (h === a) pD += p; else pA += p;
    if (h > 0 && a > 0) btts += p;
    tot[h + a] = (tot[h + a] || 0) + p;
  }
  const over = (L) => Object.entries(tot).reduce((s, [k, p]) => (Number(k) > L ? s + p : s), 0);
  const pNo = Math.exp(-(rh + ra));
  return {
    rem: [round(rh, 2), round(ra, 2)], pH: round(pH, 4), pD: round(pD, 4), pA: round(pA, 4), btts: round(btts, 4),
    over: Object.fromEntries([0.5, 1.5, 2.5, 3.5, 4.5].map((L) => [L, round(over(L), 4)])),
    next: { H: round((1 - pNo) * rh / (rh + ra || 1), 4), A: round((1 - pNo) * ra / (rh + ra || 1), 4), none: round(pNo, 4) },
  };
}
