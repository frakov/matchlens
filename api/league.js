// GET /api/league?league=E0 – standings, team statistics table, ratings, coverage.
import { send, fail, q, vLeague, rateLimit } from './_lib/http.js';
import { leagueFits } from './_lib/league.js';
import { coverage, seasonStartTs } from '../engine/model.js';
import { leagueLabel, LEAGUES } from '../engine/leagues.js';
import { round, mean } from '../engine/util.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'league', max: 60 })) return;
  try {
    const league = vLeague(q(req).league);
    const { data, F } = await leagueFits(league);
    const now = Date.now();
    const season = data.matches.filter((m) => m.played && m.ts >= seasonStartTs(now));
    const T = {};
    const row = (t) => (T[t] ||= { team: t, P: 0, W: 0, D: 0, L: 0, GF: 0, GA: 0, Pts: 0, xGF: [], xGA: [], S: [], SA: [], ST: [], C: [], CA: [], K: [], F: [], form: [] });
    for (const m of season) {
      for (const [t, i] of [[m.home, 0], [m.away, 1]]) {
        const r = row(t), j = 1 - i, gf = i ? m.ag : m.hg, ga = i ? m.hg : m.ag;
        r.P++; r.GF += gf; r.GA += ga;
        const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
        r[res]++; r.Pts += res === 'W' ? 3 : res === 'D' ? 1 : 0; r.form.push({ ts: m.ts, res });
        if (m.xg) { r.xGF.push(m.xg[i]); r.xGA.push(m.xg[j]); }
        if (m.s) { r.S.push(m.s[i]); r.SA.push(m.s[j]); }
        if (m.st) r.ST.push(m.st[i]);
        if (m.c) { r.C.push(m.c[i]); r.CA.push(m.c[j]); }
        if (m.y) r.K.push(m.y[i] + (m.r ? m.r[i] : 0));
        if (m.f) r.F.push(m.f[i]);
      }
    }
    const av = (a) => (a.length ? round(mean(a), 2) : null);
    const table = Object.values(T).map((r) => ({
      team: r.team, P: r.P, W: r.W, D: r.D, L: r.L, GF: r.GF, GA: r.GA, GD: r.GF - r.GA, Pts: r.Pts,
      xGF: av(r.xGF), xGA: av(r.xGA), shots: av(r.S), shotsA: av(r.SA), sot: av(r.ST), corners: av(r.C), cornersA: av(r.CA), cards: av(r.K), fouls: av(r.F),
      form: r.form.sort((a, b) => b.ts - a.ts).slice(0, 5).map((x) => x.res),
      att: F.R.g?.att[r.team] != null ? round(F.R.g.att[r.team], 3) : null, def: F.R.g?.def[r.team] != null ? round(F.R.g.def[r.team], 3) : null,
    })).sort((a, b) => b.Pts - a.Pts || b.GD - a.GD || b.GF - a.GF);
    table.forEach((r, i) => (r.pos = i + 1));
    const tot = season.map((m) => m.hg + m.ag);
    const recent = season.slice(-12).reverse().map((m) => ({ date: m.date, home: m.home, away: m.away, hg: m.hg, ag: m.ag }));
    send(res, 200, {
      league, name: leagueLabel(league), meta: LEAGUES[league], table, recent,
      averages: {
        matches: season.length, goals: av(tot), homeWin: season.length ? round(season.filter((m) => m.hg > m.ag).length / season.length, 3) : null,
        draw: season.length ? round(season.filter((m) => m.hg === m.ag).length / season.length, 3) : null,
        o25: season.length ? round(tot.filter((x) => x > 2.5).length / season.length, 3) : null,
        btts: season.length ? round(season.filter((m) => m.hg > 0 && m.ag > 0).length / season.length, 3) : null,
        corners: av(season.filter((m) => m.c).map((m) => m.c[0] + m.c[1])), cards: av(season.filter((m) => m.y).map((m) => m.y[0] + m.y[1] + (m.r ? m.r[0] + m.r[1] : 0))),
        shots: av(season.filter((m) => m.s).map((m) => m.s[0] + m.s[1])), xg: av(season.filter((m) => m.xg).map((m) => m.xg[0] + m.xg[1])),
      },
      model: { rho: F.rho, homeAdv: F.R.g ? round(F.R.g.muH / F.R.g.muA, 3) : null, muH: F.R.g ? round(F.R.g.muH, 3) : null, muA: F.R.g ? round(F.R.g.muA, 3) : null, statsModelled: Object.keys(F.R).filter((k) => F.R[k]) },
      coverage: coverage(season), sources: data.sources, fetchedAt: data.fetchedAt,
    }, { sMaxAge: 1800 });
  } catch (e) {
    fail(res, e);
  }
}
