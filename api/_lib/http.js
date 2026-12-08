// Server utilities: in-memory TTL cache with request coalescing, fetch with timeout,
// JSON responses with CDN cache headers, input validation, naive rate limiting.
import { LEAGUES, COMPS } from '../../engine/leagues.js';
import { createHash, timingSafeEqual } from 'node:crypto';

const CACHE = globalThis.__ML_CACHE ||= new Map();
const INFLIGHT = globalThis.__ML_INFLIGHT ||= new Map();

export async function cached(key, ttlMs, fn) {
  const hit = CACHE.get(key);
  const now = Date.now();
  if (hit && hit.exp > now) return hit.val;
  if (INFLIGHT.has(key)) return INFLIGHT.get(key);
  const p = (async () => {
    try {
      const val = await fn();
      CACHE.set(key, { val, exp: now + ttlMs, at: now });
      if (CACHE.size > 400) CACHE.delete(CACHE.keys().next().value);
      return val;
    } catch (e) {
      if (hit) return hit.val; // stale-if-error
      throw e;
    } finally {
      INFLIGHT.delete(key);
    }
  })();
  INFLIGHT.set(key, p);
  return p;
}
export const cachedAt = (key) => CACHE.get(key)?.at || null;

export class UpstreamError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

export async function fetchText(url, { headers = {}, timeout = 12000, method = 'GET', body } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'MatchLens/0.1 (+analytics)', ...headers }, signal: ctl.signal, method, body });
    const text = await r.text();
    if (!r.ok) {
      let msg = '';
      try { const j = JSON.parse(text); msg = j.error?.message || j.message || (typeof j.error === 'string' ? j.error : '') || ''; } catch {}
      throw new UpstreamError(`${new URL(url).host} → HTTP ${r.status}${msg ? `: ${String(msg).slice(0, 220)}` : ''}`, r.status >= 500 ? 502 : r.status);
    }
    return { text, headers: r.headers };
  } catch (e) {
    if (e.name === 'AbortError') throw new UpstreamError(`${new URL(url).host} → timeout`, 504);
    if (e instanceof UpstreamError) throw e;
    throw new UpstreamError(`${new URL(url).host} → brak połączenia (${e.cause?.code || e.message})`, 502);
  } finally {
    clearTimeout(t);
  }
}
export async function fetchJSON(url, opts) {
  const { text, headers } = await fetchText(url, opts);
  try { return { json: JSON.parse(text), headers }; } catch { throw new UpstreamError(`${new URL(url).host} → niepoprawny JSON`, 502); }
}

export function send(res, status, data, { sMaxAge = 0, swr = 0 } = {}) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  // With a password set, never let the CDN share responses between visitors.
  const priv = !!(process.env.APP_PASSWORD || '').trim();
  res.setHeader('cache-control', !sMaxAge ? 'no-store' : priv ? 'private, no-store' : `public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr || sMaxAge * 2}`);
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(data));
}
export function fail(res, e) {
  const status = e.status && e.status >= 400 && e.status < 600 ? e.status : e.code === 'TEAM_NOT_FOUND' || e.code === 'BAD_INPUT' ? 400 : 500;
  send(res, status, { error: e.message || 'Błąd serwera', code: e.code || null });
}

export function bad(msg) { const e = new Error(msg); e.code = 'BAD_INPUT'; return e; }
export function q(req) {
  // Duplicate params arrive as arrays on Vercel – keep the first value.
  if (req.query) return Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const u = new URL(req.url, 'http://x');
  const out = {};
  for (const [k, v] of u.searchParams.entries()) if (!(k in out)) out[k] = v;
  return out;
}
export function vLeague(v) {
  if (!v || !COMPS[v]) throw bad('Nieznana liga.');
  return v;
}
export function vTeam(v) {
  const s = String(v || '').trim();
  if (!s || s.length > 60 || /[\u0000-\u001f<>]/.test(s)) throw bad('Niepoprawna nazwa drużyny.');
  return s;
}
export function vDate(v, required = false) {
  if (!v) { if (required) throw bad('Brak daty.'); return null; }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ][\d:.]+Z?)?$/.exec(String(v));
  if (!m) throw bad('Data w formacie RRRR-MM-DD.');
  return m[1];
}

const BUCKET = globalThis.__ML_RL ||= new Map();
// Optional password (env APP_PASSWORD). The client sends it in the x-app-key
// header. Checked here because every endpoint calls rateLimit() first.
const sha = (v) => createHash('sha256').update(String(v)).digest();
export function authOk(req) {
  const pw = (process.env.APP_PASSWORD || '').trim();
  if (!pw) return true;
  const got = String(req.headers['x-app-key'] || '');
  return timingSafeEqual(sha(got), sha(pw));
}
export function rateLimit(req, res, { key = 'g', max = 120, windowMs = 60000 } = {}) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'local';
  if (!authOk(req)) {
    const fk = `auth|${ip}`, now0 = Date.now();
    const f = BUCKET.get(fk) || { n: 0, reset: now0 + 10 * 60000 };
    if (now0 > f.reset) { f.n = 0; f.reset = now0 + 10 * 60000; }
    if (req.headers['x-app-key']) f.n++;
    BUCKET.set(fk, f);
    send(res, f.n > 20 ? 429 : 401, { error: f.n > 20 ? 'Za dużo błędnych prób hasła – odczekaj 10 minut.' : 'Wymagane hasło.', auth: true });
    return false;
  }
  const k = `${key}|${ip}`;
  const now = Date.now();
  const b = BUCKET.get(k) || { n: 0, reset: now + windowMs };
  if (now > b.reset) { b.n = 0; b.reset = now + windowMs; }
  b.n++;
  BUCKET.set(k, b);
  if (b.n > max) {
    send(res, 429, { error: 'Zbyt wiele zapytań – spróbuj za chwilę.' });
    return false;
  }
  return true;
}

export async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 400000) throw bad('Za duże zapytanie.'); chunks.push(c); }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}

export const env = (k) => (process.env[k] || '').trim() || null;
