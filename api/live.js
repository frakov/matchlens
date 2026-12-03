// GET /api/live?league=E0&home=Arsenal&away=Chelsea&date=2026-12-06&ts=...
// Fast-changing inputs: live odds (The Odds API), lineups/injuries/referee/venue
// (API-Football), weather (Open-Meteo). Every block reports its own availability.
import { send, fail, q, vLeague, vTeam, vDate, rateLimit } from './_lib/http.js';
import { loadOddsApi, oddsForMatch, loadLineupsInjuries, loadWeather, integrations, loadFplAvailability } from './_lib/sources.js';
import { bestTeamMatch } from '../engine/util.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'live', max: 90 })) return;
  try {
    const p = q(req);
    const league = vLeague(p.league), home = vTeam(p.home), away = vTeam(p.away), date = vDate(p.date, true);
    const ts = Number(p.ts) || Date.parse(`${date}T15:00:00Z`);
    const [oddsData, lu] = await Promise.all([
      loadOddsApi(league).catch((e) => ({ configured: true, error: e.message })),
      loadLineupsInjuries(league, date, home, away, ts).catch((e) => ({ configured: true, error: e.message })),
    ]);
    const odds = oddsData.configured === false ? { configured: false } : oddsData.error ? { configured: true, error: oddsData.error } : { configured: true, ...(oddsForMatch(oddsData, home, away, ts) || { notFound: true }), fetchedAt: oddsData.fetchedAt, remaining: oddsData.remaining ?? null };
    let fpl = null;
    if (league === 'E0') {
      try {
        const f = await loadFplAvailability();
        const names = Object.keys(f.teams);
        const h = bestTeamMatch(home, names, 0.6), a = bestTeamMatch(away, names, 0.6);
        fpl = { home: h ? f.teams[h] : null, away: a ? f.teams[a] : null, homeName: h, awayName: a, fetchedAt: f.fetchedAt, source: 'Fantasy Premier League (oficjalne dane PL)' };
      } catch (e) { fpl = { error: e.message }; }
    }
    let weather = null;
    const city = lu?.venue?.city;
    if (city) weather = await loadWeather(city, ts).catch(() => null);
    send(res, 200, { odds, lineups: lu, fpl, weather, integrations: integrations(), generatedAt: Date.now() }, { sMaxAge: 120 });
  } catch (e) {
    fail(res, e);
  }
}
