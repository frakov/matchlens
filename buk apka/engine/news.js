// Rule-based classification of news headlines. Headlines are NOT verified facts:
// the app shows them with source + time and never feeds them into the model
// automatically. The user decides whether to apply a manual adjustment.
const RULES = [
  { key: 'injury', label: 'Kontuzja / niepewny status', impact: 'wysoki', re: /injur|ruled out|out for|hamstring|knock|fitness (doubt|test)|doubt(ful)?\b|sidelined|setback|kontuzj|uraz|nie zagra|wypada|absenc/i, markets: ['1X2', 'gole', 'BTTS', 'zawodnicy'] },
  { key: 'suspension', label: 'Zawieszenie', impact: 'wysoki', re: /suspen|banned|\bban\b|red card|zawiesz|pauzuj|czerwon/i, markets: ['1X2', 'kartki', 'zawodnicy'] },
  { key: 'lineup', label: 'Skład / team news', impact: 'wysoki', re: /line-?up|starting xi|team news|predicted xi|confirmed xi|skład|wyjściow/i, markets: ['wszystkie'] },
  { key: 'coach', label: 'Trener / zarząd', impact: 'średni', re: /sack|fired|appoint|interim|manager|head coach|zwolni|trener|szkoleniow/i, markets: ['1X2', 'gole'] },
  { key: 'return', label: 'Powrót zawodnika', impact: 'średni', re: /return|back in training|fit again|boost|wraca|powr[oó]t/i, markets: ['1X2', 'gole'] },
  { key: 'rotation', label: 'Rotacja / terminarz', impact: 'średni', re: /rotat|rest(ed)?\b|fixture congestion|squad changes|rotacj|oszczędz/i, markets: ['1X2', 'gole'] },
  { key: 'preview', label: 'Zapowiedź / konferencja', impact: 'niski', re: /preview|press conference|prediction|said|says|konferencj|zapowied/i, markets: [] },
  { key: 'transfer', label: 'Transfer', impact: 'niski', re: /transfer|signs?\b|signing|loan|bid|contract|transfer|kontrakt/i, markets: [] },
];

export function classifyHeadline(title) {
  for (const r of RULES) if (r.re.test(title)) return { key: r.key, label: r.label, impact: r.impact, markets: r.markets };
  return { key: 'other', label: 'Inne', impact: 'niski', markets: [] };
}

export function bucketAge(ts, now = Date.now()) {
  const h = (now - ts) / 3600000;
  if (h <= 24) return '24h';
  if (h <= 72) return '3 dni';
  if (h <= 168) return '7 dni';
  if (h <= 720) return '30 dni';
  return 'starsze';
}

export function enrichNews(items, team, now = Date.now()) {
  return items
    .map((it) => ({ ...it, team, cls: classifyHeadline(it.title), age: bucketAge(it.ts, now) }))
    .filter((it) => it.age !== 'starsze')
    .sort((a, b) => b.ts - a.ts);
}
