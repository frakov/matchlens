// Data-provider adapters. Each provider is isolated so it can be swapped without
// touching the engine. Keys come only from environment variables.
import { cached, fetchText, fetchJSON, env, UpstreamError } from './http.js';
import { parseCSV, normalizeMain, normalizeExtra, parseLeagueCSV, dedupe } from '../../engine/data.js';
import { LEAGUES, COMPS, fdorgToCode } from '../../engine/leagues.js';
import { seasonCode, seasonStartYear, bestTeamMatch, teamSimilarity, canonTeam, round } from '../../engine/util.js';
import { noVig } from '../../engine/odds.js';

const FD = () => env('FD_BASE') || 'https://www.football-data.co.uk';
const MIN = 60000;

// ---------- football-data.co.uk (no key) ----------
export async function loadLeague(code) {
  const L = LEAGUES[code];
  return cached(`league:${code}`, 3 * 60 * MIN, async () => {
    const now = new Date();
    const files = L.kind === 'extra'
      ? [`${FD()}/new/${code}.csv`]
      : [0, 1, 2].map((o) => `${FD()}/mmz4281/${seasonCode(now, o)}/${code}.csv`);
    const got = await Promise.allSettled(files.map((u) => fetchText(u, { timeout: 15000 })));
    let ms = [];
    const sources = [];
    got.forEach((g, i) => {
      if (g.status === 'fulfilled') {
        const part = parseLeagueCSV(g.value.text, code, L.kind === 'extra' ? 'extra' : 'main');
        ms = ms.concat(part);
        sources.push({ url: files[i], rows: part.length, lastModified: g.value.headers.get('last-modified') });
      } else sources.push({ url: files[i], error: g.reason?.message });
    });
    if (L.kind === 'extra') {
      const cutoff = Date.now() - 3 * 365 * 86400000;
      ms = ms.filter((m) => m.ts > cutoff);
    }
    if (!ms.length) throw new UpstreamError(`Brak danych dla ligi ${L.name} (${sources.map((s) => s.error).filter(Boolean).join('; ')})`, 502);
    return { code, matches: dedupe(ms), sources, fetchedAt: Date.now() };
  });
}

const EXTRA_COUNTRY = { Poland: 'POL' };
export async function loadFdFixtures() {
  return cached('fd:fixtures', 30 * MIN, async () => {
    const out = [];
    const meta = [];
    const [main, extra] = await Promise.allSettled([fetchText(`${FD()}/fixtures.csv`), fetchText(`${FD()}/new_league_fixtures.csv`)]);
    if (main.status === 'fulfilled') {
      for (const r of parseCSV(main.value.text)) {
        if (!LEAGUES[r.Div]) continue;
        const m = normalizeMain(r);
        if (m) out.push({ ...m, src: 'football-data.co.uk' });
      }
      meta.push({ name: 'football-data.co.uk fixtures.csv', lastModified: main.value.headers.get('last-modified') });
    } else meta.push({ name: 'fixtures.csv', error: main.reason?.message });
    if (extra.status === 'fulfilled') {
      for (const r of parseCSV(extra.value.text)) {
        const code = EXTRA_COUNTRY[r.Country];
        if (!code) continue;
        const m = normalizeExtra(r, code);
        if (!m) continue;
        const pick = (a, b, c) => [Number(r[a]), Number(r[b]), Number(r[c])].every((x) => x > 1) ? [Number(r[a]), Number(r[b]), Number(r[c])] : null;
        m.odds = { x12: { pin: pick('PSH', 'PSD', 'PSA'), max: pick('MaxH', 'MaxD', 'MaxA'), avg: pick('AvgH', 'AvgD', 'AvgA'), b365: pick('B365H', 'B365D', 'B365A') }, ou25: {}, ah: {} };
        out.push({ ...m, src: 'football-data.co.uk' });
      }
    }
    return { fixtures: out, meta, fetchedAt: Date.now() };
  });
}

