import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLeagueCSV, buildContext, fullReport, backtest, scoreGrid, nbArr, teamSimilarity, bestTeamMatch, noVig, offlineAnswer, parseCSV, londonToUtc, classifyHeadline } from '../engine/index.js';
import { synthLeague } from './synth.js';

const NOW = Date.UTC(2026, 11, 1);
const L = synthLeague({ now: NOW });
const ms = parseLeagueCSV(L.csv, 'E0');

test('CSV parser handles quotes, BOM and CRLF', () => {
  const r = parseCSV('﻿a,b,c\r\n1,"x, y","q ""z"""\r\n');
  assert.deepEqual(r, [{ a: '1', b: 'x, y', c: 'q "z"' }]);
});

test('normalizes football-data rows', () => {
  assert.ok(ms.length > 400);
  const m = ms[0];
  assert.ok(m.played && m.xg && m.s && m.st && m.c && m.f && m.y && m.odds?.x12?.pin);
  assert.equal(m.odds.ah.line, -0.25);
});

test('London time conversion (BST and GMT)', () => {
  assert.equal(new Date(londonToUtc('2026-08-21', '20:00')).toISOString(), '2026-08-21T19:00:00.000Z');
  assert.equal(new Date(londonToUtc('2026-12-05', '15:00')).toISOString(), '2026-12-05T15:00:00.000Z');
});

test('score grid sums to 1; NB pmf sums to ~1', () => {
  const g = scoreGrid(1.6, 1.1, -0.06, 10);
  const s = g.flat().reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(s - 1) < 1e-9);
  const nb = nbArr(10.3, 6, 80);
  assert.ok(Math.abs(nb.reduce((a, b) => a + b, 0) - 1) < 1e-6);
});

test('full report: probabilities are coherent', () => {
  const ctx = buildContext(ms, 'Team A', 'Team T', { refTs: NOW, div: 'E0', referee: 'B Jones' });
  const rep = fullReport(ctx, { odds: { fd: ms[ms.length - 1].odds } });
  const an = rep.analysis;
  const m = an.main;
  assert.ok(Math.abs(m.pH + m.pD + m.pA - 1) < 1e-3);
  assert.ok(m.pH > 0.6, `strong home favourite expected, got ${m.pH}`);
  const get = (id) => an.markets.find((x) => x.id === id);
  assert.ok(Math.abs(get('ou_2.5_O').p + get('ou_2.5_U').p - 1) < 1e-3);
  assert.ok(get('ou_1.5_O').p > get('ou_2.5_O').p && get('ou_2.5_O').p > get('ou_3.5_O').p);
  assert.ok(get('dc_1X').p >= get('1x2_H').p);
  const htft = an.markets.filter((x) => x.id.startsWith('htft_')).reduce((s, x) => s + x.p, 0);
  assert.ok(Math.abs(htft - 1) < 1e-3);
  assert.ok(an.counts.c && an.counts.s && an.counts.k && an.counts.f);
  assert.equal(an.mc.N, 10000);
  assert.ok(an.mc.agree.x1 < 0.05, `DC vs MC disagreement ${an.mc.agree.x1}`);
  assert.ok(rep.dq.score > 0 && rep.dq.unavailable.length);
  assert.ok(['value', 'nobet', 'noodds'].includes(rep.summary.verdict.key));
  assert.ok(get('1x2_H').price && get('1x2_H').price.mktP != null);
  assert.ok(ctx.referee && ctx.referee.n > 10);
  assert.ok(offlineAnswer('Dlaczego over 2.5?', ctx, an, rep.summary).includes('Oczekiwane gole'));
});

test('asian handicap: -0.5 equals home win, push accounting on whole lines', () => {
  const ctx = buildContext(ms, 'Team C', 'Team D', { refTs: NOW, div: 'E0' });
  const an = fullReport(ctx).analysis;
  const ah = an.markets.find((x) => x.id === 'ah_-0.5_H');
  assert.ok(Math.abs(ah.p - an.main.pH) < 1e-3);
  const ah1 = an.markets.find((x) => x.id === 'ah_-1_H');
  assert.ok(ah1.ah.push > 0 && ah1.scale < 1);
});

