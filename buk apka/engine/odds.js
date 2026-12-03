// Odds maths: implied probability, margin removal, EV, value rating.
import { round } from './util.js';

export const implied = (o) => (o > 1 ? 1 / o : null);
export function margin(prices) {
  if (!prices || prices.some((o) => !(o > 1))) return null;
  return prices.reduce((s, o) => s + 1 / o, 0) - 1;
}
// Proportional de-vig of a complete set of prices.
export function noVig(prices) {
  if (!prices || prices.some((o) => !(o > 1))) return null;
  const inv = prices.map((o) => 1 / o);
  const s = inv.reduce((a, b) => a + b, 0);
  return inv.map((x) => x / s);
}
export const ev = (p, o, scale = 1) => (p == null || !(o > 1) ? null : scale * (p * o - 1));

export function valueRating(e) {
  if (e == null) return null;
  if (e < 0.015) return { key: 'none', label: 'Brak value' };
  if (e < 0.04) return { key: 'low', label: 'Niska wartość' };
  if (e < 0.08) return { key: 'mid', label: 'Umiarkowana wartość' };
  return { key: 'high', label: 'Wysoka wartość modelowa' };
}

// Odds bundle normalization: every market id -> { pin, max, avg, b365, api, apiBook, close, manual, fairMkt }
// Sources: football-data fixtures (x12, ou25, ah), The Odds API (h2h/totals/spreads), manual entries.
export function buildOddsMap({ fd, api, manual } = {}) {
  const M = {};
  const put = (id, src, o, set) => {
    if (!(o > 1)) return;
    (M[id] ||= { sets: {} })[src] = o;
    if (set) M[id].sets[src] = set;
  };
  const tri = (src, arr) => {
    if (!arr) return;
    ['1x2_H', '1x2_D', '1x2_A'].forEach((id, i) => put(id, src, arr[i], { ids: ['1x2_H', '1x2_D', '1x2_A'], prices: arr, idx: i }));
  };
  if (fd?.x12) for (const s of ['pin', 'max', 'avg', 'b365', 'bfe']) tri(s, fd.x12[s]);
  if (fd?.ou25) for (const s of ['pin', 'max', 'avg', 'b365']) {
    const a = fd.ou25[s];
    if (a) { put('ou_2.5_O', s, a[0], { prices: a, idx: 0 }); put('ou_2.5_U', s, a[1], { prices: a, idx: 1 }); }
  }
  if (fd?.ah && fd.ah.line != null) for (const s of ['pin', 'max', 'avg', 'b365']) {
    const a = fd.ah[s];
    if (a) { put(`ah_${fd.ah.line}_H`, s, a[0], { prices: a, idx: 0 }); put(`ah_${fd.ah.line}_A`, s, a[1], { prices: a, idx: 1 }); }
  }
  if (api) for (const [id, v] of Object.entries(api)) {
    put(id, 'api', v.price, v.set ? { prices: v.set, idx: v.idx } : null);
    if (M[id]) M[id].apiBook = v.book;
  }
  if (manual) for (const [id, o] of Object.entries(manual)) put(id, 'manual', Number(o));
  return M;
}

export function priceInfo(entry, p, scale = 1) {
  if (!entry) return null;
  const srcs = ['manual', 'max', 'api', 'pin', 'avg', 'b365', 'bfe'];
  const avail = srcs.filter((s) => entry[s] > 1);
  if (!avail.length) return null;
  const best = Math.max(...avail.filter((s) => s !== 'manual').map((s) => entry[s]), 0) || null;
  const pinSet = entry.sets.pin || entry.sets.avg || entry.sets.api;
  const mktP = pinSet ? noVig(pinSet.prices)?.[pinSet.idx] ?? null : null;
  const mktSrc = entry.sets.pin ? 'Pinnacle (bez marży)' : entry.sets.avg ? 'średnia rynku (bez marży)' : entry.sets.api ? 'The Odds API (bez marży)' : null;
  const ref = entry.manual > 1 ? entry.manual : best;
  const pBlend = mktP != null ? 0.5 * p + 0.5 * mktP : null;
  return {
    pin: entry.pin || null, max: entry.max || null, avg: entry.avg || null, b365: entry.b365 || null, api: entry.api || null, apiBook: entry.apiBook || null, manual: entry.manual || null,
    best, ref, refSrc: entry.manual > 1 ? 'Twój kurs' : 'najlepszy kurs rynku',
    implied: round(1 / ref, 4), mktP: round(mktP, 4), mktSrc,
    ev: round(ev(p, ref, scale), 4), evBlend: pBlend != null ? round(ev(pBlend, ref, scale), 4) : null,
    // conservative value measure: model EV and market-calibrated EV must both be positive
    evv: round(Math.min(ev(p, ref, scale), pBlend != null ? ev(pBlend, ref, scale) : Infinity), 4),
    evPin: entry.pin ? round(ev(p, entry.pin, scale), 4) : null,
    diverge: mktP != null ? round(p - mktP, 4) : null,
  };
}
