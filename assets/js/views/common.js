import { api, esc, pct, fmtTime, store, matchHash, matchKey, icon, settings, toast, crest } from '../core.js';

export const getFixtures = (force = false) => api('fixtures?days=10', { ttl: 5 * 60000, force });

export function matchRow(f, { showLeague = true, extra = '' } = {}) {
  const p = f.pred;
  const top = p ? Math.max(p.pH, p.pD, p.pA) : null;
  const pv = (v) => (v == null ? '' : `<b class="pv ${v === top ? 'on' : ''}">${Math.round(v * 100)}%</b>`);
  const edge = p?.bestEdge && p.bestEdge.ev >= 0.03 ? `<span class="pill acc">${esc(p.bestEdge.label)}, +${(p.bestEdge.ev * 100).toFixed(1)}%</span>` : '';
  const watched = isWatched(f.id);
  return `<a class="mrow" href="${matchHash(f.league, f.date, f.home, f.away)}">
    <div class="time">${fmtTime(f.ts)}<small>${new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Warsaw' }).format(f.ts)}</small></div>
    <div class="teams">
      <div class="tl">${crest(f.home, 22)}<span>${esc(f.home)}</span>${p ? pv(p.pH) : ''}</div>
      <div class="tl">${crest(f.away, 22)}<span>${esc(f.away)}</span>${p ? pv(p.pA) : ''}</div>
      <div class="meta">${showLeague ? `<span>${esc(f.leagueName.split(' · ').pop())}</span>` : ''}${p ? `<span class="${p.pD === top ? 'acc-t' : ''}">remis ${Math.round(p.pD * 100)}%</span>` : ''}${watched ? `<span class="watched">${icon('starf', 12)}obserwowany</span>` : ''}${!f.analyzable ? '<span class="pill">brak danych</span>' : ''}${edge}${extra}</div>
    </div>
  </a>`;
}

// ---- watchlist ----
export const watchlist = () => store.get('watch', {});
export const isWatched = (id) => !!watchlist()[id];
export function toggleWatch(f) {
  const w = watchlist();
  if (w[f.id]) { delete w[f.id]; toast('Usunięto z obserwowanych'); }
  else { w[f.id] = { id: f.id, league: f.league, date: f.date, ts: f.ts, home: f.home, away: f.away, addedAt: Date.now(), snap: f.snap || null }; toast('Dodano do obserwowanych'); }
  store.set('watch', w);
  return !!w[f.id];
}

// ---- alerts / change log ----
export function pushAlert(id, title, text) {
  const log = store.get('alerts', []);
  log.unshift({ id, title, text, ts: Date.now() });
  store.set('alerts', log.slice(0, 200));
  if (settings().alerts && 'Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
    try { new Notification(`MatchLens: ${title}`, { body: text, tag: id }); } catch {}
  }
}

// ---- odds history (observed in app) ----
export function recordOdds(id, entry) {
  const k = `odds:${id}`;
  const h = store.get(k, []);
  const last = h[h.length - 1];
  const same = last && JSON.stringify(last.v) === JSON.stringify(entry);
  if (!same) { h.push({ ts: Date.now(), v: entry }); store.set(k, h.slice(-60)); }
  return h;
}

// ---- prediction log for tracking ----
export function logPrediction(key, rec) {
  const all = store.get('preds', {});
  all[key] = { ...(all[key] || {}), ...rec, updatedAt: Date.now() };
  store.set('preds', all);
}
export const predictions = () => store.get('preds', {});
export function trackPick(key, pick) {
  const all = store.get('preds', {});
  const r = all[key];
  if (!r) return false;
  r.picks ||= [];
  const i = r.picks.findIndex((p) => p.id === pick.id);
  if (i >= 0) { r.picks.splice(i, 1); store.set('preds', all); toast('Usunięto z obserwowanych typów'); return false; }
  r.picks.push({ ...pick, at: Date.now() });
  store.set('preds', all);
  toast('Dodano do śledzenia skuteczności');
  return true;
}

export function keyHint(int) {
  const optional = ['API_FOOTBALL_KEY', int?.gemini?.configured ? 'ANTHROPIC_API_KEY' : null, int?.anthropic?.configured ? 'GEMINI_API_KEY' : null];
  const missing = Object.values(int || {}).filter((v) => v.env && !v.configured && !optional.includes(v.env));
  if (!missing.length) return '';
  return `<div class="note mt">Brakujące klucze: ${missing.map((m) => `<span class="mono">${esc(m.env)}</span>`).join(', ')} – <a href="#/settings" style="color:var(--acc)">jak dodać</a>.</div>`;
}

export { icon, matchKey };
