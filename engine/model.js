// Builds the full pre-match context for one fixture from historical league data:
// ratings for every stat, expected values, dispersions, form, home/away, H2H,
// statistical style profiles, standings and data coverage.
import { fitRatings, fitRatingsWithRows, expectPair, fitRho } from './ratings.js';
import { bestTeamMatch, clamp, mean, round, sum } from './util.js';
import { scoreGrid, gridProb } from './prob.js';

const DAY = 86400000;
const G = (m) => m.hg, GA = (m) => m.ag;
const side = (key, i, extra) => (m) => {
  const v = m[key];
  if (!v) return null;
  if (extra) { const e = m[extra]; return e ? v[i] + e[i] : v[i]; }
  return v[i];
};

export const STATS = {
  s: { label: 'Strzały', h: side('s', 0), a: side('s', 1) },
  st: { label: 'Strzały celne', h: side('st', 0), a: side('st', 1) },
  c: { label: 'Rzuty rożne', h: side('c', 0), a: side('c', 1) },
  f: { label: 'Faule', h: side('f', 0), a: side('f', 1) },
  k: { label: 'Kartki (ż+cz)', h: side('y', 0, 'r'), a: side('y', 1, 'r') },
  o: { label: 'Spalone', h: side('o', 0), a: side('o', 1) },
};

export function coverage(ms) {
  const n = ms.length || 1;
  const f = (pred) => ms.filter(pred).length / n;
  return {
    n: ms.length,
    goals: f((m) => m.played),
    ht: f((m) => m.hthg != null),
    xg: f((m) => !!m.xg), s: f((m) => !!m.s), st: f((m) => !!m.st), c: f((m) => !!m.c),
    f: f((m) => !!m.f), k: f((m) => !!m.y), o: f((m) => !!m.o), ref: f((m) => !!m.ref),
    odds: f((m) => !!(m.odds || m.close)),
  };
}

// Method-of-moments NB size from residuals of a fitted rating model.
function dispersion(rows, R) {
  let e2 = 0, se = 0, res = 0, te2 = 0, tse = 0, tres = 0;
  for (const r of rows) {
    const [eh, ea] = expectPair(R, r.H, r.A);
    e2 += eh * eh + ea * ea; se += eh + ea;
    res += (r.h - eh) ** 2 + (r.a - ea) ** 2;
    te2 += (eh + ea) ** 2; tse += eh + ea; tres += (r.h + r.a - eh - ea) ** 2;
  }
  const team = res > se * 1.02 ? e2 / (res - se) : Infinity;
  const tot = tres > tse * 1.02 ? te2 / (tres - tse) : Infinity;
  return { team: isFinite(team) ? round(team, 2) : null, tot: isFinite(tot) ? round(tot, 2) : null };
}

function teamMatches(ms, t) {
  return ms.filter((m) => m.played && (m.home === t || m.away === t)).sort((a, b) => b.ts - a.ts);
}

function perspective(m, t) {
  const home = m.home === t;
  const i = home ? 0 : 1, j = home ? 1 : 0;
  const pick = (arr) => (arr ? [arr[i], arr[j]] : null);
  const gf = home ? m.hg : m.ag, ga = home ? m.ag : m.hg;
  const htf = m.hthg == null ? null : home ? m.hthg : m.htag;
  const hta = m.hthg == null ? null : home ? m.htag : m.hthg;
  return {
    id: m.id, date: m.date, ts: m.ts, home, opp: home ? m.away : m.home, gf, ga, htf, hta,
    res: gf > ga ? 'W' : gf < ga ? 'L' : 'D',
    xg: pick(m.xg), s: pick(m.s), st: pick(m.st), c: pick(m.c), f: pick(m.f),
    k: m.y ? [m.y[i] + (m.r ? m.r[i] : 0), m.y[j] + (m.r ? m.r[j] : 0)] : null, o: pick(m.o), ref: m.ref,
  };
}

