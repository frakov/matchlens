// GET /api/backtest?league=E0 – walk-forward evaluation on real results.
import { send, fail, q, vLeague, rateLimit, cached } from './_lib/http.js';
import { loadLeague } from './_lib/sources.js';
import { backtest } from '../engine/backtest.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'bt', max: 20 })) return;
  try {
    const league = vLeague(q(req).league);
    const data = await loadLeague(league);
    const bt = await cached(`bt:${league}:${data.fetchedAt}`, 6 * 3600000, async () => backtest(data.matches, { now: Date.now() }));
    send(res, 200, { league, ...bt, generatedAt: Date.now() }, { sMaxAge: 3600 });
  } catch (e) {
    fail(res, e);
  }
}
