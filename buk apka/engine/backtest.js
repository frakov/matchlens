// Walk-forward backtest on real historical data: for each week the model is fitted
// only on matches played BEFORE that week, then scored on that week's results.
// Benchmarked against the Pinnacle closing line (no-vig).
import { fitAll, goalLambdas } from './model.js';
import { scoreGrid, gridProb } from './prob.js';
import { noVig } from './odds.js';
import { round, mean } from './util.js';

const DAY = 86400000;

export function backtest(ms, { days = 420, minHistory = 120, now = Date.now(), evMin = 0.03 } = {}) {
  const played = ms.filter((m) => m.played).sort((a, b) => a.ts - b.ts);
  if (played.length < minHistory + 20) return { ok: false, reason: 'Za mało meczów do backtestu.' };
  const start = Math.max(played[minHistory].ts, now - days * DAY);
  const preds = [];
  for (let t = start; t < now; t += 7 * DAY) {
    const week = played.filter((m) => m.ts >= t && m.ts < t + 7 * DAY);
    if (!week.length) continue;
    const F = fitAll(played.filter((m) => m.ts < t), t, { light: true });
    if (!F.R.g) continue;
    for (const m of week) {
      if (F.R.g.n[m.home] == null || F.R.g.n[m.away] == null) continue;
      const gl = goalLambdas(F, m.home, m.away);
      const g = scoreGrid(gl.lam[0], gl.lam[1], F.rho, 10);
      const p = [gridProb(g, (i, j) => i > j), gridProb(g, (i, j) => i === j), gridProb(g, (i, j) => i < j)];
      const po = gridProb(g, (i, j) => i + j > 2.5);
      preds.push({ m, p, po, y: m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2, yo: m.hg + m.ag > 2.5 ? 1 : 0 });
    }
  }
  if (!preds.length) return { ok: false, reason: 'Brak meczów w oknie backtestu.' };
  const brier = (p, y) => p.reduce((s, x, i) => s + (x - (i === y ? 1 : 0)) ** 2, 0);
  const ll = (p, y) => -Math.log(Math.max(1e-6, p[y]));
  const res = { n: preds.length, from: preds[0].m.date, to: preds[preds.length - 1].m.date };
  res.model = {
    brier: round(mean(preds.map((x) => brier(x.p, x.y))), 4), logloss: round(mean(preds.map((x) => ll(x.p, x.y))), 4),
    acc: round(mean(preds.map((x) => (x.p.indexOf(Math.max(...x.p)) === x.y ? 1 : 0))), 4),
    ouBrier: round(mean(preds.map((x) => (x.po - x.yo) ** 2)), 4), ouLogloss: round(mean(preds.map((x) => -Math.log(Math.max(1e-6, x.yo ? x.po : 1 - x.po)))), 4),
  };
  const withMkt = preds.map((x) => ({ ...x, q: noVig(x.m.close?.x12?.pin || x.m.odds?.x12?.pin || x.m.close?.x12?.avg || x.m.odds?.x12?.avg) , qo: noVig(x.m.close?.ou25?.pin || x.m.odds?.ou25?.pin || x.m.close?.ou25?.avg || x.m.odds?.ou25?.avg) })).filter((x) => x.q);
  if (withMkt.length) {
    res.market = {
      n: withMkt.length, label: 'Pinnacle zamknięcie (bez marży)',
      brier: round(mean(withMkt.map((x) => brier(x.q, x.y))), 4), logloss: round(mean(withMkt.map((x) => ll(x.q, x.y))), 4),
      modelBrierSame: round(mean(withMkt.map((x) => brier(x.p, x.y))), 4), modelLoglossSame: round(mean(withMkt.map((x) => ll(x.p, x.y))), 4),
    };
    const wo = withMkt.filter((x) => x.qo);
    if (wo.length) { res.market.ouBrier = round(mean(wo.map((x) => (x.qo[0] - x.yo) ** 2)), 4); res.market.modelOuBrierSame = round(mean(wo.map((x) => (x.po - x.yo) ** 2)), 4); }
  }
  // calibration (home win + over 2.5)
  const calib = (vals) => {
    const b = Array.from({ length: 10 }, (_, i) => ({ lo: i / 10, n: 0, sp: 0, sy: 0 }));
    for (const [p, y] of vals) { const k = Math.min(9, Math.floor(p * 10)); b[k].n++; b[k].sp += p; b[k].sy += y; }
    return b.filter((x) => x.n >= 5).map((x) => ({ bin: `${Math.round(x.lo * 100)}–${Math.round(x.lo * 100) + 10}%`, n: x.n, pred: round(x.sp / x.n, 3), obs: round(x.sy / x.n, 3) }));
  };
  res.calibration = { home: calib(preds.map((x) => [x.p[0], x.y === 0 ? 1 : 0])), draw: calib(preds.map((x) => [x.p[1], x.y === 1 ? 1 : 0])), over25: calib(preds.map((x) => [x.po, x.yo])) };
  // value simulation: pre-closing max price, blended with Pinnacle pre-closing, 1 unit flat
  const bets = [];
  for (const x of preds) {
    const pin = x.m.odds?.x12?.pin, mx = x.m.odds?.x12?.max, cl = x.m.close?.x12?.pin;
    const q = noVig(pin);
    if (q && mx) for (let i = 0; i < 3; i++) {
      const pb = 0.5 * x.p[i] + 0.5 * q[i];
      if (Math.min(pb, x.p[i]) * mx[i] - 1 >= evMin && Math.abs(x.p[i] - q[i]) <= 0.12) bets.push({ mkt: '1X2', odds: mx[i], win: x.y === i, clv: cl ? mx[i] / (1 / noVig(cl)[i]) - 1 : null });
    }
    const pinO = x.m.odds?.ou25?.pin, mxO = x.m.odds?.ou25?.max, clO = x.m.close?.ou25?.pin;
    const qo = noVig(pinO);
    if (qo && mxO) for (let i = 0; i < 2; i++) {
      const pm = i === 0 ? x.po : 1 - x.po, pb = 0.5 * pm + 0.5 * qo[i];
      if (Math.min(pb, pm) * mxO[i] - 1 >= evMin && Math.abs(pm - qo[i]) <= 0.12) bets.push({ mkt: 'O/U 2.5', odds: mxO[i], win: (i === 0) === (x.yo === 1), clv: clO ? mxO[i] / (1 / noVig(clO)[i]) - 1 : null });
    }
  }
  const agg = (list) => {
    if (!list.length) return null;
    const profit = list.reduce((s, b) => s + (b.win ? b.odds - 1 : -1), 0);
    const clvs = list.map((b) => b.clv).filter((v) => v != null);
    return { n: list.length, hit: round(mean(list.map((b) => (b.win ? 1 : 0))), 3), avgOdds: round(mean(list.map((b) => b.odds)), 2), profit: round(profit, 2), yield: round(profit / list.length, 4), clv: clvs.length ? round(mean(clvs), 4) : null };
  };
  res.value = { all: agg(bets), x12: agg(bets.filter((b) => b.mkt === '1X2')), ou: agg(bets.filter((b) => b.mkt === 'O/U 2.5')), note: 'Kurs = maksimum rynku sprzed zamknięcia (optymistyczne – nie zawsze dostępne u jednego bukmachera). Próba zbyt mała, by uznać wynik za dowód jakości modelu.' };
  return { ok: true, ...res };
}
