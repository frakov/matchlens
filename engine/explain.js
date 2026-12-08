// Data-quality report, ranking, summary, drivers, contradictions and the offline
// (deterministic) analyst that answers questions strictly from computed data.
import { round, pct, clamp } from './util.js';

const f2 = (x) => (x == null ? '—' : Number(x).toFixed(2));

export function dataQuality(ctx, an, ex = {}) {
  const inp = ctx.inputs, cov = inp.coverage;
  const games = Math.min(...inp.games.window);
  const parts = [];
  const add = (label, pts, max, note) => parts.push({ label, pts: round(pts, 1), max, note });
  add('Historia meczów (okno modelu)', clamp(games / 20, 0, 1) * 25, 25, `${games} meczów słabszej próbki`);
  const statCov = (cov.xg * 2 + cov.s + cov.st + cov.c + cov.f + cov.k) / 7;
  add('Statystyki meczowe (xG, strzały, rożne, faule, kartki)', statCov * 25, 25, `pokrycie ${Math.round(statCov * 100)}%`);
  add('Kursy rynkowe', (ex.oddsFd ? 10 : 0) + (ex.oddsApi ? 5 : 0), 15, ex.oddsFd || ex.oddsApi ? 'dostępne' : 'brak');
  add('Składy', ex.lineups === 'confirmed' ? 15 : ex.lineups === 'predicted' ? 7 : 0, 15, ex.lineups === 'confirmed' ? 'oficjalne' : 'niedostępne');
  add('Absencje/kontuzje', ex.injuries ? 5 : 0, 5, ex.injuries ? 'z API' : 'niedostępne');
  add('Newsy', ex.newsCount ? 5 : 0, 5, ex.newsCount ? `${ex.newsCount} nagłówków` : 'brak');
  add('Sędzia', ctx.referee?.n >= 3 ? 5 : 0, 5, ctx.referee?.n ? `${ctx.referee.n} meczów sędziego` : 'nieznany');
  add('Pogoda', ex.weather ? 5 : 0, 5, ex.weather ? 'prognoza' : 'niedostępna');
  const score = Math.round(parts.reduce((s, p) => s + p.pts, 0));
  const level = score >= 75 ? 'WYSOKA' : score >= 55 ? 'ŚREDNIA' : 'NISKA';

  const confirmed = [
    `Wyniki ${ctx.sample.windowMatches} meczów ${ctx.cross ? 'lig krajowych obu drużyn' : 'ligi'} (${ctx.sample.firstDate} → ${ctx.sample.lastDate}) – football-data.co.uk`,
  ];
  if (cov.xg > 0.5) confirmed.push(`xG/xGA meczów (pokrycie ${Math.round(cov.xg * 100)}%)`);
  if (cov.s > 0.5) confirmed.push('Strzały, celne, rożne, faule, kartki – statystyki meczowe');
  if (ex.oddsFd) confirmed.push(`Kursy przedmeczowe (Pinnacle, Bet365, średnia i maks. rynku) – plik ${ex.oddsFdTs || 'football-data.co.uk'}`);
  if (ex.oddsApi) confirmed.push(`Kursy na żywo – The Odds API (${ex.oddsApiTs || ''})`);
  if (ex.lineups === 'confirmed') confirmed.push('Oficjalne składy – API-Football');
  if (ex.injuries) confirmed.push('Lista absencji – API-Football');
  const unconfirmed = [];
  if (ctx.cross) unconfirmed.push(`Mecz pucharowy: siła drużyn liczona z lig krajowych (${ctx.cross.labels.join(' vs ')}), a różnica poziomu lig to przybliżenie (${ctx.cross.delta >= 0 ? '+' : ''}${ctx.cross.delta} w skali goli). Brak historii meczów w tych rozgrywkach.`);
  if (ex.newsCount) unconfirmed.push(`${ex.newsCount} nagłówków prasowych (Google News) – klasyfikacja automatyczna, nie wpływa na model bez Twojej korekty`);
  if (ex.lineups === 'predicted') unconfirmed.push('Przewidywane składy');
  const unavailable = [];
  if (cov.xg < 0.5) unavailable.push('xG (źródło nie publikuje xG dla tej ligi)');
  if (cov.s < 0.5) unavailable.push('Strzały / celne (brak w źródle dla tej ligi)');
  if (cov.c < 0.5) unavailable.push('Rzuty rożne');
  if (cov.k < 0.5) unavailable.push('Kartki');
  if (cov.o < 0.5) unavailable.push('Spalone (źródło nie publikuje)');
  if (!inp.half) unavailable.push('Wyniki do przerwy → brak rynków połówkowych');
  unavailable.push('Rożne i kartki w podziale na połowy (brak w źródle)');
  unavailable.push('Minuty goli (gole w końcówkach, przedziały czasowe)');
  unavailable.push('Statystyki i projekcje zawodników (wymaga API-Football – etap 2)');
  if (ex.lineups !== 'confirmed') unavailable.push(ex.lineupsReason || 'Składy (wymaga klucza API-Football, plan płatny dla bieżącego sezonu)');
  if (!ex.injuries) unavailable.push('Kontuzje i zawieszenia (wymaga API-Football)');
  if (!ex.weather) unavailable.push('Pogoda (wymaga lokalizacji stadionu z API-Football)');
  unavailable.push('Oferta Superbet (brak publicznego API – wpisz kurs ręcznie)');
  return { score, level, parts, confirmed, unconfirmed, unavailable, sources: ex.sources || [], updatedAt: ex.updatedAt || null };
}

