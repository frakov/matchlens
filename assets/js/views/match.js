import { $, esc, pct, f2, sign, icon, setTop, api, store, toast, fmtDT, fmtTime, fmtDay, ago, until, empty, matchKey, matchHash, riskPill, valuePill, formSeq, settings, DISCLAIMER, crest, teamHue } from '../core.js';
import { probBar, goalDist, heatmap, distBars, spark, cmp } from '../charts.js';
import { fullReport, offlineAnswer, settle, returnOf, leagueLabel, liveProbs } from '../../../engine/index.js';
import { toggleWatch, isWatched, pushAlert, recordOdds, logPrediction, predictions, trackPick } from './common.js';
import { addToSlip } from './coupons.js';

const TABS = [
  ['overview', 'Przegląd'], ['markets', 'Rynki'], ['predictions', 'Prognozy'], ['goals', 'Gole'], ['news', 'Newsy'], ['form', 'Forma'],
  ['stats', 'Statystyki'], ['tactical', 'Taktyka'], ['lineups', 'Składy'], ['players', 'Zawodnicy'], ['shots', 'Strzały'], ['corners', 'Rożne'],
  ['cards', 'Kartki'], ['fouls', 'Faule'], ['risk', 'Ryzyko i dane'], ['ai', 'AI Analyst'], ['post', 'Po meczu'],
];
let M = null;
let timer = null;
export function stopMatchTimers() { clearTimeout(timer); timer = null; }

export async function renderMatch(view, p) {
  if (!p.league || !p.home || !p.away) { location.hash = '#/matches'; return; }
  const prevTab = M && M.p.home === p.home && M.p.away === p.away ? M.tab : null;
  M = { p, tab: p.tab || prevTab || 'overview', view, chat: [], newsFilter: 'all', formN: 10 };
  setTop(`${esc(p.home)} – ${esc(p.away)}`, '', true);
  view.innerHTML = `<div class="mhead"><div class="skel" style="height:90px"></div></div><div class="skel"></div><div class="skel"></div>`;
  await load(false);
}

async function load(force) {
  const p = M.p;
  const qs = `league=${encodeURIComponent(p.league)}&home=${encodeURIComponent(p.home)}&away=${encodeURIComponent(p.away)}${p.date ? `&date=${p.date}` : ''}`;
  try {
    M.data = await api(`match?${qs}`, { ttl: 4 * 60000, force });
  } catch (e) {
    M.view.innerHTML = `<div class="mt">${empty('alert', 'Nie można przeanalizować meczu', esc(e.message), e.data?.teams ? `<div class="small mt">Dostępne drużyny: ${e.data.teams.map(esc).join(', ')}</div>` : '')}</div>`;
    return;
  }
  const d = M.data, fx = d.fixture;
  M.key = matchKey(p.league, fx.date, fx.home, fx.away);
  M.id = `${p.league}|${fx.date}|${fx.home}|${fx.away}`;
  M.manual = store.get(`manual:${M.key}`, {});
  M.adj = store.get(`adj:${M.key}`, {});
  compute();
  render();
  const date = fx.date ? String(fx.date).slice(0, 10) : (fx.ts ? new Date(fx.ts).toISOString().slice(0, 10) : null);
  const liveWindow = fx.ts && Date.now() > fx.ts - 15 * 60000 && Date.now() < fx.ts + 30 * 3600000 && !M.data.result;
  const qb = `league=${encodeURIComponent(p.league)}&home=${encodeURIComponent(p.home)}&away=${encodeURIComponent(p.away)}`;
  const jobs = [
    liveWindow && date ? api(`livescore?${qb}&date=${date}&ts=${fx.ts}`, { ttl: 20000, force }).then((s) => (M.score = s)).catch((e) => (M.score = { status: 'unknown', score: null, errors: [e.message] })) : Promise.resolve(),
    date ? api(`live?${qb}&date=${date}&ts=${fx.ts || ''}`, { ttl: 2 * 60000, force }).then((l) => (M.live = l)).catch((e) => (M.live = { error: e.message })) : Promise.resolve(),
    Promise.allSettled([api(`news?team=${encodeURIComponent(fx.home)}&league=${p.league}`, { ttl: 15 * 60000, force }), api(`news?team=${encodeURIComponent(fx.away)}&league=${p.league}`, { ttl: 15 * 60000, force })]).then(([a, b]) => {
      M.news = { home: a.status === 'fulfilled' ? a.value : { error: a.reason?.message, items: [] }, away: b.status === 'fulfilled' ? b.value : { error: b.reason?.message, items: [] } };
    }),
  ];
  await Promise.all(jobs);
  compute();
  detectChanges();
  render();
  schedule();
}

function schedule() {
  stopMatchTimers();
  if (!settings().autoRefresh) return;
  const ts = M.data.fixture.ts;
  if (!ts || M.data.fixture.status === 'played') return;
  const h = (ts - Date.now()) / 3600000;
  const isLive = ['live', 'ht'].includes(M.score?.status);
  const min = isLive ? 1 : M.score?.status === 'ft' ? null : h > 48 ? 30 : h > 24 ? 15 : h > 3 ? 10 : h > 0 ? 3 : h > -3 ? 2 : null;
  if (!min) return;
  M.nextRefresh = Date.now() + min * 60000;
  timer = setTimeout(async () => { if (document.visibilityState === 'visible' && M) await load(true); else schedule(); }, min * 60000);
}

function extras() {
  const l = M.live || {}, lu = l.lineups || {};
  const newsCount = (M.news?.home?.items?.length || 0) + (M.news?.away?.items?.length || 0);
  return {
    oddsFd: !!M.data.oddsFd, oddsFdTs: M.data.fixture.src === 'football-data.co.uk' ? 'football-data.co.uk' : null,
    oddsApi: !!l.odds?.prices, oddsApiTs: l.odds?.fetchedAt ? fmtDT(l.odds.fetchedAt) : null,
    lineups: lu.lineupsConfirmed ? 'confirmed' : null, lineupsConfirmed: !!lu.lineupsConfirmed,
    lineupsReason: lu.configured === false ? 'Składy: brak klucza API_FOOTBALL_KEY' : lu.error ? `Składy: ${lu.error}` : null,
    injuries: (lu.configured && !lu.error && Array.isArray(lu.injuries)) || !!(l.fpl && (l.fpl.home || l.fpl.away)), weather: !!l.weather, newsCount,
  };
}

function compute() {
  const d = M.data;
  const ctx = d.ctx;
  M.ctx = ctx;
  M.rep = fullReport(ctx, { odds: { fd: d.oddsFd, api: M.live?.odds?.prices || null, manual: M.manual }, adj: M.adj, extras: extras() });
  M.H = ctx.home; M.A = ctx.away;
  if (d.fixture.status === 'upcoming' && !M.rep.analysis.adjusted) {
    const an = M.rep.analysis;
    logPrediction(M.key, { key: M.key, league: M.p.league, date: d.fixture.date, ts: d.fixture.ts, home: M.H, away: M.A, lam: an.lam, p: { H: an.main.pH, D: an.main.pD, A: an.main.pA, O25: an.main.o25, BTTS: an.main.btts }, verdict: M.rep.summary.verdict.key });
  }
}

const mk = (id) => M.rep.analysis.markets.find((m) => m.id === id);

function snapshot() {
  const an = M.rep.analysis, l = M.live || {};
  return {
    pH: an.main.pH, o25: an.main.o25,
    pin: M.data.oddsFd?.x12?.pin || null, max: M.data.oddsFd?.x12?.max || null,
    api: l.odds?.prices ? ['1x2_H', '1x2_D', '1x2_A'].map((k) => l.odds.prices[k]?.price ?? null) : null,
    lineups: !!l.lineups?.lineupsConfirmed, inj: l.lineups?.injuries?.length ?? (l.fpl?.home || l.fpl?.away ? (l.fpl.home?.length || 0) + (l.fpl.away?.length || 0) : null), ref: l.lineups?.referee || M.data.fixture.ref || null,
    news: [...(M.news?.home?.items || []), ...(M.news?.away?.items || [])].filter((n) => n.cls.impact === 'wysoki').slice(0, 8).map((n) => n.link),
  };
}

function detectChanges() {
  const s = snapshot();
  const k = `snap:${M.key}`;
  const prev = store.get(k);
  const changes = [];
  const t = `${M.H} – ${M.A}`;
  if (prev) {
    if (Math.abs(s.pH - prev.pH) >= 0.02) changes.push(`Model: P(1) ${pct(prev.pH)} → ${pct(s.pH)}`);
    if (Math.abs(s.o25 - prev.o25) >= 0.02) changes.push(`Model: Over 2.5 ${pct(prev.o25)} → ${pct(s.o25)}`);
    const cmpOdds = (a, b, lab) => { if (!a || !b) return; ['1', 'X', '2'].forEach((sel, i) => { if (a[i] && b[i] && Math.abs(b[i] / a[i] - 1) >= 0.03) changes.push(`Kurs ${sel} (${lab}): ${a[i]} → ${b[i]} (${sign(b[i] / a[i] - 1)})`); }); };
    cmpOdds(prev.pin, s.pin, 'Pinnacle'); cmpOdds(prev.api, s.api, 'najlepszy');
    if (!prev.lineups && s.lineups) changes.push('Opublikowano oficjalne składy – analiza przeliczona');
    if (prev.inj != null && s.inj != null && prev.inj !== s.inj) changes.push(`Lista absencji: ${prev.inj} → ${s.inj}`);
    if (s.ref && s.ref !== prev.ref) changes.push(`Sędzia: ${s.ref}`);
    const fresh = s.news.filter((n) => !prev.news?.includes(n));
    if (fresh.length) changes.push(`${fresh.length} nowy(e) news(y) o wysokim potencjalnym wpływie`);
  }
  store.set(k, s);
  if (s.pin || s.api) recordOdds(M.key, { pin: s.pin, max: s.max, api: s.api });
  if (changes.length) {
    const log = store.get(`changes:${M.key}`, []);
    changes.forEach((c) => log.unshift({ ts: Date.now(), text: c }));
    store.set(`changes:${M.key}`, log.slice(0, 50));
    if (isWatched(M.id)) changes.forEach((c) => pushAlert(M.id, t, c));
    toast(changes[0] + (changes.length > 1 ? ` (+${changes.length - 1})` : ''), 4000);
  }
}

