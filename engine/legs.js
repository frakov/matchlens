// Coupon legs: high-quality single selections per fixture, each cross-checked
// against the market (when odds exist) and an xG-only model (goal markets).
// Every leg carries a conservative probability (pUse), fair odds and a minimum
// acceptable price. Generator builds coupons from legs (one leg per match).
import { scoreGrid, gridProb, nbArr, tailOver, diffDist } from './prob.js';
import { noVig } from './odds.js';
import { round, rng } from './util.js';

const poisTail = (lam, k) => { // P(X >= k)
  let p = Math.exp(-lam), c = p;
  for (let i = 1; i < k; i++) { p *= lam / i; c += p; }
  return 1 - c;
};
export function lamFromOver25(q) {
  let lo = 0.2, hi = 7;
  for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (poisTail(m, 3) < q) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// Typical bookmaker margin per market family – used to estimate the price a
// bookmaker is likely to offer when no market odds are available.
const MARGIN = { result: 0.05, goals: 0.06, corners: 0.09, cards: 0.1, shots: 0.1 };
export const estPrice = (p, kind) => round(Math.max(1.02, 1 / (p * (1 + (MARGIN[kind] ?? 0.07)))), 2);
const KIND = { goals: 'Gole', result: 'Wynik', corners: 'Rożne', cards: 'Kartki', shots: 'Strzały celne' };

export function fixtureLegs(ctx, fx, odds) {
  const inp = ctx.inputs;
  const [lh, la] = inp.lam;
  const g = scoreGrid(lh, la, inp.rho, 10);
  const P = (f) => gridProb(g, f);
  const gx = inp.comps.xg ? scoreGrid(inp.comps.xg[0], inp.comps.xg[1], inp.rho, 10) : null;
  const PX = (f) => (gx ? gridProb(gx, f) : null);
  const H = ctx.home, A = ctx.away;
  const x12 = odds?.x12?.pin || odds?.x12?.avg || null;
  const q = noVig(x12);
  const ou = odds?.ou25?.pin || odds?.ou25?.avg || null;
  const qo = noVig(ou);
  const lm = qo ? lamFromOver25(qo[0]) : null;
  const mGoal = (k, over) => (lm == null ? null : over ? poisTail(lm, k) : 1 - poisTail(lm, k));
  const best = (arr, i) => (arr ? Math.max(...['max', 'pin', 'avg', 'b365'].map((s) => odds?.[arr]?.[s]?.[i] || 0)) || null : null);
  const games = Math.min(...inp.games.window);
  const legs = [];
  const push = (l) => {
    const div = l.pMkt != null ? l.p - l.pMkt : null;
    if (div != null && Math.abs(div) > 0.1) return;
    if (l.pXg != null && Math.abs(l.p - l.pXg) > 0.08) return;
    let pUse, conf = 7, basis;
    if (l.pMkt != null) { pUse = (l.p + l.pMkt) / 2; basis = 'model + rynek'; if (Math.abs(div) <= 0.03) conf += 1; }
    else if (l.pXg != null) { pUse = Math.min(l.p, l.pXg) - 0.02; basis = 'model + xG (bez kursu rynkowego)'; }
    else { pUse = l.p - 0.04; basis = 'tylko model'; conf -= 1; }
    if (games < 10) conf -= 1;
    if (l.kind === 'cards') conf -= 1;
    if (pUse > 0.95 || pUse < (l.pMkt != null ? 0.2 : l.pXg != null ? 0.42 : 0.5)) return;
    const fair = 1 / pUse;
    const minOdds = Math.ceil(fair * 1.03 * 100) / 100;
    const o = l.odds || null;
    legs.push({
      matchId: fx.id, league: fx.league, leagueName: fx.leagueName, date: fx.date, ts: fx.ts, home: H, away: A,
      id: l.id, kind: l.kind, kindLabel: KIND[l.kind], label: l.label,
      p: round(l.p, 4), pMkt: l.pMkt != null ? round(l.pMkt, 4) : null, pXg: l.pXg != null ? round(l.pXg, 4) : null,
      pUse: round(pUse, 4), fair: round(fair, 2), minOdds, odds: o, oddsSrc: o ? 'najlepszy kurs rynku' : null,
      ev: o ? round(pUse * o - 1, 4) : null, conf: Math.max(1, Math.min(10, conf)), basis, games,
      est: o || estPrice(l.p, l.kind), price: o || minOdds, edge: o ? round(pUse * o - 1, 4) : round(pUse * minOdds - 1, 4),
    });
  };
  // Result family
  const pH = P((i, j) => i > j), pD = P((i, j) => i === j), pA = P((i, j) => i < j);
  const xH = PX((i, j) => i > j), xD = PX((i, j) => i === j), xA = PX((i, j) => i < j);
  push({ id: '1x2_H', kind: 'result', label: `${H} wygra`, p: pH, pMkt: q?.[0] ?? null, pXg: xH, odds: best('x12', 0) });
  push({ id: '1x2_A', kind: 'result', label: `${A} wygra`, p: pA, pMkt: q?.[2] ?? null, pXg: xA, odds: best('x12', 2) });
  push({ id: '1x2_D', kind: 'result', label: 'Remis', p: pD, pMkt: q?.[1] ?? null, pXg: xD, odds: best('x12', 1) });
  push({ id: 'dc_1X', kind: 'result', label: `${H} lub remis (1X)`, p: pH + pD, pMkt: q ? q[0] + q[1] : null, pXg: xH != null ? xH + xD : null });
  push({ id: 'dc_X2', kind: 'result', label: `${A} lub remis (X2)`, p: pA + pD, pMkt: q ? q[2] + q[1] : null, pXg: xA != null ? xA + xD : null });
  push({ id: 'dc_12', kind: 'result', label: 'Ktoś wygra (12)', p: pH + pA, pMkt: q ? q[0] + q[2] : null, pXg: xH != null ? xH + xA : null });
  push({ id: 'dnb_H', kind: 'result', label: `${H} – remis zwrot`, p: pH / (pH + pA), pMkt: q ? q[0] / (q[0] + q[2]) : null, pXg: xH != null ? xH / (xH + xA) : null });
  push({ id: 'dnb_A', kind: 'result', label: `${A} – remis zwrot`, p: pA / (pH + pA), pMkt: q ? q[2] / (q[0] + q[2]) : null, pXg: xA != null ? xA / (xH + xA) : null });
  // Goals
  for (const [L, k] of [[1.5, 2], [2.5, 3], [3.5, 4]]) {
    const po = P((i, j) => i + j > L), px = PX((i, j) => i + j > L);
    push({ id: `ou_${L}_O`, kind: 'goals', label: `Powyżej ${L} gola`, p: po, pMkt: mGoal(k, true), pXg: px, odds: L === 2.5 ? best('ou25', 0) : null });
  }
  for (const [L, k] of [[1.5, 2], [2.5, 3], [3.5, 4], [4.5, 5]]) {
    const pu = P((i, j) => i + j < L), px = PX((i, j) => i + j < L);
    push({ id: `ou_${L}_U`, kind: 'goals', label: `Poniżej ${L} gola`, p: pu, pMkt: mGoal(k, false), pXg: px, odds: L === 2.5 ? best('ou25', 1) : null });
  }
  push({ id: 'btts_Y', kind: 'goals', label: 'Obie strzelą', p: P((i, j) => i > 0 && j > 0), pMkt: null, pXg: PX((i, j) => i > 0 && j > 0) });
  push({ id: 'btts_N', kind: 'goals', label: 'Obie nie strzelą', p: P((i, j) => !(i > 0 && j > 0)), pMkt: null, pXg: PX((i, j) => !(i > 0 && j > 0)) });
  push({ id: 'ttH_0.5_O', kind: 'goals', label: `${H} strzeli gola`, p: P((i) => i > 0), pMkt: null, pXg: PX((i) => i > 0) });
  push({ id: 'ttA_0.5_O', kind: 'goals', label: `${A} strzeli gola`, p: P((i, j) => j > 0), pMkt: null, pXg: PX((i, j) => j > 0) });
  // Counts (model only)
  const cnt = inp.counts || {};
  const countLegs = (key, kind, name, maxN) => {
    const c = cnt[key];
    if (!c) return;
    const rf = key === 'k' ? c.refFactor || 1 : 1;
    const mH = c.m[0] * rf, mA = c.m[1] * rf;
    const tot = nbArr(mH + mA, c.rTot ?? c.rTeam ?? Infinity, maxN * 2);
    const base = Math.floor(mH + mA);
    for (const d of [-3, -2, -1]) {
      const L = base + d + 0.5;
      if (L > 0) push({ id: `${key}_tot_${L}_O`, kind, label: `${name}: powyżej ${L}`, p: tailOver(tot, L), pMkt: null, pXg: null });
    }
    for (const d of [1, 2]) {
      const L = base + d + 0.5;
      push({ id: `${key}_tot_${L}_U`, kind, label: `${name}: poniżej ${L}`, p: 1 - tailOver(tot, L), pMkt: null, pXg: null });
    }
    if (key === 'c') {
      const dH = nbArr(mH, c.rTeam ?? Infinity, maxN), dA = nbArr(mA, c.rTeam ?? Infinity, maxN);
      const dd = diffDist(dH, dA);
      const pd = (f) => dd.p.reduce((s, p, i) => (f(i - dd.off) ? s + p : s), 0);
      push({ id: 'c_most_H', kind, label: `${H} więcej rożnych`, p: pd((x) => x > 0), pMkt: null, pXg: null });
      push({ id: 'c_most_A', kind, label: `${A} więcej rożnych`, p: pd((x) => x < 0), pMkt: null, pXg: null });
      for (const [tag, m, t] of [['H', mH, H], ['A', mA, A]]) {
        const td = nbArr(m, c.rTeam ?? Infinity, maxN);
        const L = Math.floor(m) - 1.5;
        if (L > 0) push({ id: `c_${tag}_${L}_O`, kind, label: `${t}: powyżej ${L} rożnych`, p: tailOver(td, L), pMkt: null, pXg: null });
      }
    }
  };
  countLegs('c', 'corners', 'Rożne', 35);
  countLegs('k', 'cards', 'Kartki', 22);
  countLegs('st', 'shots', 'Strzały celne', 35);
  return legs;
}

// Score used to rank legs inside a preset (probability-weighted quality).
export const legScore = (l) => l.pUse * (0.7 + l.conf / 20) + (l.ev != null && l.ev > 0 ? Math.min(l.ev, 0.1) : 0) - (l.basis === 'tylko model' ? 0.02 : 0);

export const PRESETS = {
  boost: { label: 'Podbicie', desc: '3 zdarzenia po ~1.15–1.40, każde z innego meczu.', legs: 3, lo: 1.12, hi: 1.4, kinds: null },
  double: { label: 'Double', desc: '2 zdarzenia, kurs łączny ok. 1.7–2.5.', legs: 2, lo: 1.25, hi: 1.65, kinds: null },
  triple: { label: 'Trójka', desc: '3 zdarzenia, kurs łączny ok. 2.4–4.', legs: 3, lo: 1.3, hi: 1.7, kinds: null },
  goals: { label: 'Gole', desc: 'Tylko rynki goli (over/under, BTTS).', legs: 3, lo: 1.15, hi: 1.7, kinds: ['goals'] },
  corners: { label: 'Rożne', desc: 'Tylko rzuty rożne (prognozy modelu).', legs: 3, lo: 1.15, hi: 1.6, kinds: ['corners'] },
  week: { label: 'Tydzień', desc: '4 zdarzenia rozłożone na różne dni.', legs: 4, lo: 1.15, hi: 1.45, kinds: null, spread: true },
};

export function buildCoupons(legs, key, { count = 3, now = Date.now() } = {}) {
  const P = PRESETS[key];
  if (!P) return [];
  const pool = legs
    .filter((l) => l.ts > now + 10 * 60000 && l.minOdds >= P.lo && l.minOdds <= P.hi && (!P.kinds || P.kinds.includes(l.kind)))
    .sort((a, b) => legScore(b) - legScore(a));
  const used = new Set();
  const coupons = [];
  for (let c = 0; c < count; c++) {
    const pick = [];
    const matches = new Set(), days = new Set();
    for (const pass of [0, 1]) {
      for (const l of pool) {
        if (pick.length >= P.legs) break;
        if (matches.has(l.matchId)) continue;
        if (pass === 0 && used.has(`${l.matchId}|${l.id}`)) continue;
        const day = new Date(l.ts).toISOString().slice(0, 10);
        if (P.spread && pass === 0 && days.has(day)) continue;
        pick.push(l); matches.add(l.matchId); days.add(day);
      }
      if (pick.length >= P.legs) break;
    }
    if (pick.length < P.legs) break;
    pick.forEach((l) => used.add(`${l.matchId}|${l.id}`));
    const sig = pick.map((l) => `${l.matchId}|${l.id}`).sort().join('#');
    if (coupons.some((x) => x.sig === sig)) break;
    coupons.push({ sig, ...couponStats(pick) });
  }
  return coupons;
}

export function couponStats(legs) {
  const p = legs.reduce((s, l) => s * l.pUse, 1);
  const fair = legs.reduce((s, l) => s * l.fair, 1);
  const minOdds = legs.reduce((s, l) => s * l.minOdds, 1);
  const withOdds = legs.every((l) => (l.userOdds || l.odds) > 1);
  const odds = withOdds ? legs.reduce((s, l) => s * (l.userOdds || l.odds), 1) : null;
  return { legs, p: round(p, 4), fair: round(fair, 2), minOdds: round(minOdds, 2), odds: odds ? round(odds, 2) : null, ev: odds ? round(p * odds - 1, 4) : null, sameMatch: new Set(legs.map((l) => l.matchId)).size !== legs.length };
}

// ---------- coupons with a target total price (×3 … ×100) ----------
export const TARGETS = [3, 5, 10, 20, 50, 100];
const lg = Math.log;
// Quality of a leg inside a long-odds coupon: market-confirmed value first.
function legValue(l) {
  const edge = l.odds ? l.pUse * l.odds - 1 : -0.03;
  const basisBonus = l.basis === 'model + rynek' ? 0.02 : l.basis.startsWith('model + xG') ? 0 : -0.03;
  return lg(1 + edge) + basisBonus;
}
// Price used to build long coupons: real odds when known, otherwise the
// estimated bookmaker price (model probability + typical margin) – NOT the
// minimum acceptable odds, which bookmakers usually do not offer.
export const legPrice = (l) => l.odds || l.est || l.minOdds;

function beamOnce(pool, target, maxLegs, legPen = 0.015) {
  const T = lg(target), lo = lg(target * 0.8), hi = lg(target * 1.3);
  let beam = [{ legs: [], matches: new Set(), so: 0, sv: 0, model: 0 }];
  const done = [];
  for (let depth = 0; depth < maxLegs && beam.length; depth++) {
    const next = [];
    for (const st of beam) {
      for (const c of pool) {
        if (st.matches.has(c.l.matchId)) continue;
        const so = st.so + c.lo;
        if (so > hi) continue;
        const ns = { legs: [...st.legs, c.l], matches: new Set([...st.matches, c.l.matchId]), so, sv: st.sv + c.v, model: st.model + (c.l.basis === 'tylko model' ? 1 : 0) };
        if (so >= lo) done.push(ns); else next.push(ns);
      }
    }
    // rank partial coupons by value plus progress towards the target (additive,
    // so it works for positive and negative leg values alike)
    const rank = (x) => x.sv - 0.02 * x.legs.length + 0.12 * Math.min(1, x.so / T);
    next.sort((a, b) => rank(b) - rank(a));
    beam = next.slice(0, 60);
  }
  const score = (s) => s.sv - legPen * s.legs.length - 0.5 * Math.abs(s.so - T);
  done.sort((a, b) => score(b) - score(a));
  return done[0] || null;
}

// ---------- Super selekcja ----------
// Strict filter: only legs where independent signals agree – model vs market
// (≤4 pp) or model vs xG-only model – with enough history and confidence.
// Cards (highest variance) are excluded. Level 2 = strict, 1 = relaxed fallback.
export function isSuper(l, level = 2) {
  if (l.kind === 'cards') return false;
  const minConf = level >= 2 ? 7 : 6, minGames = level >= 2 ? 10 : 6;
  if ((l.conf ?? 0) < minConf || (l.games ?? 99) < minGames || l.pUse < 0.4) return false;
  if (l.pMkt != null) return Math.abs(l.p - l.pMkt) <= (level >= 2 ? 0.04 : 0.06) && (l.ev == null || l.ev > -0.03);
  if (l.pXg != null) return Math.abs(l.p - l.pXg) <= (level >= 2 ? 0.04 : 0.06);
  return level < 2 && l.kind !== 'shots';
}
// Strength of a leg: agreement of signals + confidence + value.
export function superValue(l) {
  const agree = l.pMkt != null ? 1 - Math.abs(l.p - l.pMkt) / 0.04 : l.pXg != null ? 1 - Math.abs(l.p - l.pXg) / 0.04 : 0;
  const ev = l.ev != null ? Math.max(-0.03, Math.min(0.1, l.ev)) : -0.01;
  return 0.03 * agree + 0.01 * ((l.conf || 5) - 6) + ev + (l.pMkt != null ? 0.02 : 0);
}
export function buildSuperCoupons(legs, target, opts = {}) {
  let out = buildTargetCoupons(legs, target, { ...opts, strict: 2 });
  let level = 2;
  if (out.length < 2) { out = buildTargetCoupons(legs, target, { ...opts, strict: 1 }); level = 1; }
  return out.map((c) => ({ ...c, superLevel: level }));
}

// Builds `count` different coupons: each next one penalises legs and matches
// already used, so the set is varied. `seed` > 0 adds random variety
// ("Inne kupony"); `kinds` limits markets; `exclude` drops chosen legs.
export function buildTargetCoupons(legs, target, { count = 5, now = Date.now(), maxLegs = 12, kinds = null, seed = 0, exclude = null, strict = false } = {}) {
  const R = seed ? rng(seed * 7919 + target) : null;
  const base = legs
    .filter((l) => l.ts > now + 10 * 60000 && (!kinds || kinds.includes(l.kind)) && !exclude?.has(`${l.matchId}|${l.id}`) && (!strict || isSuper(l, strict)))
    .map((l) => ({ l, price: legPrice(l) }))
    .filter((x) => x.price >= 1.12 && x.price <= Math.max(4, target / 2))
    .map((x) => ({ ...x, lo: lg(x.price), v0: (strict ? superValue(x.l) : legValue(x.l)) + (R ? (R() - 0.5) * 0.08 : 0) }));
  // keep only the best few legs of every match, so the pool spans many matches
  // (otherwise fixtures with market odds fill the pool and long coupons fail)
  const perMatch = {};
  base.sort((a, b) => b.v0 - a.v0);
  const spread = base.filter((c) => { const k = `${c.l.matchId}|${c.price >= 1.6 ? 'h' : 'l'}`; return (perMatch[k] = (perMatch[k] || 0) + 1) <= 2; });
  base.length = 0; base.push(...spread);
  const usedLeg = new Map(), usedMatch = new Map();
  const out = [], sigs = new Set();
  for (let k = 0; k < count * 2 && out.length < count; k++) {
    const pool = base
      .map((c) => ({ ...c, v: c.v0 - 0.06 * (usedLeg.get(`${c.l.matchId}|${c.l.id}`) || 0) - 0.02 * (usedMatch.get(c.l.matchId) || 0) }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 180);
    const s = beamOnce(pool, target, maxLegs, strict ? 0.03 : 0.015);
    if (!s) break;
    const keys = s.legs.map((l) => `${l.matchId}|${l.id}`);
    keys.forEach((x) => usedLeg.set(x, (usedLeg.get(x) || 0) + 1));
    s.legs.forEach((l) => usedMatch.set(l.matchId, (usedMatch.get(l.matchId) || 0) + 1));
    const sig = [...keys].sort().join('#');
    if (sigs.has(sig)) continue;
    sigs.add(sig);
    const legsSorted = [...s.legs].sort((a, b) => a.ts - b.ts);
    const st = couponStats(legsSorted);
    const price = legsSorted.reduce((p, l) => p * legPrice(l), 1);
    out.push({ sig, ...st, price: round(price, 2), estimated: legsSorted.some((l) => !l.odds), target, valueLegs: legsSorted.filter((l) => l.ev != null && l.ev > 0).length, modelLegs: s.model });
  }
  return out;
}
