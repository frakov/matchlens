import { $, esc, pct, f2, icon, setTop, api, store, toast, empty, fmtTime, fmtDT, dayKey, fmtDay, DISCLAIMER, crest } from '../core.js';
import { PRESETS, buildCoupons, couponStats, TARGETS, buildTargetCoupons, buildSuperCoupons, legPrice } from '../../../engine/legs.js';
import { settle } from '../../../engine/settle.js';

const S = { preset: 'x10', days: '7', kind: 'all', seed: 0, mode: 'std', comp: 'all' };
const COMPS_UI = [['all', 'Wszystkie'], ['CL', 'Liga Mistrzów'], ['dom', 'Ligi krajowe']];
const CUP_CODES = new Set(['CL']);
const AI = {};
const KINDS = [['all', 'Wszystkie'], ['result', 'Wynik'], ['goals', 'Gole'], ['corners', 'Rożne'], ['cards', 'Kartki'], ['shots', 'Strzały']];
const WINDOWS = [['1', 'Dziś'], ['3', '3 dni'], ['7', '7 dni']];
const FACTOR = { W: (o) => o, HW: (o) => (o + 1) / 2, P: () => 1, HL: () => 0.5, L: () => 0 };

// ---------- slip (my coupon) ----------
export const slip = () => store.get('slip', []);
function setSlip(s) { store.set('slip', s); window.dispatchEvent(new Event('slip')); }
export function addToSlip(legs) {
  const s = slip();
  let added = 0;
  for (const l of [].concat(legs)) {
    if (s.some((x) => x.matchId === l.matchId && x.id === l.id)) continue;
    s.push({ ...l, userOdds: l.userOdds || null });
    added++;
  }
  setSlip(s);
  toast(added ? `Dodano do kuponu (${s.length})` : 'To zdarzenie już jest na kuponie');
}

export function mountFab() {
  let b = document.getElementById('fab');
  const n = slip().length;
  if (!n || location.hash.startsWith('#/settings')) { b?.remove(); return; }
  if (!b) {
    b = document.createElement('button');
    b.id = 'fab'; b.className = 'fab';
    b.onclick = openSlip;
    document.body.appendChild(b);
  }
  b.innerHTML = `${icon('ticket', 18)}Mój kupon <span class="n">${n}</span>`;
}

const legHtml = (l, { input = false, rm = false, status = null } = {}) => `
  <div class="leg">
    <div class="lc">${crest(l.home, 26)}${crest(l.away, 26)}</div>
    <div class="lt"><b>${esc(l.label)}${l.ev != null && l.ev > 0.015 ? ' <span class="pill good">+EV</span>' : ''}</b><span>${esc(l.home)} – ${esc(l.away)}, ${l.ts ? `${new Intl.DateTimeFormat('pl-PL', { weekday: 'short', timeZone: 'Europe/Warsaw' }).format(l.ts)} ${fmtTime(l.ts)}` : ''}</span><span class="src">model ${pct(l.p, 0)}${l.pMkt != null ? `, rynek ${pct(l.pMkt, 0)}` : ''}${l.pXg != null ? `, xG ${pct(l.pXg, 0)}` : ''}${l.basis === 'tylko model' ? ', bez potwierdzenia' : ''}</span></div>
    <div class="lp">${status ? `<span class="status ${status[0]}">${{ W: 'wygrane', HW: 'pół-wygrana', P: 'zwrot', HL: 'pół-przegrana', L: 'przegrane' }[status] || ''}</span>` : `<b>${l.userOdds ? f2(l.userOdds) : l.odds ? f2(l.odds) : `~${f2(legPrice(l))}`}</b><span>min ${f2(l.minOdds)}</span>`}</div>
    ${input ? `<input class="odds-in" inputmode="decimal" placeholder="kurs" value="${l.userOdds || ''}" data-uo="${esc(l.matchId)}|${esc(l.id)}" aria-label="Twój kurs">` : ''}
    ${rm ? `<button class="iconbtn" data-rm="${esc(l.matchId)}|${esc(l.id)}" aria-label="Usuń">${icon('trash', 18)}</button>` : ''}
  </div>`;