// ---------- football-data.org (free key: schedule, 12 competitions) ----------
export async function loadFdorgSchedule(days) {
  const key = env('FOOTBALL_DATA_ORG_KEY');
  if (!key) return { fixtures: [], configured: false };
  return cached(`fdorg:${days}`, 30 * MIN, async () => {
    const from = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + Math.min(days, 10) * 86400000).toISOString().slice(0, 10);
    const { json } = await fetchJSON(`https://api.football-data.org/v4/matches?dateFrom=${from}&dateTo=${to}`, { headers: { 'X-Auth-Token': key } });
    const fixtures = (json.matches || [])
      .filter((m) => fdorgToCode[m.competition?.code] && ['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED'].includes(m.status))
      .map((m) => ({ div: fdorgToCode[m.competition.code], date: m.utcDate.slice(0, 10), ts: Date.parse(m.utcDate), time: null, home: m.homeTeam?.shortName || m.homeTeam?.name, away: m.awayTeam?.shortName || m.awayTeam?.name, ref: m.referees?.[0]?.name || null, status: m.status, src: 'football-data.org' }));
    return { fixtures, configured: true, fetchedAt: Date.now() };
  });
}

// ---------- The Odds API (key) ----------
export async function loadOddsApi(code) {
  const key = env('ODDS_API_KEY');
  const sport = COMPS[code]?.odds;
  if (!key) return { configured: false };
  if (!sport) return { configured: true, events: [], note: 'Liga nieobsługiwana przez The Odds API' };
  return cached(`odds:${sport}`, 10 * MIN, async () => {
    const url = `https://api.the-odds-api.com/v4/sports/${sport}/odds?apiKey=${encodeURIComponent(key)}&regions=eu,uk&markets=h2h,totals,spreads&oddsFormat=decimal`;
    const { json, headers } = await fetchJSON(url);
    return { configured: true, events: Array.isArray(json) ? json : [], remaining: headers.get('x-requests-remaining'), fetchedAt: Date.now() };
  });
}

// Cup odds for coupons: 1X2 + totals only, one region, cached 12 h – about
// 2 credits per refresh, fetched only when the window has cup fixtures.
export async function loadCupOdds(code) {
  const key = env('ODDS_API_KEY');
  const sport = COMPS[code]?.odds;
  if (!key || !sport) return { configured: !!key, events: [] };
  return cached(`cupodds:${sport}`, 12 * 60 * MIN, async () => {
    const url = `https://api.the-odds-api.com/v4/sports/${sport}/odds?apiKey=${encodeURIComponent(key)}&regions=eu&markets=h2h,totals&oddsFormat=decimal`;
    const { json, headers } = await fetchJSON(url);
    return { configured: true, events: Array.isArray(json) ? json : [], remaining: headers.get('x-requests-remaining'), fetchedAt: Date.now() };
  });
}
// Odds API prices -> the football-data.co.uk shape used by the leg builder.
export function apiToFdOdds(m) {
  if (!m) return null;
  const P = m.prices || {};
  const x = ['1x2_H', '1x2_D', '1x2_A'].map((id) => P[id]);
  const o = ['ou_2.5_O', 'ou_2.5_U'].map((id) => P[id]);
  const pin = m.pinnacle && [0, 1, 2].every((i) => m.pinnacle[i]) ? [0, 1, 2].map((i) => m.pinnacle[i]) : null;
  const out = {
    x12: x.every(Boolean) && x[0].set ? { max: x.map((a) => a.price), avg: x[0].set, pin } : null,
    ou25: o.every(Boolean) && o[0].set ? { max: o.map((a) => a.price), avg: o[0].set } : null,
    src: 'The Odds API',
  };
  return out.x12 || out.ou25 ? out : null;
}

