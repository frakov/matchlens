// GET /api/fixtures?days=7[&league=E0]
// Upcoming fixtures (football-data.co.uk + optional football-data.org) with a quick
// model prediction and edge vs. market odds for each.
import { send, fail, q, rateLimit } from './_lib/http.js';
import { loadFdFixtures, loadFdorgSchedule } from './_lib/sources.js';
import { leagueFits, teamsOf } from './_lib/league.js';
import { quickPredict } from '../engine/quick.js';
import { LEAGUES, leagueLabel } from '../engine/leagues.js';
import { bestTeamMatch, teamSimilarity } from '../engine/util.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'fx', max: 60 })) return;
  try {
    const { days: d = '7', league } = q(req);
    const days = Math.min(14, Math.max(1, Number(d) || 7));
    if (league && !LEAGUES[league]) return send(res, 400, { error: 'Nieznana liga.' });
    const [fd, org] = await Promise.all([loadFdFixtures(), loadFdorgSchedule(days).catch((e) => ({ fixtures: [], error: e.message, configured: true }))]);
    const now = Date.now();
    const lo = now - 2.5 * 3600000, hi = now + days * 86400000;
    let list = fd.fixtures.filter((f) => f.ts >= lo && f.ts <= hi).map((f) => ({ ...f, odds: f.odds }));
    for (const o of org.fixtures || []) {
      if (o.ts < lo || o.ts > hi) continue;
      const dup = list.find((f) => f.div === o.div && Math.abs(f.ts - o.ts) < 36 * 3600000 && teamSimilarity(f.home, o.home) > 0.7 && teamSimilarity(f.away, o.away) > 0.7);
      if (dup) { dup.ref ||= o.ref; dup.ts = o.ts; } else list.push({ ...o, odds: null });
    }
    if (league) list = list.filter((f) => f.div === league);
    const codes = [...new Set(list.map((f) => f.div))];
    const fits = {};
    const errors = {};
    for (let i = 0; i < codes.length; i += 6) {
      await Promise.all(codes.slice(i, i + 6).map(async (c) => {
        try { fits[c] = await leagueFits(c); } catch (e) { errors[c] = e.message; }
      }));
    }
    const out = list.map((f) => {
      const L = fits[f.div];
      let home = f.home, away = f.away, pred = null, analyzable = false;
      if (L) {
        const teams = teamsOf(L.data.matches);
        home = teams.includes(f.home) ? f.home : bestTeamMatch(f.home, teams) || f.home;
        away = teams.includes(f.away) ? f.away : bestTeamMatch(f.away, teams) || f.away;
        if (L.F.R.g?.n[home] != null && L.F.R.g?.n[away] != null) {
          analyzable = true;
          try { pred = quickPredict(L.F, home, away, f.odds); } catch { pred = null; }
        }
      }
      return { id: `${f.div}|${f.date}|${home}|${away}`, league: f.div, leagueName: leagueLabel(f.div), date: f.date, ts: f.ts, home, away, ref: f.ref || null, src: f.src, hasOdds: !!f.odds, odds: f.odds ? { x12: f.odds.x12, ou25: f.odds.ou25, ah: f.odds.ah } : null, analyzable, pred };
    }).sort((a, b) => a.ts - b.ts);
    send(res, 200, {
      fixtures: out, count: out.length, leagues: codes.map((c) => ({ code: c, name: leagueLabel(c), ok: !!fits[c], error: errors[c] || null })),
      sources: { footballDataCoUk: fd.meta, footballDataOrg: org.configured ? (org.error ? { error: org.error } : { ok: true }) : { configured: false } },
      generatedAt: now, window: { from: lo, to: hi },
    }, { sMaxAge: 600 });
  } catch (e) {
    fail(res, e);
  }
}
