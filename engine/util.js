// Shared helpers (browser + server). No dependencies.

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const round = (x, d = 2) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
export const sum = (a) => a.reduce((s, x) => s + x, 0);
export const mean = (a) => (a.length ? sum(a) / a.length : null);
export const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const variance = (a) => {
  if (a.length < 2) return null;
  const m = mean(a);
  return sum(a.map((x) => (x - m) ** 2)) / (a.length - 1);
};
export const num = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s === '') return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
};

const STRIP = /\b(fc|afc|cf|sc|ac|as|ss|ssc|sv|vfb|vfl|fk|sk|bk|if|cd|ud|rc|rcd|sd|ca|club|calcio|1\.|de|the)\b/g;
export function normTeam(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(STRIP, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Aliases between football-data.co.uk short names and full official names
// (football-data.org / API-Football / The Odds API). Keys are normalized.
const ALIAS = {
  'man united': 'manchester united', 'man utd': 'manchester united', 'manchester utd': 'manchester united',
  'man city': 'manchester city', "nott m forest": 'nottingham forest', 'nottm forest': 'nottingham forest',
  wolves: 'wolverhampton wanderers', wolverhampton: 'wolverhampton wanderers', 'sheffield weds': 'sheffield wednesday',
  'sheffield utd': 'sheffield united', 'west brom': 'west bromwich albion', 'qpr': 'queens park rangers',
  tottenham: 'tottenham hotspur', spurs: 'tottenham hotspur', brighton: 'brighton and hove albion', 'brighton hove': 'brighton and hove albion',
  newcastle: 'newcastle united', 'west ham': 'west ham united', leeds: 'leeds united', leicester: 'leicester city',
  barca: 'barcelona', atleti: 'atletico madrid', olympiacos: 'olympiakos', 'olympiacos piraeus': 'olympiakos', 'union sg': 'union saint gilloise', 'union st gilloise': 'union saint gilloise', 'royale union sg': 'union saint gilloise',
  'ath madrid': 'atletico madrid', 'atl madrid': 'atletico madrid', 'ath bilbao': 'athletic bilbao', athletic: 'athletic bilbao',
  betis: 'real betis', sociedad: 'real sociedad', celta: 'celta vigo', espanol: 'espanyol', 'vallecano': 'rayo vallecano',
  'la coruna': 'deportivo la coruna', alaves: 'deportivo alaves', 'sp gijon': 'sporting gijon',
  leverkusen: 'bayer leverkusen', "m gladbach": 'borussia monchengladbach', 'ein frankfurt': 'eintracht frankfurt',
  dortmund: 'borussia dortmund', 'fc koln': 'koln', 'mainz': 'mainz 05', hertha: 'hertha berlin', 'rb leipzig': 'leipzig',
  'union berlin': 'union berlin', 'st pauli': 'st pauli', 'heidenheim': 'heidenheim',
  'paris sg': 'paris saint germain', psg: 'paris saint germain', 'st etienne': 'saint etienne', marseille: 'olympique marseille',
  lyon: 'olympique lyonnais', inter: 'internazionale', 'inter milan': 'internazionale', milan: 'milan', roma: 'roma',
  'sp lisbon': 'sporting cp', sporting: 'sporting cp', 'sp braga': 'braga',
  'psv eindhoven': 'psv', 'for sittard': 'fortuna sittard', 'nijmegen': 'nec', 'nec nijmegen': 'nec',
  'club brugge': 'club brugge', 'st truiden': 'sint truiden', 'st gilloise': 'union saint gilloise',
};
export function canonTeam(name) {
  const n = normTeam(name);
  return ALIAS[n] || n;
}
function bigrams(s) {
  const out = new Map();
  const t = s.replace(/ /g, '');
  for (let i = 0; i < t.length - 1; i++) {
    const b = t.slice(i, i + 2);
    out.set(b, (out.get(b) || 0) + 1);
  }
  return out;
}
export function teamSimilarity(a, b) {
  const x = canonTeam(a), y = canonTeam(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.startsWith(y + ' ') || y.startsWith(x + ' ') || x.endsWith(' ' + y) || y.endsWith(' ' + x)) return 0.9;
  const A = bigrams(x), B = bigrams(y);
  let inter = 0, na = 0, nb = 0;
  for (const v of A.values()) na += v;
  for (const v of B.values()) nb += v;
  for (const [k, v] of A) if (B.has(k)) inter += Math.min(v, B.get(k));
  return na + nb ? (2 * inter) / (na + nb) : 0;
}
export function bestTeamMatch(name, candidates, min = 0.72) {
  let best = null, score = 0;
  for (const c of candidates) {
    const s = teamSimilarity(name, c);
    if (s > score) { score = s; best = c; }
  }
  return score >= min ? best : null;
}

// football-data.co.uk times are UK local time. Convert to a UTC timestamp.
export function londonToUtc(isoDate, hhmm) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = (hhmm || '15:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  try {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false });
    const [lh, lm] = f.format(new Date(guess)).split(':').map(Number);
    let diff = (lh * 60 + lm) - (hh * 60 + mm);
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    return guess - diff * 60000;
  } catch {
    return guess;
  }
}

export function parseFdDate(s) {
  if (!s) return null;
  const p = String(s).trim().split(/[\/.-]/);
  if (p.length !== 3) return null;
  let [d, m, y] = p.map(Number);
  if (y < 100) y += y > 70 ? 1900 : 2000;
  if (!d || !m || !y) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function seasonCode(date = new Date(), offset = 0) {
  const y = date.getUTCFullYear();
  const start = (date.getUTCMonth() >= 6 ? y : y - 1) - offset;
  return `${String(start % 100).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`;
}
export function seasonStartYear(date = new Date()) {
  const y = date.getUTCFullYear();
  return date.getUTCMonth() >= 6 ? y : y - 1;
}

// Deterministic RNG so Monte Carlo results are reproducible for the same inputs.
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export const pct = (p, d = 1) => (p == null ? '—' : `${(p * 100).toFixed(d)}%`);
