import { esc, pct, icon, setTop, dayKey, fmtDay, fmtTime, ago, empty, store, DISCLAIMER, crest, matchHash, teamHue } from '../core.js';
import { getFixtures, matchRow, watchlist, keyHint } from './common.js';

export async function renderDashboard(view) {
  setTop('Start', `<button class="iconbtn" id="rf" aria-label="Odśwież">${icon('refresh', 20)}</button>`);
  view.innerHTML = `<div class="hero-date">${fmtDay(Date.now())}</div><div class="skel" style="height:260px;border-radius:28px"></div><div class="skel" style="height:150px"></div><div class="skel"></div>`;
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
    const clCount = fx.filter((f) => f.league === 'CL').length;
    const st = store.get('status');
    const leaguesErr = d.leagues.filter((l) => !l.ok);
    const byDay = {};
    for (const f of later) (byDay[dayKey(f.ts)] ||= []).push(f);

    const chev = icon('back', 15).replace('<svg', '<svg class="chev"');
    const pickName = (f) => ({ 1: `${f.home} wygra`, X: 'Remis', 2: `${f.away} wygra` })[f.pred.bestEdge.label] || f.pred.bestEdge.label;
    const when = (f) => (dayKey(f.ts) === today ? `Dziś ${fmtTime(f.ts)}` : `${new Intl.DateTimeFormat('pl-PL', { weekday: 'long', timeZone: 'Europe/Warsaw' }).format(f.ts)} ${fmtTime(f.ts)}`);
    const feat = signals[0];
    const featCard = (f) => { const p = f.pred; return `<a class="feat" href="${matchHash(f.league, f.date, f.home, f.away)}" style="--hh:${teamHue(f.home)};--ha:${teamHue(f.away)}">
      <div class="feat-top"><span>Najmocniejszy sygnał</span><span>${esc(f.leagueName.split(' · ').pop())}</span></div>
      <div class="feat-teams">
        <div>${crest(f.home, 56)}<b>${esc(f.home)}</b></div>
        <div class="feat-vs">${fmtTime(f.ts)}<small>${dayKey(f.ts) === today ? 'dziś' : new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Europe/Warsaw' }).format(f.ts)}</small></div>
        <div>${crest(f.away, 56)}<b>${esc(f.away)}</b></div>
      </div>
      <div class="feat-bar"><i style="flex:${p.pH}"></i><i style="flex:${p.pD}"></i><i style="flex:${p.pA}"></i></div>
      <div class="feat-probs"><span>${Math.round(p.pH * 100)}%</span><span>remis ${Math.round(p.pD * 100)}%</span><span>${Math.round(p.pA * 100)}%</span></div>
      <div class="feat-pick"><div><small>Typ modelu</small><b>${esc(pickName(f))}</b></div><div class="feat-ev"><small>Wartość</small><b>+${(p.bestEdge.ev * 100).toFixed(1)}%</b></div></div>
    </a>`; };
    const oppCard = (f) => `<a class="opp" style="--hh:${teamHue(f.home)};--ha:${teamHue(f.away)}" href="${matchHash(f.league, f.date, f.home, f.away)}">
      <div class="opp-top"><span>${esc(f.leagueName.split(' · ').pop())}</span><span>${dayKey(f.ts) === today ? fmtTime(f.ts) : `${new Intl.DateTimeFormat('pl-PL', { weekday: 'short', timeZone: 'Europe/Warsaw' }).format(f.ts)} ${fmtTime(f.ts)}`}</span></div>
      <div class="opp-t">${crest(f.home, 26)}<span>${esc(f.home)}</span></div>
      <div class="opp-t">${crest(f.away, 26)}<span>${esc(f.away)}</span></div>
      <div class="opp-pick"><b>${esc(pickName(f))}</b><span class="ev">+${(f.pred.bestEdge.ev * 100).toFixed(1)}%</span></div>
    </a>`;
    view.innerHTML = `
      <div class="hero-date">${fmtDay(Date.now())}</div>
      <p class="hero-sub">${todayList.length ? `${todayList.length} ${todayList.length === 1 ? 'mecz' : 'mecze'} dziś` : 'Dziś brak meczów'}, ${fx.length} w ciągu 10 dni${signals.length ? `, ${signals.length} z sygnałem wartości` : ''}.</p>
      ${feat ? featCard(feat) : ''}
      ${leaguesErr.length ? `<div class="warnbox mt">Nie wczytano danych lig: ${leaguesErr.map((l) => esc(l.name)).join(', ')}.</div>` : ''}

      <div class="tiles">
        <a class="tile" href="#/coupons"><span class="tic" style="--g1:#0a84ff;--g2:#5e5ce6">${icon('ticket', 20)}</span><span><b>Kupony</b><span>od ×3 do ×100</span></span></a>
        <a class="tile" href="#/coupons/x20" onclick="sessionStorage.setItem('ml:cmode','super')"><span class="tic" style="--g1:#ff9f0a;--g2:#ff375f">${icon('bolt', 20)}</span><span><b>Super selekcja</b><span>tylko mocne typy</span></span></a>
        ${clCount ? `<a class="tile wide" href="#/coupons/x10" onclick="sessionStorage.setItem('ml:ccomp','CL')"><span class="tic" style="--g1:#1d3fbb;--g2:#0a84ff">${icon('ball', 20)}</span><span><b>Kupony Liga Mistrzów</b><span>${clCount} ${clCount === 1 ? 'mecz' : clCount < 5 ? 'mecze' : 'meczów'} w ciągu 10 dni</span></span></a>` : ''}
      </div>

      ${signals.length > 1 ? `<div class="h3">Więcej okazji<span class="sp"></span><a href="#/matches/value">Wszystkie</a></div>
      <div class="hscroll">${signals.slice(1).map(oppCard).join('')}</div>` : ''}
      ${signals.length ? `<p class="note">Sygnał oznacza, że model po kalibracji do kursu widzi co najmniej 3% wartości. To punkt wyjścia do sprawdzenia, nie pewny typ.</p>` : ''}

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