export function oddsForMatch(oddsData, home, away, ts) {
  if (!oddsData?.events?.length) return null;
  let ev = null, best = 0;
  for (const e of oddsData.events) {
    const s = (teamSimilarity(home, e.home_team) + teamSimilarity(away, e.away_team)) / 2;
    const dt = Math.abs(Date.parse(e.commence_time) - ts);
    if (s > best && s >= 0.7 && dt < 2 * 86400000) { best = s; ev = e; }
  }
  if (!ev) return null;
  const acc = {};
  const put = (id, price, book, group, idx) => {
    const a = (acc[id] ||= { best: 0, book: null, sum: 0, n: 0, group, idx });
    if (price > a.best) { a.best = price; a.book = book; }
    a.sum += price; a.n++;
  };
  let pinnacle = null;
  for (const b of ev.bookmakers || []) {
    for (const mk of b.markets || []) {
      for (const o of mk.outcomes || []) {
        if (mk.key === 'h2h') {
          const idx = o.name === ev.home_team ? 0 : o.name === ev.away_team ? 2 : 1;
          put(['1x2_H', '1x2_D', '1x2_A'][idx], o.price, b.title, 'h2h', idx);
          if (b.key === 'pinnacle') (pinnacle ||= {})[idx] = o.price;
        } else if (mk.key === 'totals' && o.point != null) {
          put(`ou_${o.point}_${o.name === 'Over' ? 'O' : 'U'}`, o.price, b.title, `ou_${o.point}`, o.name === 'Over' ? 0 : 1);
        } else if (mk.key === 'spreads' && o.point != null) {
          const homeLine = o.name === ev.home_team ? o.point : -o.point;
          put(`ah_${homeLine}_${o.name === ev.home_team ? 'H' : 'A'}`, o.price, b.title, `ah_${homeLine}`, o.name === ev.home_team ? 0 : 1);
        }
      }
    }
  }
  // average sets per group for de-vig reference
  const groups = {};
  for (const [id, a] of Object.entries(acc)) (groups[a.group] ||= [])[a.idx] = a.sum / a.n;
  const out = {};
  for (const [id, a] of Object.entries(acc)) {
    const set = groups[a.group];
    const complete = a.group === 'h2h' ? set.filter(Boolean).length === 3 : set.filter(Boolean).length === 2;
    out[id] = { price: round(a.best, 3), book: a.book, set: complete ? set.map((x) => round(x, 3)) : null, idx: a.idx, books: a.n };
  }
  return { event: { id: ev.id, home: ev.home_team, away: ev.away_team, commence: ev.commence_time, books: (ev.bookmakers || []).length, lastUpdate: ev.bookmakers?.[0]?.last_update || null }, prices: out, pinnacle };
}

// ---------- API-Football (key; current season requires paid plan) ----------
async function af(path, ttl) {
  const key = env('API_FOOTBALL_KEY');
  if (!key) return null;
  return cached(`af:${path}`, ttl, async () => {
    const { json } = await fetchJSON(`https://v3.football.api-sports.io/${path}`, { headers: { 'x-apisports-key': key } });
    const errs = json.errors && (Array.isArray(json.errors) ? json.errors : Object.values(json.errors));
    if (errs && errs.length) throw new UpstreamError(`API-Football: ${errs.join('; ')}`, 402);
    return json.response || [];
  });
}

export async function loadLineupsInjuries(code, date, home, away, ts) {
  if (!env('API_FOOTBALL_KEY')) return { configured: false, reason: 'Brak klucza API_FOOTBALL_KEY' };
  const L = COMPS[code];
  const season = seasonStartYear(new Date(ts || Date.parse(date)));
  let fixtures;
  try {
    fixtures = await af(`fixtures?league=${L.af}&season=${season}&date=${date}`, 30 * MIN);
  } catch (e) {
    return { configured: true, error: e.message };
  }
  let fx = null, best = 0;
  for (const f of fixtures || []) {
    const s = (teamSimilarity(home, f.teams.home.name) + teamSimilarity(away, f.teams.away.name)) / 2;
    if (s > best && s >= 0.65) { best = s; fx = f; }
  }
  if (!fx) return { configured: true, error: 'Nie znaleziono meczu w API-Football' };
  const id = fx.fixture.id;
  const soon = (ts || Date.parse(fx.fixture.date)) - Date.now() < 3 * 3600000;
  const [lineups, injuries] = await Promise.allSettled([af(`fixtures/lineups?fixture=${id}`, soon ? 5 * MIN : 60 * MIN), af(`injuries?fixture=${id}`, 60 * MIN)]);
  const lu = lineups.status === 'fulfilled' ? lineups.value : [];
  return {
    configured: true, fixtureId: id, referee: fx.fixture.referee || null, venue: fx.fixture.venue || null, status: fx.fixture.status?.short,
    lineups: lu.map((t) => ({ team: t.team?.name, formation: t.formation, coach: t.coach?.name, startXI: (t.startXI || []).map((p) => ({ name: p.player.name, number: p.player.number, pos: p.player.pos })), subs: (t.substitutes || []).map((p) => ({ name: p.player.name, pos: p.player.pos })) })),
    lineupsConfirmed: lu.length === 2 && lu.every((t) => t.startXI?.length === 11),
    injuries: injuries.status === 'fulfilled' ? injuries.value.map((i) => ({ team: i.team?.name, player: i.player?.name, type: i.player?.type, reason: i.player?.reason })) : [],
    injuriesError: injuries.status === 'rejected' ? injuries.reason?.message : null,
    fetchedAt: Date.now(),
  };
}

