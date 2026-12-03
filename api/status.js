// GET /api/status – which integrations are configured (never returns key values).
// GET /api/status?check=1 – live connectivity test of every source with exact errors.
import { send, q, env, fetchText, fetchJSON, rateLimit } from './_lib/http.js';
import { integrations, askGemini } from './_lib/sources.js';
import { LEAGUES } from '../engine/leagues.js';
import { parseCSV } from '../engine/data.js';
import { seasonCode } from '../engine/util.js';

async function probe(fn) {
  const t = Date.now();
  try { const info = await fn(); return { ok: true, ms: Date.now() - t, info }; }
  catch (e) { return { ok: false, ms: Date.now() - t, error: e.message }; }
}

export default async function handler(req, res) {
  if (!q(req).check && !rateLimit(req, res, { key: 'st', max: 60 })) return;
  const base = { app: 'MatchLens', version: '0.6.0', integrations: integrations(), leagues: Object.entries(LEAGUES).map(([code, l]) => ({ code, ...l })), time: Date.now() };
  if (!q(req).check) return send(res, 200, base, { sMaxAge: 60 });
  if (!rateLimit(req, res, { key: 'chk', max: 6 })) return;
  const FD = env('FD_BASE') || 'https://www.football-data.co.uk';
  const now = new Date();
  const checks = {};
  const jobs = {
    footballDataCoUk: () => probe(async () => {
      const { text } = await fetchText(`${FD}/fixtures.csv`);
      const rows = parseCSV(text);
      const dates = rows.map((r) => r.Date).filter(Boolean);
      const { text: t2 } = await fetchText(`${FD}/mmz4281/${seasonCode(now)}/E0.csv`);
      return `fixtures.csv: ${rows.length} meczów (${dates[0] || '—'} → ${dates[dates.length - 1] || '—'}); Premier League sezon: ${parseCSV(t2).length} meczów`;
    }),
    footballDataOrg: () => env('FOOTBALL_DATA_ORG_KEY') ? probe(async () => {
      const from = now.toISOString().slice(0, 10), to = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
      const { json } = await fetchJSON(`https://api.football-data.org/v4/matches?dateFrom=${from}&dateTo=${to}`, { headers: { 'X-Auth-Token': env('FOOTBALL_DATA_ORG_KEY') } });
      return `${(json.matches || []).length} meczów w 10 dniach`;
    }) : null,
    oddsApi: () => env('ODDS_API_KEY') ? probe(async () => {
      const { json, headers } = await fetchJSON(`https://api.the-odds-api.com/v4/sports?apiKey=${encodeURIComponent(env('ODDS_API_KEY'))}`);
      return `${(json || []).length} dyscyplin, pozostało zapytań: ${headers.get('x-requests-remaining') ?? '?'}`;
    }) : null,
    gemini: () => env('GEMINI_API_KEY') ? probe(async () => {
      const r = await askGemini('Odpowiedz jednym słowem: OK', { test: true }, { search: false });
      return `${r.model}: „${r.text.slice(0, 40)}”`;
    }) : null,
    fpl: () => probe(async () => {
      const { json } = await fetchJSON(env('FPL_URL') || 'https://fantasy.premierleague.com/api/bootstrap-static/', { timeout: 20000 });
      return `${(json.teams || []).length} drużyn, ${(json.elements || []).length} zawodników`;
    }),
    googleNews: () => probe(async () => {
      const { text } = await fetchText('https://news.google.com/rss/search?q=%22Arsenal%22%20football&hl=en-GB&gl=GB&ceid=GB:en');
      return `${(text.match(/<item>/g) || []).length} nagłówków`;
    }),
  };
  await Promise.all(Object.entries(jobs).map(async ([k, fn]) => { const p = fn(); checks[k] = p ? await p : { skipped: true }; }));
  send(res, 200, { ...base, checks, checkedAt: Date.now() });
}