test('team name matching', () => {
  assert.ok(teamSimilarity('Man United', 'Manchester United FC') > 0.85);
  assert.equal(bestTeamMatch("Nott'm Forest", ['Nottingham Forest FC', 'Norwich City FC']), 'Nottingham Forest FC');
  assert.equal(bestTeamMatch('Wolves', ['Wolverhampton Wanderers FC', 'West Ham United FC']), 'Wolverhampton Wanderers FC');
  assert.equal(bestTeamMatch('Arsenal', ['Chelsea FC', 'Aston Villa FC']), null);
});

test('no-vig and unknown team error', () => {
  const q = noVig([2, 3.5, 4]);
  assert.ok(Math.abs(q.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.throws(() => buildContext(ms, 'Nonexistent FC', 'Team A', { refTs: NOW }), /Brak drużyny/);
});

test('walk-forward backtest runs and beats a naive baseline', () => {
  const bt = backtest(ms, { now: NOW });
  assert.ok(bt.ok, bt.reason);
  assert.ok(bt.n > 100);
  assert.ok(bt.model.brier < 0.667, `brier ${bt.model.brier}`); // uniform 1/3 baseline = 0.667
  assert.ok(bt.calibration.home.length > 2);
});

test('headline classification', () => {
  assert.equal(classifyHeadline('Saka ruled out for three weeks with hamstring injury').key, 'injury');
  assert.equal(classifyHeadline('Lewandowski zawieszony po czerwonej kartce').key, 'suspension');
});

import { settle } from '../engine/index.js';
test('settlement of markets', () => {
  const r = { hg: 2, ag: 1, hthg: 0, htag: 1, c: [6, 3], y: [2, 1], r: [0, 1], s: [14, 8], st: [5, 3], f: [10, 12] };
  assert.equal(settle('1x2_H', r), 'W');
  assert.equal(settle('ah_-1_H', r), 'P');
  assert.equal(settle('ah_-0.75_H', r), 'HW');
  assert.equal(settle('ah_-1.25_H', r), 'HL');
  assert.equal(settle('ah_-1_A', r), 'P'); assert.equal(settle('ah_1_A', r), 'L');
  assert.equal(settle('cs_2:1', r), 'W');
  assert.equal(settle('cs_H', r), 'L');
  assert.equal(settle('htft_21', r), 'W');
  assert.equal(settle('cb_H', r), 'W');
  assert.equal(settle('c_tot_8.5_O', r), 'W');
  assert.equal(settle('k_tot_3.5_O', r), 'W');
  assert.equal(settle('c_hc_-2.5_H', r), 'W');
  assert.equal(settle('tg_2–3', r), 'W');
  assert.equal(settle('o_tot_2.5_O', r), null);
  assert.equal(settle('red_Y', r), 'W');
});

import { fixtureLegs, buildCoupons, couponStats } from '../engine/index.js';
test('coupon legs and generator', () => {
  const ctx = buildContext(ms, 'Team B', 'Team M', { refTs: NOW, div: 'E0' });
  const fx = { id: 'E0|x|B|M', league: 'E0', leagueName: 'PL', date: '2026-12-05', ts: NOW + 3 * 86400000 };
  const legs = fixtureLegs(ctx, fx, ms[3].odds);
  assert.ok(legs.length > 5);
  for (const l of legs) { assert.ok(l.pUse >= 0.2 && l.pUse <= 0.95); assert.ok(l.pUse >= 0.5 || l.pMkt != null || l.pXg != null); assert.ok(l.minOdds >= l.fair); }
  const ctx2 = buildContext(ms, 'Team C', 'Team R', { refTs: NOW, div: 'E0' });
  const legs2 = fixtureLegs(ctx2, { ...fx, id: 'E0|y|C|R', ts: NOW + 4 * 86400000 }, null);
  const ctx3 = buildContext(ms, 'Team D', 'Team S', { refTs: NOW, div: 'E0' });
  const legs3 = fixtureLegs(ctx3, { ...fx, id: 'E0|z|D|S', ts: NOW + 5 * 86400000 }, null);
  const all = [...legs, ...legs2, ...legs3];
  const cps = buildCoupons(all, 'boost', { now: NOW });
  assert.ok(cps.length >= 1);
  for (const c of cps) { assert.equal(new Set(c.legs.map((l) => l.matchId)).size, c.legs.length); assert.ok(Math.abs(c.p - c.legs.reduce((s, l) => s * l.pUse, 1)) < 1e-3); }
  const st = couponStats([{ ...legs[0], userOdds: 1.5 }, { ...legs2[0], userOdds: 1.4 }]);
  assert.ok(st.odds === 2.1 && st.ev != null);
});

import { buildTargetCoupons } from '../engine/index.js';
test('target-odds coupons hit the requested price', () => {
  const legs = [];
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((h, i) => {
    const a = ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'][i];
    const ctx = buildContext(ms, `Team ${h}`, `Team ${a}`, { refTs: NOW, div: 'E0' });
    legs.push(...fixtureLegs(ctx, { id: `m${i}`, league: 'E0', ts: NOW + (i + 1) * 86400000 }, ms[i].odds));
  });
  for (const T of [5, 20, 50]) {
    const cs = buildTargetCoupons(legs, T, { now: NOW });
    assert.ok(cs.length >= 1, `no coupon for x${T}`);
    for (const c of cs) {
      assert.ok(c.price >= T * 0.8 && c.price <= T * 1.3, `price ${c.price} for x${T}`);
      assert.equal(new Set(c.legs.map((l) => l.matchId)).size, c.legs.length);
    }
  }
});

import { liveProbs } from '../engine/index.js';
test('in-play probabilities', () => {
  const a = liveProbs({ lam: [1.5, 1.1], half: { sH: 0.44, sA: 0.44 }, minute: 80, score: [1, 0] });
  assert.ok(a.pH > 0.8 && Math.abs(a.pH + a.pD + a.pA - 1) < 1e-3);
  const b = liveProbs({ lam: [1.5, 1.1], half: null, minute: 0, score: [0, 0] });
  assert.ok(b.over[2.5] > 0.3 && b.over[2.5] < 0.7);
  const c = liveProbs({ lam: [1.5, 1.1], half: null, minute: 30, score: [0, 0], red: [1, 0] });
  const d = liveProbs({ lam: [1.5, 1.1], half: null, minute: 30, score: [0, 0] });
  assert.ok(c.pH < d.pH);
});

test('Champions League: cross-league merge puts both leagues on one scale', async () => {
  const { mergeFits } = await import('../engine/cross.js');
  const { fitAll } = await import('../engine/model.js');
  const { analyze } = await import('../engine/markets.js');
  const A = parseLeagueCSV(L.csv, 'E0');
  const L2 = synthLeague({ now: NOW, seed: 99 });
  const B = parseLeagueCSV(L2.csv.replace(/Team /g, 'Club '), 'N1').map((m) => ({ ...m, div: 'N1' }));
  const FA = fitAll(A, NOW), FB = fitAll(B, NOW);
  const h = A.find((m) => m.played).home, a = B.find((m) => m.played).away;
  const F = mergeFits(FA, FB, 'E0', 'N1');
  const ctx = buildContext(A.concat(B), h, a, { refTs: NOW, div: 'CL', fits: F });
  const raw = buildContext(A.concat(B), h, a, { refTs: NOW, div: 'CL', fits: mergeFits(FA, FB, 'E0', 'E0') });
  // the Premier League side gets a boost relative to an Eredivisie opponent
  assert.ok(ctx.inputs.lam[0] / ctx.inputs.lam[1] > (FA.R.g.att[h] * FA.R.g.muH) / (FB.R.g.att[a] * FA.R.g.muA) * 0.9);
  assert.ok(Number.isFinite(ctx.inputs.lam[0]) && Number.isFinite(ctx.inputs.lam[1]));
  const an = analyze(ctx, {});
  assert.ok(Math.abs(an.main.pH + an.main.pD + an.main.pA - 1) < 1e-6);
  assert.ok(raw.inputs.lam[0] > 0);
  // same-league tie is unchanged
  const same = mergeFits(FA, FA, 'E0', 'E0');
  assert.equal(same.R.g, FA.R.g);
});
