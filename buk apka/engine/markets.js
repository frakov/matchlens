// Turns model inputs into probabilities for every market, runs the Monte Carlo
// simulation, attaches odds/EV, and scores risk + confidence per market.
import { scoreGrid, gridProb, nbArr, convolve, diffDist, tailOver, distMean, distQuantile, gammaSample, poissonSample, nbSample } from './prob.js';
import { buildOddsMap, priceInfo, valueRating } from './odds.js';
import { rng, hashStr, round, clamp } from './util.js';

export const MC_N = 10000;
const MAXC = { s: 70, st: 35, c: 35, f: 70, k: 22, o: 25 };
const STAT_NAME = { s: 'Strzały', st: 'Strzały celne', c: 'Rzuty rożne', f: 'Faule', k: 'Kartki', o: 'Spalone' };
const STAT_GROUP = { s: 'Strzały', st: 'Strzały', c: 'Rożne', f: 'Faule', k: 'Kartki', o: 'Spalone' };
const BASE_RISK = { Wynik: 2, Handicap: 2.4, Gole: 2.2, 'Połowy': 3, 'Dokładny wynik': 4.5, Strzały: 2.8, 'Rożne': 2.9, Kartki: 3.3, Faule: 2.9, Spalone: 3.6, Kombinacje: 3.2 };

function ahOutcome(g, L, forHome) {
  const lines = Math.abs((L * 4) % 2) === 1 ? [L - 0.25, L + 0.25] : [L, L];
  const o = { w: 0, hw: 0, push: 0, hl: 0, l: 0 };
  for (let i = 0; i < g.length; i++) for (let j = 0; j < g.length; j++) {
    const d = forHome ? i - j : j - i;
    const r = lines.map((h) => (d + h > 1e-9 ? 1 : d + h < -1e-9 ? -1 : 0));
    const s = r[0] + r[1];
    const p = g[i][j];
    if (s === 2) o.w += p; else if (s === 1) o.hw += p; else if (s === 0) o.push += p; else if (s === -1) o.hl += p; else o.l += p;
  }
  const W = o.w + o.hw / 2, Lo = o.l + o.hl / 2;
  return { ...o, peff: W / (W + Lo), scale: W + Lo };
}
const fmtLine = (x) => (x > 0 ? `+${x}` : `${x}`);

export function runMonteCarlo(inp, lam, cnt, seed) {
  const R = rng(seed);
  const N = MC_N, k = inp.kappa;
  const sH = inp.half?.sH ?? 0.44, sA = inp.half?.sA ?? 0.44;
  const H1 = new Int8Array(N), H2 = new Int8Array(N), A1 = new Int8Array(N), A2 = new Int8Array(N);
  const hasC = !!cnt.c, hasK = !!cnt.k;
  const CH = hasC ? new Int16Array(N) : null, CA = hasC ? new Int16Array(N) : null;
  const KH = hasK ? new Int16Array(N) : null, KA = hasK ? new Int16Array(N) : null;
  for (let n = 0; n < N; n++) {
    const gH = gammaSample(R, k) / k, gA = gammaSample(R, k) / k;
    const lh = lam[0] * gH, la = lam[1] * gA;
    H1[n] = Math.min(20, poissonSample(R, lh * sH)); H2[n] = Math.min(20, poissonSample(R, lh * (1 - sH)));
    A1[n] = Math.min(20, poissonSample(R, la * sA)); A2[n] = Math.min(20, poissonSample(R, la * (1 - sA)));
    if (hasC) { CH[n] = nbSample(R, cnt.c.m[0], cnt.c.rTeam ?? Infinity); CA[n] = nbSample(R, cnt.c.m[1], cnt.c.rTeam ?? Infinity); }
    if (hasK) { KH[n] = nbSample(R, cnt.k.m[0], cnt.k.rTeam ?? Infinity); KA[n] = nbSample(R, cnt.k.m[1], cnt.k.rTeam ?? Infinity); }
  }
  const p = (fn) => { let c = 0; for (let n = 0; n < N; n++) if (fn(n)) c++; return c / N; };
  const h = (n) => H1[n] + H2[n], a = (n) => A1[n] + A2[n];
  const condMean = (pred, arr) => { let s = 0, c = 0; for (let n = 0; n < N; n++) if (pred(n)) { s += arr(n); c++; } return c ? s / c : null; };
  const modeScore = (pred) => {
    const m = new Map();
    for (let n = 0; n < N; n++) if (pred(n)) { const key = `${h(n)}:${a(n)}`; m.set(key, (m.get(key) || 0) + 1); }
    return [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([s]) => s);
  };
  return { N, H1, H2, A1, A2, CH, CA, KH, KA, p, h, a, condMean, modeScore, sH, sA };
}