function aggregate(list, Rg) {
  const n = list.length;
  if (!n) return null;
  const avg = (fn) => {
    const v = list.map(fn).filter((x) => x != null && isFinite(x));
    return v.length ? round(mean(v), 2) : null;
  };
  const rate = (fn) => {
    const v = list.map(fn).filter((x) => x != null);
    return v.length ? round(v.filter(Boolean).length / v.length, 3) : null;
  };
  const W = list.filter((x) => x.res === 'W').length, D = list.filter((x) => x.res === 'D').length;
  const oppStr = Rg
    ? avg((x) => {
        const a = Rg.att[x.opp], d = Rg.def[x.opp];
        return a && d ? (a + 1 / d) / 2 : null;
      })
    : null;
  return {
    n, W, D, L: n - W - D, pts: W * 3 + D, ppg: round((W * 3 + D) / n, 2),
    gf: sum(list.map((x) => x.gf)), ga: sum(list.map((x) => x.ga)),
    gfAvg: avg((x) => x.gf), gaAvg: avg((x) => x.ga),
    cs: rate((x) => x.ga === 0), fts: rate((x) => x.gf === 0), btts: rate((x) => x.gf > 0 && x.ga > 0),
    o15: rate((x) => x.gf + x.ga > 1.5), o25: rate((x) => x.gf + x.ga > 2.5), o35: rate((x) => x.gf + x.ga > 3.5),
    u25: rate((x) => x.gf + x.ga < 2.5), u35: rate((x) => x.gf + x.ga < 3.5),
    ht1f: avg((x) => x.htf), ht1a: avg((x) => x.hta),
    ht2f: avg((x) => (x.htf == null ? null : x.gf - x.htf)), ht2a: avg((x) => (x.hta == null ? null : x.ga - x.hta)),
    htLead: rate((x) => (x.htf == null ? null : x.htf > x.hta)),
    heldLead: (() => {
      const led = list.filter((x) => x.htf != null && x.htf > x.hta);
      return led.length ? round(led.filter((x) => x.res === 'W').length / led.length, 3) : null;
    })(),
    comeback: (() => {
      const tr = list.filter((x) => x.htf != null && x.htf < x.hta);
      return tr.length ? round(tr.filter((x) => x.res !== 'L').length / tr.length, 3) : null;
    })(),
    xgf: avg((x) => x.xg?.[0]), xga: avg((x) => x.xg?.[1]),
    sf: avg((x) => x.s?.[0]), sa: avg((x) => x.s?.[1]), stf: avg((x) => x.st?.[0]), sta: avg((x) => x.st?.[1]),
    cf: avg((x) => x.c?.[0]), ca: avg((x) => x.c?.[1]), ff: avg((x) => x.f?.[0]), fa: avg((x) => x.f?.[1]),
    kf: avg((x) => x.k?.[0]), ka: avg((x) => x.k?.[1]), of: avg((x) => x.o?.[0]), oa: avg((x) => x.o?.[1]),
    oppStr,
    seq: list.slice(0, 10).map((x) => x.res),
  };
}

function xPts(Rg, rho, list) {
  if (!Rg) return null;
  let xp = 0, pts = 0;
  for (const x of list) {
    const [h, a] = x.home ? [x.self, x.opp] : [x.opp, x.self];
    const [lh, la] = expectPair(Rg, h, a);
    const g = scoreGrid(lh, la, rho, 8);
    const pw = gridProb(g, (i, j) => (x.home ? i > j : j > i)), pd = gridProb(g, (i, j) => i === j);
    xp += 3 * pw + pd;
    pts += x.res === 'W' ? 3 : x.res === 'D' ? 1 : 0;
  }
  return { xp: round(xp, 1), pts, diff: round(pts - xp, 1) };
}

export function standings(ms) {
  const T = {};
  const row = (t) => (T[t] ||= { team: t, P: 0, W: 0, D: 0, L: 0, GF: 0, GA: 0, Pts: 0, xGF: 0, xGA: 0, xgn: 0 });
  for (const m of ms) {
    if (!m.played) continue;
    const h = row(m.home), a = row(m.away);
    h.P++; a.P++; h.GF += m.hg; h.GA += m.ag; a.GF += m.ag; a.GA += m.hg;
    if (m.hg > m.ag) { h.W++; a.L++; h.Pts += 3; } else if (m.hg < m.ag) { a.W++; h.L++; a.Pts += 3; } else { h.D++; a.D++; h.Pts++; a.Pts++; }
    if (m.xg) { h.xGF += m.xg[0]; h.xGA += m.xg[1]; a.xGF += m.xg[1]; a.xGA += m.xg[0]; h.xgn++; a.xgn++; }
  }
  const out = Object.values(T).map((r) => ({ ...r, GD: r.GF - r.GA, xGD: r.xgn ? round(r.xGF - r.xGA, 1) : null, xGF: r.xgn ? round(r.xGF, 1) : null, xGA: r.xgn ? round(r.xGA, 1) : null }));
  out.sort((a, b) => b.Pts - a.Pts || b.GD - a.GD || b.GF - a.GF || a.team.localeCompare(b.team));
  out.forEach((r, i) => (r.pos = i + 1));
  return out;
}

