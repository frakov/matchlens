// GET /api/results?league=E0&since=2026-11-01 – played matches with stats and closing
// odds; used by the client to grade its stored predictions (post-match + tracking).
import { send, fail, q, vLeague, vDate, rateLimit } from './_lib/http.js';
import { loadLeague } from './_lib/sources.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'res', max: 60 })) return;
  try {
    const p = q(req);
    const league = vLeague(p.league), since = vDate(p.since) || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const data = await loadLeague(league);
    const out = data.matches.filter((m) => m.played && m.date >= since).map((m) => ({ id: m.id, date: m.date, home: m.home, away: m.away, hg: m.hg, ag: m.ag, hthg: m.hthg, htag: m.htag, xg: m.xg, s: m.s, st: m.st, c: m.c, f: m.f, y: m.y, r: m.r, close: m.close }));
    send(res, 200, { league, since, results: out, fetchedAt: data.fetchedAt }, { sMaxAge: 1800 });
  } catch (e) {
    fail(res, e);
  }
}
