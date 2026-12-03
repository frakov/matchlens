// POST /api/ask { question, context } – AI Analyst (Claude). Returns 501 when no key:
// the client then uses the deterministic offline analyst.
import { send, fail, readBody, rateLimit, bad } from './_lib/http.js';
import { askClaude } from './_lib/sources.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Użyj POST.' });
  if (!rateLimit(req, res, { key: 'ask', max: 12 })) return;
  try {
    const body = await readBody(req);
    const question = String(body.question || '').trim().slice(0, 3000);
    if (!question) throw bad('Puste pytanie.');
    if (!body.context || typeof body.context !== 'object') throw bad('Brak kontekstu meczu.');
    const r = await askClaude(question, body.context);
    if (!r) return send(res, 501, { error: 'AI Analyst wymaga klucza GEMINI_API_KEY (darmowy) lub ANTHROPIC_API_KEY.', offline: true });
    send(res, 200, { answer: r.text, model: r.model, sources: r.sources || [], searched: r.searched || [] });
  } catch (e) {
    fail(res, e);
  }
}