// ---------- rendering ----------
function render() {
  const d = M.data, fx = d.fixture, an = M.rep.analysis;
  const watched = isWatched(M.id);
  setTop(`${esc(M.H)} – ${esc(M.A)}`, `
    <button class="iconbtn ${watched ? 'on' : ''}" id="aw" aria-label="Obserwuj">${icon(watched ? 'starf' : 'star', 20)}</button>
    <button class="iconbtn" id="as" aria-label="Zapisz analizę">${icon('save', 20)}</button>
    <button class="iconbtn" id="ar" aria-label="Odśwież">${icon('refresh', 20)}</button>`, true);
  const res = d.result;
  M.view.innerHTML = `
    <div class="mhead" style="--hh:${teamHue(M.H)};--ha:${teamHue(M.A)}">
      <div class="mh-league">${esc(fx.leagueName.split(' · ').pop())}${fx.ref ? `, sędzia ${esc(fx.ref)}` : ''}</div>
      <div class="teams">
        <div class="tn">${crest(M.H, 60)}<div>${esc(M.H)}</div>${d.ctx.tablePos.home ? `<div class="tiny">${d.ctx.tablePos.home.pos}. miejsce${d.ctx.tablePos.home.league ? ` (${esc(d.ctx.tablePos.home.league)})` : `, ${d.ctx.tablePos.home.Pts} pkt`}</div>` : ''}</div>
        <div class="mid">${res ? `<div class="score">${res.hg}:${res.ag}</div><div class="tiny">do przerwy ${res.hthg ?? '–'}:${res.htag ?? '–'}</div>` : M.score?.score ? `<div class="score">${M.score.score[0]}:${M.score.score[1]}</div><div class="tiny livetag ${M.score.status === 'ft' ? 'ft' : ''}">${liveLabel()}</div>` : fx.ts ? `<div class="ko">${fmtTime(fx.ts)}</div><div class="tiny">${fmtDay(fx.ts)}</div><div class="tiny until">${until(fx.ts)}</div>` : '<div class="tiny">analiza<br>bez terminu</div>'}</div>
        <div class="tn r">${crest(M.A, 60)}<div>${esc(M.A)}</div>${d.ctx.tablePos.away ? `<div class="tiny">${d.ctx.tablePos.away.pos}. miejsce${d.ctx.tablePos.away.league ? ` (${esc(d.ctx.tablePos.away.league)})` : `, ${d.ctx.tablePos.away.Pts} pkt`}</div>` : ''}</div>
      </div>
      <div class="mprob">
        <div class="pc h"><b>${Math.round(an.main.pH * 100)}<small>%</small></b><span>wygrana gosp.</span></div>
        <div class="pc d"><b>${Math.round(an.main.pD * 100)}<small>%</small></b><span>remis</span></div>
        <div class="pc a"><b>${Math.round(an.main.pA * 100)}<small>%</small></b><span>wygrana gości</span></div>
      </div>
      <div class="pbar3"><i style="flex:${an.main.pH}"></i><i style="flex:${an.main.pD}"></i><i style="flex:${an.main.pA}"></i></div>
      <div class="mstats">
        <span><b>${f2(an.lam[0], 1)}–${f2(an.lam[1], 1)}</b>xG modelu</span>
        <span><b>${pct(an.main.o25, 0)}</b>powyżej 2.5</span>
        <span><b>${pct(an.main.btts, 0)}</b>obie strzelą</span>
        <span><b>${M.rep.dq.score}</b>jakość danych</span>
      </div>
      ${d.ctx.cross ? `<div class="mh-note">Puchar: siła drużyn z lig krajowych (${esc([...new Set(d.ctx.cross.labels.map((l) => l.split(' · ').pop()))].join(' i '))}), poziom lig wyrównany przybliżonym współczynnikiem.</div>` : ''}
      ${an.adjusted ? `<div class="warnbox mt">Analiza zawiera Twoje ręczne korekty (zakładka Składy). Prognoza nie jest czystym wynikiem modelu.</div>` : ''}
      ${res ? `<div class="note center mt">Mecz rozegrany. Prognozy liczone na danych sprzed meczu – porównanie w zakładce „Po meczu”.</div>` : ''}
    </div>
    <div class="utabs"><div id="tabs" role="tablist">${TABS.map(([k, l]) => `<button class="chip ${M.tab === k ? 'on' : ''}" role="tab" aria-selected="${M.tab === k}" data-tab="${k}">${l}</button>`).join('')}</div></div>
    <div id="mc-body" class="mt"></div>`;
  $('#aw').onclick = () => { const on = toggleWatch({ id: M.id, league: M.p.league, date: fx.date, ts: fx.ts, home: M.H, away: M.A }); $('#aw').classList.toggle('on', on); $('#aw').innerHTML = icon(on ? 'starf' : 'star', 20); };
  $('#as').onclick = saveAnalysis;
  $('#ar').onclick = async () => { toast('Aktualizuję dane…'); await load(true); };
  $('#tabs').onclick = (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    M.tab = b.dataset.tab;
    document.querySelectorAll('#tabs .chip').forEach((c) => c.classList.toggle('on', c === b));
    history.replaceState(null, '', matchHash(M.p.league, M.p.date, M.p.home, M.p.away) + '/' + M.tab);
    renderBody();
  };
  setTimeout(() => document.querySelector('#tabs .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }), 0);
  renderBody();
}

function renderBody() {
  const el = $('#mc-body');
  if (!el) return;
  const fn = { overview, markets, predictions: preds, goals, news, form, stats, tactical, lineups, players, shots: () => counts('s', 'st'), corners: () => counts('c'), cards: () => counts('k'), fouls: () => counts('f', 'o'), risk, ai, post }[M.tab] || overview;
  el.innerHTML = fn() + DISCLAIMER;
  bindBody(el);
}

// ---------- helpers ----------
const mkWhy = (m) => {
  const an = M.rep.analysis;
  if (m.stat && m.stat !== 'goals') { const c = an.counts[m.stat]; return `Rozkład ujemny dwumianowy: średnia ${c.mean[0]} + ${c.mean[1]} = ${c.total}${c.refFactor ? `, mnożnik sędziego ×${c.refFactor}` : ''}. Wariancja dopasowana do reszt modelu w lidze.`; }
  if (m.src.startsWith('Monte')) return `10 000 symulacji: gole w połowach ~ Poisson z λ×udział połowy (${pct(an.halves?.sH, 0)} / ${pct(an.halves?.sA, 0)} w 1. poł.), niepewność λ ~ Gamma (κ=${M.ctx.inputs.kappa}).`;
  return `Macierz wyników Dixon-Coles z λ ${f2(an.lam[0])} : ${f2(an.lam[1])} (ρ=${an.rho}).`;
};

function mkRow(m, { input = true } = {}) {
  const pr = m.price;
  const track = (predictions()[M.key]?.picks || []).some((x) => x.id === m.id);
  const evv = pr ? pr.evv : null;
  return `<div class="mk">
    <div class="top"><div class="nm">${esc(m.sel)}<small>${esc(m.name)}</small></div><div class="pp">${pct(m.p)}</div></div>
    <div class="sub"><span>kurs fair <b>${m.fair ?? '—'}</b></span>
      ${pr ? `<span>rynek <b>${pr.ref}</b> <span class="dim">(${esc(pr.refSrc)}${pr.apiBook && pr.ref === pr.api ? ` · ${esc(pr.apiBook)}` : ''})</span></span>${pr.mktP != null ? `<span>rynek bez marży <b>${pct(pr.mktP)}</b></span>` : ''}<span class="${evv > 0 ? 'ev-pos' : 'ev-neg'}">EV <b>${sign(pr.ev)}</b>${pr.evBlend != null ? ` · po kalibracji <b>${sign(pr.evBlend)}</b>` : ''}</span>` : ''}
    </div>
    <div class="row mt wrap-r" style="gap:6px">${valuePill(m.value)}${riskPill(m.risk)}<span class="pill">Confidence ${m.confidence.score}/10</span>
      ${input ? `<span class="grow"></span><input class="odds-in" inputmode="decimal" placeholder="Twój kurs" data-odds="${esc(m.id)}" value="${M.manual[m.id] || ''}" aria-label="Kurs u Twojego bukmachera">` : ''}
      <button class="iconbtn" style="width:34px;height:34px" data-track="${esc(m.id)}" aria-label="Śledź skuteczność">${icon(track ? 'starf' : 'star', 17)}</button>
      <button class="iconbtn" style="width:34px;height:34px" data-slip="${esc(m.id)}" aria-label="Dodaj do kuponu">${icon('plus', 18)}</button></div>
    <details><summary>Uzasadnienie i zagrożenia</summary>
      <div class="mt">${esc(mkWhy(m))}${m.note ? ' ' + esc(m.note) : ''}${m.ah ? ` Wygrana ${pct(m.ah.w)}, pół-wygrana ${pct(m.ah.hw)}, zwrot ${pct(m.ah.push)}, pół-przegrana ${pct(m.ah.hl)}, przegrana ${pct(m.ah.l)}.` : ''}</div>
      ${pr ? `<div class="mt">Kursy: ${[['Pinnacle', pr.pin], ['max rynku', pr.max], ['średnia', pr.avg], ['Bet365', pr.b365], ['The Odds API', pr.api], ['Twój', pr.manual]].filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · ')}. Prawd. implikowane ${pct(pr.implied)}.${pr.diverge != null ? ` Różnica model–rynek ${sign(pr.diverge)} pp.` : ''}</div>` : ''}
      <div class="mt">Zagrożenia: ${esc(m.risk.reasons.join('; ') || '—')}</div>
      <div class="mt">Confidence: ${esc(m.confidence.reasons.join('; ') || 'bez obniżeń')}</div>
    </details>
  </div>`;
}

const section = (title, html, extra = '') => `<div class="h3">${title}<span class="sp"></span>${extra}</div>${html}`;
const cardList = (ms, opts) => `<div class="card" style="padding:0 2px">${ms.map((m) => mkRow(m, opts)).join('')}</div>`;

function bindBody(el) {
  el.querySelectorAll('[data-odds]').forEach((inp) => inp.addEventListener('change', () => {
    const v = parseFloat(inp.value.replace(',', '.'));
    if (v > 1) M.manual[inp.dataset.odds] = v; else delete M.manual[inp.dataset.odds];
    store.set(`manual:${M.key}`, M.manual);
    compute(); renderBody();
    toast(v > 1 ? 'Przeliczono EV dla Twojego kursu' : 'Usunięto kurs');
  }));
  el.querySelectorAll('[data-track]').forEach((b) => b.addEventListener('click', () => {
    const m = mk(b.dataset.track);
    if (!predictions()[M.key]) logPrediction(M.key, { key: M.key, league: M.p.league, date: M.data.fixture.date, ts: M.data.fixture.ts, home: M.H, away: M.A, lam: M.rep.analysis.lam, p: {} });
    const on = trackPick(M.key, { id: m.id, name: m.name, sel: m.sel, p: m.p, odds: m.price?.ref || m.fair, oddsSrc: m.price ? m.price.refSrc : 'kurs fair (brak kursu)', conf: m.confidence.score, g: m.g, ev: m.price?.ev ?? null });
    b.innerHTML = icon(on ? 'starf' : 'star', 16);
  }));
  el.querySelectorAll('[data-slip]').forEach((b) => b.addEventListener('click', () => {
    const m = mk(b.dataset.slip);
    const fx = M.data.fixture;
    const pUse = m.price?.mktP != null ? (m.p + m.price.mktP) / 2 : m.p - 0.03;
    addToSlip({ matchId: M.id, league: M.p.league, leagueName: fx.leagueName, date: fx.date, ts: fx.ts, home: M.H, away: M.A, id: m.id, kind: m.g, label: m.name === m.sel ? m.sel : `${m.name}: ${m.sel}`, p: m.p, pMkt: m.price?.mktP ?? null, pUse: Math.max(0.01, pUse), fair: +(1 / Math.max(0.01, pUse)).toFixed(2), minOdds: Math.ceil((103 / Math.max(0.01, pUse))) / 100, odds: m.price?.ref ?? null, userOdds: M.manual[m.id] || null, basis: m.price?.mktP != null ? 'model + rynek' : 'tylko model' });
  }));
  el.querySelectorAll('[data-adj]').forEach((r) => r.addEventListener('input', () => {
    M.adj[r.dataset.adj] = Number(r.value);
    r.closest('.slider').querySelector('.v').textContent = `${r.value > 0 ? '+' : ''}${r.value}%`;
  }));
  el.querySelectorAll('[data-adj]').forEach((r) => r.addEventListener('change', () => { store.set(`adj:${M.key}`, M.adj); compute(); render(); }));
  el.querySelector('#fpl-apply')?.addEventListener('click', () => {
    const f = M.live?.fpl;
    M.adj = { ...M.adj, gH: fplSuggest(f?.home), gA: fplSuggest(f?.away) };
    store.set(`adj:${M.key}`, M.adj); compute(); render(); toast('Zastosowano korektę z absencji');
  });
  el.querySelector('#adj-reset')?.addEventListener('click', () => { M.adj = {}; store.del(`adj:${M.key}`); compute(); render(); });
  el.querySelectorAll('[data-nf]').forEach((b) => b.addEventListener('click', () => { M.newsFilter = b.dataset.nf; renderBody(); }));
  el.querySelectorAll('[data-fn]').forEach((b) => b.addEventListener('click', () => { M.formN = Number(b.dataset.fn); renderBody(); }));
  el.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => { M.tab = b.dataset.goto; render(); }));
  el.querySelectorAll('[data-mg]').forEach((b) => b.addEventListener('click', () => { M.mg = b.dataset.mg; renderBody(); }));
  el.querySelector('#export')?.addEventListener('click', exportJSON);
  const f = el.querySelector('#askf');
  if (f) {
    f.onsubmit = (e) => { e.preventDefault(); const q = f.q.value.trim(); if (q) ask(q); };
    el.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.q)));
    el.querySelector('#ai-full')?.addEventListener('click', () => ask(FULL_Q, 'Pełna analiza AI'));
  }
}

// ---------- live ----------
function liveMinute() {
  const s = M.score;
  if (!s) return null;
  if (s.status === 'ht') return 45;
  if (s.minute != null) return Number(s.minute);
  const m = (Date.now() - M.data.fixture.ts) / 60000;
  return Math.max(0, Math.min(90, m > 60 ? m - 15 : Math.min(45, m)));
}
function liveLabel() {
  const s = M.score;
  if (s.status === 'ft') return 'KONIEC';
  if (s.status === 'ht') return 'PRZERWA';
  return `NA ŻYWO · ${s.minute != null ? `${s.minute}'` : `~${Math.round(liveMinute())}'`}`;
}
function liveCard() {
  const s = M.score;
  if (!s || !s.score || !['live', 'ht', 'ft'].includes(s.status)) {
    if (M.data.fixture.ts && Date.now() > M.data.fixture.ts && !M.data.result) return `<div class="card small muted">Mecz trwa lub się zakończył, ale żadne źródło nie podało jeszcze wyniku.${s?.errors?.length ? `<br>Błędy: ${esc(s.errors.join('; '))}` : ''}${s?.trace?.length ? `<br>Źródła: ${esc(s.trace.join(' · '))}` : ''}${s?.status && s.status !== 'unknown' ? `<br>Status: ${esc(s.status)}` : ''}${!s ? '<br>Brak odpowiedzi z serwera.' : ''} Wynik na żywo: Premier League z danych FPL (bez klucza), pozostałe ligi z football-data.org (klucz FOOTBALL_DATA_ORG_KEY).</div>`;
    return '';
  }
  const an = M.rep.analysis, pre = an.main;
  const L = s.status === 'ft' ? null : liveProbs({ lam: an.lam, half: M.ctx.inputs.half, minute: liveMinute(), score: s.score, red: s.red || [0, 0] });
  const ev = (s.events || []).filter((e) => e.type !== 'asysta');
  const row = (l, a, b) => `<tr><td>${l}</td><td class="r">${a}</td><td class="r bold">${b}</td></tr>`;
  return `<div class="card">
    <div class="row"><span class="pill ${s.status === 'ft' ? '' : 'bad'}">${liveLabel()}</span><span class="grow"></span><span class="tiny dim">${esc(s.source || '')} · ${ago(s.fetchedAt)}</span></div>
    <div class="row mt" style="justify-content:center;gap:18px"><b style="font-size:17px">${esc(M.H)}</b><span style="font:700 34px var(--display)">${s.score[0]}:${s.score[1]}</span><b style="font-size:17px">${esc(M.A)}</b></div>
    ${s.ht ? `<div class="tiny dim center">do przerwy ${s.ht[0]}:${s.ht[1]}</div>` : ''}
    ${ev.length ? `<div class="mt small">${ev.map((e) => `<div class="row" style="padding:2px 0;${e.team === 'A' ? 'justify-content:flex-end;text-align:right' : ''}"><span>${e.type === 'gol' ? `<span style="display:inline-block;vertical-align:-3px">${icon('ball', 15)}</span>` : e.type.includes('czerwona') ? '<span class="pill bad">CZ</span>' : e.type.includes('żółta') ? '<span class="pill warn">ŻK</span>' : ''} ${esc(e.player)}${e.count > 1 ? ` ×${e.count}` : ''} <span class="dim">(${esc(e.type)})</span></span></div>`).join('')}</div>` : ''}
  </div>
  ${L ? `<div class="h3">Prawdopodobieństwa na żywo</div>
  <div class="tbl-wrap"><table><thead><tr><th>Rynek</th><th class="r">Przed meczem</th><th class="r">Teraz</th></tr></thead><tbody>
    ${row(`1 · ${esc(M.H)}`, pct(pre.pH), pct(L.pH))}${row('X · remis', pct(pre.pD), pct(L.pD))}${row(`2 · ${esc(M.A)}`, pct(pre.pA), pct(L.pA))}
    ${[1.5, 2.5, 3.5].map((x) => row(`Powyżej ${x} gola`, pct(an.markets.find((m) => m.id === `ou_${x}_O`)?.p), pct(L.over[x]))).join('')}
    ${row('Obie strzelą', pct(pre.btts), pct(L.btts))}
    ${row(`Następny gol: ${esc(M.H)}`, '—', pct(L.next.H))}${row(`Następny gol: ${esc(M.A)}`, '—', pct(L.next.A))}${row('Brak kolejnego gola', '—', pct(L.next.none))}
  </tbody></table></div>
  <div class="note mt">Pozostałe oczekiwane gole: ${esc(M.H)} ${L.rem[0]}, ${esc(M.A)} ${L.rem[1]} – z modelu przedmeczowego, przeskalowane do pozostałego czasu${(s.red || []).some(Boolean) ? ' i skorygowane o czerwone kartki' : ''}. Model nie widzi przebiegu gry (presji, strzałów na żywo), więc traktuj to jako punkt odniesienia.</div>` : ''}`;
}

// ---------- tabs ----------
function overview() {
  const r = M.rep, an = r.analysis, s = r.summary, H = M.H, A = M.A;
  const changes = store.get(`changes:${M.key}`, []);
  const top = r.ranking.filter((m) => m.price).slice(0, 4);
  const stable = s.stable.slice(0, 4);
  return `
    ${liveCard()}
    <div class="verdict ${s.verdict.key}${M.score?.score ? ' mt' : ''}">${icon(s.verdict.key === 'value' ? 'check' : 'info', 18)}<span>${esc(s.verdict.text)}</span></div>
    <div class="statgrid mt">
      <div><b>${f2(an.lamTotal)}</b><span>gole</span></div>
      <div><b>${an.counts.s ? f2(an.counts.s.total, 1) : '–'}</b><span>strzały</span></div>
      <div><b>${an.counts.c ? f2(an.counts.c.total, 1) : '–'}</b><span>rożne${an.counts.c ? `, ${an.counts.c.range80.join('–')}` : ''}</span></div>
      <div><b>${an.counts.k ? f2(an.counts.k.total, 1) : '–'}</b><span>kartki</span></div>
    </div>
    <p class="note">Oczekiwane wartości w meczu według modelu. Przy rożnych podany jest zakres, w którym wynik wypada w 80% przypadków.</p>
    ${s.value.length ? section('Rynki z wartością modelową', cardList(s.value)) : ''}
    ${top.length && !s.value.length ? section('Najlepsze analitycznie rynki z kursem', cardList(top)) : ''}
    ${section('Najstabilniejsze prognozy modelu', stable.length ? cardList(stable, { input: false }) : '<div class="card small muted">Brak prognoz spełniających kryteria stabilności (P 60–90%, confidence ≥6, ryzyko niskie/średnie).</div>')}
    ${section('Warianty analizy', `<div class="grid md-g2">${[['conservative', 'Konserwatywny'], ['standard', 'Standardowy'], ['aggressive', 'Ryzykowny']].map(([k, l]) => `<div class="card"><div class="bold">${l}</div>${s.variants[k].length ? s.variants[k].map((m) => `<div class="row small mt"><span class="grow ellip">${esc(m.sel)} <span class="dim">· ${esc(m.name)}</span></span><b class="num">${pct(m.p, 0)}</b>${m.price ? `<span class="${m.price.evv > 0 ? 'ev-pos' : 'ev-neg'} num">${sign(m.price.evv, 0)}</span>` : ''}</div>`).join('') : '<div class="small dim mt">Brak rynków spełniających kryteria – nie wymuszamy typów.</div>'}</div>`).join('')}</div><div class="note mt">Warianty to grupy rynków o różnym profilu ryzyka, nie rekomendacje stawek.</div>`)}
    ${section('Co najbardziej wpływa na prognozę', `<div class="card"><dl class="kv">${r.drivers.map((x) => `<dt>${esc(x.k)}</dt><dd class="small">${esc(x.v)}</dd>`).join('')}</dl></div>`)}
    ${section('Co może zmienić przewidywania', `<div class="card"><ul class="list-plain">${s.changers.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>`)}
    ${section('Historia zmian', changes.length ? `<div class="card">${changes.slice(0, 12).map((c) => `<div class="row small" style="padding:4px 0"><span class="dim" style="width:78px;flex-shrink:0">${fmtDT(c.ts)}</span><span>${esc(c.text)}</span></div>`).join('')}</div>` : `<div class="card small muted">Brak zmian od pierwszego otwarcia. Aplikacja ${settings().autoRefresh ? `sprawdza dane automatycznie${M.nextRefresh ? ` (następnie ${fmtTime(M.nextRefresh)})` : ''}` : 'ma wyłączone automatyczne odświeżanie'} – kursy, składy, newsy i model.</div>`)}
    <div class="row mt wrap-r"><button class="btn sm ghost" id="export">${icon('share', 15)}Eksport raportu (JSON)</button><span class="note">Ostatnia aktualizacja: ${fmtDT(M.data.generatedAt)}</span></div>`;
}

function markets() {
  const an = M.rep.analysis;
  const groups = [...new Set(an.markets.map((m) => m.g))];
  const g = M.mg || 'ranking';
  const hist = store.get(`odds:${M.key}`, []);
  const priced = M.rep.ranking.filter((m) => m.price);
  let body;
  if (g === 'ranking') {
    body = section('Ranking rynków wg jakości analizy', `<div class="note" style="margin-bottom:8px">Sortowanie: confidence, wartość po kalibracji do rynku, ryzyko i stabilność – nie tylko prawdopodobieństwo.</div>` + cardList(M.rep.ranking.slice(0, 15)));
    if (priced.length) body += section('Model vs rynek', `<div class="tbl-wrap"><table><thead><tr><th>Rynek</th><th class="r">Model</th><th class="r">Fair</th><th class="r">Rynek</th><th class="r">Bez marży</th><th class="r">EV</th><th class="r">Conf.</th></tr></thead><tbody>${priced.map((m) => `<tr><td class="name">${esc(m.sel)}</td><td class="r">${pct(m.p)}</td><td class="r">${m.fair}</td><td class="r">${m.price.ref}</td><td class="r">${pct(m.price.mktP)}</td><td class="r ${m.price.evv > 0 ? 'ev-pos' : 'ev-neg'}">${sign(m.price.ev)}</td><td class="r">${m.confidence.score}</td></tr>`).join('')}</tbody></table></div><div class="note mt">EV = P × kurs − 1. „Po kalibracji” łączy model 50/50 z prawdopodobieństwem rynku ostrego bez marży – ogranicza fałszywe value wynikające z błędów modelu.</div>`);
  } else body = section(g, cardList(an.markets.filter((m) => m.g === g)));
  const oddsSrc = [M.data.oddsFd ? 'football-data.co.uk (Pinnacle, Bet365, średnia i maksimum rynku)' : null, M.live?.odds?.prices ? `The Odds API (${M.live.odds.event?.books} bukmacherów, ${ago(M.live.odds.fetchedAt)})` : M.live?.odds?.configured === false ? null : M.live?.odds?.error ? `The Odds API: ${M.live.odds.error}` : null].filter(Boolean);
  return `
    <div class="card small"><b>Superbet:</b> brak publicznego API ofert – aplikacja nie sprawdza jego kursów. Wpisz kurs z Superbet w pole „Twój kurs” przy rynku, a EV przeliczy się natychmiast. Rynki z grup A–H mapują się na ofertę typową dla Superbet; dostępność w konkretnym meczu sprawdź u bukmachera.</div>
    <div class="note mt">Źródła kursów: ${oddsSrc.length ? esc(oddsSrc.join(' · ')) : 'brak kursów dla tego meczu'}.</div>
    ${hist.length > 1 ? `<div class="card mt"><div class="row"><div class="grow"><div class="bold small">Ruch kursu na 1 (od pierwszej obserwacji w aplikacji)</div><div class="tiny dim">otwarcie ${hist[0].v.pin?.[0] ?? hist[0].v.api?.[0] ?? '—'} → teraz ${hist[hist.length - 1].v.pin?.[0] ?? hist[hist.length - 1].v.api?.[0] ?? '—'} · ${hist.length} odczytów</div></div>${spark(hist.map((h) => h.v.pin?.[0] ?? h.v.api?.[0]).filter(Boolean))}</div></div>` : ''}
    <div class="chips mt">${['ranking', ...groups].map((k) => `<button class="chip ${g === k ? 'on' : ''}" data-mg="${esc(k)}">${k === 'ranking' ? 'Ranking' : esc(k)}</button>`).join('')}</div>
    ${body}`;
}

function preds() {
  const an = M.rep.analysis, H = M.H, A = M.A;
  const grp = (g) => cardList(an.markets.filter((m) => m.g === g), { input: false });
  return `
    ${section('1X2, podwójna szansa, DNB', grp('Wynik'))}
    ${section('Handicapy', grp('Handicap'))}
    ${section('Dokładny wynik – ranking', `<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Wynik</th><th class="r">P</th><th class="r">Fair</th><th>Powód</th></tr></thead><tbody>${an.exact.map((e) => `<tr><td>${e.rank}</td><td class="bold">${e.s}</td><td class="r">${pct(e.p)}</td><td class="r">${e.fair}</td><td class="small muted" style="white-space:normal">${esc(e.why)}</td></tr>`).join('')}</tbody></table></div>`)}
    ${section('Macierz wyników', `<div class="card">${heatmap(an.grid, H, A)}</div>`)}
    ${an.halves ? section('Połowy (Monte Carlo 10 000)', `<div class="card small">Oczekiwane gole 1. połowa: <b>${an.halves.lam1[0]} : ${an.halves.lam1[1]}</b> · 2. połowa: <b>${an.halves.lam2[0]} : ${an.halves.lam2[1]}</b>. Udział goli w 1. połowie (liga): ${pct(M.ctx.inputs.half.league, 0)}.</div><div class="mt">${grp('Połowy')}</div>`) : section('Połowy', '<div class="card small muted">Brak wyników do przerwy w źródle dla tej ligi – rynki połówkowe niedostępne.</div>')}
    ${section('Kombinacje', grp('Kombinacje'))}
    ${section('Scenariusze meczu', scenarios())}`;
}

function scenarios() {
  const an = M.rep.analysis;
  return an.scenarios.map((s) => `<div class="card mt"><div class="row"><div class="grow bold">${esc(s.id)} · ${esc(s.title)}</div><div class="bold num">${pct(s.p)}</div></div>
    <div class="meter mt"><div style="width:${s.p * 100}%"></div></div>
    <div class="small muted mt">${esc(s.desc)}</div>
    <div class="small mt">Najczęstsze wyniki: <b>${s.scores.join(', ') || '—'}</b>${s.corners != null ? ` · rożne ~${s.corners}` : ''}${s.cards != null ? ` · kartki ~${s.cards}` : ''}</div></div>`).join('') + `<div class="note mt">${esc(an.scenarios[0]?.note || '')}</div>`;
}

function goals() {
  const an = M.rep.analysis, inp = M.ctx.inputs, H = M.H, A = M.A;
  const g = (ids) => cardList(ids.map(mk).filter(Boolean), { input: true });
  return `
    <div class="card"><dl class="kv">
      <dt>Oczekiwane gole ${esc(H)}</dt><dd>${f2(an.lam[0])}</dd><dt>Oczekiwane gole ${esc(A)}</dt><dd>${f2(an.lam[1])}</dd><dt>Łącznie</dt><dd>${f2(an.lamTotal)}</dd>
      <dt>Metoda</dt><dd class="small">${esc(inp.method)}</dd>
      ${inp.comps.xg ? `<dt>Model xG</dt><dd>${f2(inp.comps.xg[0])} : ${f2(inp.comps.xg[1])}</dd>` : ''}${inp.comps.sot ? `<dt>Model strzałów celnych</dt><dd>${f2(inp.comps.sot[0])} : ${f2(inp.comps.sot[1])}</dd>` : ''}
      <dt>Model goli</dt><dd>${f2(inp.comps.goals[0])} : ${f2(inp.comps.goals[1])}</dd><dt>Średnia ligi</dt><dd>${M.ctx.leagueAvg.totGoals} gola/mecz</dd>
    </dl></div>
    ${section('Rozkład goli drużyn', `<div class="card">${goalDist(an.goalDist.home, an.goalDist.away, H, A)}</div>`)}
    ${section('Over / Under', g(['ou_0.5_O', 'ou_1.5_O', 'ou_1.5_U', 'ou_2.5_O', 'ou_2.5_U', 'ou_3.5_O', 'ou_3.5_U', 'ou_4.5_O', 'ou_4.5_U']))}
    ${section('BTTS', g(['btts_Y', 'btts_N', 'bttsO25', 'bttsU35', 'bttsN_O25']))}
    ${section('Gole drużyn (team total)', g(['ttH_0.5_O', 'ttH_1.5_O', 'ttH_2.5_O', 'ttA_0.5_O', 'ttA_1.5_O', 'ttA_2.5_O', 'cs_H', 'cs_A']))}
    ${section('Pozostałe', g(['tg_0–1', 'tg_2–3', 'tg_4–6', 'fg_H', 'fg_A', 'fg_N', 'oe_odd']))}`;
}

function news() {
  const N = M.news;
  if (!N) return '<div class="skel"></div><div class="skel"></div>';
  const f = M.newsFilter;
  const items = [...(N.home.items || []), ...(N.away.items || [])].filter((n) => f === 'all' || (f === 'high' ? n.cls.impact === 'wysoki' : n.age === f)).sort((a, b) => b.ts - a.ts);
  const errs = [N.home.error, N.away.error].filter(Boolean);
  return `
    <div class="warnbox">Nagłówki z Google News – niezweryfikowane. Klasyfikacja automatyczna na podstawie słów kluczowych. Newsy <b>nie</b> zmieniają modelu automatycznie: jeżeli uznasz informację za wiarygodną, zastosuj korektę w zakładce Składy.</div>
    <div class="chips mt">${[['all', 'Wszystkie'], ['high', 'Wysoki wpływ'], ['24h', '24 h'], ['3 dni', '3 dni'], ['7 dni', '7 dni'], ['30 dni', '30 dni']].map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-nf="${k}">${l}</button>`).join('')}</div>
    ${errs.length ? `<div class="note mt">Błędy źródła: ${esc(errs.join('; '))}</div>` : ''}
    <div class="card mt">${items.length ? items.slice(0, 40).map((n) => `<div class="news"><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>
      <div class="meta"><span class="pill ${n.cls.impact === 'wysoki' ? 'warn' : ''}">${esc(n.cls.label)}</span><span>${esc(n.team)}</span><span>${esc(n.source || '')}</span><span>${ago(n.ts)}</span></div>
      ${n.cls.impact === 'wysoki' ? `<div class="small muted mt">NEWS → WPŁYW: potencjalnie ${esc(n.cls.markets.join(', '))} → WNIOSEK: wymaga potwierdzenia w drugim źródle; bez potwierdzenia model go nie uwzględnia.</div>` : ''}</div>`).join('') : '<div class="small muted">Brak nagłówków dla wybranego filtra.</div>'}</div>
    ${N.home.query ? `<div class="note mt">Zapytania: ${esc(N.home.query)} · ${esc(N.away.query || '')}. Pobrano ${ago(N.home.fetchedAt)}.</div>` : ''}`;
}

function formBlock(team) {
  const F = M.ctx.form[team];
  const n = M.formN;
  const a = F[n] || F[10] || F[5];
  if (!a) return `<div class="card small muted">Brak meczów ${esc(team)} w danych.</div>`;
  const row = (l, v) => `<dt>${l}</dt><dd>${v}</dd>`;
  return `<div class="card"><div class="row"><div class="grow bold">${esc(team)}</div>${formSeq(a.seq.slice(0, Math.min(n, 10)))}</div>
    <dl class="kv mt">${row('Mecze', a.n)}${row('Bilans W-R-P', `${a.W}-${a.D}-${a.L} (${a.ppg} pkt/m)`)}${row('Gole', `${a.gf}:${a.ga} (${a.gfAvg} / ${a.gaAvg})`)}
    ${a.xgf != null ? row('xG / xGA na mecz', `${a.xgf} / ${a.xga}`) : ''}${row('Czyste konta / bez gola', `${pct(a.cs, 0)} / ${pct(a.fts, 0)}`)}
    ${row('BTTS', pct(a.btts, 0))}${row('Over 1.5 / 2.5 / 3.5', `${pct(a.o15, 0)} / ${pct(a.o25, 0)} / ${pct(a.o35, 0)}`)}${row('Under 2.5 / 3.5', `${pct(a.u25, 0)} / ${pct(a.u35, 0)}`)}
    ${a.ht1f != null ? row('Gole 1. poł. (zdob./strac.)', `${a.ht1f} / ${a.ht1a}`) + row('Gole 2. poł. (zdob./strac.)', `${a.ht2f} / ${a.ht2a}`) + row('Prowadzenie do przerwy', pct(a.htLead, 0)) + row('Utrzymanie prowadzenia', pct(a.heldLead, 0)) + row('Comeback (nie przegrał po 0:1 do przerwy)', pct(a.comeback, 0)) : ''}
    ${a.sf != null ? row('Strzały (odd./dop.)', `${a.sf} / ${a.sa}`) : ''}${a.cf != null ? row('Rożne (zdob./dop.)', `${a.cf} / ${a.ca}`) : ''}${a.kf != null ? row('Kartki', a.kf) : ''}
    ${a.oppStr != null ? row('Średnia siła rywali', `${f2(a.oppStr)} <span class="dim">(1.00 = średnia ligi)</span>`) : ''}
    ${F.xpts10 ? row('Punkty vs oczekiwane (10 m.)', `${F.xpts10.pts} vs ${F.xpts10.xp} (${F.xpts10.diff > 0 ? '+' : ''}${F.xpts10.diff})`) : ''}
    </dl>
    <details class="mt"><summary class="small dim">Ostatnie mecze</summary><div class="mt">${F.last.slice(0, n).map((x) => `<div class="row small" style="padding:3px 0"><span class="dim" style="width:48px">${x.date.slice(5).split('-').reverse().join('.')}</span><span class="grow ellip">${x.home ? 'D' : 'W'} · ${esc(x.opp)}</span>${x.xg ? `<span class="dim num">xG ${f2(x.xg[0], 1)}–${f2(x.xg[1], 1)}</span>` : ''}<b class="num">${x.gf}:${x.ga}</b>${formSeq([x.res])}</div>`).join('')}</div></details></div>`;
}

function form() {
  return `<div class="chips">${[5, 10, 15, 20].map((n) => `<button class="chip ${M.formN === n ? 'on' : ''}" data-fn="${n}">Ostatnie ${n}</button>`).join('')}</div>
    <div class="grid md-g2 mt">${formBlock(M.H)}${formBlock(M.A)}</div>
    <div class="note mt">„Średnia siła rywali” i „punkty vs oczekiwane” liczone z aktualnych ratingów – forma oceniana w kontekście jakości przeciwników. Oczekiwane punkty z obecnych ratingów (nie z ratingów sprzed każdego meczu).</div>`;
}

function stats() {
  const c = M.ctx, H = M.H, A = M.A, v = c.venue, sh = c.seasonAgg[H], sa = c.seasonAgg[A];
  const vrow = (l, a, b, hb = true, fmt) => cmp(l, a, b, { higherBetter: hb, fmt });
  const h2 = c.h2h;
  return `
    ${section(`Dom vs wyjazd (${esc(H)} u siebie · ${esc(A)} na wyjeździe)`, `<div class="card">
      ${v.home && v.away ? [vrow('Mecze', v.home.n, v.away.n, true, (x) => x), vrow('Punkty na mecz', v.home.ppg, v.away.ppg), vrow('Gole zdobyte / mecz', v.home.gfAvg, v.away.gfAvg), vrow('Gole stracone / mecz', v.home.gaAvg, v.away.gaAvg, false), vrow('xG / mecz', v.home.xgf, v.away.xgf), vrow('xGA / mecz', v.home.xga, v.away.xga, false), vrow('Strzały', v.home.sf, v.away.sf), vrow('Strzały celne', v.home.stf, v.away.stf), vrow('Rożne', v.home.cf, v.away.cf), vrow('Kartki', v.home.kf, v.away.kf, false), vrow('Gole 1. poł.', v.home.ht1f, v.away.ht1f), vrow('Gole 2. poł.', v.home.ht2f, v.away.ht2f)].join('') : '<div class="small muted">Za mało danych home/away.</div>'}
      <div class="legend" style="justify-content:center;gap:16px"><span><i class="dot" style="background:var(--home)"></i>${esc(H)} (dom)</span><span><i class="dot" style="background:var(--away)"></i>${esc(A)} (wyjazd)</span></div></div>`)}
    ${section('Sezon – statystyki zaawansowane', `<div class="card">${sh && sa ? [cmp('xG / mecz', sh.xgf, sa.xgf), cmp('xGA / mecz', sh.xga, sa.xga, { higherBetter: false }), cmp('Strzały / mecz', sh.sf, sa.sf), cmp('Strzały dopuszczone', sh.sa, sa.sa, { higherBetter: false }), cmp('Celne / mecz', sh.stf, sa.stf), cmp('Celność', c.profiles[H]?.accuracy, c.profiles[A]?.accuracy, { fmt: (x) => pct(x, 0) }), cmp('Konwersja (gole/celne)', c.profiles[H]?.conversion, c.profiles[A]?.conversion, { fmt: (x) => pct(x, 0) }), cmp('xG na strzał', c.profiles[H]?.xgPerShot, c.profiles[A]?.xgPerShot, { fmt: (x) => f2(x, 3) }), cmp('Udział strzałów', c.profiles[H]?.shotShare, c.profiles[A]?.shotShare, { fmt: (x) => pct(x, 0) }), cmp('Rożne / mecz', sh.cf, sa.cf), cmp('Faule / mecz', sh.ff, sa.ff, { higherBetter: false }), cmp('Spalone / mecz', sh.of, sa.of, { higherBetter: false })].join('') : '<div class="small muted">Brak meczów w bieżącym sezonie.</div>'}
      <div class="note mt">Statystyki niedostępne w źródle (posiadanie, podania progresywne, odbiory, PSxG, kontry, stałe fragmenty) nie są pokazywane ani szacowane.</div></div>`)}
    ${section('H2H – bezpośrednie mecze', h2.list.length ? `<div class="card">${h2.summary ? `<div class="small">Ostatnie ${h2.summary.n}: ${esc(H)} W-R-P <b>${h2.summary.W}-${h2.summary.D}-${h2.summary.L}</b> · śr. goli ${f2((h2.summary.gf + h2.summary.ga) / h2.summary.n)} · BTTS ${pct(h2.summary.btts, 0)} · O2.5 ${pct(h2.summary.o25, 0)}${h2.summary.cf != null ? ` · rożne ${f2(h2.summary.cf + h2.summary.ca, 1)}` : ''}</div>` : ''}
      <div class="mt">${h2.list.map((m) => `<div class="row small" style="padding:3px 0"><span class="dim" style="width:84px">${m.date}</span><span class="grow ellip">${esc(m.home)} – ${esc(m.away)}</span><b class="num">${m.hg}:${m.ag}</b><span class="dim num">(${m.hthg ?? '–'}:${m.htag ?? '–'})</span></div>`).join('')}</div>
      <div class="note mt">H2H ma niską wagę i nie wchodzi do modelu – mecze sprzed ${h2.oldestYears ?? '?'} lat rozgrywały inne składy i trenerzy.</div></div>` : '<div class="card small muted">Brak bezpośrednich meczów w dostępnych danych (3 sezony).</div>')}`;
}

function tactical() {
  const c = M.ctx, an = M.rep.analysis, H = M.H, A = M.A, ph = c.profiles[H], pa = c.profiles[A];
  const shotsShare = an.counts.s ? an.counts.s.mean[0] / (an.counts.s.mean[0] + an.counts.s.mean[1]) : null;
  const cornShare = an.counts.c ? an.counts.c.mean[0] / (an.counts.c.mean[0] + an.counts.c.mean[1]) : null;
  const tempo = an.counts.s && c.inputs.counts.s ? (an.counts.s.total / (c.inputs.counts.s.lg[0] + c.inputs.counts.s.lg[1])) : null;
  const adv = shotsShare == null ? 'brak danych' : shotsShare > 0.56 ? `przewaga ${H}` : shotsShare < 0.44 ? `przewaga ${A}` : 'sytuacja neutralna';
  const open = an.lamTotal > c.leagueAvg.totGoals * 1.1 ? 'otwarty (λ powyżej średniej ligi)' : an.lamTotal < c.leagueAvg.totGoals * 0.9 ? 'raczej zamknięty (λ poniżej średniej ligi)' : 'zbliżony do średniej ligi';
  const tags = (p) => (p?.tags?.length ? p.tags.map((t) => `<span class="pill" style="margin:2px">${esc(t)}</span>`).join('') : '<span class="small dim">Brak wyraźnych cech na tle ligi.</span>');
  return `
    <div class="warnbox">Profil statystyczny na podstawie strzałów, xG, rożnych, fauli i kartek. Źródło nie zawiera danych zdarzeniowych (formacje, pressing, podania), więc formacje i schematy nie są tu zgadywane.</div>
    ${section('TACTICAL ADVANTAGE', `<div class="card"><dl class="kv">
      <dt>Przewaga</dt><dd>${esc(adv)}</dd>
      <dt>Przewidywany udział strzałów</dt><dd>${shotsShare != null ? `${pct(shotsShare, 0)} : ${pct(1 - shotsShare, 0)}` : '—'}</dd>
      <dt>Przewidywany udział rożnych (teren)</dt><dd>${cornShare != null ? `${pct(cornShare, 0)} : ${pct(1 - cornShare, 0)}` : '—'}</dd>
      <dt>Tempo (strzały vs średnia ligi)</dt><dd>${tempo != null ? `×${f2(tempo)}` : '—'}</dd>
      <dt>Charakter meczu</dt><dd class="small">${esc(open)}</dd>
      <dt>Więcej sytuacji stworzy</dt><dd>${an.lam[0] > an.lam[1] * 1.15 ? esc(H) : an.lam[1] > an.lam[0] * 1.15 ? esc(A) : 'porównywalnie'}</dd>
    </dl></div>`)}
    ${section(`Profil ${esc(H)}`, `<div class="card">${tags(ph)}</div>`)}
    ${section(`Profil ${esc(A)}`, `<div class="card">${tags(pa)}</div>`)}
    ${section('Kluczowe zestawienia', `<div class="card small"><ul class="list-plain">
      ${c.inputs.counts.st ? `<li>Atak ${esc(H)} (rating strzałów celnych ${f2(c.inputs.counts.st.att[0])}) vs obrona ${esc(A)} (${f2(c.inputs.counts.st.def[1])} – poniżej 1 = dopuszcza mniej).</li><li>Atak ${esc(A)} (${f2(c.inputs.counts.st.att[1])}) vs obrona ${esc(H)} (${f2(c.inputs.counts.st.def[0])}).</li>` : ''}
      ${c.inputs.counts.c ? `<li>Rożne: ${esc(H)} wymusza ${f2(c.inputs.counts.c.att[0])}× średnią, ${esc(A)} dopuszcza ${f2(c.inputs.counts.c.def[1])}×.</li>` : ''}
      ${c.inputs.counts.f ? `<li>Faule: ${esc(H)} ${f2(c.inputs.counts.f.att[0])}×, ${esc(A)} ${f2(c.inputs.counts.f.att[1])}× średniej ligi.</li>` : ''}
    </ul></div>`)}`;
}

function lineups() {
  const l = M.live || {}, lu = l.lineups || {};
  const adjRows = [['gH', `Gole ${M.H}`], ['gA', `Gole ${M.A}`], ['sH', `Strzały ${M.H}`], ['sA', `Strzały ${M.A}`], ['c', 'Rożne (oba)'], ['k', 'Kartki (oba)'], ['f', 'Faule (oba)']];
  let lineupHtml;
  if (lu.configured === false) lineupHtml = `<div class="card small">Oficjalne składy pojawiają się ok. 60 min przed meczem – w aplikacji wymagają płatnego klucza <span class="mono">API_FOOTBALL_KEY</span>, więc sprawdź je u bukmachera lub w Flashscore.${M.p.league === 'E0' ? ' Absencje Premier League masz niżej – za darmo z oficjalnych danych FPL.' : ''}</div>`;
  else if (!M.live) lineupHtml = '<div class="skel"></div>';
  else if (lu.error) lineupHtml = `<div class="card small">API-Football: ${esc(lu.error)}</div>`;
  else lineupHtml = `${lu.lineups?.length ? `<div class="grid md-g2">${lu.lineups.map((t) => `<div class="card"><div class="row"><b class="grow">${esc(t.team)}</b><span class="pill">${esc(t.formation || '—')}</span></div><div class="tiny dim">trener ${esc(t.coach || '—')}</div><ol class="list-plain mt">${t.startXI.map((p) => `<li>${esc(p.name)} <span class="dim">${esc(p.pos || '')}</span></li>`).join('')}</ol><div class="tiny dim mt">Ławka: ${t.subs.map((p) => esc(p.name)).join(', ')}</div></div>`).join('')}</div><div class="pill ${lu.lineupsConfirmed ? 'good' : 'warn'} mt">${lu.lineupsConfirmed ? 'Składy oficjalne' : 'Składy niepełne'}</div>` : '<div class="card small muted">Składy nie zostały jeszcze opublikowane (zwykle ~60 min przed meczem). Aplikacja sprawdza je automatycznie.</div>'}
      ${section('Kluczowe absencje', lu.injuries?.length ? `<div class="card">${lu.injuries.map((i) => `<div class="row small" style="padding:3px 0"><span class="grow">${esc(i.player)} <span class="dim">· ${esc(i.team)}</span></span><span class="pill ${i.type === 'Missing Fixture' ? 'bad' : 'warn'}">${esc(i.type === 'Missing Fixture' ? 'nie zagra' : i.type === 'Questionable' ? 'niepewny' : i.type || '')}</span><span class="dim">${esc(i.reason || '')}</span></div>`).join('')}<div class="note mt">Skala wpływu absencji wymaga statystyk zawodników (minuty, udział w golach) – niedostępnych w tej wersji. Oceń wpływ i zastosuj korektę poniżej.</div></div>` : '<div class="card small muted">Brak zgłoszonych absencji w API-Football.</div>')}`;
  return `
    ${section('Składy', lineupHtml)}
    ${fplBlock()}
    ${section('Sędzia, stadion, pogoda', `<div class="card"><dl class="kv">
      <dt>Sędzia</dt><dd>${esc(lu.referee || M.data.fixture.ref || 'nieznany')}</dd>
      ${M.ctx.referee?.n ? `<dt>Kartki sędziego</dt><dd>${M.ctx.referee.avgCards}/mecz (${M.ctx.referee.n} m.) vs liga ${M.ctx.referee.leagueAvg}</dd>` : ''}
      <dt>Stadion</dt><dd>${esc(lu.venue ? `${lu.venue.name}, ${lu.venue.city}` : 'niedostępny')}</dd>
      <dt>Pogoda</dt><dd>${l.weather ? `${l.weather.temp}°C · opad ${l.weather.precip} mm · wiatr ${l.weather.wind} km/h · wilg. ${l.weather.humidity}%` : 'niedostępna'}</dd>
    </dl>${l.weather ? `<div class="note mt">${esc(l.weather.place)} · ${esc(l.weather.source)}. Wpływ pogody na model: brak automatycznej korekty – istotny jedynie przy silnym wietrze (>40 km/h) lub ulewie.</div>` : ''}</div>`)}
    ${section('Korekty analityka', `<div class="card">
      <div class="small muted">Gdy wiesz o absencji lub rotacji, której model nie zna, zmień oczekiwane wartości. Wszystkie rynki przeliczą się natychmiast, a raport zostanie oznaczony jako skorygowany.</div>
      <div class="mt">${adjRows.map(([k, l]) => `<div class="slider"><span class="ellip">${esc(l)}</span><input type="range" min="-30" max="30" step="5" value="${M.adj[k] || 0}" data-adj="${k}"><span class="v">${(M.adj[k] || 0) > 0 ? '+' : ''}${M.adj[k] || 0}%</span></div>`).join('')}</div>
      <button class="btn sm ghost mt" id="adj-reset">Wyczyść korekty</button></div>`)}`;
}

const OUT = (p) => ['i', 's', 'u', 'n'].includes(p.status) || (p.chance != null && p.chance <= 25);
function fplSuggest(list) {
  if (!list) return 0;
  const lost = list.reduce((s, p) => s + (OUT(p) ? p.xgiShare : p.chance != null && p.chance <= 75 ? p.xgiShare * 0.5 : 0), 0);
  return -Math.min(30, Math.round((lost * 50) / 5) * 5);
}
function fplBlock() {
  const f = M.live?.fpl;
  if (!f) return '';
  if (f.error) return section('Absencje (Fantasy Premier League)', `<div class="card small muted">Nie udało się pobrać danych FPL: ${esc(f.error)}</div>`);
  const team = (list, name) => {
    if (!list) return `<div class="card small muted">Brak dopasowania drużyny ${esc(name)} w FPL.</div>`;
    if (!list.length) return `<div class="card small"><b>${esc(name)}</b><div class="muted mt">Brak zgłoszonych kontuzji i zawieszeń.</div></div>`;
    return `<div class="card" style="padding:0"><div class="mk"><b>${esc(name)}</b></div>${list.slice(0, 10).map((p) => `<div class="mk"><div class="top"><div class="nm">${esc(p.name)} <small>${esc(p.pos)} · ${p.starts}/${p.games} w podst. składzie · ${p.goals} G, ${p.assists} A · ${pct(p.xgiShare, 0)} xGI drużyny</small></div>
      <span class="pill ${OUT(p) ? 'bad' : 'warn'}">${OUT(p) ? 'nie zagra' : `${p.chance ?? '?'}% szans`}</span></div>
      <div class="sub"><span>wpływ: <b>${esc(p.impact)}</b></span>${p.news ? `<span>${esc(p.news)}</span>` : ''}</div></div>`).join('')}</div>`;
  };
  const sH = fplSuggest(f.home), sA = fplSuggest(f.away);
  return section('Kluczowe absencje (Fantasy Premier League)', `<div class="grid md-g2">${team(f.home, M.H)}${team(f.away, M.A)}</div>
    ${sH || sA ? `<div class="card mt"><div class="small">Sugerowana korekta goli na podstawie udziału nieobecnych w xG+xA drużyny (zakładamy, że zmiennik odrabia połowę): <b>${esc(M.H)} ${sH}%</b>, <b>${esc(M.A)} ${sA}%</b>.</div><button class="btn sm mt" id="fpl-apply">Zastosuj sugestię</button></div>` : ''}
    <div class="note mt">Źródło: oficjalne dane Fantasy Premier League (status i % szans gry), pobrano ${ago(f.fetchedAt)}. Model nie uwzględnia ich automatycznie – zastosuj korektę, jeśli uznasz ją za trafną.</div>`);
}

function players() {
  const lu = M.live?.lineups;
  return `${empty('layers', 'Projekcje zawodników – etap 2', 'Projekcje strzałów, celnych strzałów, goli, asyst, kartek i fauli zawodników wymagają statystyk indywidualnych (minuty, strzały/90, xG/90) z API-Football. Integracja klienta API jest gotowa (składy, absencje); moduł statystyk zawodników zostanie dodany w kolejnym etapie. Do tego czasu aplikacja nie generuje prognoz zawodników – zgodnie z zasadą „bez danych, bez prognozy”.')}
  ${lu?.lineups?.length ? `<div class="note center">Dostępne składy znajdziesz w zakładce Składy.</div>` : ''}`;
}

function counts(...keys) {
  const an = M.rep.analysis, H = M.H, A = M.A;
  const NAMES = { s: 'Strzały', st: 'Strzały celne', c: 'Rzuty rożne', k: 'Kartki (żółte + czerwone)', f: 'Faule', o: 'Spalone' };
  let html = '';
  for (const k of keys) {
    const c = an.counts[k];
    if (!c) { html += section(NAMES[k], `<div class="card small muted">Źródło nie publikuje tej statystyki dla ligi – rynek niedostępny (bez szacowania).</div>`); continue; }
    const ms = an.markets.filter((m) => m.stat === k);
    const tot = ms.filter((m) => m.id.startsWith(`${k}_tot_`));
    const team = ms.filter((m) => m.id.startsWith(`${k}_H_`) || m.id.startsWith(`${k}_A_`));
    const other = ms.filter((m) => !tot.includes(m) && !team.includes(m));
    const inp = M.ctx.inputs.counts[k];
    html += section(NAMES[k], `<div class="card"><dl class="kv">
      <dt>${esc(H)}</dt><dd>${c.mean[0]} <span class="dim">(80%: ${c.rangeH.join('–')})</span></dd><dt>${esc(A)}</dt><dd>${c.mean[1]} <span class="dim">(80%: ${c.rangeA.join('–')})</span></dd>
      <dt>Suma (średnia / mediana)</dt><dd>${c.total} / ${c.median}</dd><dt>Przedział 80%</dt><dd>${c.range80.join('–')}</dd>
      <dt>Średnia ligi (dom + wyjazd)</dt><dd>${f2(inp.lg[0] + inp.lg[1], 1)}</dd>
      ${c.refFactor ? `<dt>Mnożnik sędziego</dt><dd>×${c.refFactor}</dd>` : ''}
      <dt>Dyspersja (r drużyna / suma)</dt><dd>${inp.rTeam ?? '∞'} / ${inp.rTot ?? '∞'}</dd>
    </dl><div class="mt">${distBars(c.dist, { mean: c.total, label: NAMES[k] })}</div></div>
    <div class="mt">${cardList(tot)}</div>${team.length ? `<div class="h3">Linie drużyn</div>${cardList(team)}` : ''}${other.length ? `<div class="h3">Inne</div>${cardList(other)}` : ''}`);
  }
  if (keys.includes('k')) html += `<div class="note mt">Rynki kartek liczą żółte + czerwone (1 pkt). Kartki w podziale na połowy – brak danych w źródle.</div>`;
  if (keys.includes('c')) html += `<div class="note mt">Rożne w podziale na połowy – brak danych w źródle (nie szacujemy).</div>`;
  return html;
}

function risk() {
  const r = M.rep, dq = r.dq, an = r.analysis;
  const dist = { low: 0, medium: 0, high: 0, extreme: 0 };
  an.markets.forEach((m) => dist[m.risk.key]++);
  return `
    ${section('DATA COMPLETENESS & SOURCE QUALITY', `<div class="card">
      <div class="row"><div class="grow"><div class="kpi"><div class="v">${dq.score}/100</div><div class="l">wiarygodność researchu: <b>${dq.level}</b></div></div></div></div>
      <div class="mt">${dq.parts.map((p) => `<div class="small" style="margin:7px 0"><div class="row"><span class="grow">${esc(p.label)}</span><span class="dim">${esc(p.note)}</span><b class="num">${p.pts}/${p.max}</b></div><div class="meter mt" style="margin-top:4px"><div style="width:${(p.pts / p.max) * 100}%"></div></div></div>`).join('')}</div>
      <div class="sep"></div>
      <div class="small bold">Źródła sprawdzone (${M.data.sources.filter((s) => !s.error).length + (M.live?.odds?.prices ? 1 : 0) + (M.news ? 1 : 0)})</div>
      <ul class="list-plain small">${M.data.sources.map((s) => `<li>${esc(s.url)} – ${s.error ? `<span style="color:var(--bad)">${esc(s.error)}</span>` : `${s.rows} meczów${s.lastModified ? `, plik z ${new Date(s.lastModified).toLocaleString('pl-PL')}` : ''}`}</li>`).join('')}</ul>
      <div class="small bold mt">Potwierdzone</div><ul class="list-plain small">${dq.confirmed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      ${dq.unconfirmed.length ? `<div class="small bold mt">Niepotwierdzone</div><ul class="list-plain small">${dq.unconfirmed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="small bold mt">Niedostępne</div><ul class="list-plain small">${dq.unavailable.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <div class="note mt">Ostatnia aktualizacja danych ligi: ${fmtDT(M.data.fetchedAt)} · analiza: ${fmtDT(M.data.generatedAt)}.</div></div>`)}
    ${section('Sprzeczności w danych', r.contradictions.length ? `<div class="card"><ul class="list-plain">${r.contradictions.map((x) => `<li class="small">${esc(x)}</li>`).join('')}</ul></div>` : '<div class="card small muted">Nie wykryto istotnych sprzeczności.</div>')}
    ${section('Rozkład ryzyka rynków', `<div class="grid g4">${[['low', 'LOW RISK'], ['medium', 'MEDIUM'], ['high', 'HIGH'], ['extreme', 'EXTREME VAR.']].map(([k, l]) => `<div class="card kpi"><div class="v">${dist[k]}</div><div class="l">${l}</div></div>`).join('')}</div><div class="note mt">LOW RISK oznacza względnie stabilne założenia – nigdy gwarancję. Ryzyko rośnie przy małej próbce, niepełnych danych, niepotwierdzonych składach, rozbieżności z rynkiem i rynkach o wysokiej wariancji.</div>`)}
    ${section('Zgodność modeli', `<div class="card"><dl class="kv"><dt>1 – Dixon-Coles vs Monte Carlo</dt><dd>${f2(an.mc.agree.x1 * 100, 1)} pp</dd><dt>Over 2.5</dt><dd>${f2(an.mc.agree.o25 * 100, 1)} pp</dd><dt>BTTS</dt><dd>${f2(an.mc.agree.btts * 100, 1)} pp</dd><dt>Symulacje</dt><dd>${an.mc.N.toLocaleString('pl-PL')}</dd></dl><div class="note mt">Monte Carlo uwzględnia niepewność parametrów (λ losowane z rozkładu Gamma), dlatego ma grubsze ogony niż analityczny Dixon-Coles.</div></div>`)}
    ${section('Główne zagrożenia dla prognozy', `<div class="card"><ul class="list-plain small">${r.summary.changers.map((c) => `<li>${esc(c)}</li>`).join('')}<li>Wczesna czerwona kartka lub szybki gol zmieniają przebieg – model zakłada stałą intensywność.</li><li>Model nie zna motywacji (walka o utrzymanie, rotacje przed pucharami) – uwzględnij ją ręcznie.</li></ul></div>`)}`;
}

const FULL_Q = 'Zrób pełną, profesjonalną analizę tego meczu pod kątem zakładów: najpierw wyszukaj najświeższe informacje (składy, kontuzje, zawieszenia, rotacje, konferencje, motywacja, terminarz, pogoda), zestaw je z danymi modelu i kursami, wskaż gdzie model lub rynek się myli i daj werdykt według procedury (maks. 3 typy z minimalnym kursem, pewnością i stawką albo NO BET), na końcu największe ryzyka.';
function ai() {
  const qs = ['Gdzie rynek się myli w tym meczu?', 'Jakie są aktualne składy i kontuzje?', 'Co najbardziej przemawia za BTTS?', 'Która drużyna ma przewagę i dlaczego?', 'Jakie są największe ryzyka?', 'Co jeśli gospodarze strzelą pierwsi?', 'Ile rożnych i kartek?', 'Czy jest value w kursach?'];
  const busy = M.chat.some((m) => m.t === '…');
  return `<button class="btn pri full" id="ai-full" ${busy ? 'disabled' : ''}>${icon('spark', 18)}Pełna analiza AI (z wyszukiwaniem w sieci)</button>
    <div class="note mt">AI działa jak zawodowy analityk: sprawdza najświeższe newsy i składy w internecie, zestawia je z modelem i kursami i szuka przewagi nad bukmacherem – albo mówi wprost NO BET. Trwa to 20–40 s.</div>
    <div class="chips mt">${qs.map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <div class="chat mt" id="chat">${M.chat.map((m) => `<div class="bubble ${m.r}">${esc(m.t)}${m.src?.length ? `<div class="tiny mt" style="white-space:normal">Źródła: ${m.src.map((s, i) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--acc)">[${i + 1}] ${esc((s.title || '').slice(0, 40))}</a>`).join(' · ')}</div>` : ''}${m.model ? `<div class="tiny dim mt">${esc(m.model)}</div>` : ''}</div>`).join('') || ''}</div>
    <form id="askf" class="row mt"><input class="inp" name="q" placeholder="Zadaj pytanie o ten mecz…" autocomplete="off"><button class="btn pri" type="submit">Zapytaj</button></form>`;
}

async function ask(q, label) {
  M.chat.push({ r: 'me', t: label || q });
  M.chat.push({ r: 'ai', t: '…' });
  renderBody();
  const an = M.rep.analysis;
  const lu = M.live?.lineups, fpl = M.live?.fpl;
  const extra = { lineupsText: lu?.lineups?.length ? `Składy: ${lu.lineups.map((t) => `${t.team} ${t.formation}`).join(', ')}. Absencje: ${(lu.injuries || []).map((i) => `${i.player} (${i.team})`).join(', ') || 'brak'}.` : null };
  let answer, src = [], model = null;
  try {
    const fx = M.data.fixture;
    const priced = an.markets.filter((m) => m.price).map((m) => ({ rynek: `${m.name} – ${m.sel}`, model: m.p, rynekBezMarzy: m.price.mktP, kurs: m.price.ref, pinnacle: m.price.pin, ev: m.price.ev, evKalibr: m.price.evBlend }));
    const context = {
      mecz: `${M.H} – ${M.A}`, liga: leagueLabel(M.p.league), termin: fx.ts ? new Date(fx.ts).toISOString() : null, teraz: new Date().toISOString(),
      naZywo: M.score?.score ? { status: M.score.status, minuta: M.score.minute, wynik: M.score.score, wydarzenia: M.score.events } : null,
      sedzia: fx.ref || M.ctx.referee, tabela: M.ctx.tablePos,
      model: { oczekiwaneGole: an.lam, metoda: M.ctx.inputs.method, skladowe: M.ctx.inputs.comps, przewagaDomu: M.ctx.inputs.homeAdv, glowne: an.main, polowy: an.halves },
      kursyIRynki: priced, ranking: M.rep.ranking.slice(0, 25).map((m) => ({ rynek: `${m.name} – ${m.sel}`, p: m.p, fair: m.fair, kurs: m.price?.ref, ev: m.price?.ev, ryzyko: m.risk.label, conf: m.confidence.score })),
      werdyktModelu: M.rep.summary.verdict.text, czynniki: M.rep.drivers, sprzecznosci: M.rep.contradictions,
      statystyki: Object.fromEntries(Object.entries(an.counts || {}).map(([k, v]) => [k, { srednie: v.mean, suma: v.total, przedzial80: v.range80 }])),
      forma10: { [M.H]: M.ctx.form[M.H]?.[10], [M.A]: M.ctx.form[M.A]?.[10] }, ostatnieMecze: { [M.H]: M.ctx.form[M.H]?.last?.slice(0, 6), [M.A]: M.ctx.form[M.A]?.last?.slice(0, 6) },
      domWyjazd: M.ctx.venue, h2h: M.ctx.h2h.list.slice(0, 6), profile: M.ctx.profiles,
      scenariusze: an.scenarios.map((s) => ({ t: s.title, p: s.p, wyniki: s.scores })), dokladne: an.exact.slice(0, 8),
      absencjeFPL: fpl && !fpl.error ? { [M.H]: fpl.home, [M.A]: fpl.away } : null, sklady: extra.lineupsText,
      newsy: [...(M.news?.home?.items || []), ...(M.news?.away?.items || [])].slice(0, 15).map((n) => ({ t: n.title, kat: n.cls.label, zrodlo: n.source, wiek: n.age })),
      jakoscDanych: { score: M.rep.dq.score, niedostepne: M.rep.dq.unavailable },
    };
    const r = await api('ask', { method: 'POST', body: { question: q, context } });
    answer = r.answer; src = r.sources || []; model = r.model + (r.searched?.length ? ` · wyszukano: ${r.searched.slice(0, 4).join('; ')}` : '');
  } catch (e) {
    answer = (e.status === 501 ? '' : `Błąd AI: ${e.message}\n(odpowiedź poniżej z analityka offline)\n\n`) + offlineAnswer(q, M.ctx, an, M.rep.summary, extra) + (e.status === 501 ? '\n\n(analityk offline – dodaj darmowy GEMINI_API_KEY, aby włączyć AI)' : '');
  }
  M.chat[M.chat.length - 1] = { r: 'ai', t: answer, src, model };
  if (M.tab === 'ai') renderBody();
}

const KEYM = ['1x2_H', '1x2_D', '1x2_A', 'dc_1X', 'dc_X2', 'ou_2.5_O', 'ou_2.5_U', 'btts_Y', 'btts_N', 'ou_1.5_O', 'ou_3.5_U', 'ttH_0.5_O', 'ttA_0.5_O'];
function post() {
  const res = M.data.result || (M.score?.status === 'ft' && M.score.score ? { hg: M.score.score[0], ag: M.score.score[1], hthg: M.score.ht?.[0] ?? null, htag: M.score.ht?.[1] ?? null, xg: null, s: null, st: null, c: null, f: null, y: null, r: null } : null);
  if (!res) return empty('info', 'Analiza po meczu', 'Dostępna po zakończeniu spotkania i publikacji wyniku w źródle (zwykle do 1–2 dni). Prognoza sprzed meczu jest zapisywana automatycznie, a aplikacja porówna ją z wynikiem i statystykami.');
  const an = M.rep.analysis;
  const H = M.H, A = M.A;
  const y = res.hg > res.ag ? 0 : res.hg === res.ag ? 1 : 2;
  const p = [an.main.pH, an.main.pD, an.main.pA];
  const brier = p.reduce((s, x, i) => s + (x - (i === y ? 1 : 0)) ** 2, 0);
  const scored = an.markets.map((m) => ({ m, o: settle(m.id, res) })).filter((x) => x.o);
  const hits = scored.filter((x) => x.m.p >= 0.5);
  const hitRate = hits.length ? hits.filter((x) => x.o === 'W' || x.o === 'HW').length / hits.length : null;
  const cmpRow = (l, pred, act) => `<tr><td>${l}</td><td class="r">${pred}</td><td class="r bold">${act ?? '—'}</td></tr>`;
  const c = an.counts;
  const exactP = an.grid[res.hg]?.[res.ag];
  const tracked = predictions()[M.key]?.picks || [];
  return `
    <div class="card"><div class="row"><div class="grow"><div class="bold">Wynik ${res.hg}:${res.ag}</div><div class="small muted">P(wyniku 1X2) w modelu: ${pct(p[y])} · P(dokładnego wyniku): ${pct(exactP)}</div></div><div class="kpi right"><div class="v">${f2(brier, 3)}</div><div class="l">Brier 1X2 (0 = idealnie)</div></div></div>
    <div class="note mt">${p[y] < 0.2 ? 'Wynik był zdarzeniem o niskim prawdopodobieństwie w modelu.' : p[y] > 0.5 ? 'Wynik zgodny z faworytem modelu.' : 'Wynik w zakresie umiarkowanie prawdopodobnych.'} Pojedynczy mecz nie jest podstawą do zmiany modelu – oceniaj długoterminowo w Centrum Modelu.</div></div>
    ${section('Prognoza vs rzeczywistość', `<div class="tbl-wrap"><table><thead><tr><th>Statystyka</th><th class="r">Model</th><th class="r">Faktycznie</th></tr></thead><tbody>
      ${cmpRow('Gole ' + esc(H), f2(an.lam[0]), res.hg)}${cmpRow('Gole ' + esc(A), f2(an.lam[1]), res.ag)}
      ${res.xg ? cmpRow('xG meczu (H–A)', `${f2(an.lam[0])}–${f2(an.lam[1])}`, `${res.xg[0]}–${res.xg[1]}`) : ''}
      ${c.s && res.s ? cmpRow('Strzały (H–A)', `${c.s.mean[0]}–${c.s.mean[1]}`, `${res.s[0]}–${res.s[1]}`) : ''}${c.st && res.st ? cmpRow('Celne (H–A)', `${c.st.mean[0]}–${c.st.mean[1]}`, `${res.st[0]}–${res.st[1]}`) : ''}
      ${c.c && res.c ? cmpRow('Rożne (suma)', c.c.total, res.c[0] + res.c[1]) : ''}${c.k && res.y ? cmpRow('Kartki (suma)', c.k.total, res.y[0] + res.y[1] + (res.r ? res.r[0] + res.r[1] : 0)) : ''}${c.f && res.f ? cmpRow('Faule (suma)', c.f.total, res.f[0] + res.f[1]) : ''}
    </tbody></table></div>
    ${res.xg ? `<div class="note mt">${Math.abs(res.xg[0] + res.xg[1] - an.lamTotal) > 1 ? `Rzeczywiste xG (${f2(res.xg[0] + res.xg[1])}) różniło się od oczekiwanego (${f2(an.lamTotal)}) – model ${res.xg[0] + res.xg[1] > an.lamTotal ? 'nie docenił' : 'przecenił'} tempa meczu.` : 'Tempo meczu (xG) zgodne z oczekiwaniem modelu – odchylenia wyniku wynikają głównie ze skuteczności.'}</div>` : ''}`)}
    ${section('Rozliczenie rynków (P ≥ 50%)', `<div class="card small">Trafione: <b>${hits.filter((x) => x.o === 'W' || x.o === 'HW').length}/${hits.length}</b> (${pct(hitRate, 0)}) · rozliczono łącznie ${scored.length} rynków.</div>
      <div class="tbl-wrap mt"><table><thead><tr><th>Rynek</th><th class="r">P</th><th class="r">Wynik</th></tr></thead><tbody>${hits.sort((a, b) => (KEYM.indexOf(b.m.id) + 1 ? 100 - KEYM.indexOf(b.m.id) : 0) - (KEYM.indexOf(a.m.id) + 1 ? 100 - KEYM.indexOf(a.m.id) : 0) || b.m.p - a.m.p).slice(0, 30).map((x) => `<tr><td class="name">${esc(x.m.sel)} <span class="dim">· ${esc(x.m.name)}</span></td><td class="r">${pct(x.m.p, 0)}</td><td class="r"><span class="pill ${x.o === 'W' || x.o === 'HW' ? 'good' : x.o === 'P' ? '' : 'bad'}">${{ W: 'trafiony', HW: 'pół-wygrana', P: 'zwrot', HL: 'pół-przegrana', L: 'nietrafiony' }[x.o]}</span></td></tr>`).join('')}</tbody></table></div>`)}
    ${tracked.length ? section('Twoje śledzone rynki', `<div class="card">${tracked.map((t) => { const o = settle(t.id, res); const r = o ? returnOf(o, t.odds) : null; return `<div class="row small" style="padding:4px 0"><span class="grow">${esc(t.sel)} <span class="dim">@ ${t.odds}</span></span><span class="${r > 0 ? 'ev-pos' : 'ev-neg'}">${r == null ? '—' : (r > 0 ? '+' : '') + f2(r) + ' j.'}</span></div>`; }).join('')}</div>`) : ''}
    ${M.data.oddsFdClosing?.x12?.pin ? `<div class="note mt">Kursy zamknięcia Pinnacle 1X2: ${M.data.oddsFdClosing.x12.pin.join(' / ')} – wykorzystywane do CLV w Centrum Modelu.</div>` : ''}`;
}

// ---------- save / export ----------
function saveAnalysis() {
  const r = M.rep, an = r.analysis, fx = M.data.fixture;
  const rec = { key: M.key, hash: matchHash(M.p.league, fx.date, M.H, M.A), title: `${M.H} – ${M.A}`, league: fx.leagueName, ts: fx.ts, savedAt: Date.now(), lam: an.lam, main: an.main, verdict: r.summary.verdict, lines: r.summary.lines, dq: r.dq.score, adjusted: an.adjusted, top: r.ranking.slice(0, 12).map((m) => ({ id: m.id, name: m.name, sel: m.sel, p: m.p, fair: m.fair, odds: m.price?.ref ?? null, ev: m.price?.ev ?? null, conf: m.confidence.score, risk: m.risk.label })) };
  store.set(`saved:${M.key}`, rec);
  toast('Zapisano analizę (Obserwowane → Zapisane analizy)');
}
function exportJSON() {
  const blob = new Blob([JSON.stringify({ fixture: M.data.fixture, context: M.ctx, report: M.rep, live: M.live, generatedAt: Date.now() }, null, 1)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `matchlens-${M.H}-${M.A}.json`.replace(/\s+/g, '_') });
  document.body.appendChild(a); a.click(); a.remove();
}
