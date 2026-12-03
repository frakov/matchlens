import { esc, pct, icon, setTop, store, empty, fmtDT, toast, DISCLAIMER } from '../core.js';
import { getFixtures, matchRow, watchlist, pushAlert } from './common.js';

export async function renderWatch(view) {
  setTop('Obserwowane', `<button class="iconbtn" id="wr" aria-label="Sprawdź zmiany">${icon('refresh', 20)}</button>`);
  const draw = async () => {
    const w = Object.values(watchlist()).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    let fx = [];
    try { fx = (await getFixtures()).fixtures; } catch {}
    const saved = store.keys('saved:').map((k) => store.get(k)).filter(Boolean).sort((a, b) => b.savedAt - a.savedAt);
    const alerts = store.get('alerts', []);
    const rows = w.map((x) => {
      const f = fx.find((y) => y.id === x.id) || { ...x, leagueName: x.league, analyzable: true, pred: null };
      return matchRow(f);
    });
    view.innerHTML = `
      <div class="h3">Obserwowane mecze (${w.length})</div>
      ${w.length ? `<div class="list">${rows.join('')}</div>` : empty('star', 'Nic nie obserwujesz', 'Dotknij gwiazdki w widoku meczu. Aplikacja będzie sprawdzać zmiany kursów i modelu co 10 minut (gdy jest otwarta) i zapisze alerty.')}
      <div class="h3">Alerty<span class="sp"></span>${alerts.length ? '<button class="btn sm ghost" id="aclr">Wyczyść</button>' : ''}</div>
      ${alerts.length ? `<div class="card">${alerts.slice(0, 40).map((a) => `<div class="row small" style="padding:5px 0;align-items:flex-start"><span class="dim" style="width:78px;flex-shrink:0">${fmtDT(a.ts)}</span><span><b>${esc(a.title)}</b><br><span class="muted">${esc(a.text)}</span></span></div>`).join('')}</div>` : '<div class="card small muted">Brak alertów. Alerty powstają przy zmianie kursu ≥3%, publikacji składów, nowych absencjach, zmianie sędziego, nowych newsach o wysokim wpływie i zmianie prognozy modelu ≥2 pp.</div>'}
      <div class="h3">Zapisane analizy (${saved.length})</div>
      ${saved.length ? saved.map((s) => `<div class="card mt"><div class="row"><a class="grow" href="${s.hash}"><div class="bold">${esc(s.title)}</div><div class="tiny dim">${esc(s.league)} · zapisano ${fmtDT(s.savedAt)}${s.adjusted ? ' · z korektami' : ''}</div></a><button class="iconbtn" data-del="${esc(s.key)}" aria-label="Usuń">${icon('trash', 18)}</button></div>
        <div class="small mt">1X2 ${pct(s.main.pH, 0)} / ${pct(s.main.pD, 0)} / ${pct(s.main.pA, 0)} · O2.5 ${pct(s.main.o25, 0)} · BTTS ${pct(s.main.btts, 0)} · dane ${s.dq}/100</div>
        <div class="small muted mt">${esc(s.verdict.text)}</div>
        <details class="mt"><summary class="small dim">Ranking rynków w chwili zapisu</summary>${s.top.map((m) => `<div class="row small" style="padding:3px 0"><span class="grow ellip">${esc(m.sel)} <span class="dim">· ${esc(m.name)}</span></span><b class="num">${pct(m.p, 0)}</b><span class="dim num">${m.odds ?? m.fair}</span></div>`).join('')}</details></div>`).join('') : '<div class="card small muted">Zapisz analizę ikoną zakładki w widoku meczu – zachowasz migawkę prognozy i rankingu rynków.</div>'}
      ${DISCLAIMER}`;
    view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { store.del(`saved:${b.dataset.del}`); draw(); }));
    document.getElementById('aclr')?.addEventListener('click', () => { store.set('alerts', []); draw(); });
  };
  await draw();
  document.getElementById('wr').onclick = async () => { const n = await pollWatchlist(true); toast(n ? `Wykryto ${n} zmian(y)` : 'Brak zmian'); await draw(); };
}

// Compares watched fixtures with the last snapshot: odds (≥3%) and model (≥2 pp).
export async function pollWatchlist(force = false) {
  const w = watchlist();
  const ids = Object.keys(w);
  if (!ids.length) return 0;
  const d = await getFixtures(force);
  let n = 0;
  for (const id of ids) {
    const f = d.fixtures.find((x) => x.id === id);
    if (!f) continue;
    const snap = { pH: f.pred?.pH ?? null, o25: f.pred?.o25 ?? null, odds: f.odds?.x12?.pin || f.odds?.x12?.avg || null };
    const prev = w[id].snap;
    if (prev) {
      const t = `${f.home} – ${f.away}`;
      if (prev.odds && snap.odds) ['1', 'X', '2'].forEach((s, i) => { const r = snap.odds[i] / prev.odds[i] - 1; if (Math.abs(r) >= 0.03) { pushAlert(id, t, `Kurs ${s}: ${prev.odds[i]} → ${snap.odds[i]} (${r > 0 ? '+' : ''}${(r * 100).toFixed(1)}%)`); n++; } });
      if (prev.pH != null && snap.pH != null && Math.abs(snap.pH - prev.pH) >= 0.02) { pushAlert(id, t, `Model P(1): ${pct(prev.pH)} → ${pct(snap.pH)}`); n++; }
    }
    w[id].snap = snap;
  }
  store.set('watch', w);
  return n;
}
