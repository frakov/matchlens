import { esc, pct, icon, setTop, dayKey, fmtDay, ago, empty, store, DISCLAIMER } from '../core.js';
import { getFixtures, matchRow, watchlist, keyHint } from './common.js';

export async function renderDashboard(view) {
  setTop('Pulpit', `<button class="iconbtn" id="rf" aria-label="Odśwież">${icon('refresh', 20)}</button>`);
  view.innerHTML = `<div class="h2">Dziś</div><div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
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

    view.innerHTML = `
      <div class="grid g4 mt">
        <div class="card kpi"><div class="v">${todayList.length}</div><div class="l">mecze dziś</div></div>
        <div class="card kpi"><div class="v">${fx.length}</div><div class="l">w oknie 10 dni</div></div>
        <div class="card kpi"><div class="v">${signals.length}</div><div class="l">różnice model vs rynek ≥3% EV</div></div>
        <div class="card kpi"><div class="v">${w}</div><div class="l">obserwowane</div></div>
      </div>
      <div class="list mt">
        <a class="mrow" href="#/coupons"><span class="brand-mark" style="background:var(--acc);color:#fff">${icon('ticket', 16)}</span><div class="teams"><div>Gotowe kupony</div><div class="meta">Podbicie, double, gole, rożne – na dziś i do 7 dni</div></div>${icon('back', 16).replace('<svg', '<svg style="transform:rotate(180deg);color:var(--t3)"')}</a>
        <a class="mrow" href="#/model"><span class="brand-mark" style="background:var(--good);color:#fff">${icon('chart', 16)}</span><div class="teams"><div>Centrum modelu</div><div class="meta">Skuteczność, kalibracja, backtest, metodologia</div></div>${icon('back', 16).replace('<svg', '<svg style="transform:rotate(180deg);color:var(--t3)"')}</a>
      </div>
      <div class="note mt">Źródła: ${esc((d.sources.footballDataCoUk || []).map((s) => s.name + (s.lastModified ? ` (plik z ${new Date(s.lastModified).toLocaleString('pl-PL')})` : '') + (s.error ? ` – błąd: ${s.error}` : '')).join(' · '))}${d.sources.footballDataOrg?.configured === false ? ' · football-data.org: brak klucza (tylko mecze z pliku kursów)' : ''}. Pobrano ${ago(d.generatedAt)}.</div>
      ${leaguesErr.length ? `<div class="warnbox mt">Nie wczytano danych lig: ${leaguesErr.map((l) => esc(l.name)).join(', ')}.</div>` : ''}
      ${st ? keyHint(st.integrations) : ''}

      <div class="h3">${icon('spark', 15)} Model vs rynek<span class="sp"></span><a class="small" style="color:var(--acc);text-transform:none;letter-spacing:0" href="#/matches/value">Wszystkie</a></div>
      ${signals.length ? `<div class="list">${signals.map((f) => matchRow(f)).join('')}</div>` : `<div class="card small muted">Brak meczów, w których model po kalibracji do kursu Pinnacle widzi ≥3% wartości. To normalny wynik – rynek jest efektywny.</div>`}

      <div class="h3">Dziś</div>
      ${todayList.length ? `<div class="list">${todayList.map((f) => matchRow(f)).join('')}</div>` : `<div class="card small muted">Brak meczów dziś w obsługiwanych ligach.</div>`}

      ${Object.keys(byDay).length ? Object.entries(byDay).map(([k, list]) => `<div class="dayhead">${fmtDay(list[0].ts)}</div><div class="list">${list.map((f) => matchRow(f)).join('')}</div>`).join('') : ''}
      ${!fx.length ? empty('ball', 'Brak nadchodzących meczów w pliku źródłowym', 'football-data.co.uk publikuje plik meczów z kursami zwykle we wtorek i piątek. Dodaj darmowy klucz football-data.org, aby widzieć pełny terminarz 10 dni, albo przeanalizuj dowolną parę drużyn.', '<div class="mt"><a class="btn pri" href="#/matches/any">Analizuj dowolny mecz</a></div>') : ''}

      ${best.length ? `<div class="h3">Najpełniejsze dane</div><div class="list">${best.map((f) => matchRow(f, { extra: `<span class="pill">dane ${f.pred.dataScore}/100</span>` })).join('')}</div>` : ''}
      ${DISCLAIMER}`;
  };
  await draw(false);
  document.getElementById('rf').onclick = async () => { await draw(true); };
}