export function rankMarkets(markets) {
  const vb = { high: 3, mid: 2, low: 1, none: 0 };
  return markets
    .map((m) => {
      let q = m.confidence.score - (m.risk.key === 'extreme' ? 3 : m.risk.key === 'high' ? 1.5 : 0);
      if (m.value) q += vb[m.value.key] * 1.2;
      if (!m.price) q -= 1;
      if (m.p > 0.85 || m.p < 0.15) q -= 2.5;
      if (m.price && Math.abs(m.price.diverge ?? 0) > 0.12) q -= 2;
      return { ...m, quality: round(q, 2) };
    })
    .sort((a, b) => b.quality - a.quality || b.p - a.p);
}

const isRealValue = (m) => m.price && m.price.evv >= 0.03 && m.confidence.score >= 6 && m.risk.key !== 'extreme' && Math.abs(m.price.diverge ?? 0) <= 0.12;

export function summarize(ctx, an, dq) {
  const ms = an.markets;
  const priced = ms.filter((m) => m.price);
  const value = priced.filter(isRealValue).sort((a, b) => b.price.evv - a.price.evv);
  const stable = ms.filter((m) => m.p >= 0.6 && m.p <= 0.9 && m.confidence.score >= 6 && ['low', 'medium'].includes(m.risk.key) && !m.id.startsWith('dc_'))
    .sort((a, b) => b.confidence.score - a.confidence.score || b.p - a.p);
  const H = ctx.home, A = ctx.away, m = an.main;
  const fav = m.pH > m.pA + 0.1 ? H : m.pA > m.pH + 0.1 ? A : null;
  const lines = [];
  lines.push(`Model oczekuje ${f2(an.lam[0])} : ${f2(an.lam[1])} goli (łącznie ${f2(an.lamTotal)}). 1X2: ${pct(m.pH)} / ${pct(m.pD)} / ${pct(m.pA)}.`);
  lines.push(fav ? `Faworyt modelu: ${fav}.` : 'Model nie wskazuje wyraźnego faworyta – mecz wyrównany.');
  lines.push(`Over 2.5: ${pct(m.o25)}, BTTS: ${pct(m.btts)}.`);
  if (an.counts.c) lines.push(`Rożne: oczekiwane ${an.counts.c.total} (80% przedział ${an.counts.c.range80.join('–')}).`);
  if (an.counts.k) lines.push(`Kartki: oczekiwane ${an.counts.k.total}${ctx.referee?.n ? ` (sędzia ${ctx.referee.matched}: ${ctx.referee.avgCards}/mecz w ${ctx.referee.n} meczach)` : ''}.`);
  const verdict = !priced.length
    ? { key: 'noodds', text: 'Brak kursów rynkowych – nie da się ocenić wartości. Wpisz kurs (np. z Superbet) w zakładce Rynki.' }
    : value.length
      ? { key: 'value', text: `Model wskazuje ${value.length} rynek/rynki z dodatnią wartością po kalibracji do rynku.` }
      : { key: 'nobet', text: 'BRAK WYSTARCZAJĄCEJ PRZEWAGI ANALITYCZNEJ — NO BET.' };
  const changers = [
    'Publikacja oficjalnych składów (szczególnie absencje napastników i bramkarzy).',
    'Istotny ruch kursów Pinnacle (rynek ostry często uwzględnia informacje, których model nie ma).',
  ];
  if (!ctx.referee?.n) changers.push('Obsada sędziowska (rynki kartek).');
  if (Math.min(...ctx.inputs.games.season) < 8) changers.push('Mała liczba meczów w sezonie – prognozy mocno oparte na poprzednim sezonie.');
  const variants = {
    conservative: stable.slice(0, 3),
    standard: value.length ? value.slice(0, 3) : stable.slice(3, 6),
    aggressive: priced.filter((x) => x.price.evv >= 0.05 && x.p < 0.45 && x.p > 0.12 && Math.abs(x.price.diverge ?? 0) <= 0.12).sort((a, b) => b.price.evv - a.price.evv).slice(0, 3),
  };
  return { lines, verdict, value: value.slice(0, 5), stable: stable.slice(0, 6), changers, variants, dq: dq?.level };
}