function slipSummary(s) {
  const st = couponStats(s);
  const low = s.filter((l) => l.userOdds && l.userOdds < l.minOdds);
  return `
    <div class="grid g3 mt">
      <div class="card kpi"><div class="v">${pct(st.p, 0)}</div><div class="l">szansa wejścia</div></div>
      <div class="card kpi"><div class="v">${f2(st.fair)}</div><div class="l">kurs uczciwy</div></div>
      <div class="card kpi"><div class="v">${st.odds ? f2(st.odds) : '—'}</div><div class="l">${st.odds ? `Twój kurs · EV ${st.ev > 0 ? '+' : ''}${pct(st.ev, 0)}` : 'wpisz kursy'}</div></div>
    </div>
    ${st.sameMatch ? '<div class="warnbox mt">Dwa zdarzenia z tego samego meczu są ze sobą powiązane – rzeczywista szansa różni się od iloczynu. Lepiej zostawić jedno.</div>' : ''}
    ${low.length ? `<div class="warnbox mt">Za niski kurs: ${low.map((l) => esc(l.label)).join(', ')}. Poniżej kursu minimalnego to zdarzenie obniża wartość kuponu.</div>` : ''}
    <div class="note mt">Szansa = iloczyn ostrożnych prawdopodobieństw (model uśredniony z rynkiem lub z marginesem). Minimalny kurs kuponu: <b>${f2(st.minOdds)}</b>.</div>`;
}

function openSlip() {
  closeSheet();
  const bg = Object.assign(document.createElement('div'), { className: 'sheet-bg', id: 'sheet-bg' });
  const sh = Object.assign(document.createElement('div'), { className: 'sheet', id: 'sheet' });
  bg.onclick = closeSheet;
  document.body.append(bg, sh);
  const draw = () => {
    const s = slip();
    if (!s.length) { closeSheet(); mountFab(); return; }
    sh.innerHTML = `<div class="grab"></div>
      <div class="row"><div class="grow" style="font:700 22px var(--display)">Mój kupon</div><button class="btn sm ghost" id="sl-clr">Wyczyść</button></div>
      <div class="coupon mt">${s.map((l) => legHtml(l, { input: true, rm: true })).join('')}</div>
      ${slipSummary(s)}
      <div class="grid g2 mt"><button class="btn" id="sl-copy">${icon('share', 16)}Kopiuj</button><button class="btn pri" id="sl-save">Zapisz kupon</button></div>
      <div class="note mt">Wpisz kursy z Superbet przy każdym zdarzeniu – policzę łączny kurs i wartość. Zapisany kupon rozliczy się automatycznie po meczach.</div>`;
    sh.querySelectorAll('[data-uo]').forEach((i) => i.addEventListener('change', () => {
      const v = parseFloat(i.value.replace(',', '.'));
      const s2 = slip().map((l) => (`${l.matchId}|${l.id}` === i.dataset.uo ? { ...l, userOdds: v > 1 ? v : null } : l));
      store.set('slip', s2); draw();
    }));
    sh.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { setSlip(slip().filter((l) => `${l.matchId}|${l.id}` !== b.dataset.rm)); draw(); }));
    sh.querySelector('#sl-clr').onclick = () => { setSlip([]); closeSheet(); };
    sh.querySelector('#sl-copy').onclick = () => copyText(s);
    sh.querySelector('#sl-save').onclick = () => { saveCoupon(slip()); setSlip([]); closeSheet(); if (location.hash.startsWith('#/coupons')) renderCoupons(document.getElementById('view')); };
  };
  draw();
}
function closeSheet() { document.getElementById('sheet')?.remove(); document.getElementById('sheet-bg')?.remove(); }

function copyText(legs) {
  const st = couponStats(legs);
  const txt = legs.map((l) => `${l.home} – ${l.away}: ${l.label} (min ${f2(l.minOdds)}${l.userOdds ? `, kurs ${l.userOdds}` : ''})`).join('\n') + `\nSzansa ~${pct(st.p, 0)} · kurs uczciwy ${f2(st.fair)}`;
  navigator.clipboard?.writeText(txt).then(() => toast('Skopiowano kupon'), () => toast('Nie udało się skopiować'));
}

function saveCoupon(legs) {
  const all = store.get('coupons', []);
  all.unshift({ id: Date.now().toString(36), savedAt: Date.now(), legs });
  store.set('coupons', all.slice(0, 100));
  toast('Zapisano kupon – rozliczy się po meczach');
}

