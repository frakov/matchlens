export * from './util.js';
export * from './data.js';
export * from './leagues.js';
export * from './prob.js';
export * from './ratings.js';
export * from './model.js';
export * from './markets.js';
export * from './odds.js';
export * from './explain.js';
export * from './news.js';
export * from './backtest.js';

import { analyze } from './markets.js';
import { dataQuality, summarize, rankMarkets, drivers, contradictions } from './explain.js';

// One call that produces the complete report from a context (server or browser).
export function fullReport(ctx, { odds = {}, adj = {}, extras = {} } = {}) {
  const adjusted = Object.values(adj).some((v) => Number(v));
  const an = analyze(ctx, { odds, adj, extras: { ...extras, adjusted } });
  const dq = dataQuality(ctx, an, extras);
  const summary = summarize(ctx, an, dq);
  return { analysis: an, dq, summary, ranking: rankMarkets(an.markets).slice(0, 40), drivers: drivers(ctx, an), contradictions: contradictions(ctx, an) };
}
export * from './quick.js';
export * from './settle.js';
export * from './legs.js';
export * from './live.js';
