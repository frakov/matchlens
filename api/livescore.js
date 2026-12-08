// GET /api/livescore?league=E0&home=..&away=..&date=YYYY-MM-DD
// Live/final score, minute and events. Premier League: official FPL fixtures feed
// (goals, assists, cards – no key). Other leagues: football-data.org (key),
// fallback The Odds API scores (key).
import { send, fail, q, vLeague, vTeam, vDate, rateLimit, cached, env, fetchJSON } from './_lib/http.js';
import { loadFplAvailability } from './_lib/sources.js';
import { LEAGUES, COMPS } from '../engine/leagues.js';
import { teamSimilarity, bestTeamMatch } from '../engine/util.js';

const near = (a, b) => Math.abs(a - b) < 36 * 3600000;

async function fpl(home, away, ts) {
  const [boot, fixtures] = await Promise.all([
    cached('fpl:boot-raw', 30 * 60000, async () => (await fetchJSON(env('FPL_URL') || 'https://fantasy.premierleague.com/api/bootstrap-static/', { timeout: 20000, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'application/json' } })).json),
    cached('fpl:fixtures', 30000, async () => (await fetchJSON(env('FPL_FIXTURES_URL') || 'https://fantasy.premierleague.com/api/fixtures/', { timeout: 15000, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'application/json' } })).json),
  ]);
  const teams = Object.fromEntries((boot.teams || []).map((t) => [t.id, t.name]));
  const sim = (id, n) => teamSimilarity(teams[id], n);
  const players = Object.fromEntries((boot.elements || []).map((e) => [e.id, e.web_name]));
  const fx = (fixtures || []).find((f) => near(Date.parse(f.kickoff_time), ts) && sim(f.team_h, home) > 0.7 && sim(f.team_a, away) > 0.7);
  if (!fx) return { miss: `brak meczu w danych (${(fixtures || []).length} meczów w terminarzu FPL)` };
  const events = [];
  const TYPES = { goals_scored: 'gol', own_goals: 'samobój', assists: 'asysta', yellow_cards: 'żółta kartka', red_cards: 'czerwona kartka', penalties_missed: 'niewykorzystany karny', penalties_saved: 'obroniony karny' };
  let red = [0, 0];
  for (const st of fx.stats || []) {
    if (!TYPES[st.identifier]) continue;
    for (const [side, list] of [['H', st.h || []], ['A', st.a || []]]) for (const x of list) {
      events.push({ team: side, type: TYPES[st.identifier], player: players[x.element] || '?', count: x.value });
      if (st.identifier === 'red_cards') red[side === 'H' ? 0 : 1] += x.value;
    }
  }
  const status = fx.finished || fx.finished_provisional ? 'ft' : fx.started ? 'live' : 'scheduled';
  return { status, minute: fx.started ? fx.minutes : null, score: fx.started ? [fx.team_h_score ?? 0, fx.team_a_score ?? 0] : null, ht: null, events, red, source: 'Fantasy Premier League (oficjalne dane PL)' };
}

async function fdorg(home, away, date, ts) {
  const key = env('FOOTBALL_DATA_ORG_KEY');
  if (!key) return { miss: 'brak klucza' };
  const d0 = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10), d1 = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  const list = await cached(`fdorg:days:${date}`, 45000, async () => (await fetchJSON(`https://api.football-data.org/v4/matches?dateFrom=${d0}&dateTo=${d1}`, { headers: { 'X-Auth-Token': key } })).json.matches || []);
  const m = list.find((x) => near(Date.parse(x.utcDate), ts) && teamSimilarity(x.homeTeam?.shortName || x.homeTeam?.name, home) > 0.7 && teamSimilarity(x.awayTeam?.shortName || x.awayTeam?.name, away) > 0.7)
    || list.find((x) => teamSimilarity(x.homeTeam?.name, home) > 0.75 && teamSimilarity(x.awayTeam?.name, away) > 0.75);
  if (!m) return { miss: `brak meczu w danych (${list.length} meczów)` };
  const S = { IN_PLAY: 'live', PAUSED: 'ht', FINISHED: 'ft', AWARDED: 'ft', SCHEDULED: 'scheduled', TIMED: 'scheduled', POSTPONED: 'postponed', SUSPENDED: 'suspended', CANCELLED: 'cancelled' };
  const ft = m.score?.fullTime || {}, ht = m.score?.halfTime || {};
  const status = S[m.status] || 'scheduled';
  return { status, minute: m.minute ?? null, score: ft.home != null ? [ft.home, ft.away] : status === 'live' || status === 'ht' ? [0, 0] : null, ht: ht.home != null ? [ht.home, ht.away] : null, events: [], red: [0, 0], source: 'football-data.org' };
}

async function oddsScores(league, home, away, ts) {
  const key = env('ODDS_API_KEY'), sport = COMPS[league]?.odds;
  if (!key || !sport) return { miss: 'brak klucza' };
  const list = await cached(`odds:scores:${sport}`, 180000, async () => (await fetchJSON(`https://api.the-odds-api.com/v4/sports/${sport}/scores?daysFrom=1&apiKey=${encodeURIComponent(key)}`)).json || []);
  const e = list.find((x) => near(Date.parse(x.commence_time), ts) && teamSimilarity(x.home_team, home) > 0.7 && teamSimilarity(x.away_team, away) > 0.7);
  if (!e) return { miss: 'brak meczu w danych' };
  const sc = (n) => Number(e.scores?.find((s) => s.name === n)?.score ?? 0);
  const started = !!e.scores;
  return { status: e.completed ? 'ft' : started ? 'live' : 'scheduled', minute: null, score: started ? [sc(e.home_team), sc(e.away_team)] : null, ht: null, events: [], red: [0, 0], source: 'The Odds API' };
}

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'ls', max: 120 })) return;
  try {
    const p = q(req);
    const league = vLeague(p.league), home = vTeam(p.home), away = vTeam(p.away), date = vDate(p.date, true);
    const ts = Number(p.ts) || Date.parse(`${date}T15:00:00Z`);
    const errors = [], trace = [];
    const srcs = [league === 'E0' ? ['FPL', () => fpl(home, away, ts)] : null, ['football-data.org', () => fdorg(home, away, date, ts)], ['The Odds API', () => oddsScores(league, home, away, ts)]].filter(Boolean);
    let out = null;
    for (const [name, fn] of srcs) {
      try {
        const r = await fn();
        if (!r || r.miss) { trace.push(`${name}: ${r?.miss || 'brak danych'}`); continue; }
        trace.push(`${name}: ${r.status}`);
        if (!out || ['live', 'ht', 'ft'].includes(r.status)) out = r;
        if (['live', 'ht', 'ft'].includes(r.status)) break;
      } catch (e) { errors.push(`${name}: ${e.message}`); trace.push(`${name}: błąd`); }
    }
    send(res, 200, { ...(out || { status: 'unknown', score: null, events: [] }), errors, trace, fetchedAt: Date.now() }, { sMaxAge: 25 });
  } catch (e) {
    fail(res, e);
  }
}
