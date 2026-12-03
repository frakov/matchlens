// GET /api/match?league=E0&home=Arsenal&away=Chelsea[&date=2026-12-06]
// Full pre-match context (ratings, expected values, form, H2H, profiles...).
// For a match that has already been played, the context is rebuilt with data
// available BEFORE kickoff and the actual result is attached (post-match module).
import { send, fail, q, vLeague, vTeam, vDate, rateLimit } from './_lib/http.js';
import { loadFdFixtures } from './_lib/sources.js';
import { leagueFits, teamsOf } from './_lib/league.js';
import { buildContext, resolveTeam } from '../engine/model.js';
import { teamSimilarity } from '../engine/util.js';
import { leagueLabel } from '../engine/leagues.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'match', max: 90 })) return;
  try {
    const p = q(req);
    const league = vLeague(p.league), homeIn = vTeam(p.home), awayIn = vTeam(p.away), date = vDate(p.date);
    const { data, F } = await leagueFits(league);
    const ms = data.matches;
    const home = resolveTeam(homeIn, ms), away = resolveTeam(awayIn, ms);
    if (!home || !away) return send(res, 404, { error: `Nie znaleziono drużyny „${!home ? homeIn : awayIn}” w danych ligi ${leagueLabel(league)}.`, teams: teamsOf(ms) });

    const sameDay = (m) => !date || Math.abs(Date.parse(m.date) - Date.parse(date)) <= 2 * 86400000;
    const played = ms.filter((m) => m.played && m.home === home && m.away === away && sameDay(m)).sort((a, b) => b.ts - a.ts);
    const result = date ? played[0] || null : null;
    let fixture = null;
    if (!result) {
      const fx = await loadFdFixtures().catch(() => ({ fixtures: [] }));
      fixture = fx.fixtures.filter((f) => f.div === league && teamSimilarity(f.home, home) > 0.8 && teamSimilarity(f.away, away) > 0.8 && sameDay(f)).sort((a, b) => a.ts - b.ts)[0] || null;
    }
    const kickoff = result?.ts || fixture?.ts || (date ? Date.parse(`${date}T15:00:00Z`) : null);
    const refTs = result ? result.ts : Date.now();
    const ctx = buildContext(ms, home, away, { refTs, div: league, referee: result?.ref || fixture?.ref || p.ref || null, fits: result ? undefined : F });
    send(res, 200, {
      ctx,
      fixture: { league, leagueName: leagueLabel(league), date: result?.date || fixture?.date || date, ts: kickoff, home, away, ref: result?.ref || fixture?.ref || null, status: result ? 'played' : kickoff && kickoff < Date.now() - 2.5 * 3600000 ? 'awaiting-result' : 'upcoming', src: fixture?.src || (result ? 'football-data.co.uk' : null) },
      oddsFd: result ? result.odds : fixture?.odds || null,
      oddsFdClosing: result ? result.close : null,
      result: result ? { hg: result.hg, ag: result.ag, hthg: result.hthg, htag: result.htag, xg: result.xg, s: result.s, st: result.st, c: result.c, f: result.f, y: result.y, r: result.r, o: result.o, ref: result.ref } : null,
      teams: teamsOf(ms.filter((m) => m.ts > Date.now() - 300 * 86400000)),
      sources: data.sources.map((s) => ({ url: s.url, rows: s.rows, lastModified: s.lastModified, error: s.error })),
      fetchedAt: data.fetchedAt, generatedAt: Date.now(),
    }, { sMaxAge: 300 });
  } catch (e) {
    fail(res, e);
  }
}