async function settleSaved(list) {
  const now = Date.now();
  const need = {};
  for (const c of list) for (const l of c.legs) if (l.ts < now - 2.5 * 3600000) (need[l.league] ||= []).push(l.date || new Date(l.ts).toISOString().slice(0, 10));
  const res = {};
  await Promise.all(Object.entries(need).map(async ([lg, dates]) => {
    try { res[lg] = (await api(`results?league=${lg}&since=${dates.sort()[0]}`, { ttl: 30 * 60000 })).results; } catch { res[lg] = []; }
  }));
  return list.map((c) => {
    const st = c.legs.map((l) => {
      const r = (res[l.league] || []).find((m) => m.home === l.home && m.away === l.away && Math.abs(Date.parse(m.date) - l.ts) < 3 * 86400000);
      return r ? settle(l.id, r) : null;
    });
    const done = st.every(Boolean);
    const lost = st.includes('L');
    const odds = c.legs.every((l) => l.userOdds > 1) ? c.legs.reduce((s, l) => s * l.userOdds, 1) : null;
    const factor = done && odds ? c.legs.reduce((s, l, i) => s * FACTOR[st[i]](l.userOdds), 1) : null;
    return { ...c, st, status: lost ? 'L' : done ? (factor != null && factor < odds - 1e-9 ? 'P' : 'W') : 'pending', odds, factor };
  });
}

