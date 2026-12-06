// Core: API client with client cache, local storage, formatting, icons, toasts, router.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pct = (p, d = 1) => (p == null || !isFinite(p) ? '—' : `${(p * 100).toFixed(d)}%`);
export const f2 = (x, d = 2) => (x == null || !isFinite(x) ? '—' : Number(x).toFixed(d));
export const sign = (x, d = 1) => (x == null ? '—' : `${x > 0 ? '+' : ''}${(x * 100).toFixed(d)}%`);
export const TZ = 'Europe/Warsaw';
export const fmtTime = (ts) => new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(ts);
export const fmtDay = (ts) => new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ }).format(ts);
export const fmtShort = (ts) => new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', timeZone: TZ }).format(ts);
export const fmtDT = (ts) => (ts ? new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(ts) : '—');
export const dayKey = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(ts);
export function ago(ts) {
  if (!ts) return '—';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'teraz';
  if (m < 60) return `${m} min temu`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h temu`;
  return `${Math.round(h / 24)} dni temu`;
}
export function until(ts) {
  const m = Math.round((ts - Date.now()) / 60000);
  if (m < 0) return 'rozpoczęty';
  if (m < 60) return `za ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `za ${h} h ${m % 60} min`;
  return `za ${Math.round(h / 24)} dni`;
}

// ---- storage ----
const NS = 'ml:';
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(NS + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); return true; } catch { toast('Pamięć przeglądarki pełna – usuń stare analizy w Ustawieniach.'); return false; } },
  del(k) { try { localStorage.removeItem(NS + k); } catch {} },
  keys(prefix = '') { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(NS + prefix)) out.push(k.slice(NS.length)); } } catch {} return out; },
};
export const settings = () => ({ autoRefresh: true, alerts: false, refBook: 'best', ...store.get('settings', {}) });

// ---- API ----
const mem = new Map();
// ---- password gate (server env APP_PASSWORD) ----
const appKey = () => { try { return localStorage.getItem('ml:appkey') || ''; } catch { return ''; } };
let loginP = null;
function askPassword(msg) {
  if (loginP) return loginP;
  loginP = new Promise((resolve) => {
    const d = document.createElement('div');
    d.className = 'gate';
    d.innerHTML = `<form class="gate-box"><div class="gate-ic">${icon('lock', 28)}</div><h2>MatchLens</h2><p>${msg || 'Podaj hasło, aby wejść.'}</p>
      <input class="inp" type="password" autocomplete="current-password" placeholder="Hasło" required><button class="btn pri full">Wejdź</button><div class="gate-err"></div></form>`;
    document.body.appendChild(d);
    const f = d.querySelector('form'), inp = d.querySelector('input'), err = d.querySelector('.gate-err');
    setTimeout(() => inp.focus(), 50);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = inp.value;
      const r = await fetch('/api/status', { headers: { 'x-app-key': v } }).catch(() => null);
      if (r && r.ok) { try { localStorage.setItem('ml:appkey', v); } catch {} d.remove(); loginP = null; resolve(); }
      else { const j = await r?.json().catch(() => ({})); err.textContent = j?.error && r.status === 429 ? j.error : 'Złe hasło.'; inp.select(); }
    };
  });
  return loginP;
}

