// GET /api/news?team=Arsenal[&league=E0]  – headlines (Google News RSS), auto-classified.
import { send, fail, q, vTeam, rateLimit } from './_lib/http.js';
import { loadNews } from './_lib/sources.js';
import { enrichNews } from '../engine/news.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'news', max: 60 })) return;
  try {
    const p = q(req);
    const team = vTeam(p.team);
    const lang = p.league === 'POL' ? 'pl' : 'en';
    const n = await loadNews(team, lang);
    send(res, 200, { team, query: n.query, items: enrichNews(n.items, team), fetchedAt: n.fetchedAt, source: 'Google News RSS', note: 'Nagłówki są niezweryfikowane. Klasyfikacja automatyczna (słowa kluczowe). Nie wpływają na model bez Twojej korekty.' }, { sMaxAge: 900 });
  } catch (e) {
    fail(res, e);
  }
}