export function seasonStartTs(refTs) {
  const d = new Date(refTs);
  const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return Date.UTC(y, 6, 1);
}

export function fitAll(ms, refTs, { light = false } = {}) {
  const win = ms.filter((m) => m.played && m.ts < refTs && m.ts > refTs - 560 * DAY);
  const cov = coverage(win);
  const opts = { refTs, halfLife: 150 };
  const R = { g: fitRatingsWithRows(win, G, GA, opts) };
  if (cov.xg >= 0.5) R.xg = fitRatings(win.filter((m) => m.xg), (m) => m.xg[0], (m) => m.xg[1], opts);
  for (const k of Object.keys(STATS)) if (cov[k] >= 0.5 && (!light || k === 'st')) R[k] = fitRatingsWithRows(win.filter((m) => STATS[k].h(m) != null), STATS[k].h, STATS[k].a, opts);
  const rho = R.g ? fitRho(R.g) : -0.05;
  return { R, rho, cov, win };
}

export function resolveTeam(name, ms) {
  const teams = [...new Set(ms.flatMap((m) => [m.home, m.away]))];
  if (teams.includes(name)) return name;
  return bestTeamMatch(name, teams);
}

export function goalLambdas(F, home, away) {
  const { R } = F;
  if (!R.g) return null;
  const lg = expectPair(R.g, home, away);
  const comps = { goals: lg.map((x) => round(x, 3)) };
  let lam = lg, method = 'Model goli (Maher/Poisson, ważony czasem)';
  if (R.xg) {
    const lx = expectPair(R.xg, home, away);
    comps.xg = lx.map((x) => round(x, 3));
    lam = [0.6 * lx[0] + 0.4 * lg[0], 0.6 * lx[1] + 0.4 * lg[1]];
    method = '60% model xG + 40% model goli';
  } else if (R.st) {
    const ls = expectPair(R.st, home, away);
    const convH = R.g.muH / R.st.muH, convA = R.g.muA / R.st.muA;
    const lsg = [ls[0] * convH, ls[1] * convA];
    comps.sot = lsg.map((x) => round(x, 3));
    lam = [0.5 * lsg[0] + 0.5 * lg[0], 0.5 * lsg[1] + 0.5 * lg[1]];
    method = '50% model strzałów celnych (×konwersja ligowa) + 50% model goli';
  }
  return { lam, comps, method };
}

function halfShares(win, home, away) {
  const ht = win.filter((m) => m.hthg != null);
  if (ht.length < 30) return null;
  const tot = sum(ht.map((m) => m.hg + m.ag)), h1 = sum(ht.map((m) => m.hthg + m.htag));
  const lg = tot ? h1 / tot : 0.44;
  const K = 15;
  const teamShare = (t, scored) => {
    let a = 0, b = 0;
    for (const m of ht) {
      if (m.home === t) { a += scored ? m.hthg : m.htag; b += scored ? m.hg : m.ag; }
      else if (m.away === t) { a += scored ? m.htag : m.hthg; b += scored ? m.ag : m.hg; }
    }
    return (a + K * lg) / (b + K);
  };
  const sH = (teamShare(home, true) + teamShare(away, false)) / 2;
  const sA = (teamShare(away, true) + teamShare(home, false)) / 2;
  return { league: round(lg, 3), sH: round(clamp(sH, 0.3, 0.6), 3), sA: round(clamp(sA, 0.3, 0.6), 3), n: ht.length };
}

function refereeFactor(win, ref) {
  if (!ref) return null;
  const surname = (s) => String(s).toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/).pop();
  const key = surname(ref);
  const withK = win.filter((m) => m.y && m.ref);
  if (withK.length < 30) return null;
  const lgAvg = mean(withK.map((m) => m.y[0] + m.y[1] + (m.r ? m.r[0] + m.r[1] : 0)));
  const mine = withK.filter((m) => surname(m.ref) === key);
  const K = 8;
  const tot = sum(mine.map((m) => m.y[0] + m.y[1] + (m.r ? m.r[0] + m.r[1] : 0)));
  const fouls = mine.filter((m) => m.f);
  return {
    name: ref, matched: mine.length ? mine[0].ref : null, n: mine.length,
    avgCards: mine.length ? round(tot / mine.length, 2) : null, leagueAvg: round(lgAvg, 2),
    avgFouls: fouls.length ? round(mean(fouls.map((m) => m.f[0] + m.f[1])), 1) : null,
    factor: round((tot + K * lgAvg) / ((mine.length + K) * lgAvg), 3),
  };
}

