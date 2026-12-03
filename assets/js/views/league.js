import { esc, pct, f2, icon, setTop, api, store, empty, formSeq, fmtDT, DISCLAIMER } from '../core.js';
import { cmp } from '../charts.js';
import { LEAGUES, leagueLabel } from '../../../engine/leagues.js';

const COLS = [['pos', '#'], ['team', 'Drużyna'], ['P', 'M'], ['Pts', 'Pkt'], ['GD', 'RB'], ['xGF', 'xG'], ['xGA', 'xGA'], ['shots', 'Strz.'], ['corners', 'Rożne'], ['cards', 'Kartki'], ['att', 'Atak'], ['def', 'Obrona']];
let sortKey = 'pos', sortDir = 1;

export async function renderLeague(view, code) {
  code = code || store.get('lastLeague') || 'E0';
  if (!LEAGUES[code]) code = 'E0';
  store.set('lastLeague', code);
  setTop('Ligi');
  view.innerHTML = `<div class="mt"><select class="inp" id="lsel">${Object.keys(LEAGUES).map((c) => `<option value="${c}" ${c === code ? 'selected' : ''}>${esc(leagueLabel(c))}</option>`).join('')}</select></div><div id="lb" class="mt"><div class="skel"></div><div class="skel"></div></div>`;
  document.getElementById('lsel').onchange = (e) => (location.hash = `#/league/${e.target.value}`);
  let L;
  try { L = await api(`league?league=${code}`, { ttl: 20 * 60000 }); } catch (e) { document.getElementById('lb').innerHTML = empty('alert', 'Nie udało się wczytać ligi', esc(e.message)); return; }
  const a = L.averages;
  const draw = () => {
    const rows = [...L.table].sort((x, y) => {
      const A = x[sortKey], B = y[sortKey];
      if (typeof A === 'string') return sortDir * A.localeCompare(B);
      return sortDir * ((A ?? -1e9) - (B ?? -1e9));
    });
    document.getElementById('lb').innerHTML = `
      <div class="grid g4">
        <div class="card kpi"><div class="v">${a.matches}</div><div class="l">meczów w sezonie</div></div>
        <div class="card kpi"><div class="v">${f2(a.goals)}</div><div class="l">goli / mecz</div></div>
        <div class="card kpi"><div class="v">${pct(a.o25, 0)}</div><div class="l">over 2.5</div></div>
        <div class="card kpi"><div class="v">${pct(a.btts, 0)}</div><div class="l">BTTS</div></div>
        <div class="card kpi"><div class="v">${pct(a.homeWin, 0)}</div><div class="l">wygrane gospodarzy</div></div>
        <div class="card kpi"><div class="v">${a.corners ?? '—'}</div><div class="l">rożne / mecz</div></div>
        <div class="card kpi"><div class="v">${a.cards ?? '—'}</div><div class="l">kartki / mecz</div></div>
        <div class="card kpi"><div class="v">${a.xg ?? '—'}</div><div class="l">xG / mecz</div></div>
      </div>
      <div class="h3">Tabela i statystyki<span class="sp"></span><span class="tiny dim" style="text-transform:none;letter-spacing:0">dotknij nagłówka, by sortować</span></div>
      <div class="tbl-wrap"><table><thead><tr>${COLS.map(([k, l]) => `<th class="sort ${k === 'team' ? '' : 'r'}" data-sort="${k}">${l}${sortKey === k ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}<th>Forma</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${r.pos}</td><td class="name bold">${esc(r.team)}</td><td class="r">${r.P}</td><td class="r bold">${r.Pts}</td><td class="r">${r.GD > 0 ? '+' : ''}${r.GD}</td><td class="r">${r.xGF ?? '—'}</td><td class="r">${r.xGA ?? '—'}</td><td class="r">${r.shots ?? '—'}</td><td class="r">${r.corners ?? '—'}</td><td class="r">${r.cards ?? '—'}</td><td class="r">${f2(r.att)}</td><td class="r">${f2(r.def)}</td><td>${formSeq(r.form)}</td></tr>`).join('')}</tbody></table></div>
      <div class="note mt">Atak/obrona: ratingi modelu (1.00 = średnia ligi; obrona &lt; 1 = traci mniej). xG, strzały, rożne, kartki – średnie na mecz w sezonie.</div>
      <div class="h3">Porównaj drużyny</div>
      <div class="card"><div class="grid g2"><select class="inp" id="ca">${L.table.map((r, i) => `<option ${i === 0 ? 'selected' : ''}>${esc(r.team)}</option>`).join('')}</select><select class="inp" id="cb">${L.table.map((r, i) => `<option ${i === 1 ? 'selected' : ''}>${esc(r.team)}</option>`).join('')}</select></div>
      <button class="btn full mt" id="cgo">Porównaj obok siebie</button></div>
      <div class="h3">Ostatnie wyniki</div>
      <div class="card">${L.recent.map((m) => `<div class="row small" style="padding:3px 0"><span class="dim" style="width:84px">${m.date}</span><span class="grow ellip">${esc(m.home)} – ${esc(m.away)}</span><b class="num">${m.hg}:${m.ag}</b></div>`).join('')}</div>
      <div class="h3">Parametry modelu ligi</div>
      <div class="card"><dl class="kv"><dt>Przewaga gospodarzy</dt><dd>×${L.model.homeAdv}</dd><dt>Średnie gole (dom / wyjazd, ważone)</dt><dd>${L.model.muH} / ${L.model.muA}</dd><dt>Dixon-Coles ρ</dt><dd>${L.model.rho}</dd><dt>Modelowane statystyki</dt><dd class="small">${L.model.statsModelled.join(', ')}</dd><dt>Pokrycie xG / strzały / rożne</dt><dd>${pct(L.coverage.xg, 0)} / ${pct(L.coverage.s, 0)} / ${pct(L.coverage.c, 0)}</dd></dl>
      <div class="note mt">Źródła: ${L.sources.map((s) => esc(s.url) + (s.error ? ' (brak)' : ` (${s.rows})`)).join(' · ')}. Pobrano ${fmtDT(L.fetchedAt)}.</div></div>
      ${DISCLAIMER}`;
    document.querySelectorAll('[data-sort]').forEach((th) => (th.onclick = () => { const k = th.dataset.sort; if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = k === 'pos' || k === 'team' || k === 'xGA' || k === 'def' || k === 'cards' ? 1 : -1; } draw(); }));
    document.getElementById('cgo').onclick = () => { const x = document.getElementById('ca').value, y = document.getElementById('cb').value; if (x !== y) location.hash = `#/compare/${code}/${encodeURIComponent(x)}/${encodeURIComponent(y)}`; };
  };
  draw();
}