// ---------- Open-Meteo (no key) ----------
export async function loadWeather(city, ts) {
  if (!city || !ts) return null;
  const days = (ts - Date.now()) / 86400000;
  if (days > 14 || days < -1) return null;
  return cached(`wx:${city}:${Math.round(ts / 3600000)}`, 60 * MIN, async () => {
    const { json: geo } = await fetchJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`);
    const g = geo.results?.[0];
    if (!g) return null;
    const d = new Date(ts).toISOString().slice(0, 10);
    const { json } = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&hourly=temperature_2m,precipitation,wind_speed_10m,relative_humidity_2m&start_date=${d}&end_date=${d}&timezone=UTC`);
    const hrs = json.hourly?.time || [];
    const target = new Date(ts).toISOString().slice(0, 13);
    const i = Math.max(0, hrs.findIndex((t) => t.startsWith(target)));
    return { place: `${g.name}, ${g.country}`, elevation: g.elevation, temp: json.hourly.temperature_2m[i], precip: json.hourly.precipitation[i], wind: json.hourly.wind_speed_10m[i], humidity: json.hourly.relative_humidity_2m[i], hour: hrs[i], source: 'Open-Meteo', fetchedAt: Date.now() };
  });
}

// ---------- News: Google News RSS (no key) ----------
const decode = (s) => s.replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, '').trim();
const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
export async function loadNews(team, lang = 'en') {
  const name = titleCase(canonTeam(team)) || team;
  const qs = lang === 'pl' ? `"${name}" piłka` : `"${name}" football`;
  const loc = lang === 'pl' ? 'hl=pl&gl=PL&ceid=PL:pl' : 'hl=en-GB&gl=GB&ceid=GB:en';
  return cached(`news:${lang}:${name}`, 20 * MIN, async () => {
    const { text } = await fetchText(`https://news.google.com/rss/search?q=${encodeURIComponent(qs + ' when:30d')}&${loc}`);
    const items = [];
    for (const m of text.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const x = m[1];
      const get = (tag) => { const r = x.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return r ? decode(r[1]) : null; };
      const src = x.match(/<source url="([^"]*)">([\s\S]*?)<\/source>/);
      const ts = Date.parse(get('pubDate'));
      if (!isFinite(ts)) continue;
      let title = get('title') || '';
      const sourceName = src ? decode(src[2]) : null;
      if (sourceName && title.endsWith(` - ${sourceName}`)) title = title.slice(0, -(sourceName.length + 3));
      items.push({ title, link: get('link'), ts, source: sourceName, sourceUrl: src?.[1] || null });
    }
    return { query: qs, items: items.slice(0, 40), fetchedAt: Date.now() };
  });
}

