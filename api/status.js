// GET /api/status – which integrations are configured (never returns key values).
import { send } from './_lib/http.js';
import { integrations } from './_lib/sources.js';
import { LEAGUES } from '../engine/leagues.js';

export default function handler(req, res) {
  send(res, 200, { app: 'MatchLens', version: '0.1.0', integrations: integrations(), leagues: Object.entries(LEAGUES).map(([code, l]) => ({ code, ...l })), time: Date.now() }, { sMaxAge: 60 });
}
