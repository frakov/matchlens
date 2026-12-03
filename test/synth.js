// TEST-ONLY synthetic league generator. Produces CSV text in the football-data.co.uk
// format from known "true" team strengths so the engine can be validated.
// Never used by the app at runtime.
import { rng, poissonSample } from '../engine/index.js';

export function synthLeague({ teams = 20, seasons = 2, seed = 7, startYear = 2025, withOdds = true, fixturesDays = 3, now = Date.UTC(2026, 11, 1) } = {}) {
  const R = rng(seed);
  const names = Array.from({ length: teams }, (_, i) => `Team ${String.fromCharCode(65 + i)}`);
  const att = {}, def = {};
  names.forEach((n, i) => { att[n] = 0.6 + (1.0 * (teams - i)) / teams; def[n] = 0.7 + (0.7 * i) / teams; });
  const head = 'Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HTHG,HTAG,HTR,Referee,HxG,AxG,HS,AS,HST,AST,HF,AF,HC,AC,HY,AY,HR,AR,PSH,PSD,PSA,MaxH,MaxD,MaxA,AvgH,AvgD,AvgA,P>2.5,P<2.5,Max>2.5,Max<2.5,AHh,PAHH,PAHA,PSCH,PSCD,PSCA';
  const rows = [head];
  const fixtures = [head];
  const refs = ['A Smith', 'B Jones', 'C Brown', 'D Taylor', 'E Wilson'];
  for (let s = 0; s < seasons; s++) {
    let day = Date.UTC(startYear + s, 7, 10);
    const pairs = [];
    for (const h of names) for (const a of names) if (h !== a) pairs.push([h, a]);
    pairs.sort(() => R() - 0.5);
    for (let k = 0; k < pairs.length; k++) {
      if (k % 10 === 0 && k) day += 7 * 86400000;
      const [h, a] = pairs[k];
      const d = new Date(day);
      const date = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
      const lh = 1.45 * att[h] * def[a], la = 1.15 * att[a] * def[h];
      const odds = withOdds ? `${(1 / 0.45).toFixed(2)},${(1 / 0.27).toFixed(2)},${(1 / 0.31).toFixed(2)},2.3,3.8,3.4,2.15,3.5,3.2,1.95,1.95,2.02,1.98,-0.25,1.95,1.95,2.2,3.6,3.3` : ',,,,,,,,,,,,,,,,,,';
      if (day >= now) {
        if (day < now + fixturesDays * 86400000) fixtures.push(`X0,${date},15:00,${h},${a},,,,,,,${refs[k % 5]},,,,,,,,,,,,,,,${odds}`);
        continue;
      }
      const h1 = poissonSample(R, lh * 0.44), h2 = poissonSample(R, lh * 0.56), a1 = poissonSample(R, la * 0.44), a2 = poissonSample(R, la * 0.56);
      const hg = h1 + h2, ag = a1 + a2;
      const hs = poissonSample(R, 9 * lh), as = poissonSample(R, 9 * la);
      const hst = Math.min(hs, poissonSample(R, 3.2 * lh)), ast = Math.min(as, poissonSample(R, 3.2 * la));
      const res = hg > ag ? 'H' : hg < ag ? 'A' : 'D', htr = h1 > a1 ? 'H' : h1 < a1 ? 'A' : 'D';
      rows.push(`X0,${date},15:00,${h},${a},${hg},${ag},${res},${h1},${a1},${htr},${refs[k % 5]},${(lh * (0.8 + 0.4 * R())).toFixed(2)},${(la * (0.8 + 0.4 * R())).toFixed(2)},${hs},${as},${hst},${ast},${poissonSample(R, 11)},${poissonSample(R, 11.5)},${poissonSample(R, 5.5 * Math.sqrt(lh))},${poissonSample(R, 4.6 * Math.sqrt(la))},${poissonSample(R, 1.8)},${poissonSample(R, 2.0)},${R() < 0.06 ? 1 : 0},${R() < 0.07 ? 1 : 0},${odds}`);
    }
  }
  return { csv: rows.join('\n'), fixtures: fixtures.join('\n'), att, def, names };
}
