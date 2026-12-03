import { $, $$, icon, esc, store, settings, toast, api } from './core.js';
import { renderDashboard } from './views/dashboard.js';
import { renderMatches } from './views/matches.js';
import { renderMatch, stopMatchTimers } from './views/match.js';
import { renderLeague, renderCompare } from './views/league.js';
import { renderModel } from './views/model.js';
import { renderWatch, pollWatchlist } from './views/watch.js';
import { renderSettings } from './views/settings.js';
import { renderCoupons, mountFab } from './views/coupons.js';

const NAV = [
  ['#/', 'home', 'Pulpit'],
  ['#/matches', 'list', 'Mecze'],
  ['#/coupons', 'ticket', 'Kupony'],
  ['#/watch', 'star', 'Obserwowane'],
  ['#/league', 'table', 'Ligi'],
];
const NAV_EXTRA = [['#/model', 'chart', 'Model'], ['#/settings', 'gear', 'Ustawienia']];

function shell() {
  document.body.innerHTML = `
  <div class="app">
    <nav class="side">
      <div class="brand"><span class="brand-mark">${icon('ball', 16)}</span>MatchLens</div>
      ${NAV.map(([h, i, l]) => `<a class="nav" href="${h}" data-nav="${h}">${icon(i, 19)}${l}</a>`).join('')}
      ${NAV_EXTRA.map(([h, i, l]) => `<a class="nav" href="${h}" data-nav="${h}">${icon(i, 19)}${l}</a>`).join('')}
      <div class="foot">Dane: football-data.co.uk i inne źródła wskazane przy każdej analizie.</div>
    </nav>
    <main class="main">
      <header class="topbar"><div class="wrap" id="top"></div></header>
      <div class="wrap" id="view"></div>
    </main>
    <nav class="tabbar">${NAV.map(([h, i, l]) => `<a href="${h}" data-nav="${h}">${icon(i, 22)}<span>${l}</span></a>`).join('')}</nav>
  </div>`;
}

async function route() {
  stopMatchTimers();
  const h = location.hash || '#/';
  const parts = h.slice(2).split('/').map(decodeURIComponent);
  const base = '#/' + (parts[0] || '');
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === base || (base === '#/m' && a.dataset.nav === '#/matches') || (base === '#/compare' && a.dataset.nav === '#/league')));
  const view = $('#view');
  view.scrollTop = 0;
  window.scrollTo(0, 0);
  try {
    switch (parts[0] || '') {
      case '': return await renderDashboard(view);
      case 'matches': return await renderMatches(view, parts[1]);
      case 'm': return await renderMatch(view, { league: parts[1], date: parts[2] === '-' ? null : parts[2], home: parts[3], away: parts[4], tab: parts[5] });
      case 'league': return await renderLeague(view, parts[1]);
      case 'compare': return await renderCompare(view, parts[1], parts[2], parts[3]);
      case 'watch': return await renderWatch(view);
      case 'model': return await renderModel(view, parts[1]);
      case 'settings': return await renderSettings(view);
      case 'coupons': return await renderCoupons(view, parts[1]);
      default: location.hash = '#/';
    }
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card mt"><b>Nie udało się wczytać widoku.</b><div class="small muted mt">${esc(e.message)}</div><button class="btn mt" onclick="location.reload()">Spróbuj ponownie</button></div>`;
  }
}

// tooltips for chart marks (hover on desktop, tap on mobile)
function tips() {
  let el;
  const show = (t, x, y, host) => {
    el ||= Object.assign(document.createElement('div'), { className: 'vtip' });
    host.appendChild(el);
    const r = host.getBoundingClientRect();
    el.textContent = t;
    el.style.left = `${x - r.left}px`;
    el.style.top = `${y - r.top}px`;
  };
  const hide = () => el?.remove();
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t) return hide();
    const host = t.closest('.tip-host') || t.parentElement;
    host.classList.add('tip-host');
    const b = t.getBoundingClientRect();
    show(t.dataset.tip, b.left + b.width / 2, b.top, host);
  });
  document.addEventListener('scroll', hide, { passive: true });
}

function globalActions() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action="back"]');
    if (b) { if (history.length > 1) history.back(); else location.hash = '#/'; }
  });
}

function bgPolling() {
  const tick = () => { if (document.visibilityState === 'visible' && settings().autoRefresh) pollWatchlist().catch(() => {}); };
  setInterval(tick, 10 * 60000);
  setTimeout(tick, 15000);
}

shell();
tips();
globalActions();
window.addEventListener('hashchange', route);
route();
bgPolling();
window.addEventListener('hashchange', () => mountFab());
window.addEventListener('slip', () => mountFab());
mountFab();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
api('status', { ttl: 3600000 }).then((s) => store.set('status', s)).catch(() => {});
window.addEventListener('online', () => toast('Połączenie przywrócone'));
window.addEventListener('offline', () => toast('Brak internetu – pokazuję ostatnio pobrane dane'));
