import { cached } from './http.js';
import { loadLeague } from './sources.js';
import { fitAll } from '../../engine/model.js';

// Ratings refit at most every 30 minutes per league (results change ~twice a week).
export async function leagueFits(code) {
  const data = await loadLeague(code);
  const bucket = Math.floor(Date.now() / (30 * 60000));
  const F = await cached(`fits:${code}:${bucket}:${data.fetchedAt}`, 30 * 60000, async () => fitAll(data.matches, Date.now()));
  return { data, F };
}
export const teamsOf = (ms) => [...new Set(ms.flatMap((m) => [m.home, m.away]))].sort();
