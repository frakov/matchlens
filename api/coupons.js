// GET /api/coupons?days=7 – candidate legs for every analysable fixture in the window.
// Coupons are assembled client-side from these legs (presets + custom coupon).
import { send, fail, q, rateLimit, cached } from './_lib/http.js';
import { loadFdFixtures, loadFdorgSchedule, loadCupOdds, oddsForMatch, apiToFdOdds } from './_lib/sources.js';
import { leagueFits, teamsOf, cupFits } from './_lib/league.js';
import { buildContext } from '../engine/model.js';
import { fixtureLegs } from '../engine/legs.js';
import { leagueLabel, COMPS } from '../engine/leagues.js';
import { bestTeamMatch, teamSimilarity } from '../engine/util.js';

export default async function handler(req, res) {
  if (!rateLimit(req, res, { key: 'cp', max: 30 })) return;
  try {
    const days = Math.min(10, Math.max(1, Number(q(req).days) || 7));
    const bucket = Math.floor(Date.now() / (20 * 60000));
    const out = await cached(`coupons:${days}:${bucket}`, 20 * 60000, async () => {
      const [fd, org] = await Promise.all([loadFdFixtures(), loadFdorgSchedule(days).catch(() => ({ fixtures: [] }))]);
      const now = Date.now(), hi = now + days * 86400000;
      const list = fd.fixtures.filter((f) => f.ts > now && f.ts <= hi);
      for (const o of org.fixtures || []) {
        if (o.ts <= now || o.ts > hi) continue;
        if (!list.some((f) => f.div === o.div && Math.abs(f.ts - o.ts) < 36 * 3600000 && teamSimilarity(f.home, o.home) > 0.7 && teamSimilarity(f.away, o.away) > 0.7)) list.push({ ...o, odds: null });
      }
      const legs = [], skipped = [], comps = {};
      // cup ties: ratings from both domestic leagues + market odds (if a key is set)
      const cupList = list.filter((f) => COMPS[f.div]?.cup);
      const cupOdds = {};
      for (const c of new Set(cupList.map((f) => f.div))) cupOdds[c] = await loadCupOdds(c).catch((e) => ({ events: [], error: e.message }));
      const cupFit = new Map();
      await Promise.all(cupList.map(async (f) => { cupFit.set(f, await cupFits(f.home, f.away).catch((e) => ({ missing: f.home, error: e.message }))); }));
      const codes = [...new Set(list.map((f) => f.div))].filter((c) => !COMPS[c]?.cup);
      const fits = {};
      await Promise.all(codes.map(async (c) => { try { fits[c] = await leagueFits(c); } catch (e) { skipped.push({ league: c, reason: e.message }); } }));
      for (const f of list) {
        const cs = (comps[f.div] ||= { code: f.div, name: leagueLabel(f.div), fixtures: 0, analysed: 0, withOdds: 0 });
        cs.fixtures++;
        if (COMPS[f.div]?.cup) {
          try {
            const C = cupFit.get(f);
            if (!C?.F) { skipped.push({ league: f.div, match: `${f.home} – ${f.away}`, reason: C?.error || `brak danych ligowych drużyny ${C?.missing || ''} (liga spoza obsługiwanych)` }); continue; }
            const ctx = buildContext(C.matches, C.home, C.away, { refTs: now, div: f.div, referee: f.ref, fits: C.F });
            const fx = { id: `${f.div}|${f.date}|${C.home}|${C.away}`, league: f.div, leagueName: leagueLabel(f.div), date: f.date, ts: f.ts };
            const odds = apiToFdOdds(oddsForMatch(cupOdds[f.div], f.home, f.away, f.ts));
            if (odds) cs.withOdds++;
            legs.push(...fixtureLegs(ctx, fx, odds));
            cs.analysed++;
          } catch (e) { skipped.push({ league: f.div, match: `${f.home} – ${f.away}`, reason: e.message }); }
          continue;
        }
        const L = fits[f.div];
        if (!L) continue;
        const teams = teamsOf(L.data.matches);
        const home = teams.includes(f.home) ? f.home : bestTeamMatch(f.home, teams);
        const away = teams.includes(f.away) ? f.away : bestTeamMatch(f.away, teams);
        if (!home || !away || L.F.R.g?.n[home] == null || L.F.R.g?.n[away] == null) { skipped.push({ league: f.div, match: `${f.home} – ${f.away}`, reason: 'brak danych drużyny' }); continue; }
        try {
          const ctx = buildContext(L.data.matches, home, away, { refTs: now, div: f.div, referee: f.ref, fits: L.F });
          const fx = { id: `${f.div}|${f.date}|${home}|${away}`, league: f.div, leagueName: leagueLabel(f.div), date: f.date, ts: f.ts };
          legs.push(...fixtureLegs(ctx, fx, f.odds));
          cs.analysed++; if (f.odds) cs.withOdds++;
        } catch (e) { skipped.push({ league: f.div, match: `${home} – ${away}`, reason: e.message }); }
      }
      const cupOddsInfo = Object.fromEntries(Object.entries(cupOdds).map(([k, v]) => [k, { configured: v.configured !== false, events: v.events?.length || 0, error: v.error || null, remaining: v.remaining ?? null }]));
      return { legs, fixtures: list.length, skipped, comps: Object.values(comps), cupOdds: cupOddsInfo, generatedAt: now };
    });
    send(res, 200, { days, ...out }, { sMaxAge: 900 });
  } catch (e) {
    fail(res, e);
  }
}