function profile(agg, lg) {
  if (!agg) return null;
  const tags = [];
  const shotShare = agg.sf != null && agg.sa != null ? agg.sf / (agg.sf + agg.sa) : null;
  const cornerShare = agg.cf != null && agg.ca != null ? agg.cf / (agg.cf + agg.ca) : null;
  if (shotShare != null) {
    if (shotShare > 0.58) tags.push('Dominuje terytorialnie (wysoki udział strzałów)');
    else if (shotShare < 0.42) tags.push('Gra głównie bez piłki / oddaje inicjatywę');
  }
  if (agg.xgf != null && agg.sf) {
    const q = agg.xgf / agg.sf;
    if (q > 0.12) tags.push('Wysoka jakość sytuacji (xG/strzał)');
    if (q < 0.085) tags.push('Dużo strzałów niskiej jakości');
  }
  if (agg.ff != null && lg.f) {
    if (agg.ff > lg.f * 1.12) tags.push('Wysoka liczba fauli (agresywność)');
    if (agg.ff < lg.f * 0.88) tags.push('Niska liczba fauli');
  }
  if (agg.kf != null && lg.k && agg.kf > lg.k * 1.15) tags.push('Częste kartki');
  if (agg.xga != null && lg.xg && agg.xga < lg.xg * 0.8) tags.push('Szczelna defensywa (niskie xGA)');
  if (agg.xga != null && lg.xg && agg.xga > lg.xg * 1.2) tags.push('Dopuszcza dużo sytuacji (wysokie xGA)');
  if (agg.stf && agg.sf && agg.stf / agg.sf > 0.4) tags.push('Wysoka celność strzałów');
  return {
    shotShare: round(shotShare, 3), cornerShare: round(cornerShare, 3),
    accuracy: agg.stf && agg.sf ? round(agg.stf / agg.sf, 3) : null,
    conversion: agg.stf ? round(agg.gfAvg / agg.stf, 3) : null,
    xgPerShot: agg.xgf != null && agg.sf ? round(agg.xgf / agg.sf, 3) : null,
    tags,
  };
}