export function analyze(ctx, opts = {}) {
  const { odds = {}, adj = {}, extras = {} } = opts;
  const inp = ctx.inputs;
  const a = (x) => 1 + (Number(x) || 0) / 100;
  const lam = [inp.lam[0] * a(adj.gH), inp.lam[1] * a(adj.gA)];
  const rho = inp.rho;
  const g = scoreGrid(lam[0], lam[1], rho, 10);
  const P = (fn) => gridProb(g, fn);

  // counts with adjustments
  const cnt = {};
  for (const [k, v] of Object.entries(inp.counts || {})) {
    let mH = v.m[0], mA = v.m[1];
    if (k === 's' || k === 'st') { mH *= a(adj.sH); mA *= a(adj.sA); }
    if (k === 'c') { mH *= a(adj.c); mA *= a(adj.c); }
    if (k === 'k') { const rf = v.refFactor || 1; mH *= rf * a(adj.k); mA *= rf * a(adj.k); }
    if (k === 'f') { mH *= a(adj.f); mA *= a(adj.f); }
    cnt[k] = { ...v, m: [mH, mA] };
  }

  const seed = hashStr(`${ctx.div}|${ctx.home}|${ctx.away}|${lam.join(',')}`);
  const mc = runMonteCarlo(inp, lam, cnt, seed);

  const markets = [];
  const add = (m) => markets.push({ scale: 1, src: 'Dixon-Coles', stat: 'goals', ...m });
  const pH = P((i, j) => i > j), pD = P((i, j) => i === j), pA = P((i, j) => i < j);
  const H = ctx.home, A = ctx.away;

  // A. Result
  add({ id: '1x2_H', g: 'Wynik', name: '1X2', sel: `1 · ${H}`, p: pH });
  add({ id: '1x2_D', g: 'Wynik', name: '1X2', sel: 'X · remis', p: pD });
  add({ id: '1x2_A', g: 'Wynik', name: '1X2', sel: `2 · ${A}`, p: pA });
  add({ id: 'dc_1X', g: 'Wynik', name: 'Podwójna szansa', sel: '1X', p: pH + pD });
  add({ id: 'dc_X2', g: 'Wynik', name: 'Podwójna szansa', sel: 'X2', p: pD + pA });
  add({ id: 'dc_12', g: 'Wynik', name: 'Podwójna szansa', sel: '12', p: pH + pA });
  add({ id: 'dnb_H', g: 'Wynik', name: 'Remis = zwrot (DNB)', sel: H, p: pH / (pH + pA), scale: pH + pA });
  add({ id: 'dnb_A', g: 'Wynik', name: 'Remis = zwrot (DNB)', sel: A, p: pA / (pH + pA), scale: pH + pA });

  const ahLines = new Set([-2, -1.5, -1, -0.5, 0.5, 1, 1.5, 2]);
  if (odds.fd?.ah?.line != null) ahLines.add(odds.fd.ah.line);
  if (odds.api) for (const id of Object.keys(odds.api)) { const m = id.match(/^ah_(-?[\d.]+)_H$/); if (m) ahLines.add(Number(m[1])); }
  for (const L of [...ahLines].sort((x, y) => x - y)) {
    if (L === 0) continue;
    const oh = ahOutcome(g, L, true), oa = ahOutcome(g, -L, false);
    add({ id: `ah_${L}_H`, g: 'Handicap', name: `Handicap azjatycki ${fmtLine(L)}`, sel: `${H} ${fmtLine(L)}`, p: oh.peff, scale: oh.scale, ah: oh });
    add({ id: `ah_${L}_A`, g: 'Handicap', name: `Handicap azjatycki ${fmtLine(-L)}`, sel: `${A} ${fmtLine(-L)}`, p: oa.peff, scale: oa.scale, ah: oa });
  }
  add({ id: 'eh_-1_H', g: 'Handicap', name: 'Handicap europejski (0:1)', sel: `${H} (−1)`, p: P((i, j) => i - j >= 2) });
  add({ id: 'eh_-1_D', g: 'Handicap', name: 'Handicap europejski (0:1)', sel: 'X (−1)', p: P((i, j) => i - j === 1) });
  add({ id: 'eh_-1_A', g: 'Handicap', name: 'Handicap europejski (0:1)', sel: `${A} (+1)`, p: P((i, j) => i - j <= 0) });
  add({ id: 'eh_1_H', g: 'Handicap', name: 'Handicap europejski (1:0)', sel: `${H} (+1)`, p: P((i, j) => i - j >= 0) });
  add({ id: 'eh_1_D', g: 'Handicap', name: 'Handicap europejski (1:0)', sel: 'X (+1)', p: P((i, j) => i - j === -1) });
  add({ id: 'eh_1_A', g: 'Handicap', name: 'Handicap europejski (1:0)', sel: `${A} (−1)`, p: P((i, j) => j - i >= 2) });

  // B. Goals
  for (const L of [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]) {
    const po = P((i, j) => i + j > L);
    add({ id: `ou_${L}_O`, g: 'Gole', name: `Gole ${L}`, sel: `Powyżej ${L}`, p: po });
    add({ id: `ou_${L}_U`, g: 'Gole', name: `Gole ${L}`, sel: `Poniżej ${L}`, p: 1 - po });
  }
  for (const [t, side] of [[H, 0], [A, 1]]) for (const L of [0.5, 1.5, 2.5]) {
    const po = P((i, j) => (side ? j : i) > L);
    const tag = side ? 'A' : 'H';
    add({ id: `tt${tag}_${L}_O`, g: 'Gole', name: `Gole drużyny · ${t} ${L}`, sel: `${t} powyżej ${L}`, p: po });
    add({ id: `tt${tag}_${L}_U`, g: 'Gole', name: `Gole drużyny · ${t} ${L}`, sel: `${t} poniżej ${L}`, p: 1 - po });
  }
  const btts = P((i, j) => i > 0 && j > 0);
  add({ id: 'btts_Y', g: 'Gole', name: 'Obie drużyny strzelą', sel: 'Tak', p: btts });
  add({ id: 'btts_N', g: 'Gole', name: 'Obie drużyny strzelą', sel: 'Nie', p: 1 - btts });
  add({ id: 'bttsO25', g: 'Kombinacje', name: 'BTTS + gole', sel: 'BTTS tak + powyżej 2.5', p: P((i, j) => i > 0 && j > 0 && i + j > 2.5) });
  add({ id: 'bttsU35', g: 'Kombinacje', name: 'BTTS + gole', sel: 'BTTS tak + poniżej 3.5', p: P((i, j) => i > 0 && j > 0 && i + j < 3.5) });
  add({ id: 'bttsN_O25', g: 'Kombinacje', name: 'BTTS + gole', sel: 'BTTS nie + powyżej 2.5', p: P((i, j) => (i === 0 || j === 0) && i + j > 2.5) });
  add({ id: 'cs_H', g: 'Gole', name: 'Czyste konto', sel: `${H} bez straty gola`, p: P((i, j) => j === 0) });
  add({ id: 'cs_A', g: 'Gole', name: 'Czyste konto', sel: `${A} bez straty gola`, p: P((i, j) => i === 0) });
  add({ id: 'wtn_H', g: 'Kombinacje', name: 'Wygrana do zera', sel: H, p: P((i, j) => i > j && j === 0) });
  add({ id: 'wtn_A', g: 'Kombinacje', name: 'Wygrana do zera', sel: A, p: P((i, j) => j > i && i === 0) });
  add({ id: '1_O25', g: 'Kombinacje', name: 'Wynik + gole', sel: `1 + powyżej 2.5`, p: P((i, j) => i > j && i + j > 2.5) });
  add({ id: '2_O25', g: 'Kombinacje', name: 'Wynik + gole', sel: `2 + powyżej 2.5`, p: P((i, j) => j > i && i + j > 2.5) });
  add({ id: '1_bttsY', g: 'Kombinacje', name: 'Wynik + BTTS', sel: `1 + BTTS tak`, p: P((i, j) => i > j && j > 0) });
  add({ id: '2_bttsY', g: 'Kombinacje', name: 'Wynik + BTTS', sel: `2 + BTTS tak`, p: P((i, j) => j > i && i > 0) });
  for (const [lo, hi, lab] of [[0, 1, '0–1'], [2, 3, '2–3'], [4, 6, '4–6'], [7, 99, '7+']]) add({ id: `tg_${lab}`, g: 'Gole', name: 'Liczba goli (przedział)', sel: lab, p: P((i, j) => i + j >= lo && i + j <= hi) });
  add({ id: 'oe_odd', g: 'Gole', name: 'Gole parzyste/nieparzyste', sel: 'Nieparzyste', p: P((i, j) => (i + j) % 2 === 1) });
  add({ id: 'oe_even', g: 'Gole', name: 'Gole parzyste/nieparzyste', sel: 'Parzyste', p: P((i, j) => (i + j) % 2 === 0) });
  const p00 = g[0][0];
  add({ id: 'fg_H', g: 'Gole', name: 'Pierwszy gol', sel: H, p: ((1 - p00) * lam[0]) / (lam[0] + lam[1]), note: 'Zakłada stałą intensywność strzelania w czasie meczu.' });
  add({ id: 'fg_A', g: 'Gole', name: 'Pierwszy gol', sel: A, p: ((1 - p00) * lam[1]) / (lam[0] + lam[1]), note: 'Zakłada stałą intensywność strzelania w czasie meczu.' });
  add({ id: 'fg_N', g: 'Gole', name: 'Pierwszy gol', sel: 'Brak gola', p: p00 });

  // C. Halves (Monte Carlo)
  const halvesOk = !!inp.half;
  if (halvesOk) {
    const { p: q, H1, H2, A1, A2 } = mc;
    const M = (x) => add({ src: 'Monte Carlo 10 000', g: 'Połowy', ...x });
    M({ id: 'ht_H', name: '1. połowa – wynik', sel: `1 · ${H}`, p: q((n) => H1[n] > A1[n]) });
    M({ id: 'ht_D', name: '1. połowa – wynik', sel: 'X', p: q((n) => H1[n] === A1[n]) });
    M({ id: 'ht_A', name: '1. połowa – wynik', sel: `2 · ${A}`, p: q((n) => H1[n] < A1[n]) });
    M({ id: 'h2_H', name: '2. połowa – wynik', sel: `1 · ${H}`, p: q((n) => H2[n] > A2[n]) });
    M({ id: 'h2_D', name: '2. połowa – wynik', sel: 'X', p: q((n) => H2[n] === A2[n]) });
    M({ id: 'h2_A', name: '2. połowa – wynik', sel: `2 · ${A}`, p: q((n) => H2[n] < A2[n]) });
    for (const L of [0.5, 1.5, 2.5]) {
      const o1 = q((n) => H1[n] + A1[n] > L), o2 = q((n) => H2[n] + A2[n] > L);
      M({ id: `ht_ou_${L}_O`, name: `1. połowa gole ${L}`, sel: `Powyżej ${L}`, p: o1 });
      M({ id: `ht_ou_${L}_U`, name: `1. połowa gole ${L}`, sel: `Poniżej ${L}`, p: 1 - o1 });
      M({ id: `h2_ou_${L}_O`, name: `2. połowa gole ${L}`, sel: `Powyżej ${L}`, p: o2 });
      M({ id: `h2_ou_${L}_U`, name: `2. połowa gole ${L}`, sel: `Poniżej ${L}`, p: 1 - o2 });
    }
    M({ id: 'ht_btts', name: 'BTTS 1. połowa', sel: 'Tak', p: q((n) => H1[n] > 0 && A1[n] > 0) });
    M({ id: 'h2_btts', name: 'BTTS 2. połowa', sel: 'Tak', p: q((n) => H2[n] > 0 && A2[n] > 0) });
    M({ id: 'ht_ttH', name: '1. połowa gol drużyny', sel: `${H} strzeli w 1. poł.`, p: q((n) => H1[n] > 0) });
    M({ id: 'ht_ttA', name: '1. połowa gol drużyny', sel: `${A} strzeli w 1. poł.`, p: q((n) => A1[n] > 0) });
    M({ id: 'gbh', name: 'Gol w obu połowach', sel: 'Tak', p: q((n) => H1[n] + A1[n] > 0 && H2[n] + A2[n] > 0) });
    M({ id: 'sbh_H', name: 'Drużyna strzeli w obu połowach', sel: H, p: q((n) => H1[n] > 0 && H2[n] > 0) });
    M({ id: 'sbh_A', name: 'Drużyna strzeli w obu połowach', sel: A, p: q((n) => A1[n] > 0 && A2[n] > 0) });
    M({ id: 'wbh_H', name: 'Wygra obie połowy', sel: H, p: q((n) => H1[n] > A1[n] && H2[n] > A2[n]) });
    M({ id: 'wbh_A', name: 'Wygra obie połowy', sel: A, p: q((n) => A1[n] > H1[n] && A2[n] > H2[n]) });
    M({ id: 'hsh_1', name: 'Połowa z większą liczbą goli', sel: '1. połowa', p: q((n) => H1[n] + A1[n] > H2[n] + A2[n]) });
    M({ id: 'hsh_2', name: 'Połowa z większą liczbą goli', sel: '2. połowa', p: q((n) => H1[n] + A1[n] < H2[n] + A2[n]) });
    M({ id: 'hsh_X', name: 'Połowa z większą liczbą goli', sel: 'Równo', p: q((n) => H1[n] + A1[n] === H2[n] + A2[n]) });
    const r = (x, y) => (x > y ? '1' : x < y ? '2' : 'X');
    const htft = {};
    for (let n = 0; n < mc.N; n++) { const k = `${r(H1[n], A1[n])}/${r(H1[n] + H2[n], A1[n] + A2[n])}`; htft[k] = (htft[k] || 0) + 1; }
    for (const a1 of ['1', 'X', '2']) for (const a2 of ['1', 'X', '2']) {
      M({ id: `htft_${a1}${a2}`, g: 'Kombinacje', name: 'Do przerwy / koniec', sel: `${a1}/${a2}`, p: (htft[`${a1}/${a2}`] || 0) / mc.N });
    }
    M({ id: 'cb_H', g: 'Kombinacje', name: 'Comeback (przegrywa do przerwy, wygrywa)', sel: H, p: q((n) => H1[n] < A1[n] && H1[n] + H2[n] > A1[n] + A2[n]) });
    M({ id: 'cb_A', g: 'Kombinacje', name: 'Comeback (przegrywa do przerwy, wygrywa)', sel: A, p: q((n) => A1[n] < H1[n] && A1[n] + A2[n] > H1[n] + H2[n]) });
  }

  // D–G. Count markets (negative binomial)
  const countDists = {};
  for (const [k, v] of Object.entries(cnt)) {
    const max = MAXC[k];
    const dH = nbArr(v.m[0], v.rTeam ?? Infinity, max), dA = nbArr(v.m[1], v.rTeam ?? Infinity, max);
    const tot = nbArr(v.m[0] + v.m[1], v.rTot ?? v.rTeam ?? Infinity, max * 2);
    const mean = v.m[0] + v.m[1];
    countDists[k] = {
      mean: [round(v.m[0], 2), round(v.m[1], 2)], total: round(mean, 2),
      median: distQuantile(tot, 0.5), range80: [distQuantile(tot, 0.1), distQuantile(tot, 0.9)],
      rangeH: [distQuantile(dH, 0.1), distQuantile(dH, 0.9)], rangeA: [distQuantile(dA, 0.1), distQuantile(dA, 0.9)],
      dist: tot.slice(0, Math.ceil(mean * 2.2) + 2).map((x) => round(x, 4)), refFactor: v.refFactor ?? null,
    };
    const grp = STAT_GROUP[k], nm = STAT_NAME[k];
    const center = Math.floor(mean);
    const lines = [-3, -2, -1, 0, 1, 2].map((d) => center + d + 0.5).filter((L) => L > 0);
    for (const L of lines) {
      const po = tailOver(tot, L);
      add({ id: `${k}_tot_${L}_O`, g: grp, stat: k, src: 'Neg. dwumianowy', name: `${nm} – suma ${L}`, sel: `Powyżej ${L}`, p: po });
      add({ id: `${k}_tot_${L}_U`, g: grp, stat: k, src: 'Neg. dwumianowy', name: `${nm} – suma ${L}`, sel: `Poniżej ${L}`, p: 1 - po });
    }
    for (const [t, d, tag, mm] of [[H, dH, 'H', v.m[0]], [A, dA, 'A', v.m[1]]]) {
      const c0 = Math.floor(mm);
      for (const L of [c0 - 1.5, c0 - 0.5, c0 + 0.5, c0 + 1.5].filter((x) => x > 0)) {
        const po = tailOver(d, L);
        add({ id: `${k}_${tag}_${L}_O`, g: grp, stat: k, src: 'Neg. dwumianowy', name: `${nm} – ${t} ${L}`, sel: `${t} powyżej ${L}`, p: po });
        add({ id: `${k}_${tag}_${L}_U`, g: grp, stat: k, src: 'Neg. dwumianowy', name: `${nm} – ${t} ${L}`, sel: `${t} poniżej ${L}`, p: 1 - po });
      }
    }
    if (k === 'c') {
      const dd = diffDist(dH, dA);
      const pdiff = (fn) => dd.p.reduce((s, p, idx) => (fn(idx - dd.off) ? s + p : s), 0);
      for (const L of [-2.5, -1.5, 1.5, 2.5]) {
        add({ id: `c_hc_${L}_H`, g: grp, stat: k, src: 'Neg. dwumianowy', name: `Rożne – handicap ${fmtLine(L)}`, sel: `${H} ${fmtLine(L)}`, p: pdiff((d) => d + L > 0) });
        add({ id: `c_hc_${L}_A`, g: grp, stat: k, src: 'Neg. dwumianowy', name: `Rożne – handicap ${fmtLine(-L)}`, sel: `${A} ${fmtLine(-L)}`, p: pdiff((d) => d + L < 0) });
      }
      add({ id: 'c_most_H', g: grp, stat: k, src: 'Neg. dwumianowy', name: 'Więcej rożnych', sel: H, p: pdiff((d) => d > 0) });
      add({ id: 'c_most_X', g: grp, stat: k, src: 'Neg. dwumianowy', name: 'Więcej rożnych', sel: 'Remis', p: pdiff((d) => d === 0) });
      add({ id: 'c_most_A', g: grp, stat: k, src: 'Neg. dwumianowy', name: 'Więcej rożnych', sel: A, p: pdiff((d) => d < 0) });
    }
  }
  if (inp.redRate != null) {
    const lamR = inp.redRate * a(adj.k) * (cnt.k?.refFactor || 1);
    add({ id: 'red_Y', g: 'Kartki', stat: 'k', src: 'Poisson', name: 'Czerwona kartka w meczu', sel: 'Tak', p: 1 - Math.exp(-lamR) });
  }

  // Exact score ranking
  const scores = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) scores.push({ s: `${i}:${j}`, i, j, p: g[i][j] });
  scores.sort((x, y) => y.p - x.p);
  const exact = scores.slice(0, 15).map((x, idx) => ({ ...x, p: round(x.p, 4), fair: round(1 / x.p, 2), rank: idx + 1, why: exactWhy(x, lam) }));
  for (const x of exact.slice(0, 12)) add({ id: `cs_${x.s}`, g: 'Dokładny wynik', name: 'Dokładny wynik', sel: x.s, p: x.p });

  // Odds + EV + risk + confidence
  const oddsMap = buildOddsMap(odds);
  const agree = {
    x1: Math.abs(pH - mc.p((n) => mc.h(n) > mc.a(n))),
    o25: Math.abs(P((i, j) => i + j > 2.5) - mc.p((n) => mc.h(n) + mc.a(n) > 2.5)),
    btts: Math.abs(btts - mc.p((n) => mc.h(n) > 0 && mc.a(n) > 0)),
  };
  const agreeMax = Math.max(agree.x1, agree.o25, agree.btts);
  for (const m of markets) {
    m.p = clamp(m.p, 0, 1);
    m.fair = m.p > 0.001 ? round(1 / m.p, 2) : null;
    m.price = priceInfo(oddsMap[m.id], m.p, m.scale);
    m.value = m.price ? valueRating(m.price.evv) : null;
    scoreRisk(m, ctx, agreeMax, extras);
    m.p = round(m.p, 4);
  }

  // Scenarios (Monte Carlo)
  const q = mc.p;
  const sc = (id, title, pred, desc) => ({ id, title, p: round(q(pred), 3), scores: mc.modeScore(pred), desc,
    corners: mc.CH ? round(mc.condMean(pred, (n) => mc.CH[n] + mc.CA[n]), 1) : null,
    cards: mc.KH ? round(mc.condMean(pred, (n) => mc.KH[n] + mc.KA[n]), 1) : null });
  const scenarios = [
    sc('A', `Dominacja gospodarzy (${H} wygrywa 2+ golami)`, (n) => mc.h(n) - mc.a(n) >= 2, `Wymaga realizacji przewagi ${H} w strzałach (${countDists.s ? countDists.s.mean[0] + ' vs ' + countDists.s.mean[1] : 'brak danych o strzałach'}). Sprzyja: over gospodarzy, handicapy −1/−1.5.`),
    sc('B', `Dominacja gości (${A} wygrywa 2+ golami)`, (n) => mc.a(n) - mc.h(n) >= 2, `Scenariusz wymagający, by ${A} przełamał przewagę własnego boiska rywala (współczynnik home ${inp.homeAdv}).`),
    sc('C', 'Zamknięty mecz (0–1 gol)', (n) => mc.h(n) + mc.a(n) <= 1, 'Niskie tempo, mało sytuacji: under 1.5/2.5, BTTS nie, wysoka wartość remisu/1:0/0:1.'),
    sc('D', 'Otwarty mecz (4+ gole)', (n) => mc.h(n) + mc.a(n) >= 4, 'Wysokie tempo i wymiana ciosów: over 3.5, BTTS tak, zwykle więcej strzałów.'),
  ];
  const tot = (n) => mc.h(n) + mc.a(n), dif = (n) => Math.abs(mc.h(n) - mc.a(n));
  scenarios.push(sc('E', 'Wyrównany mecz (2–3 gole, maks. 1 gol różnicy)', (n) => tot(n) >= 2 && tot(n) <= 3 && dif(n) <= 1, 'Najczęstszy „środkowy” przebieg: 1:1, 2:1, 1:2. Sprzyja rynkom BTTS i liniom 2.5 w okolicy 50/50.'));
  scenarios.forEach((s) => (s.note = 'A i B mogą nakładać się z D (np. 4:0). Rożne i kartki w symulacji nie są warunkowane wynikiem.'));

  return {
    lam: lam.map((x) => round(x, 3)), lamTotal: round(lam[0] + lam[1], 2), rho,
    adjusted: Object.values(adj).some((v) => Number(v)), adj,
    main: { pH: round(pH, 4), pD: round(pD, 4), pA: round(pA, 4), o25: round(P((i, j) => i + j > 2.5), 4), btts: round(btts, 4) },
    grid: g.slice(0, 7).map((r) => r.slice(0, 7).map((x) => round(x, 4))),
    goalDist: { home: g.map((r) => round(r.reduce((s, x) => s + x, 0), 4)).slice(0, 7), away: g[0].map((_, j) => round(g.reduce((s, r) => s + r[j], 0), 4)).slice(0, 7) },
    halves: halvesOk ? { sH: mc.sH, sA: mc.sA, lam1: [round(lam[0] * mc.sH, 2), round(lam[1] * mc.sA, 2)], lam2: [round(lam[0] * (1 - mc.sH), 2), round(lam[1] * (1 - mc.sA), 2)] } : null,
    counts: countDists, mc: { N: mc.N, agree: { x1: round(agree.x1, 4), o25: round(agree.o25, 4), btts: round(agree.btts, 4) }, kappa: inp.kappa },
    exact, scenarios, markets,
  };
}