// ---------- view ----------
export async function renderCoupons(view, sub) {
  if (sub && (PRESETS[sub] || /^x\d+$/.test(sub))) S.preset = sub;
  try {
    if (sessionStorage.getItem('ml:cmode')) { S.mode = sessionStorage.getItem('ml:cmode'); sessionStorage.removeItem('ml:cmode'); }
    if (sessionStorage.getItem('ml:ccomp')) { S.comp = sessionStorage.getItem('ml:ccomp'); S.seed = 0; sessionStorage.removeItem('ml:ccomp'); }
  } catch {}
  setTop('Kupony');
  view.innerHTML = `
    <div class="seg seg-lg" id="cm"><button class="${S.mode === 'std' ? 'on' : ''}" data-m="std">Standard</button><button class="${S.mode === 'super' ? 'on' : ''}" data-m="super">${icon('bolt', 16)}Super selekcja</button></div>
    <div class="seg mt" id="cc" role="radiogroup" aria-label="Rozgrywki">${COMPS_UI.map(([k, l]) => `<button class="${S.comp === k ? 'on' : ''}" data-c="${k}">${l}</button>`).join('')}</div>
    <div class="oddsrow" id="ct" role="radiogroup" aria-label="Cel kursu">${TARGETS.map((t) => `<button class="${S.preset === `x${t}` ? 'on' : ''}" data-p="x${t}" role="radio" aria-checked="${S.preset === `x${t}`}"><small>×</small>${t}</button>`).join('')}</div>
    <div class="filters">
      <label class="sel">${icon('calendar', 16)}<select id="cw" aria-label="Okno czasowe">${WINDOWS.map(([k, l]) => `<option value="${k}" ${S.days === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${icon('down', 14)}</label>
      <label class="sel">${icon('list', 16)}<select id="ck" aria-label="Rynki">${KINDS.map(([k, l]) => `<option value="${k}" ${S.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${icon('down', 14)}</label>
    </div>
    ${S.mode === 'std' ? `<div class="chips presets" id="cp">${Object.entries(PRESETS).map(([k, p]) => `<button class="chip ${S.preset === k ? 'on' : ''}" data-p="${k}">${p.label}</button>`).join('')}</div>` : ''}
    <div id="cb" class="mt"><div class="skel" style="height:200px"></div></div>
    <div id="cs"></div>
    ${DISCLAIMER}`;
  view.querySelector('#cc').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { S.comp = b.dataset.c; S.seed = 0; renderCoupons(view); } };
  view.querySelector('#cw').onchange = (e) => { S.days = e.target.value; renderCoupons(view); };
  const pick = (e) => { const b = e.target.closest('[data-p]'); if (b) { S.preset = b.dataset.p; renderCoupons(view); } };
  if (view.querySelector('#cp')) view.querySelector('#cp').onclick = pick;
  view.querySelector('#cm').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { S.mode = b.dataset.m; S.seed = 0; if (S.mode === 'super' && !/^x\d+$/.test(S.preset)) S.preset = 'x20'; renderCoupons(view); } };
  view.querySelector('#ck').onchange = (e) => { S.kind = e.target.value; S.seed = 0; renderCoupons(view); };
  view.querySelector('#ct').onclick = pick;
  savedSection();
  let data;
  try { data = await api(`coupons?days=${S.days === '1' ? 2 : S.days}`, { ttl: 10 * 60000 }); }
  catch (e) { $('#cb').innerHTML = empty('alert', 'Nie udało się pobrać meczów', esc(e.message)); return; }
  const now = Date.now();
  const today = dayKey(now);
  const inComp = (code) => S.comp === 'all' || (S.comp === 'dom' ? !CUP_CODES.has(code) : code === S.comp);
  const legs = data.legs.filter((l) => (S.days === '1' ? dayKey(l.ts) === today : true) && (S.kind === 'all' || l.kind === S.kind) && inComp(l.league));
  const cupInfo = CUP_CODES.has(S.comp) ? compInfo(data, S.comp) : '';
  const target = /^x(\d+)$/.test(S.preset) ? Number(S.preset.slice(1)) : null;
  const P = target ? { desc: `Kupon z kursem łącznym ok. ×${target}. Pierwszeństwo mają zdarzenia z dodatnią wartością potwierdzoną kursem rynkowym (+EV), potem te sprawdzone xG, na końcu prognozy samego modelu. Kurs z „~” to szacunek kursu u bukmachera (model + typowa marża) – sprawdź realny kurs przed postawieniem.` } : PRESETS[S.preset];
  const sup = S.mode === 'super' && target;
  const coupons = sup ? buildSuperCoupons(legs, target, { count: 5, now, seed: S.seed }) : target ? buildTargetCoupons(legs, target, { count: 5, now, seed: S.seed }) : buildCoupons(legs, S.preset, { count: 3, now });
  if (sup) P.desc = `Super selekcja ×${target}: tylko zdarzenia, w których niezależne sygnały się zgadzają – model i kurs rynkowy (różnica ≤4 pp) albo model i xG – przy confidence ≥7 i min. 10 meczach historii. Bez kartek (największa losowość). Każdy kupon możesz dodatkowo sprawdzić przez AI, które wyszukuje aktualne składy, kontuzje i newsy.`;
  const matches = new Set(legs.map((l) => l.matchId)).size;
  $('#cb').innerHTML = `
    ${cupInfo}
    <details class="src"><summary>${icon('info', 15)}<span>Jak powstają kupony</span><span class="sp"></span><span class="dim">${matches} meczów</span></summary>${target && target >= 10 ? `<p class="note">Kupon ×${target} wchodzi średnio raz na około ${target} prób. Graj tylko kwotą, którą możesz stracić.</p>` : ''}<div class="note">${esc(P.desc)} Zdarzenia są sprawdzane modelem, rynkiem i xG, a każde ma kurs minimalny – poniżej niego nie warto grać.</div></details>
    ${target && coupons.length ? `<button class="btn tonal mt" id="c-shuffle" style="width:100%">${icon('shuffle', 16)}Wylosuj inne kupony</button>` : ''}
    <div class="mt">${coupons.length ? coupons.map((c, i) => couponCard(c, i)).join('') : empty('ticket', 'Brak kuponu spełniającego kryteria', matches ? 'W tym oknie nie ma wystarczająco wielu zdarzeń o tej charakterystyce z różnych meczów. Wybierz dłuższe okno lub inny typ kuponu.' : 'Brak nadchodzących meczów w źródle danych dla tego okna. Dodaj klucz football-data.org, aby widzieć terminarz na 10 dni.')}</div>
    ${data.skipped?.length ? `<div class="note mt">Pominięte: ${data.skipped.length} (brak danych historycznych drużyny).</div>` : ''}`;
  const sh = $('#c-shuffle'); if (sh) sh.onclick = () => { S.seed++; renderCoupons(view); };
  $('#cb').querySelectorAll('[data-ai]').forEach((b) => (b.onclick = () => aiCheck(coupons[+b.dataset.ai], +b.dataset.ai)));
  $('#cb').querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => addToSlip(coupons[+b.dataset.add].legs)));
  $('#cb').querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => copyText(coupons[+b.dataset.copy].legs)));
  $('#cb').querySelectorAll('[data-save]').forEach((b) => (b.onclick = () => { saveCoupon(coupons[+b.dataset.save].legs); savedSection(); }));
}

