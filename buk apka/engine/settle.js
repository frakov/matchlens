// Settles a market id against an actual result. Returns 'W' | 'L' | 'P' | 'HW' | 'HL'
// or null when the result does not contain enough data to settle.
const STATKEY = { s: 's', st: 'st', c: 'c', f: 'f', o: 'o' };

function ah(d, L) {
  const lines = Math.abs((L * 4) % 2) === 1 ? [L - 0.25, L + 0.25] : [L, L];
  const r = lines.map((h) => (d + h > 1e-9 ? 1 : d + h < -1e-9 ? -1 : 0));
  return { 2: 'W', 1: 'HW', 0: 'P', '-1': 'HL', '-2': 'L' }[r[0] + r[1]];
}
const b = (x) => (x ? 'W' : 'L');

export function settle(id, r) {
  if (!r || r.hg == null) return null;
  const h = r.hg, a = r.ag, t = h + a;
  const ht = r.hthg != null ? [r.hthg, r.htag] : null;
  const h2 = ht ? [h - ht[0], a - ht[1]] : null;
  const cards = r.y ? [r.y[0] + (r.r?.[0] || 0), r.y[1] + (r.r?.[1] || 0)] : null;
  const stat = (k) => (k === 'k' ? cards : r[STATKEY[k]] || null);
  let m;
  if ((m = id.match(/^cs_(\d+):(\d+)$/))) return b(h === +m[1] && a === +m[2]);
  switch (id) {
    case '1x2_H': return b(h > a); case '1x2_D': return b(h === a); case '1x2_A': return b(h < a);
    case 'dc_1X': return b(h >= a); case 'dc_X2': return b(h <= a); case 'dc_12': return b(h !== a);
    case 'dnb_H': return h === a ? 'P' : b(h > a); case 'dnb_A': return h === a ? 'P' : b(a > h);
    case 'btts_Y': return b(h > 0 && a > 0); case 'btts_N': return b(!(h > 0 && a > 0));
    case 'bttsO25': return b(h > 0 && a > 0 && t > 2.5); case 'bttsU35': return b(h > 0 && a > 0 && t < 3.5); case 'bttsN_O25': return b((h === 0 || a === 0) && t > 2.5);
    case 'cs_H': return b(a === 0); case 'cs_A': return b(h === 0);
    case 'wtn_H': return b(h > a && a === 0); case 'wtn_A': return b(a > h && h === 0);
    case '1_O25': return b(h > a && t > 2.5); case '2_O25': return b(a > h && t > 2.5);
    case '1_bttsY': return b(h > a && a > 0); case '2_bttsY': return b(a > h && h > 0);
    case 'oe_odd': return b(t % 2 === 1); case 'oe_even': return b(t % 2 === 0);
    case 'fg_N': return b(t === 0); case 'fg_H': case 'fg_A': return t === 0 ? 'L' : null;
    case 'red_Y': return r.r ? b(r.r[0] + r.r[1] > 0) : null;
  }
  if ((m = id.match(/^tg_(\d+)–(\d+)$/))) return b(t >= +m[1] && t <= +m[2]);
  if (id === 'tg_7+') return b(t >= 7);
  if ((m = id.match(/^ou_([\d.]+)_([OU])$/))) return b(m[2] === 'O' ? t > +m[1] : t < +m[1]);
  if ((m = id.match(/^tt([HA])_([\d.]+)_([OU])$/))) { const g = m[1] === 'H' ? h : a; return b(m[3] === 'O' ? g > +m[2] : g < +m[2]); }
  if ((m = id.match(/^ah_(-?[\d.]+)_([HA])$/))) { const L = +m[1]; return m[2] === 'H' ? ah(h - a, L) : ah(a - h, -L); }
  if ((m = id.match(/^eh_(-?\d+)_([HDA])$/))) { const d = h - a + Number(m[1]); return b(m[2] === 'H' ? d > 0 : m[2] === 'D' ? d === 0 : d < 0); }
  if (ht) {
    const [x1, y1] = ht, [x2, y2] = h2;
    const res = (x, y) => (x > y ? '1' : x < y ? '2' : 'X');
    if ((m = id.match(/^(ht|h2)_([HDA])$/))) { const [x, y] = m[1] === 'ht' ? ht : h2; return b(res(x, y) === { H: '1', D: 'X', A: '2' }[m[2]]); }
    if ((m = id.match(/^(ht|h2)_ou_([\d.]+)_([OU])$/))) { const s = m[1] === 'ht' ? x1 + y1 : x2 + y2; return b(m[3] === 'O' ? s > +m[2] : s < +m[2]); }
    switch (id) {
      case 'ht_btts': return b(x1 > 0 && y1 > 0); case 'h2_btts': return b(x2 > 0 && y2 > 0);
      case 'ht_ttH': return b(x1 > 0); case 'ht_ttA': return b(y1 > 0);
      case 'gbh': return b(x1 + y1 > 0 && x2 + y2 > 0);
      case 'sbh_H': return b(x1 > 0 && x2 > 0); case 'sbh_A': return b(y1 > 0 && y2 > 0);
      case 'wbh_H': return b(x1 > y1 && x2 > y2); case 'wbh_A': return b(y1 > x1 && y2 > x2);
      case 'hsh_1': return b(x1 + y1 > x2 + y2); case 'hsh_2': return b(x1 + y1 < x2 + y2); case 'hsh_X': return b(x1 + y1 === x2 + y2);
      case 'cb_H': return b(x1 < y1 && h > a); case 'cb_A': return b(y1 < x1 && a > h);
    }
    if ((m = id.match(/^htft_([1X2])([1X2])$/))) return b(res(x1, y1) === m[1] && res(h, a) === m[2]);
  }
  if ((m = id.match(/^(s|st|c|f|k|o)_tot_([\d.]+)_([OU])$/))) { const v = stat(m[1]); if (!v) return null; const s = v[0] + v[1]; return b(m[3] === 'O' ? s > +m[2] : s < +m[2]); }
  if ((m = id.match(/^(s|st|c|f|k|o)_([HA])_([\d.]+)_([OU])$/))) { const v = stat(m[1]); if (!v) return null; const s = v[m[2] === 'H' ? 0 : 1]; return b(m[4] === 'O' ? s > +m[3] : s < +m[3]); }
  if ((m = id.match(/^c_hc_(-?[\d.]+)_([HA])$/))) { if (!r.c) return null; const d = r.c[0] - r.c[1] + Number(m[1]); return b(m[2] === 'H' ? d > 0 : d < 0); }
  if ((m = id.match(/^c_most_([HXA])$/))) { if (!r.c) return null; const d = r.c[0] - r.c[1]; return b(m[1] === 'H' ? d > 0 : m[1] === 'A' ? d < 0 : d === 0); }
  return null;
}

export function returnOf(outcome, odds) {
  return { W: odds - 1, HW: (odds - 1) / 2, P: 0, HL: -0.5, L: -1 }[outcome] ?? null;
}