export async function api(path, { ttl = 60000, force = false, method = 'GET', body } = {}, retry = true) {
  const key = method + path;
  const hit = mem.get(key);
  if (!force && hit && Date.now() - hit.t < ttl) return hit.v;
  const headers = { ...(body ? { 'content-type': 'application/json' } : {}), ...(appKey() ? { 'x-app-key': appKey() } : {}) };
  const r = await fetch(`/api/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j;
  try { j = await r.json(); } catch { throw new Error(`Błąd serwera (${r.status})`); }
  if (r.status === 401 && j?.auth && retry) { await askPassword(appKey() ? 'Hasło się zmieniło – podaj nowe.' : ''); return api(path, { ttl, force, method, body }, false); }
  if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; e.data = j; throw e; }
  if (method === 'GET') mem.set(key, { t: Date.now(), v: j });
  return j;
}

// ---- toast ----
let tt;
export function toast(msg, ms = 2600) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.remove('hide');
  clearTimeout(tt); tt = setTimeout(() => el.classList.add('hide'), ms);
}

// ---- icons (stroke, 1.8) ----
const P = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  bolt: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  sparkle: '<path d="M12 3c.6 3.9 2.1 5.4 6 6-3.9.6-5.4 2.1-6 6-.6-3.9-2.1-5.4-6-6 3.9-.6 5.4-2.1 6-6z"/><path d="M19 15c.3 1.6.9 2.2 2.5 2.5-1.6.3-2.2.9-2.5 2.5-.3-1.6-.9-2.2-2.5-2.5 1.6-.3 2.2-.9 2.5-2.5z"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  starf: '<path fill="currentColor" d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  save: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/>',
  share: '<path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 4.5h-5L8 10z"/><path d="M12 3v4M21 10.5l-5-.5M18 19l-3.5-4.5M6 19l3.5-4.5M3 10.5l5-.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  ticket: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 5v2M14 11v2M14 17v2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
};
export const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

export const formSeq = (seq = []) => `<span class="form-seq">${seq.map((r) => `<i class="${r}">${r === 'W' ? 'W' : r === 'D' ? 'R' : 'P'}</i>`).join('')}</span>`;
export const riskPill = (r) => `<span class="pill ${r.key === 'low' ? 'good' : r.key === 'medium' ? '' : r.key === 'high' ? 'warn' : 'bad'}">${r.key === 'low' ? icon('check', 11) : r.key === 'medium' ? '' : icon('alert', 11)}${esc(r.label)}</span>`;
export const valuePill = (v) => (!v ? '' : `<span class="pill ${v.key === 'high' || v.key === 'mid' ? 'acc' : v.key === 'low' ? '' : ''}">${esc(v.label)}</span>`);
export const confPill = (c) => `<span class="pill">Confidence ${c.score}/10</span>`;

export const matchHash = (league, date, home, away) => `#/m/${league}/${date || '-'}/${encodeURIComponent(home)}/${encodeURIComponent(away)}`;
export const matchKey = (league, date, home, away) => `${league}|${date || '-'}|${home}|${away}`;

export function empty(ic, title, text, extra = '') {
  return `<div class="empty"><div class="ic">${icon(ic, 22)}</div><h3>${esc(title)}</h3><div class="small">${text}</div>${extra}</div>`;
}
// Team badge: initials on a colour derived from the name (no logos/IP).
const STOP = /^(fc|cf|ac|sc|afc|ssc|as|ss|us|rc|cd|ud|sd|sv|vfb|vfl|tsg|fsv|1|the|de|la|le|real|club)$/i;
export function teamHue(name) {
  let h = 7;
  for (const c of String(name || '?')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Math.floor(((h * 0.6180339887) % 1) * 360);
}
export function crest(name, size = 28) {
  const n = String(name || '?');
  const w = n.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const core = w.filter((x) => !STOP.test(x));
  const ws = core.length ? core : w;
  const ini = (ws.length > 1 ? ws[0][0] + ws[1][0] : (ws[0] || '?').slice(0, 3)).toUpperCase();
  return `<span class="crest" style="--h:${teamHue(n)};width:${size}px;height:${size}px;font-size:${Math.max(9, Math.round(size * (ini.length > 2 ? 0.32 : 0.38)))}px" aria-hidden="true">${esc(ini)}</span>`;
}

export const DISCLAIMER = '<details class="disclaimer"><summary>18+ · Graj odpowiedzialnie</summary>MatchLens to narzędzie analityczne. Model może się mylić, sport ma dużą zmienność, prawdopodobieństwo nie jest gwarancją, a dodatnia wartość modelowa (EV) nie oznacza pewnego zysku. Nie zwiększaj stawek po przegranych i nie traktuj zakładów jako źródła dochodu. Tylko dla osób pełnoletnich. Jeśli gra wymyka się spod kontroli – skorzystaj z pomocy specjalisty.</details>';

export function setTop(title, actions = '', back = false) {
  $('#top').parentElement.classList.toggle('root', !back);
  $('#top').innerHTML = `${back ? `<button class="iconbtn back" data-action="back" aria-label="Wstecz">${icon('back', 24)}</button>` : ''}<h1>${title}</h1>${actions}${back ? '' : `<a class="iconbtn" href="#/settings" aria-label="Ustawienia">${icon('gear', 22)}</a>`}`;
}