export function drivers(ctx, an) {
  const inp = ctx.inputs, H = ctx.home, A = ctx.away;
  const out = [];
  out.push({ k: 'Metoda goli', v: inp.method });
  if (inp.comps.xg) out.push({ k: 'Składowa xG', v: `${f2(inp.comps.xg[0])} : ${f2(inp.comps.xg[1])}` });
  if (inp.comps.sot) out.push({ k: 'Składowa strzałów celnych', v: `${f2(inp.comps.sot[0])} : ${f2(inp.comps.sot[1])}` });
  out.push({ k: 'Składowa goli', v: `${f2(inp.comps.goals[0])} : ${f2(inp.comps.goals[1])}` });
  out.push({ k: 'Przewaga własnego boiska (liga)', v: `×${inp.homeAdv}` });
  const rg = inp.ratings.g;
  out.push({ k: `Atak/obrona ${H}`, v: `${f2(rg.att[0])} / ${f2(rg.def[0])} (1.00 = średnia ligi; obrona <1 = lepsza)` });
  out.push({ k: `Atak/obrona ${A}`, v: `${f2(rg.att[1])} / ${f2(rg.def[1])}` });
  out.push({ k: 'Korekta Dixon-Coles ρ', v: String(inp.rho) });
  out.push({ k: 'Niepewność parametrów (κ)', v: `${inp.kappa} → CV ${(100 / Math.sqrt(inp.kappa)).toFixed(0)}% w Monte Carlo` });
  if (ctx.referee?.n) out.push({ k: 'Sędzia', v: `${ctx.referee.matched}: ${ctx.referee.avgCards} kartek/mecz (${ctx.referee.n} m.), liga ${ctx.referee.leagueAvg} → mnożnik ×${ctx.referee.factor}` });
  if (an.adjusted) out.push({ k: 'Korekty ręczne', v: Object.entries(an.adj).filter(([, v]) => Number(v)).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}%`).join(', ') });
  return out;
}

export function contradictions(ctx, an) {
  const out = [], inp = ctx.inputs, H = ctx.home, A = ctx.away;
  if (inp.comps.xg) {
    [0, 1].forEach((i) => {
      const g = inp.comps.goals[i], x = inp.comps.xg[i];
      if (Math.abs(g - x) / x > 0.2) out.push(`${i ? A : H}: model goli (${f2(g)}) vs model xG (${f2(x)}) różnią się o ${Math.round((Math.abs(g - x) / x) * 100)}% – wyniki odbiegają od jakości sytuacji (możliwa regresja do średniej).`);
    });
  }
  for (const t of [H, A]) {
    const xp = ctx.form[t]?.xpts10;
    if (xp && Math.abs(xp.diff) >= 4) out.push(`${t}: ${xp.pts} pkt w 10 meczach vs ${xp.xp} oczekiwanych z siły rywali (${xp.diff > 0 ? 'nadwyżka' : 'niedobór'} ${Math.abs(xp.diff)}) – forma może być ${xp.diff > 0 ? 'zawyżona' : 'zaniżona'}.`);
  }
  const s = ctx.h2h.summary;
  if (s && s.n >= 4) {
    if (s.o25 >= 0.7 && an.main.o25 < 0.5) out.push(`H2H: ${Math.round(s.o25 * 100)}% meczów over 2.5, model ${pct(an.main.o25)} – H2H ma niską wagę (inne składy/trenerzy).`);
    if (s.o25 <= 0.3 && an.main.o25 > 0.55) out.push(`H2H: tylko ${Math.round(s.o25 * 100)}% meczów over 2.5, model ${pct(an.main.o25)}.`);
  }
  for (const m of an.markets) if (m.price?.diverge != null && Math.abs(m.price.diverge) > 0.08 && ['1x2_H', '1x2_D', '1x2_A', 'ou_2.5_O'].includes(m.id)) out.push(`${m.name} ${m.sel}: model ${pct(m.p)} vs rynek ${pct(m.price.mktP)} (${m.price.mktSrc}).`);
  return out;
}

const find = (an, id) => an.markets.find((m) => m.id === id);

export function offlineAnswer(q, ctx, an, sum, extra = {}) {
  const s = q.toLowerCase();
  const H = ctx.home, A = ctx.away, m = an.main;
  const lines = [];
  const mk = (id) => { const x = find(an, id); return x ? `${x.name} – ${x.sel}: ${pct(x.p)} (kurs fair ${x.fair}${x.price ? `, rynek ${x.price.ref}, EV ${pct(x.price.ev)}` : ''}, confidence ${x.confidence.score}/10)` : null; };
  if (/over|powyżej|under|poniżej|gol(e|i)\b|liczba goli/.test(s)) {
    lines.push(`Oczekiwane gole: ${H} ${f2(an.lam[0])}, ${A} ${f2(an.lam[1])}, łącznie ${f2(an.lamTotal)} (${ctx.inputs.method}).`);
    lines.push(mk('ou_2.5_O'), mk('ou_1.5_O'), mk('ou_3.5_O'));
    const fh = ctx.form[H]?.[10], fa = ctx.form[A]?.[10];
    if (fh && fa) lines.push(`Forma (10 m.): over 2.5 w ${pct(fh.o25, 0)} meczów ${H} i ${pct(fa.o25, 0)} meczów ${A}; średnia ligi ${ctx.leagueAvg.totGoals} gola/mecz.`);
  }
  if (/btts|obie/.test(s)) {
    lines.push(mk('btts_Y'));
    lines.push(`P(${H} strzeli) = ${pct(1 - find(an, 'cs_A').p)}, P(${A} strzeli) = ${pct(1 - find(an, 'cs_H').p)}. BTTS wymaga obu – to iloczyn z korektą Dixon-Coles.`);
  }
  if (/przewag|faworyt|wygra|1x2|kto/.test(s)) {
    lines.push(`1X2: ${pct(m.pH)} / ${pct(m.pD)} / ${pct(m.pA)}.`);
    drivers(ctx, an).slice(0, 6).forEach((d) => lines.push(`${d.k}: ${d.v}`));
    const ph = ctx.profiles[H], pa = ctx.profiles[A];
    if (ph?.shotShare && pa?.shotShare) lines.push(`Udział strzałów w sezonie: ${H} ${pct(ph.shotShare, 0)}, ${A} ${pct(pa.shotShare, 0)}.`);
  }
  if (/rożn|corner/.test(s) && an.counts.c) lines.push(`Rożne: ${H} ${an.counts.c.mean[0]}, ${A} ${an.counts.c.mean[1]}, suma ${an.counts.c.total} (80%: ${an.counts.c.range80.join('–')}).`, mk(`c_tot_${Math.floor(an.counts.c.total) + 0.5}_O`));
  if (/kart/.test(s) && an.counts.k) lines.push(`Kartki: oczekiwane ${an.counts.k.total}${ctx.referee?.n ? `, sędzia ×${ctx.referee.factor}` : ', sędzia nieznany'}.`, mk('red_Y'));
  if (/strza/.test(s) && an.counts.s) lines.push(`Strzały: ${H} ${an.counts.s.mean[0]}, ${A} ${an.counts.s.mean[1]}${an.counts.st ? `; celne ${an.counts.st.mean[0]} / ${an.counts.st.mean[1]}` : ''}. Projekcje strzałów zawodników wymagają danych zawodniczych (niedostępne).`);
  if (/0[:\-]0|bezbramk/.test(s)) {
    const x = an.exact.find((e) => e.s === '0:0');
    lines.push(`P(0:0) = ${pct(x?.p)}. Scenariusz zamknięty (0–1 gol): ${pct(an.scenarios.find((c) => c.id === 'C').p)}.`);
  }
  if (/szybk|pierwsz|strzel(ą|i) pierwsi/.test(s)) lines.push(mk('fg_H'), mk('fg_A'), 'Model nie ma danych o minutach goli, więc nie modeluje zmiany taktyki po szybkim golu – scenariusz jakościowy: drużyna prowadząca zwykle oddaje inicjatywę, co zwiększa liczbę strzałów i rożnych przegrywającej.');
  if (/ryzyk|zagroż/.test(s)) { lines.push(...sum.changers); lines.push(...contradictions(ctx, an)); }
  if (/sprzeczn|niespój/.test(s)) { const c = contradictions(ctx, an); lines.push(...(c.length ? c : ['Nie wykryto istotnych sprzeczności między składowymi modelu.'])); }
  if (/skład|absenc|kontuz|napastnik/.test(s)) lines.push(extra.lineupsText || 'Brak danych o składach/absencjach w aplikacji (wymaga API-Football). Absencję możesz uwzględnić ręcznie w „Korektach analityka” – np. −10% goli drużyny bez podstawowego napastnika. To będzie korekta użytkownika, nie dana.');
  if (/kurs|value|ev|wartoś|zmienił/.test(s)) {
    if (sum.value.length) sum.value.forEach((x) => lines.push(mk(x.id)));
    else lines.push(sum.verdict.text);
    if (/zmienił/.test(s)) lines.push(extra.moveText || 'Historia ruchów kursów jest zapisywana od pierwszego otwarcia meczu w aplikacji. Model nie zna przyczyny ruchu – ruch Pinnacle często oznacza nową informację (skład, kontuzja).');
  }
  const out = lines.filter(Boolean);
  if (!out.length) return 'Nie mam danych, które odpowiadają na to pytanie. Mogę wyjaśnić: gole/over, BTTS, faworyta, rożne, kartki, strzały, scenariusz 0:0, pierwszego gola, ryzyka, sprzeczności, składy, kursy/value.';
  return out.join('\n');
}
