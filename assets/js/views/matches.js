import { esc, icon, setTop, dayKey, fmtDay, empty, store, api, matchHash, toast } from '../core.js';
import { getFixtures, matchRow } from './common.js';
import { LEAGUES, leagueLabel } from '../../../engine/leagues.js';

const FIELDS = {
  pH: ['P(1) gospodarze', 'p'], pD: ['P(X) remis', 'p'], pA: ['P(2) goście', 'p'], o25: ['Over 2.5', 'p'], btts: ['BTTS', 'p'],
  corners: ['Oczekiwane rożne', 'n'], cards: ['Oczekiwane kartki', 'n'], shots: ['Oczekiwane strzały', 'n'], ev: ['Najlepsze EV', 'p'], data: ['Jakość danych (0–100)', 'n'],
};
const PRESETS = {
  value: { label: 'Value ≥3%', fn: (p) => p.bestEdge && p.bestEdge.ev >= 0.03 },
  o25: { label: 'Over 2.5 > 60%', fn: (p) => p.o25 > 0.6 },
  u25: { label: 'Under 2.5 > 55%', fn: (p) => 1 - p.o25 > 0.55 },
  btts: { label: 'BTTS > 65%', fn: (p) => p.btts > 0.65 },
  fav: { label: 'Faworyt > 60%', fn: (p) => Math.max(p.pH, p.pA) > 0.6 },
  corners: { label: 'Rożne > 10.5', fn: (p) => p.corners > 10.5 },
  cards: { label: 'Kartki > 4.5', fn: (p) => p.cards > 4.5 },
  draw: { label: 'Remis > 28%', fn: (p) => p.pD > 0.28 },
};
const val = (f, k) => {
  const p = f.pred;
  if (!p) return null;
  if (k === 'ev') return p.bestEdge?.ev ?? null;
  if (k === 'data') return p.dataScore;
  return p[k];
};

const S = { q: '', date: 'all', league: '', presets: new Set(), sort: 'time', custom: [] };