// Status of a cup in the current window: how many ties, how many analysed,
// how many with market odds, and why the rest were skipped.
function compInfo(data, code) {
  const c = (data.comps || []).find((x) => x.code === code);
  const skipped = (data.skipped || []).filter((x) => x.league === code);
  const odds = data.cupOdds?.[code];
  if (!c) return `<div class="cupbox">${icon('calendar', 18)}<div><b>Brak meczów Ligi Mistrzów w tym oknie.</b><span>Wybierz dłuższe okno (7 dni). Terminarz LM pochodzi z football-data.org, więc potrzebny jest klucz FOOTBALL_DATA_ORG_KEY.</span></div></div>`;
  return `<div class="cupbox">${icon('ball', 18)}<div><b>Liga Mistrzów: ${c.analysed} z ${c.fixtures} meczów w analizie${c.withOdds ? `, ${c.withOdds} z kursami rynkowymi` : ''}.</b>
    <span>Siła drużyn liczona z ich lig krajowych.${!c.withOdds ? (odds && !odds.configured ? ' Bez klucza ODDS_API_KEY kursy są szacowane, a Super selekcja ma luźniejsze kryteria.' : odds?.error ? ` Kursy LM niedostępne: ${esc(odds.error)}.` : ' Kursy rynkowe LM jeszcze niedostępne – kursy są szacowane.') : ''}</span>
    ${skipped.length ? `<details><summary>Pominięte: ${skipped.length}</summary>${skipped.map((x) => `<span>${esc(x.match)}: ${esc(x.reason)}</span>`).join('')}</details>` : ''}</div></div>`;
}

function couponCard(c, i) {
  const days = [...new Set(c.legs.map((l) => dayKey(l.ts)))];
  const head = c.target
    ? `<div class="hd"><div class="grow"><div class="big">×${f2(c.price)}</div><div class="cap">kurs łączny${c.estimated ? ', częściowo szacowany' : ''}</div></div>
      <div class="right"><div class="big sm">${pct(c.p, c.p < 0.1 ? 1 : 0)}</div><div class="cap">szansa, 1 na ${Math.max(1, Math.round(1 / c.p))}</div></div></div>`
    : `<div class="hd"><div class="grow"><div class="big">${pct(c.p, 0)}</div><div class="cap">szansa wejścia</div></div>
      <div class="right"><div class="big sm">${f2(c.minOdds)}</div><div class="cap">min. kurs łączny</div></div></div>`;
  const badge = c.superLevel ? `<div class="superbadge">${icon('bolt', 14)}${c.superLevel === 2 ? 'Super selekcja: każde zdarzenie potwierdzone dwoma sygnałami' : 'Super selekcja z luźniejszymi kryteriami'}</div>` : '';
  return `<div class="coupon${c.superLevel ? ' super' : ''}">
    ${badge}${head}
    ${c.legs.map((l) => legHtml(l)).join('')}
    <div class="ft"><span class="info">${c.legs.length} zdarzeń${c.target ? `, ${c.valueLegs} z wartością` : ''}, ${days.length > 1 ? `${days.length} dni` : fmtDay(c.legs[0].ts)}. Kurs uczciwy ${f2(c.fair)}.</span>
      ${c.target ? `<button class="btn sm" data-ai="${i}">${icon('sparkle', 15)}Sprawdź z AI</button>` : ''}<button class="btn sm" data-copy="${i}">Kopiuj</button><button class="btn sm" data-save="${i}">Zapisz</button><button class="btn sm pri" data-add="${i}">${icon('plus', 14)}Dodaj</button></div>
    <div class="aiout" id="ai-${i}">${AI[c.sig] ? aiHtml(AI[c.sig]) : ''}</div>
  </div>`;
}

const aiHtml = (r) => (r.loading ? '<div class="skel" style="height:90px;margin:0 16px 16px"></div>' : `<div class="aibox"><div class="aihd">${icon('sparkle', 14)}Weryfikacja AI${r.model ? ` (${esc(r.model)})` : ''}</div><div class="aitxt">${esc(r.text)}</div>${r.sources?.length ? `<div class="aisrc">${r.sources.slice(0, 6).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || new URL(s.url).host)}</a>`).join('')}</div>` : ''}</div>`);

async function aiCheck(c, i) {
  const el = document.getElementById(`ai-${i}`);
  AI[c.sig] = { loading: true }; el.innerHTML = aiHtml(AI[c.sig]);
  const legs = c.legs.map((l, k) => `${k + 1}. ${l.home} – ${l.away} (${l.leagueName || l.league}, ${new Date(l.ts).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}): ${l.label} | model ${Math.round(l.p * 100)}%${l.pMkt != null ? `, rynek ${Math.round(l.pMkt * 100)}%` : ''}${l.pXg != null ? `, xG ${Math.round(l.pXg * 100)}%` : ''} | kurs ${l.odds ? l.odds : `~${legPrice(l)} (szac.)`}, min ${l.minOdds}`).join('\n');
  const question = `Zweryfikuj ten kupon (kurs łączny ok. ×${c.price}) jak zawodowy analityk, któremu zależy na wyniku.
