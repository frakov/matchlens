import { esc, pct, f2, icon, setTop, api, store, empty, fmtDT, DISCLAIMER } from '../core.js';
import { calibPlot } from '../charts.js';
import { LEAGUES, leagueLabel } from '../../../engine/leagues.js';
import { settle, returnOf } from '../../../engine/settle.js';
import { predictions } from './common.js';
import { noVig } from '../../../engine/odds.js';

export async function renderModel(view, code) {
  setTop('Centrum modelu');
  code = code && LEAGUES[code] ? code : store.get('btLeague') || 'E0';
  store.set('btLeague', code);
  view.innerHTML = `
    <div class="chips mt">${['tracking', 'backtest', 'method'].map((k, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-sec="${k}">${['Moje prognozy', 'Backtest ligi', 'Metodologia'][i]}</button>`).join('')}</div>
    <div id="sec-tracking"></div><div id="sec-backtest" class="hide"></div><div id="sec-method" class="hide"></div>${DISCLAIMER}`;
  view.querySelector('.chips').onclick = (e) => {
    const b = e.target.closest('[data-sec]'); if (!b) return;
    view.querySelectorAll('[data-sec]').forEach((c) => c.classList.toggle('on', c === b));
    ['tracking', 'backtest', 'method'].forEach((k) => document.getElementById(`sec-${k}`).classList.toggle('hide', k !== b.dataset.sec));
    if (b.dataset.sec === 'backtest' && !document.getElementById('sec-backtest').dataset.loaded) backtest(code);
  };
  method();
  await tracking();
}

async function tracking() {
  const el = document.getElementById('sec-tracking');
  const preds = Object.values(predictions());
  if (!preds.length) { el.innerHTML = empty('chart', 'Brak zapisanych prognoz', 'Każdy otwarty mecz przed rozpoczęciem zapisuje prognozę modelu na tym urządzeniu. Po meczu aplikacja pobiera wynik i liczy Brier Score, Log Loss, trafność, kalibrację, ROI i CLV śledzonych rynków.'); return; }
  el.innerHTML = '<div class="skel mt"></div>';
  const due = preds.filter((p) => p.ts && p.ts < Date.now() - 2.5 * 3600000);
  const leagues = [...new Set(due.map((p) => p.league))];
  const results = {};
  await Promise.all(leagues.map(async (l) => {
    const since = due.filter((p) => p.league === l).map((p) => p.date).sort()[0];
    try { results[l] = (await api(`results?league=${l}&since=${since}`, { ttl: 30 * 60000 })).results; } catch { results[l] = []; }
  }));
  const graded = [];
  for (const p of due) {
    const r = (results[p.league] || []).find((m) => m.home === p.home && m.away === p.away && Math.abs(Date.parse(m.date) - Date.parse(p.date)) < 3 * 86400000);
    if (r) graded.push({ p, r });
  }
  const g1 = graded.filter((x) => x.p.p?.H != null);
  const y = (r) => (r.hg > r.ag ? 0 : r.hg === r.ag ? 1 : 2);
  const brier = g1.length ? g1.reduce((s, { p, r }) => s + [p.p.H, p.p.D, p.p.A].reduce((a, v, i) => a + (v - (i === y(r) ? 1 : 0)) ** 2, 0), 0) / g1.length : null;
  const ll = g1.length ? g1.reduce((s, { p, r }) => s - Math.log(Math.max(1e-6, [p.p.H, p.p.D, p.p.A][y(r)])), 0) / g1.length : null;
  const acc = g1.length ? g1.filter(({ p, r }) => { const a = [p.p.H, p.p.D, p.p.A]; return a.indexOf(Math.max(...a)) === y(r); }).length / g1.length : null;
  const ouB = g1.length ? g1.reduce((s, { p, r }) => s + (p.p.O25 - (r.hg + r.ag > 2.5 ? 1 : 0)) ** 2, 0) / g1.length : null;
  const bttsB = g1.length ? g1.reduce((s, { p, r }) => s + (p.p.BTTS - (r.hg > 0 && r.ag > 0 ? 1 : 0)) ** 2, 0) / g1.length : null;
  // tracked picks
  const picks = [];
  for (const { p, r } of graded) for (const t of p.picks || []) {
    const o = settle(t.id, r);
    if (!o) continue;
    let clv = null;
    const cl = r.close?.x12?.pin;
    const idx = { '1x2_H': 0, '1x2_D': 1, '1x2_A': 2 }[t.id];
    if (cl && idx != null) clv = t.odds / (1 / noVig(cl)[idx]) - 1;
    const clo = r.close?.ou25?.pin;
    if (clo && (t.id === 'ou_2.5_O' || t.id === 'ou_2.5_U')) clv = t.odds / (1 / noVig(clo)[t.id.endsWith('O') ? 0 : 1]) - 1;
    picks.push({ ...t, o, ret: returnOf(o, t.odds), clv, match: `${p.home} – ${p.away}`, league: p.league });
  }
  const sumRet = picks.reduce((s, x) => s + x.ret, 0);
  const byGroup = {};
  for (const x of picks) { const k = x.g || 'Inne'; (byGroup[k] ||= []).push(x); }
  const byConf = {};
  for (const x of picks) { const k = x.conf >= 7 ? '7–10' : x.conf >= 5 ? '5–6' : '1–4'; (byConf[k] ||= []).push(x); }
  const byOdds = {};
  for (const x of picks) { const k = x.odds < 1.6 ? '<1.60' : x.odds < 2.2 ? '1.60–2.19' : x.odds < 3.5 ? '2.20–3.49' : '3.50+'; (byOdds[k] ||= []).push(x); }
  const grpTable = (obj, label) => Object.keys(obj).length ? `<div class="tbl-wrap mt"><table><thead><tr><th>${label}</th><th class="r">n</th><th class="r">Trafność</th><th class="r">Yield</th></tr></thead><tbody>${Object.entries(obj).map(([k, l]) => `<tr><td>${esc(k)}</td><td class="r">${l.length}</td><td class="r">${pct(l.filter((x) => x.o === 'W' || x.o === 'HW').length / l.length, 0)}</td><td class="r">${pct(l.reduce((s, x) => s + x.ret, 0) / l.length)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const clvs = picks.map((x) => x.clv).filter((v) => v != null);
  el.innerHTML = `
    <div class="grid g4 mt">
      <div class="card kpi"><div class="v">${preds.length}</div><div class="l">zapisanych prognoz</div></div>
      <div class="card kpi"><div class="v">${g1.length}</div><div class="l">rozliczonych meczów</div></div>
      <div class="card kpi"><div class="v">${brier != null ? f2(brier, 3) : '—'}</div><div class="l">Brier 1X2 (los = 0.667)</div></div>
      <div class="card kpi"><div class="v">${ll != null ? f2(ll, 3) : '—'}</div><div class="l">Log Loss 1X2 (los = 1.099)</div></div>
      <div class="card kpi"><div class="v">${pct(acc, 0)}</div><div class="l">trafność faworyta modelu</div></div>
      <div class="card kpi"><div class="v">${ouB != null ? f2(ouB, 3) : '—'}</div><div class="l">Brier Over 2.5</div></div>
      <div class="card kpi"><div class="v">${bttsB != null ? f2(bttsB, 3) : '—'}</div><div class="l">Brier BTTS</div></div>
      <div class="card kpi"><div class="v">${picks.length}</div><div class="l">rozliczonych śledzonych rynków</div></div>
    </div>
    ${picks.length ? `<div class="h3">Śledzone rynki</div><div class="grid g4"><div class="card kpi"><div class="v">${f2(sumRet)}</div><div class="l">wynik (jednostki, stawka 1)</div></div><div class="card kpi"><div class="v">${pct(sumRet / picks.length)}</div><div class="l">yield / ROI</div></div><div class="card kpi"><div class="v">${clvs.length ? pct(clvs.reduce((a, b) => a + b, 0) / clvs.length) : '—'}</div><div class="l">CLV vs Pinnacle (${clvs.length})</div></div><div class="card kpi"><div class="v">${pct(picks.filter((x) => x.o === 'W' || x.o === 'HW').length / picks.length, 0)}</div><div class="l">trafność</div></div></div>
      ${grpTable(byGroup, 'Rynek')}${grpTable(byConf, 'Confidence')}${grpTable(byOdds, 'Przedział kursu')}` : ''}
    <div class="warnbox mt">Krótkoterminowa skuteczność nie jest dowodem jakości modelu. Wiarygodna ocena wymaga setek prognoz; najlepszym wczesnym wskaźnikiem jest dodatnie CLV (kurs lepszy niż zamknięcie Pinnacle).</div>
    <div class="h3">Prognozy</div>
    <div class="card">${preds.sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 40).map((p) => { const g = graded.find((x) => x.p === p); return `<a class="row small" style="padding:6px 0" href="#/m/${p.league}/${p.date || '-'}/${encodeURIComponent(p.home)}/${encodeURIComponent(p.away)}"><span class="dim" style="width:72px">${p.ts ? fmtDT(p.ts) : '—'}</span><span class="grow ellip">${esc(p.home)} – ${esc(p.away)}</span>${p.p?.H != null ? `<span class="dim num">${pct(p.p.H, 0)}/${pct(p.p.D, 0)}/${pct(p.p.A, 0)}</span>` : ''}<b class="num">${g ? `${g.r.hg}:${g.r.ag}` : '—'}</b></a>`; }).join('')}</div>`;
}

async function backtest(code) {
  const el = document.getElementById('sec-backtest');
  el.dataset.loaded = '1';
  el.innerHTML = `<div class="mt"><select class="inp" id="btl">${Object.keys(LEAGUES).map((c) => `<option value="${c}" ${c === code ? 'selected' : ''}>${esc(leagueLabel(c))}</option>`).join('')}</select></div><div id="btb" class="mt"><div class="skel"></div><div class="note mt">Walk-forward: model dopasowywany co tydzień wyłącznie na meczach sprzed danego tygodnia…</div></div>`;
  document.getElementById('btl').onchange = (e) => { store.set('btLeague', e.target.value); backtest(e.target.value); };
  let b;
  try { b = await api(`backtest?league=${code}`, { ttl: 3600000 }); } catch (e) { document.getElementById('btb').innerHTML = empty('alert', 'Backtest niedostępny', esc(e.message)); return; }
  if (!b.ok) { document.getElementById('btb').innerHTML = empty('info', 'Za mało danych', esc(b.reason)); return; }
  const v = b.value;
  document.getElementById('btb').innerHTML = `
    <div class="card small">Okres: <b>${b.from} → ${b.to}</b> · ${b.n} meczów prognozowanych „na ślepo” (model znał tylko wcześniejsze wyniki).</div>
    <div class="tbl-wrap mt"><table><thead><tr><th>Metryka</th><th class="r">Model</th><th class="r">Rynek</th></tr></thead><tbody>
      <tr><td>Brier 1X2</td><td class="r bold">${b.market ? b.market.modelBrierSame : b.model.brier}</td><td class="r">${b.market?.brier ?? '—'}</td></tr>
      <tr><td>Log Loss 1X2</td><td class="r bold">${b.market ? b.market.modelLoglossSame : b.model.logloss}</td><td class="r">${b.market?.logloss ?? '—'}</td></tr>
      <tr><td>Brier Over 2.5</td><td class="r bold">${b.market?.modelOuBrierSame ?? b.model.ouBrier}</td><td class="r">${b.market?.ouBrier ?? '—'}</td></tr>
      <tr><td>Trafność faworyta</td><td class="r bold">${pct(b.model.acc, 1)}</td><td class="r">—</td></tr>
    </tbody></table></div>
    <div class="note mt">Rynek = kursy zamknięcia Pinnacle bez marży (gdy brak – średnia rynku). Niższy Brier/Log Loss = lepiej. Rynek zamknięcia Pinnacle to bardzo trudny benchmark – model bliski rynkowi jest dobrym wynikiem.</div>
    <div class="h3">Kalibracja</div>
    <div class="grid md-g2"><div class="card">${calibPlot(b.calibration.home, 'Wygrana gospodarzy')}</div><div class="card">${calibPlot(b.calibration.over25, 'Over 2.5')}</div></div>
    <div class="h3">Symulacja value (EV po kalibracji ≥ 3%)</div>
    ${v.all ? `<div class="tbl-wrap"><table><thead><tr><th>Rynek</th><th class="r">n</th><th class="r">Trafność</th><th class="r">Śr. kurs</th><th class="r">Yield</th><th class="r">CLV</th></tr></thead><tbody>${[['Wszystkie', v.all], ['1X2', v.x12], ['O/U 2.5', v.ou]].filter(([, x]) => x).map(([l, x]) => `<tr><td>${l}</td><td class="r">${x.n}</td><td class="r">${pct(x.hit, 0)}</td><td class="r">${x.avgOdds}</td><td class="r ${x.yield > 0 ? 'ev-pos' : ''}">${pct(x.yield)}</td><td class="r">${x.clv != null ? pct(x.clv) : '—'}</td></tr>`).join('')}</tbody></table></div><div class="note mt">${esc(v.note)}</div>` : '<div class="card small muted">Brak sygnałów value w okresie backtestu.</div>'}`;
}

function method() {
  document.getElementById('sec-method').innerHTML = `<div class="card mt small" style="line-height:1.6">
    <div class="bold">Dane</div>
    Wyniki, xG, strzały, celne, rożne, faule, kartki, sędziowie, wyniki do przerwy i kursy (Pinnacle, Bet365, średnia i maksimum rynku, zamknięcia) z football-data.co.uk – 3 ostatnie sezony. Opcjonalnie: terminarz (football-data.org), kursy na żywo (The Odds API), składy/absencje (API-Football), pogoda (Open-Meteo), nagłówki (Google News RSS).
    <div class="bold mt">Model goli</div>
    Ratingi ataku i obrony (model multiplikatywny Mahera) dopasowywane iteracyjnie z wagą czasową (połowiczny zanik 150 dni) i bayesowskim ściąganiem do średniej ligi (4 mecze pozorne). Osobne średnie dla gospodarzy i gości = przewaga własnego boiska. Oczekiwane gole = 60% model xG + 40% model goli (gdy brak xG: 50% model strzałów celnych × konwersja ligi). Rozkład wyników: Poisson z korektą Dixon-Coles (ρ dopasowane do ligi).
    <div class="bold mt">Monte Carlo</div>
    10 000 symulacji na mecz (ziarno deterministyczne): λ losowane z rozkładu Gamma (niepewność parametrów zależna od liczby meczów), gole w połowach z ligowych/drużynowych udziałów 1. połowy. Źródło rynków połówkowych, HT/FT, comebacków i scenariuszy.
    <div class="bold mt">Strzały, rożne, kartki, faule, spalone</div>
    Te same ratingi atak/obrona dla każdej statystyki, rozkład ujemny dwumianowy z dyspersją dopasowaną metodą momentów do reszt modelu. Kartki skalowane historią sędziego (ściąganie do średniej, 8 meczów pozornych).
    <div class="bold mt">Kursy i value</div>
    Prawdopodobieństwo implikowane = 1/kurs; marża usuwana proporcjonalnie. EV = P × kurs − 1. „EV po kalibracji” używa 50/50 mieszanki modelu i rynku Pinnacle bez marży, a rozbieżność &gt;12 pp traktowana jest jako sygnał braku informacji w modelu, nie jako value. Ocena value: &lt;1.5% brak, 1.5–4% niska, 4–8% umiarkowana, &gt;8% wysoka.
    <div class="bold mt">Ryzyko i confidence</div>
    Ryzyko: bazowa wariancja rynku + mała próbka, niepełne dane, niepotwierdzone składy, rozbieżność z rynkiem, niskie prawdopodobieństwo. Confidence (1–10): jakość i ilość danych, zgodność Dixon-Coles z Monte Carlo, zgodność z rynkiem, potwierdzenie składów, typ rynku. Confidence ≠ prawdopodobieństwo wygranej.
    <div class="bold mt">Czego model nie robi</div>
    Nie zna motywacji, rotacji, kontuzji ani taktyki, jeśli nie ma ich w danych – wtedy użyj korekt analityka. Nie generuje prognoz zawodników bez statystyk indywidualnych. Nie składa zakładów i nie loguje się do bukmacherów.
  </div>`;
}