export function buildContext(all, homeIn, awayIn, { refTs = Date.now(), div, referee, fits } = {}) {
  const played = all.filter((m) => m.played && m.ts < refTs);
  const home = resolveTeam(homeIn, played), away = resolveTeam(awayIn, played);
  if (!home || !away) {
    const miss = !home ? homeIn : awayIn;
    const err = new Error(`Brak drużyny „${miss}” w danych historycznych tej ligi.`);
    err.code = 'TEAM_NOT_FOUND';
    throw err;
  }
  const F = fits || fitAll(all, refTs);
  const { R, rho, cov, win } = F;
  const gl = goalLambdas(F, home, away);
  if (!gl) {
    const err = new Error('Za mało rozegranych meczów, aby dopasować model.');
    err.code = 'NOT_ENOUGH_DATA';
    throw err;
  }
  const seasonTs = seasonStartTs(refTs);
  const season = played.filter((m) => m.ts >= seasonTs);
  const gamesH = season.filter((m) => m.home === home || m.away === home).length;
  const gamesA = season.filter((m) => m.home === away || m.away === away).length;
  const winGamesH = R.g.n[home] || 0, winGamesA = R.g.n[away] || 0;
  const kappa = clamp(6 + 1.2 * Math.min(winGamesH, winGamesA), 8, 60);

  const counts = {};
  for (const k of Object.keys(STATS)) {
    if (!R[k]) continue;
    const m = expectPair(R[k], home, away);
    const d = dispersion(R[k]._rows, R[k]);
    counts[k] = { m: m.map((x) => round(x, 3)), rTeam: d.team, rTot: d.tot, lg: [round(R[k].muH, 2), round(R[k].muA, 2)], att: [round(R[k].att[home], 3), round(R[k].att[away], 3)], def: [round(R[k].def[home], 3), round(R[k].def[away], 3)] };
  }
  const ref = refereeFactor(win, referee);
  if (counts.k && ref) counts.k.refFactor = ref.factor;

  const tH = teamMatches(played, home).map((m) => ({ ...perspective(m, home), self: home }));
  const tA = teamMatches(played, away).map((m) => ({ ...perspective(m, away), self: away }));
  const form = {};
  for (const [t, list] of [[home, tH], [away, tA]]) {
    form[t] = {};
    for (const n of [5, 10, 15, 20]) if (list.length >= Math.min(n, 3)) form[t][n] = aggregate(list.slice(0, n), R.g);
    form[t].xpts10 = xPts(R.g, rho, list.slice(0, 10));
    form[t].last = list.slice(0, 20).map((x) => ({ date: x.date, opp: x.opp, home: x.home, gf: x.gf, ga: x.ga, htf: x.htf, hta: x.hta, res: x.res, xg: x.xg, s: x.s, st: x.st, c: x.c, k: x.k }));
  }
  const venue = {
    home: aggregate(tH.filter((x) => x.home && x.ts >= seasonTs).length >= 3 ? tH.filter((x) => x.home && x.ts >= seasonTs) : tH.filter((x) => x.home).slice(0, 10), R.g),
    away: aggregate(tA.filter((x) => !x.home && x.ts >= seasonTs).length >= 3 ? tA.filter((x) => !x.home && x.ts >= seasonTs) : tA.filter((x) => !x.home).slice(0, 10), R.g),
  };

  const h2hList = played.filter((m) => (m.home === home && m.away === away) || (m.home === away && m.away === home)).sort((a, b) => b.ts - a.ts);
  const h2h = {
    list: h2hList.slice(0, 10).map((m) => ({ date: m.date, home: m.home, away: m.away, hg: m.hg, ag: m.ag, hthg: m.hthg, htag: m.htag, c: m.c, k: m.y ? [m.y[0] + (m.r?.[0] || 0), m.y[1] + (m.r?.[1] || 0)] : null })),
    summary: h2hList.length ? aggregate(h2hList.slice(0, 10).map((m) => perspective(m, home))) : null,
    oldestYears: h2hList.length ? round((refTs - h2hList[Math.min(9, h2hList.length - 1)].ts) / (365 * DAY), 1) : null,
  };

  const lgAvg = {
    g: round(mean(win.map((m) => m.hg + m.ag)), 2) / 2,
    xg: cov.xg ? round(mean(win.filter((m) => m.xg).map((m) => (m.xg[0] + m.xg[1]) / 2)), 2) : null,
    f: counts.f ? round((counts.f.lg[0] + counts.f.lg[1]) / 2, 2) : null,
    k: counts.k ? round((counts.k.lg[0] + counts.k.lg[1]) / 2, 2) : null,
    totGoals: round(mean(win.map((m) => m.hg + m.ag)), 2),
  };
  const seasonAgg = { [home]: aggregate(tH.filter((x) => x.ts >= seasonTs), R.g), [away]: aggregate(tA.filter((x) => x.ts >= seasonTs), R.g) };
  const profiles = { [home]: profile(seasonAgg[home], lgAvg), [away]: profile(seasonAgg[away], lgAvg) };
  const table = standings(season);

  return {
    version: 1, refTs, div, home, away, inputNames: [homeIn, awayIn],
    inputs: {
      lam: gl.lam.map((x) => round(x, 3)), comps: gl.comps, method: gl.method, rho, kappa: round(kappa, 1),
      half: halfShares(win, home, away), counts, homeAdv: round(R.g.muH / R.g.muA, 3),
      redRate: (() => { const r = win.filter((m) => m.r); return r.length >= 30 ? round(mean(r.map((m) => m.r[0] + m.r[1])), 3) : null; })(),
      firstGoalLeague: null,
      ratings: { g: { att: [round(R.g.att[home], 3), round(R.g.att[away], 3)], def: [round(R.g.def[home], 3), round(R.g.def[away], 3)], mu: [round(R.g.muH, 3), round(R.g.muA, 3)] } },
      games: { season: [gamesH, gamesA], window: [winGamesH, winGamesA] },
      coverage: cov,
    },
    referee: ref, form, venue, h2h, seasonAgg, profiles, leagueAvg: lgAvg, table,
    tablePos: { home: table.find((r) => r.team === home) || null, away: table.find((r) => r.team === away) || null },
    sample: { windowMatches: win.length, seasonMatches: season.length, firstDate: win[0]?.date || null, lastDate: win[win.length - 1]?.date || null },
  };
}