Dla KAŻDEGO zdarzenia wyszukaj najnowsze informacje z ostatnich 72 h: przewidywane składy, kontuzje, zawieszenia, rotacja (puchary w tygodniu), motywacja, zmiana trenera, pogoda. Daj werdykt w jednej linii: ✅ OK / ⚠️ RYZYKO / ❌ WYMIEŃ + krótko dlaczego (konkretny fakt i źródło).
Na końcu: które zdarzenia wymienić i na co (inne zdarzenie z tego samego meczu albo usunąć), oraz ogólna ocena kuponu w 2 zdaniach.
Nie wymyślaj faktów – jeśli czegoś nie znalazłeś, napisz „brak świeżych informacji”. Nie używaj słowa „pewniak”.

Zdarzenia:
${legs}`;
  try {
    const r = await api('ask', { method: 'POST', body: { question, context: { type: 'coupon', target: c.target, price: c.price, legs: c.legs.map((l) => ({ match: `${l.home} – ${l.away}`, league: l.league, ts: l.ts, pick: l.label, p: l.p, pMkt: l.pMkt, pXg: l.pXg, odds: l.odds, minOdds: l.minOdds, basis: l.basis })) } } });
    AI[c.sig] = { text: r.answer, model: r.model, sources: r.sources || [] };
  } catch (e) {
    AI[c.sig] = { text: e.status === 501 ? 'AI wymaga klucza GEMINI_API_KEY (darmowy) – dodaj go w Vercel → Settings → Environment Variables.' : `Błąd AI: ${e.message}`, sources: [] };
  }
  const box = document.getElementById(`ai-${i}`);
  if (box) box.innerHTML = aiHtml(AI[c.sig]);
}

async function savedSection() {
  const el = document.getElementById('cs');
  if (!el) return;
  const list = store.get('coupons', []);
  if (!list.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="h3">Zapisane kupony</div><div class="skel"></div>`;
  const graded = await settleSaved(list);
  const done = graded.filter((c) => c.status !== 'pending');
  const won = done.filter((c) => c.status === 'W').length;
  const withOdds = done.filter((c) => c.odds);
  const ret = withOdds.reduce((s, c) => s + (c.factor ?? 0) - 1, 0);
  el.innerHTML = `<div class="h3">Zapisane kupony<span class="sp"></span><button id="cs-clr">Wyczyść</button></div>
    ${done.length ? `<div class="grid g3"><div class="card kpi"><div class="v">${won}/${done.length}</div><div class="l">wygrane</div></div><div class="card kpi"><div class="v">${pct(won / done.length, 0)}</div><div class="l">skuteczność</div></div><div class="card kpi"><div class="v">${withOdds.length ? `${ret > 0 ? '+' : ''}${f2(ret)}` : '—'}</div><div class="l">wynik w stawkach (z kursami)</div></div></div>` : ''}
    <div class="mt">${graded.slice(0, 20).map((c) => `<div class="coupon"><div class="hd"><div class="grow"><div class="bold">${c.status === 'pending' ? 'W grze' : c.status === 'W' ? 'Wygrany' : c.status === 'P' ? 'Częściowo (zwrot)' : 'Przegrany'}</div><div class="cap">${fmtDT(c.savedAt)}${c.odds ? ` · kurs ${f2(c.odds)}` : ''}</div></div><span class="status ${c.status === 'pending' ? 'P' : c.status}">${c.status === 'pending' ? '' : c.status === 'L' ? '✕' : '✓'}</span></div>${c.legs.map((l, j) => legHtml(l, { status: c.st[j] })).join('')}</div>`).join('')}</div>
    <div class="note mt">Krótka seria wyników nic nie mówi o jakości typów – oceniaj po kilkudziesięciu kuponach.</div>`;
  el.querySelector('#cs-clr').onclick = () => { store.set('coupons', []); savedSection(); };
}
