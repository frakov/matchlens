import { cached } from './http.js';
import { loadLeague } from './sources.js';
import { fitAll } from '../../engine/model.js';
import { mergeFits } from '../../engine/cross.js';
import { CUP_POOL } from '../../engine/leagues.js';
import { teamSimilarity } from '../../engine/util.js';

// Ratings refit at most every 30 minutes per league (results change ~twice a week).
export async function leagueFits(code) {
  const data = await loadLeague(code);
  const bucket = Math.floor(Date.now() / (30 * 60000));
  const F = await cached(`fits:${code}:${bucket}:${data.fetchedAt}`, 30 * 60000, async () => fitAll(data.matches, Date.now()));
  return { data, F };
}
export const teamsOf = (ms) => [...new Set(ms.flatMap((m) => [m.home, m.away]))].sort();

// ---- European cups ----
// Index of teams that played in a supported domestic league in the last year.
export async function cupTeamIndex() {
  return cached('cup:index', 6 * 3600000, async () => {
    const idx = [];
    await Promise.all(CUP_POOL.map(async (c) => {
      try {
        const data = await loadLeague(c);
        const recent = data.matches.filter((m) => m.played && m.ts > Date.now() - 400 * 86400000);
        for (const t of new Set(recent.flatMap((m) => [m.home, m.away]))) idx.push({ team: t, div: c });
      } catch { /* league unavailable – its teams stay unrated */ }
    }));
    return idx;
  });
}
export function findCupTeam(name, idx) {
  let best = null, score = 0;
  for (const e of idx) {
    const s = teamSimilarity(name, e.team);
    if (s > score) { score = s; best = e; }
  }
  return score >= 0.78 ? best : null;
}
// Ratings for a cup tie: domestic fits of both teams merged onto one scale.
export async function cupFits(homeIn, awayIn) {
  const idx = await cupTeamIndex();
  const h = findCupTeam(homeIn, idx), a = findCupTeam(awayIn, idx);
  if (!h || !a) return { missing: !h ? homeIn : awayIn };
  const [A, B] = await Promise.all([leagueFits(h.div), a.div === h.div ? null : leagueFits(a.div)]);
  const Bf = B || A;
  const F = mergeFits(A.F, Bf.F, h.div, a.div);
  const matches = B ? A.data.matches.concat(B.data.matches) : A.data.matches;
  return { F, matches, home: h.team, away: a.team, divs: [h.div, a.div], data: { sources: [...A.data.sources, ...(B ? B.data.sources : [])], fetchedAt: Math.min(A.data.fetchedAt, Bf.data.fetchedAt) } };
}