export async function renderCompare(view, code, a, b) {
  setTop(`${esc(a)} vs ${esc(b)}`, '', true);
  view.innerHTML = '<div class="skel mt"></div>';
  const L = await api(`league?league=${code}`, { ttl: 20 * 60000 });
  const A = L.table.find((r) => r.team === a), B = L.table.find((r) => r.team === b);
  if (!A || !B) { view.innerHTML = empty('alert', 'Nie znaleziono drużyn', ''); return; }
  const per = (r, k) => (r.P ? r[k] / r.P : null);
  view.innerHTML = `
    <div class="card mt"><div class="legend" style="justify-content:space-between"><span><i class="dot" style="background:var(--home)"></i><b>${esc(a)}</b> · ${A.pos}.</span><span>${B.pos}. · <b>${esc(b)}</b><i class="dot" style="background:var(--away);margin:0 0 0 5px"></i></span></div>
      ${cmp('Punkty na mecz', per(A, 'Pts'), per(B, 'Pts'))}${cmp('Gole zdobyte / mecz', per(A, 'GF'), per(B, 'GF'))}${cmp('Gole stracone / mecz', per(A, 'GA'), per(B, 'GA'), { higherBetter: false })}
      ${cmp('xG / mecz', A.xGF, B.xGF)}${cmp('xGA / mecz', A.xGA, B.xGA, { higherBetter: false })}${cmp('Strzały / mecz', A.shots, B.shots)}${cmp('Strzały dopuszczone', A.shotsA, B.shotsA, { higherBetter: false })}
      ${cmp('Celne / mecz', A.sot, B.sot)}${cmp('Rożne / mecz', A.corners, B.corners)}${cmp('Rożne dopuszczone', A.cornersA, B.cornersA, { higherBetter: false })}${cmp('Kartki / mecz', A.cards, B.cards, { higherBetter: false })}${cmp('Faule / mecz', A.fouls, B.fouls, { higherBetter: false })}
      ${cmp('Rating ataku', A.att, B.att)}${cmp('Rating obrony (niżej = lepiej)', A.def, B.def, { higherBetter: false })}
      <div class="row mt"><span class="grow">${formSeq(A.form)}</span>${formSeq(B.form)}</div></div>
    <div class="grid g2 mt"><a class="btn" href="#/m/${code}/-/${encodeURIComponent(a)}/${encodeURIComponent(b)}">${esc(a)} u siebie</a><a class="btn" href="#/m/${code}/-/${encodeURIComponent(b)}/${encodeURIComponent(a)}">${esc(b)} u siebie</a></div>
    <div class="note mt center">Pełna analiza pary drużyn (model, rynki, scenariusze).</div>${DISCLAIMER}`;
}