export async function renderMatches(view, sub) {
  setTop('Mecze');
  if (sub === 'value') { S.presets = new Set(['value']); S.sort = 'ev'; }
  S.custom = store.get('customFilters', []);
  view.innerHTML = `
    <div class="mt search">${icon('search', 18)}<input class="inp" id="q" placeholder="Szukaj drużyny, ligi lub meczu…" value="${esc(S.q)}" autocomplete="off"></div>
    <div class="chips mt" id="dates">${[['all', 'Wszystkie'], ['today', 'Dziś'], ['tomorrow', 'Jutro'], ['3', '3 dni'], ['7', '7 dni']].map(([k, l]) => `<button class="chip ${S.date === k ? 'on' : ''}" data-date="${k}">${l}</button>`).join('')}</div>
    <div class="row mt">
      <select class="inp" id="lg" style="flex:1"><option value="">Wszystkie ligi</option></select>
      <select class="inp" id="sort" style="width:130px">${[['time', 'Godzina'], ['ev', 'EV'], ['o25', 'Over 2.5'], ['btts', 'BTTS'], ['data', 'Dane']].map(([k, l]) => `<option value="${k}" ${S.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    <div class="chips mt" id="presets">${Object.entries(PRESETS).map(([k, v]) => `<button class="chip ${S.presets.has(k) ? 'on' : ''}" data-preset="${k}">${v.label}</button>`).join('')}</div>
    <details class="card mt" id="cf"><summary class="bold" style="cursor:pointer">${icon('filter', 15)} Własne filtry <span class="dim small" id="cfn"></span></summary>
      <div id="cflist" class="mt"></div>
      <div class="row mt wrap-r">
        <select class="inp" id="cff" style="flex:2;min-width:150px">${Object.entries(FIELDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
        <select class="inp" id="cfo" style="width:70px"><option value="gte">≥</option><option value="lte">≤</option></select>
        <input class="inp" id="cfv" type="number" step="any" placeholder="np. 60" style="width:90px">
        <button class="btn" id="cfa">${icon('plus', 16)}Dodaj</button>
      </div>
      <div class="note mt">Prawdopodobieństwa podawaj w % (np. 60). Filtry działają na wartościach wyliczonych przez model z realnych danych i zapisują się na tym urządzeniu.</div>
    </details>
    <div id="list" class="mt"><div class="skel"></div><div class="skel"></div></div>
    <div class="h3">Analizuj dowolny mecz</div>
    <div class="card" id="any">
      <label class="lab">Liga</label><select class="inp" id="al"><option value="">Wybierz ligę…</option>${Object.keys(LEAGUES).map((c) => `<option value="${c}">${esc(leagueLabel(c))}</option>`).join('')}</select>
      <div class="grid g2 mt"><div><label class="lab">Gospodarz</label><select class="inp" id="ah" disabled></select></div><div><label class="lab">Gość</label><select class="inp" id="aa" disabled></select></div></div>
      <button class="btn pri full mt" id="ago" disabled>Uruchom pełną analizę</button>
      <div class="note mt">Analiza na podstawie aktualnych danych ligi. Kursy dołączane są tylko, gdy mecz występuje w pliku kursów lub masz klucz The Odds API.</div>
    </div>`;
  if (sub === 'any') setTimeout(() => document.getElementById('any').scrollIntoView({ behavior: 'smooth' }), 50);

  let data;
  try { data = await getFixtures(); } catch (e) { document.getElementById('list').innerHTML = empty('alert', 'Błąd pobierania', esc(e.message)); return; }
  const lg = document.getElementById('lg');
  [...new Set(data.fixtures.map((f) => f.league))].forEach((c) => lg.insertAdjacentHTML('beforeend', `<option value="${c}" ${S.league === c ? 'selected' : ''}>${esc(leagueLabel(c))}</option>`));

  const drawCustom = () => {
    document.getElementById('cflist').innerHTML = S.custom.length ? S.custom.map((c, i) => `<div class="row small" style="padding:4px 0"><span class="grow">${FIELDS[c.f][0]} ${c.o === 'gte' ? '≥' : '≤'} ${c.v}${FIELDS[c.f][1] === 'p' ? '%' : ''}</span><button class="iconbtn" data-rm="${i}" aria-label="Usuń">${icon('trash', 16)}</button></div>`).join('') : '<div class="small dim">Brak własnych filtrów.</div>';
    document.getElementById('cfn').textContent = S.custom.length ? `(${S.custom.length} aktywne)` : '';
  };
  const draw = () => {
    const now = Date.now(), q = S.q.toLowerCase().trim();
    let list = data.fixtures.filter((f) => {
      if (S.league && f.league !== S.league) return false;
      if (q && !`${f.home} ${f.away} ${f.leagueName}`.toLowerCase().includes(q)) return false;
      const dk = dayKey(f.ts);
      if (S.date === 'today' && dk !== dayKey(now)) return false;
      if (S.date === 'tomorrow' && dk !== dayKey(now + 86400000)) return false;
      if ((S.date === '3' || S.date === '7') && f.ts > now + Number(S.date) * 86400000) return false;
      if (S.presets.size || S.custom.length) {
        if (!f.pred) return false;
        for (const k of S.presets) if (!PRESETS[k].fn(f.pred)) return false;
        for (const c of S.custom) {
          let v = val(f, c.f);
          if (v == null) return false;
          const t = FIELDS[c.f][1] === 'p' ? c.v / 100 : c.v;
          if (c.o === 'gte' ? v < t : v > t) return false;
        }
      }
      return true;
    });
    const sk = { ev: (f) => -(f.pred?.bestEdge?.ev ?? -9), o25: (f) => -(f.pred?.o25 ?? 0), btts: (f) => -(f.pred?.btts ?? 0), data: (f) => -(f.pred?.dataScore ?? 0) }[S.sort];
    list = sk ? list.sort((a, b) => sk(a) - sk(b)) : list.sort((a, b) => a.ts - b.ts);
    const el = document.getElementById('list');
    if (!list.length) { el.innerHTML = empty('search', 'Brak meczów dla tych filtrów', 'Zmień filtry lub przeanalizuj dowolną parę drużyn poniżej.'); return; }
    if (S.sort === 'time') {
      const byDay = {};
      for (const f of list) (byDay[dayKey(f.ts)] ||= []).push(f);
      el.innerHTML = `<div class="small dim">${list.length} mecz(e)</div>` + Object.values(byDay).map((l) => `<div class="dayhead">${fmtDay(l[0].ts)}</div><div class="list">${l.map((f) => matchRow(f)).join('')}</div>`).join('');
    } else el.innerHTML = `<div class="small dim">${list.length} mecz(e)</div><div class="list mt">${list.map((f) => matchRow(f)).join('')}</div>`;
  };
  drawCustom();
  draw();
  document.getElementById('q').oninput = (e) => { S.q = e.target.value; draw(); };
  lg.onchange = (e) => { S.league = e.target.value; draw(); };
  document.getElementById('sort').onchange = (e) => { S.sort = e.target.value; draw(); };
  document.getElementById('dates').onclick = (e) => { const b = e.target.closest('[data-date]'); if (!b) return; S.date = b.dataset.date; document.querySelectorAll('#dates .chip').forEach((c) => c.classList.toggle('on', c === b)); draw(); };
  document.getElementById('presets').onclick = (e) => { const b = e.target.closest('[data-preset]'); if (!b) return; const k = b.dataset.preset; S.presets.has(k) ? S.presets.delete(k) : S.presets.add(k); b.classList.toggle('on'); draw(); };
  document.getElementById('cfa').onclick = () => {
    const v = Number(document.getElementById('cfv').value);
    if (!isFinite(v) || document.getElementById('cfv').value === '') return toast('Podaj wartość');
    S.custom.push({ f: document.getElementById('cff').value, o: document.getElementById('cfo').value, v });
    store.set('customFilters', S.custom); drawCustom(); draw();
  };
  document.getElementById('cflist').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; S.custom.splice(Number(b.dataset.rm), 1); store.set('customFilters', S.custom); drawCustom(); draw(); };

  // any-match analyzer
  const al = document.getElementById('al'), ah = document.getElementById('ah'), aa = document.getElementById('aa'), go = document.getElementById('ago');
  al.onchange = async () => {
    ah.disabled = aa.disabled = go.disabled = true;
    if (!al.value) return;
    ah.innerHTML = aa.innerHTML = '<option>Wczytywanie…</option>';
    try {
      const L = await api(`league?league=${al.value}`, { ttl: 30 * 60000 });
      const teams = L.table.map((t) => t.team).sort();
      const opts = teams.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
      ah.innerHTML = opts; aa.innerHTML = opts;
      if (teams[1]) aa.value = teams[1];
      ah.disabled = aa.disabled = go.disabled = false;
    } catch (e) { ah.innerHTML = aa.innerHTML = `<option>${esc(e.message)}</option>`; }
  };
  go.onclick = () => {
    if (ah.value === aa.value) return toast('Wybierz dwie różne drużyny');
    location.hash = matchHash(al.value, null, ah.value, aa.value);
  };
}
