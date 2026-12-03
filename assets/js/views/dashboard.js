import { esc, pct, icon, setTop, dayKey, fmtDay, fmtTime, ago, empty, store, DISCLAIMER, crest, matchHash } from '../core.js';
import { getFixtures, matchRow, watchlist, keyHint } from './common.js';

export async function renderDashboard(view) {
  setTop('Pulpit', `<button class="iconbtn" id="rf" aria-label="Odśwież">${icon('refresh', 20)}</button>`);
  view.innerHTML = `<div class="hero-date">${fmtDay(Date.now())}</div><div class="skel" style="height:88px"></div><div class="skel" style="height:150px"></div><div class="skel"></div>`;
  const draw = async (force) => {
    let d;
    try { d = await getFixtures(force); } catch (e) {
      view.innerHTML = `<div class="mt">${empty('alert', 'Nie udało się pobrać meczów', esc(e.message), '<div class="mt"><button class="btn" onclick="location.reload()">Spróbuj ponownie</button></div>')}</div>`;
      return;
    }
    const fx = d.fixtures;
    const today = dayKey(Date.now());
    const todayList = fx.filter((f) => dayKey(f.ts) === today);
    const later = fx.filter((f) => dayKey(f.ts) !== today);
    const signals = fx.filter((f) => f.pred?.bestEdge && f.pred.bestEdge.ev >= 0.03).sort((a, b) => b.pred.bestEdge.ev - a.pred.bestEdge.ev).slice(0, 6);
    const best = fx.filter((f) => f.pred).sort((a, b) => b.pred.dataScore - a.pred.dataScore).slice(0, 5);
    const w = Object.keys(watchlist()).length;
    const st = store.get('status');
    const leaguesErr = d.leagues.filter((l) => !l.ok);
    const byDay = {};
    for (const f of later) (byDay[dayKey(f.ts)] ||= []).push(f);

    const chev = icon('back', 15).replace('<svg', '<svg class="chev"');
    const oppCard = (f) => `<a class="opp" href="${matchHash(f.league, f.date, f.home, f.away)}">
      <div class="opp-top"><span>${esc(f.leagueName.split(' · ').pop())}</span><span>${dayKey(f.ts) === today ? fmtTime(f.ts) : `${new Intl.DateTimeFormat('pl-PL', { weekday: 'short', timeZone: 'Europe/Warsaw' }).format(f.ts)} ${fmtTime(f.ts)}`}</span></div>
      <div class="opp-t">${crest(f.home, 26)}<span>${esc(f.home)}</span></div>
      <div class="opp-t">${crest(f.away, 26)}<span>${esc(f.away)}</span></div>
      <div class="opp-pick"><b>${esc(({ 1: `${f.home} wygra`, X: 'Remis', 2: `${f.away} wygra` })[f.pred.bestEdge.label] || f.pred.bestEdge.label)}</b><span class="ev">EV ${pct(f.pred.bestEdge.ev, 1)}</span></div>
    </a>`;
    view.innerHTML = `
      <div class="hero-date">${fmtDay(Date.now())}</div>
      <div class="statstrip">
        <div><b>${todayList.length}</b><span>dziś</span></div>
        <div><b>${fx.length}</b><span>10 dni</span></div>
        <div><b class="${signals.length ? 'acc' : ''}">${signals.length}</b><span>okazje</span></div>
        <div><b>${w}</b><span>obserwowane</span></div>
      </div>
      ${leaguesErr.length ? `<div class="warnbox mt">Nie wczytano danych lig: ${leaguesErr.map((l) => esc(l.name)).join(', ')}.</div>` : ''}

      <div class="tiles mt">
        <a class="tile" href="#/coupons"><span class="tic" style="--g1:#0a84ff;--g2:#5e5ce6">${icon('ticket', 20)}</span><b>Kupony</b><span>od ×3 do ×100</span></a>
        <a class="tile" href="#/model"><span class="tic" style="--g1:#30d158;--g2:#0fb5a6">${icon('chart', 20)}</span><b>Model</b><span>skuteczność i backtest</span></a>
      </div>

      ${signals.length ? `<div class="h3">Okazje<span class="sp"></span><a href="#/matches/value">Wszystkie</a></div>
      <div class="hscroll">${signals.map(oppCard).join('')}</div>
      <div class="note mt">Model po kalibracji do kursu rynkowego widzi tu ≥3% wartości. To sygnał do sprawdzenia, nie pewny typ.</div>` : ''}

      <div class="h3">Dziś</div>
      ${todayList.length ? `<div class="list">${todayList.map((f) => matchRow(f)).join('')}</div>` : `<div class="card small muted">Brak meczów dziś w obsługiwanych ligach.</div>`}

      ${Object.keys(byDay).length ? Object.entries(byDay).map(([k, list]) => `<div class="dayhead">${fmtDay(list[0].ts)}</div><div class="list">${list.map((f) => matchRow(f)).join('')}</div>`).join('') : ''}
      ${!fx.length ? empty('ball', 'Brak nadchodzących meczów w pliku źródłowym', 'football-data.co.uk publikuje plik meczów z kursami zwykle we wtorek i piątek. Dodaj darmowy klucz football-data.org, aby widzieć pełny terminarz 10 dni, albo przeanalizuj dowolną parę drużyn.', '<div class="mt"><a class="btn pri" href="#/matches/any">Analizuj dowolny mecz</a></div>') : ''}

      ${best.length ? `<div class="h3">Najpełniejsze dane</div><div class="list">${best.map((f) => matchRow(f, { extra: `<span class="pill">dane ${f.pred.dataScore}/100</span>` })).join('')}</div>` : ''}

      <details class="src mt"><summary>${icon('info', 15)}Źródła danych${chev}</summary>
        <div class="note mt">${esc((d.sources.footballDataCoUk || []).map((s) => s.name + (s.lastModified ? ` (plik z ${new Date(s.lastModified).toLocaleString('pl-PL')})` : '') + (s.error ? ` – błąd: ${s.error}` : '')).join(' · '))}${d.sources.footballDataOrg?.configured === false ? ' · football-data.org: brak klucza (tylko mecze z pliku kursów)' : ''}. Pobrano ${ago(d.generatedAt)}.</div>
        ${st ? keyHint(st.integrations) : ''}
      </details>
      ${DISCLAIMER}`;
  };
  await draw(false);
  document.getElementById('rf').onclick = async () => { await draw(true); };
}