function exactWhy(x, lam) {
  const tot = x.i + x.j;
  const lt = lam[0] + lam[1];
  const parts = [];
  if (Math.abs(x.i - lam[0]) < 0.8 && Math.abs(x.j - lam[1]) < 0.8) parts.push('najbliżej oczekiwanych goli obu drużyn');
  else if (Math.abs(tot - lt) < 1) parts.push(`suma goli zgodna z oczekiwaną (${lt.toFixed(2)})`);
  else if (tot < lt) parts.push('wariant niższej skuteczności niż oczekiwana');
  else parts.push('wariant wyższej skuteczności niż oczekiwana');
  if (tot <= 2 && Math.abs(x.i - x.j) <= 1) parts.push('korekta Dixon-Coles dla niskich wyników');
  return parts.join('; ');
}

const RISK_LEVELS = [
  { max: 2.4, key: 'low', label: 'LOW RISK' },
  { max: 3.3, key: 'medium', label: 'MEDIUM RISK' },
  { max: 3.9, key: 'high', label: 'HIGH RISK' },
  { max: 99, key: 'extreme', label: 'EXTREME VARIANCE' },
];

function scoreRisk(m, ctx, agreeMax, extras) {
  const inp = ctx.inputs;
  const games = Math.min(...inp.games.window);
  const covKey = m.stat === 'goals' ? 'goals' : m.stat;
  const cov = inp.coverage[covKey] ?? 1;
  let r = BASE_RISK[m.g] ?? 3;
  const reasons = [], conf = [];
  let c = 8.5;
  if (games < 8) { r += 0.6; c -= 2; reasons.push(`mała próbka (${games} meczów w oknie modelu)`); conf.push(`−2: mała próbka (${games} meczów)`); }
  else if (games < 15) { r += 0.3; c -= 1; reasons.push(`umiarkowana próbka (${games} meczów)`); conf.push(`−1: próbka ${games} meczów`); }
  if (cov < 0.85) { r += 0.4; c -= 1.5; reasons.push('niepełne dane statystyczne'); conf.push(`−1.5: pokrycie danych ${Math.round(cov * 100)}%`); }
  if (m.g === 'Połowy' || m.id.startsWith('htft')) { c -= 1; conf.push('−1: rynek połówkowy (wyższa wariancja)'); }
  if (m.g === 'Dokładny wynik') { c -= 2.5; conf.push('−2.5: dokładny wynik – bardzo niskie prawdopodobieństwa'); }
  if (m.g === 'Kartki') { c -= 1; conf.push('−1: kartki zależą od sędziego i przebiegu meczu'); reasons.push('zależność od sędziego i przebiegu'); }
  if (m.g === 'Spalone') { c -= 1; conf.push('−1: spalone – duża losowość'); }
  if (m.stat === 'k' && !ctx.referee?.n) { r += 0.3; c -= 0.5; conf.push('−0.5: brak danych o sędzim'); }
  if (agreeMax > 0.04 && (m.g === 'Wynik' || m.g === 'Gole')) { c -= 1; conf.push(`−1: rozbieżność Dixon-Coles vs Monte Carlo (${(agreeMax * 100).toFixed(1)} pp)`); }
  if (!extras.lineupsConfirmed) { r += 0.2; c -= 0.5; conf.push('−0.5: składy niepotwierdzone'); reasons.push('niepotwierdzone składy'); }
  const dv = m.price?.diverge;
  if (dv != null) {
    const ad = Math.abs(dv);
    if (ad > 0.12) { r += 0.6; c -= 2; reasons.push('duża rozbieżność z ostrym rynkiem – możliwy brak informacji w modelu'); conf.push(`−2: rozbieżność z rynkiem ${(ad * 100).toFixed(1)} pp`); }
    else if (ad > 0.07) { r += 0.3; c -= 1; conf.push(`−1: rozbieżność z rynkiem ${(ad * 100).toFixed(1)} pp`); }
    else if (ad < 0.03) { c += 0.5; conf.push('+0.5: zgodność z rynkiem'); }
  }
  // the less likely the outcome, the more variance a single bet carries
  if (m.p < 0.4) r += 0.5;
  if (m.p < 0.3) { r += 0.5; c -= 1; conf.push('−1: zdarzenie mniej prawdopodobne niż 30%'); }
  if (m.p < 0.2) r += 0.5;
  if (m.p < 0.4) reasons.push(`zdarzenie zachodzi rzadziej niż w ${m.p < 0.2 ? '1 na 5' : m.p < 0.3 ? '1 na 3' : '2 na 5'} przypadków`);
  if (m.g !== 'Kartki' && m.g !== 'Spalone') reasons.push('ryzyko wczesnej czerwonej kartki zmienia przebieg');
  if (extras.adjusted) conf.push('uwaga: zawiera ręczne korekty analityka');
  const lvl = RISK_LEVELS.find((x) => r <= x.max);
  m.risk = { score: round(r, 2), key: lvl.key, label: lvl.label, reasons };
  m.confidence = { score: clamp(Math.round(c), 1, 10), reasons: conf };
}
