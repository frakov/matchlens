// GET /api/match?league=E0&home=Arsenal&away=Chelsea[&date=2026-12-06]
// Full pre-match context (ratings, expected values, form, H2H, profiles...).
// For a match that has already been played, the context is rebuilt with data
// available BEFORE kickoff and the actual result is attached (post-match module).
import { send, fail, q, vLeague, vTeam, vDate, rateLimit } from './_lib/http.js';
import { loadFdFixtures, loadFdorgSchedule } from './_lib/sources.js';
import { leagueFits, teamsOf, cupFits } from './_lib/league.js';
import { buildContext, resolveTeam, standings, seasonStartTs } from '../engine/model.js';
import { teamSimilarity } from '../engine/util.js';
import { leagueLabel, COMPS } from '../engine/leagues.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'match', max: 90 })) return;
  try {
    const p = q(req);
    const league = vLeague(p.league), homeIn = vTeam(p.home), awayIn = vTeam(p.away), date = vDate(p.date);
    if (COMPS[league]?.cup) return cupMatch(res, league, homeIn, awayIn, date, p);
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

// European cup tie: both teams rated from their domestic leagues (engine/cross.js).
async function cupMatch(res, league, homeIn, awayIn, date, p) {
  const C = await cupFits(homeIn, awayIn);
  if (!C.F) return send(res, 404, { error: `Brak danych ligowych drużyny „${C.missing}”. Liga Mistrzów jest analizowana tylko dla drużyn z obsługiwanych lig krajowych.` });
  const { home, away } = C;
  const org = await loadFdorgSchedule(10).catch(() => ({ fixtures: [] }));
  const sameDay = (f) => !date || Math.abs(Date.parse(f.date) - Date.parse(date)) <= 2 * 86400000;
  const fixture = (org.fixtures || []).find((f) => f.div === league && teamSimilarity(f.home, home) > 0.75 && teamSimilarity(f.away, away) > 0.75 && sameDay(f)) || null;
  const kickoff = fixture?.ts || (date ? Date.parse(`${date}T20:00:00Z`) : null);
  const now = Date.now();
  const ctx = buildContext(C.matches, home, away, { refTs: now, div: league, referee: fixture?.ref || p.ref || null, fits: C.F });
  // league positions from each team's own domestic table
  const pos = (team, div) => {
    const season = C.matches.filter((m) => m.div === div && m.played && m.ts >= seasonStartTs(now));
    const row = standings(season).find((r) => r.team === team);
    return row ? { ...row, league: leagueLabel(div).split(' · ').pop() } : null;
  };
  ctx.table = [];
  ctx.tablePos = { home: pos(home, C.divs[0]), away: pos(away, C.divs[1]) };
  ctx.cross = { divs: C.divs, labels: C.divs.map((d) => leagueLabel(d)), delta: C.F.cross.delta };
  send(res, 200, {
    ctx,
    fixture: { league, leagueName: leagueLabel(league), date: fixture?.date || date, ts: kickoff, home, away, ref: fixture?.ref || null, status: kickoff && kickoff < now - 2.5 * 3600000 ? 'awaiting-result' : 'upcoming', src: fixture ? 'football-data.org' : null },
    oddsFd: null, oddsFdClosing: null, result: null,
    teams: [home, away],
    sources: C.data.sources.map((s) => ({ url: s.url, rows: s.rows, lastModified: s.lastModified, error: s.error })),
    fetchedAt: C.data.fetchedAt, generatedAt: now,
  }, { sMaxAge: 300 });
}
