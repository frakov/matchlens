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
const files = {
  [`/mmz4281/${cur}/E0.csv`]: [head, ...body.filter((l) => toTs(l) >= splitTs)].join('\n'),
  [`/mmz4281/${prev}/E0.csv`]: [head, ...body.filter((l) => toTs(l) < splitTs)].join('\n'),
  '/fixtures.csv': L.fixtures.replace(/^X0/gm, 'E0'),
};
http.createServer((req, res) => {
  const f = files[req.url.split('?')[0]];
  res.statusCode = f ? 200 : 404;
  res.setHeader('last-modified', new Date(now).toUTCString());
  res.end(f || 'nope');
}).listen(4010, () => console.log('mock upstream on :4010', Object.keys(files)));