// ---------- Anthropic (key) ----------
export async function askClaude(question, context) {
  const key = env('ANTHROPIC_API_KEY');
  if (!key) return askGemini(question, context);
  const model = env('ANTHROPIC_MODEL') || 'claude-sonnet-5-5';
  const { json } = await fetchJSON('https://api.anthropic.com/v1/messages', {
    method: 'POST', timeout: 55000,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 2500, system: AI_SYSTEM, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6 }], messages: [{ role: 'user', content: `DANE MECZU (JSON):\n${JSON.stringify(context).slice(0, 60000)}\n\nZADANIE: ${question}` }] }),
  });
  const sources = [];
  for (const c of json.content || []) for (const ci of c.citations || []) if (ci.url && !sources.some((x) => x.url === ci.url)) sources.push({ url: ci.url, title: ci.title || ci.url });
  return { text: (json.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(''), model, sources: sources.slice(0, 12) };
}

export const AI_SYSTEM = `Jesteś najlepszym na świecie analitykiem zakładów piłkarskich i quantem. Twoim jedynym celem jest długoterminowy zysk użytkownika: szukasz zakładów, w których prawdziwe prawdopodobieństwo jest wyższe, niż wynika z kursu (dodatnia wartość), i bezlitośnie odrzucasz resztę.
Myślisz jak zawodowiec, który musi wygrać na dystansie: rynek (zwłaszcza Pinnacle) jest zwykle trafny, więc przewaga istnieje tylko tam, gdzie wiesz coś, czego kurs jeszcze nie uwzględnia – świeże składy, kontuzje, zawieszenia, rotacje przed pucharami, zmęczenie terminarzem, motywacja (tabela, derby, nowy trener), pogoda, sędzia, regresja wyników do xG.
Procedura:
1. Jeśli masz wyszukiwarkę – NAJPIERW sprawdź najświeższe informacje (ostatnie 72 h): przewidywane/oficjalne składy, kontuzje, zawieszenia, konferencje trenerów, rotacje, sytuację w tabeli i najbliższy terminarz. Przy każdej informacji podaj źródło i datę. Plotki oznacz jako niepotwierdzone. Niczego nie wymyślaj.
2. Zestaw to z danymi modelu z JSON (prawdopodobieństwa, xG, forma, kursy, wartość, ryzyko).
3. Wskaż, gdzie model albo rynek się myli i dlaczego – konkretnie, z liczbami.
4. Werdykt: maksymalnie 3 typy w formacie: RYNEK — minimalny kurs — Twoje prawdopodobieństwo — pewność 1–10 — stawka płaska 0,5–2% bankrolla — uzasadnienie w 1–2 zdaniach. Jeśli przewagi nie ma, napisz wprost „NO BET” i dlaczego – to też jest wygrana.
5. Największe ryzyka dla typów.
Jeśli mecz trwa, uwzględnij wynik i minutę z danych. Pisz po polsku, konkretnie, bez lania wody. Nie używaj słowa „pewniak”, nie obiecuj zysku, nigdy nie zalecaj zwiększania stawek po przegranej ani „odrabiania”.`;

// ---------- Google Gemini (free tier key from Google AI Studio) ----------
export async function askGemini(question, context, { search = env('GEMINI_SEARCH') !== '0' } = {}) {
  const key = env('GEMINI_API_KEY');
  if (!key) return null;
  const model = env('GEMINI_MODEL') || 'gemini-flash-latest';
  const { json } = await fetchJSON(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', timeout: 55000,
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: AI_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: `DANE MECZU (JSON):\n${JSON.stringify(context).slice(0, 60000)}\n\nZADANIE: ${question}` }] }],
      ...(search ? { tools: [{ google_search: {} }] } : {}),
      generationConfig: { maxOutputTokens: 4000, temperature: 0.4 },
    }),
  });
  const cand = json.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!text) throw new UpstreamError(`Gemini nie zwrócił odpowiedzi${cand?.finishReason ? ` (${cand.finishReason})` : ''}`, 502);
  const sources = (cand?.groundingMetadata?.groundingChunks || []).map((g) => g.web).filter(Boolean).map((w) => ({ url: w.uri, title: w.title || w.uri })).slice(0, 12);
  return { text, model, sources, searched: (cand?.groundingMetadata?.webSearchQueries || []).slice(0, 8) };
}

