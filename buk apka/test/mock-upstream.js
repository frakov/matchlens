// TEST-ONLY: serves synthetic CSVs in football-data.co.uk layout so the full stack
// (API + UI) can be exercised offline. Run: node test/mock-upstream.js  (port 4010)
// then start the app with FD_BASE=http://localhost:4010
import http from 'node:http';
import { synthLeague } from './synth.js';
import { seasonCode } from '../engine/util.js';

const now = Date.now();
const L = synthLeague({ now, fixturesDays: 6 });
const cur = seasonCode(new Date(now), 0), prev = seasonCode(new Date(now), 1);
const lines = L.csv.split('\n');
const head = lines[0];
const body = lines.slice(1).map((l) => l.replace(/^X0/, 'E0'));
const splitTs = Date.UTC(new Date(now).getUTCMonth() >= 6 ? new Date(now).getUTCFullYear() : new Date(now).getUTCFullYear() - 1, 6, 1);
const toTs = (l) => { const [d, m, y] = l.split(',')[1].split('/').map(Number); return Date.UTC(y, m - 1, d); };
const ko = new Date(now - 35 * 60000);
const ukTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).format(ko);
const ukDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ko);
const liveRow = `E0,${ukDate},${ukTime},Team A,Team B,,,,,,,A Smith,,,,,,,,,,,,,,,2.2,3.6,3.3,2.3,3.8,3.4,2.15,3.5,3.2,1.95,1.95,2.02,1.98,-0.25,1.95,1.95,2.2,3.6,3.3`;
const files = {
  [`/mmz4281/${cur}/E0.csv`]: [head, ...body.filter((l) => toTs(l) >= splitTs)].join('\n'),
  [`/mmz4281/${prev}/E0.csv`]: [head, ...body.filter((l) => toTs(l) < splitTs)].join('\n'),
  '/fixtures.csv': L.fixtures.replace(/^X0/gm, 'E0') + '\n' + liveRow,
  '/fplfix': JSON.stringify([{ kickoff_time: ko.toISOString(), team_h: 1, team_a: 2, started: true, finished: false, finished_provisional: false, minutes: 35, team_h_score: 1, team_a_score: 0, stats: [{ identifier: 'goals_scored', h: [{ element: 1, value: 1 }], a: [] }, { identifier: 'yellow_cards', h: [], a: [{ element: 2, value: 1 }] }] }]),
  '/fpl': JSON.stringify({ teams: L.names.map((n, i) => ({ id: i + 1, name: n, played: 14 })), elements: L.names.flatMap((n, i) => [
    { id: i * 3 + 1, team: i + 1, web_name: `Napastnik ${i}`, element_type: 4, status: i % 3 ? 'a' : 'i', chance_of_playing_next_round: i % 3 ? null : 0, news: i % 3 ? '' : 'Hamstring injury - Expected back 20 Dec', news_added: new Date().toISOString(), starts: 13, minutes: 1100, goals_scored: 7, assists: 2, expected_goal_involvements: '8.1' },
    { id: i * 3 + 2, team: i + 1, web_name: `Pomocnik ${i}`, element_type: 3, status: i % 2 ? 'd' : 'a', chance_of_playing_next_round: i % 2 ? 50 : null, news: i % 2 ? 'Knock - 50% chance of playing' : '', news_added: null, starts: 9, minutes: 800, goals_scored: 2, assists: 3, expected_goal_involvements: '4.0' },
    { team: i + 1, web_name: `Rest ${i}`, element_type: 2, status: 'a', chance_of_playing_next_round: null, news: '', starts: 14, minutes: 1260, goals_scored: 0, assists: 1, expected_goal_involvements: '12.0' }]) }),
};
http.createServer((req, res) => {
  const f = files[req.url.split('?')[0]];
  res.statusCode = f ? 200 : 404;
  res.setHeader('last-modified', new Date(now).toUTCString());
  res.end(f || 'nope');
}).listen(4010, () => console.log('mock upstream on :4010', Object.keys(files)));
