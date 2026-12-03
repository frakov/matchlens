// Parsing and normalization of football-data.co.uk CSV files into Match objects.
import { num, parseFdDate, londonToUtc } from './util.js';

export function parseCSV(text) {
  if (!text) return [];
  text = text.replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const o = {};
    head.forEach((h, i) => { if (h && o[h] === undefined) o[h] = r[i] !== undefined ? r[i].trim() : ''; });
    return o;
  });
}

const trio = (r, a, b, c) => {
  const x = [num(r[a]), num(r[b]), num(r[c])];
  return x.every((v) => v && v > 1) ? x : null;
};
const duo = (r, a, b) => {
  const x = [num(r[a]), num(r[b])];
  return x.every((v) => v && v > 1) ? x : null;
};
const pair = (r, a, b) => {
  const x = [num(r[a]), num(r[b])];
  return x.every((v) => v !== null) ? x : null;
};

function readOdds(r, C = '') {
  const o = {
    x12: {
      pin: trio(r, `PS${C}H`, `PS${C}D`, `PS${C}A`) || (C ? null : trio(r, 'PH', 'PD', 'PA')),
      b365: trio(r, `B365${C}H`, `B365${C}D`, `B365${C}A`),
      max: trio(r, `Max${C}H`, `Max${C}D`, `Max${C}A`),
      avg: trio(r, `Avg${C}H`, `Avg${C}D`, `Avg${C}A`),
      bfe: trio(r, `BFE${C}H`, `BFE${C}D`, `BFE${C}A`),
    },
    ou25: {
      pin: duo(r, `P${C}>2.5`, `P${C}<2.5`),
      b365: duo(r, `B365${C}>2.5`, `B365${C}<2.5`),
      max: duo(r, `Max${C}>2.5`, `Max${C}<2.5`),
      avg: duo(r, `Avg${C}>2.5`, `Avg${C}<2.5`),
    },
    ah: {
      line: num(r[C ? 'AHCh' : 'AHh']),
      pin: duo(r, `P${C}AHH`, `P${C}AHA`),
      b365: duo(r, `B365${C}AHH`, `B365${C}AHA`),
      max: duo(r, `Max${C}AHH`, `Max${C}AHA`),
      avg: duo(r, `Avg${C}AHH`, `Avg${C}AHA`),
    },
  };
  const any = Object.values(o).some((g) => Object.entries(g).some(([k, v]) => k !== 'line' && v));
  return any ? o : null;
}

// Main-league files (E0.csv, fixtures.csv …)
export function normalizeMain(r, divOverride) {
  const div = divOverride || r.Div;
  const date = parseFdDate(r.Date);
  const home = r.HomeTeam || r.Home, away = r.AwayTeam || r.Away;
  if (!date || !home || !away) return null;
  const time = r.Time || null;
  const m = {
    div, date, time, ts: londonToUtc(date, time || '15:00'), home, away,
    ref: r.Referee || null,
    hg: num(r.FTHG ?? r.HG), ag: num(r.FTAG ?? r.AG),
    hthg: num(r.HTHG), htag: num(r.HTAG),
    xg: pair(r, 'HxG', 'AxG'),
    s: pair(r, 'HS', 'AS'), st: pair(r, 'HST', 'AST'), c: pair(r, 'HC', 'AC'),
    f: pair(r, 'HF', 'AF'), y: pair(r, 'HY', 'AY'), r: pair(r, 'HR', 'AR'), o: pair(r, 'HO', 'AO'),
    odds: readOdds(r), close: readOdds(r, 'C'),
  };
  m.played = m.hg !== null && m.ag !== null;
  m.id = `${div}|${date}|${home}|${away}`;
  return m;
}

// "Extra leagues" files (new/POL.csv …): results + closing odds only.
export function normalizeExtra(r, div) {
  const date = parseFdDate(r.Date);
  if (!date || !r.Home || !r.Away) return null;
  const m = {
    div, date, time: r.Time || null, ts: londonToUtc(date, r.Time || '15:00'), home: r.Home, away: r.Away, ref: null,
    hg: num(r.HG), ag: num(r.AG), hthg: null, htag: null, xg: null, s: null, st: null, c: null, f: null, y: null, r: null, o: null,
    odds: null,
    close: {
      x12: { pin: trio(r, 'PSCH', 'PSCD', 'PSCA'), max: trio(r, 'MaxCH', 'MaxCD', 'MaxCA'), avg: trio(r, 'AvgCH', 'AvgCD', 'AvgCA'), b365: trio(r, 'B365CH', 'B365CD', 'B365CA'), bfe: trio(r, 'BFECH', 'BFECD', 'BFECA') },
      ou25: {}, ah: {},
    },
    season: r.Season || null,
  };
  m.played = m.hg !== null && m.ag !== null;
  m.id = `${div}|${m.date}|${m.home}|${m.away}`;
  return m;
}

export function parseLeagueCSV(text, div, kind = 'main') {
  return parseCSV(text)
    .map((r) => (kind === 'extra' ? normalizeExtra(r, div) : normalizeMain(r, div)))
    .filter(Boolean);
}

export function dedupe(matches) {
  const seen = new Map();
  for (const m of matches) seen.set(m.id, m);
  return [...seen.values()].sort((a, b) => a.ts - b.ts);
}