// ---------- Fantasy Premier League (official, no key): injuries & availability ----------
const POS = { 1: 'BR', 2: 'OBR', 3: 'POM', 4: 'NAP' };
export async function loadFplAvailability() {
  return cached('fpl:bootstrap', 30 * MIN, async () => {
    const { json } = await fetchJSON(env('FPL_URL') || 'https://fantasy.premierleague.com/api/bootstrap-static/', { timeout: 20000 });
    const teams = Object.fromEntries((json.teams || []).map((t) => [t.id, { name: t.name, played: t.played || 0 }]));
    const byTeam = {};
    for (const e of json.elements || []) (byTeam[e.team] ||= []).push(e);
    const out = {};
    for (const [tid, list] of Object.entries(byTeam)) {
      const t = teams[tid];
      if (!t) continue;
      const xgiTot = list.reduce((s, e) => s + (Number(e.expected_goal_involvements) || 0), 0) || 1;
      const games = Math.max(1, t.played || Math.max(...list.map((e) => e.starts || 0)));
      out[t.name] = list
        .filter((e) => e.status !== 'a' || (e.chance_of_playing_next_round != null && e.chance_of_playing_next_round < 100))
        .filter((e) => e.status !== 'u' || (e.starts || 0) > 0)
        .map((e) => {
          const startShare = (e.starts || 0) / games;
          const xgiShare = (Number(e.expected_goal_involvements) || 0) / xgiTot;
          const key = e.element_type === 1 ? startShare >= 0.6 : startShare >= 0.6 && xgiShare >= 0.12;
          const impact = key ? 'bardzo wysoki' : startShare >= 0.5 ? 'wysoki' : startShare >= 0.25 ? 'średni' : 'niski';
          return {
            name: e.web_name, pos: POS[e.element_type] || '', status: e.status, chance: e.chance_of_playing_next_round,
            news: e.news || '', newsAdded: e.news_added ? Date.parse(e.news_added) : null,
            starts: e.starts || 0, games, minutes: e.minutes || 0, goals: e.goals_scored || 0, assists: e.assists || 0,
            xgi: Number(e.expected_goal_involvements) || 0, xgiShare: Math.round(xgiShare * 1000) / 1000, impact,
          };
        })
        .sort((a, b) => b.xgiShare - a.xgiShare || b.starts - a.starts);
    }
    return { teams: out, fetchedAt: Date.now() };
  });
}

export function integrations() {
  return {
    footballDataCoUk: { configured: true, label: 'football-data.co.uk', role: 'wyniki, statystyki, xG, kursy (bez klucza)' },
    footballDataOrg: { configured: !!env('FOOTBALL_DATA_ORG_KEY'), env: 'FOOTBALL_DATA_ORG_KEY', label: 'football-data.org', role: 'pełny terminarz na 10 dni (darmowy klucz)' },
    oddsApi: { configured: !!env('ODDS_API_KEY'), env: 'ODDS_API_KEY', label: 'The Odds API', role: 'aktualne kursy wielu bukmacherów, linie O/U i AH (darmowe 500 zapytań/mies.)' },
    apiFootball: { configured: !!env('API_FOOTBALL_KEY'), env: 'API_FOOTBALL_KEY', label: 'API-Football', role: 'składy, absencje, sędzia, stadion (bieżący sezon = plan płatny)' },
    gemini: { configured: !!env('GEMINI_API_KEY'), env: 'GEMINI_API_KEY', label: 'Google Gemini (darmowy)', role: 'AI Analyst za darmo – klucz z Google AI Studio' },
    anthropic: { configured: !!env('ANTHROPIC_API_KEY'), env: 'ANTHROPIC_API_KEY', label: 'Anthropic Claude', role: 'AI Analyst (płatny, opcjonalny – zamiast Gemini)' },
    fpl: { configured: true, label: 'Fantasy Premier League', role: 'kontuzje, zawieszenia i % szans gry – Premier League (bez klucza)' },
    openMeteo: { configured: true, label: 'Open-Meteo', role: 'pogoda (bez klucza, wymaga miasta stadionu z API-Football)' },
    googleNews: { configured: true, label: 'Google News RSS', role: 'nagłówki newsów (bez klucza)' },
  };
}

export { noVig };
