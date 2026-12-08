// League registry. `fd` = football-data.co.uk code, `af` = API-Football league id,
// `odds` = The Odds API sport key, `fdorg` = football-data.org competition code.
export const LEAGUES = {
  E0: { name: 'Premier League', country: 'Anglia', cc: 'GB', af: 39, odds: 'soccer_epl', fdorg: 'PL', tier: 1 },
  E1: { name: 'Championship', country: 'Anglia', cc: 'GB', af: 40, odds: 'soccer_efl_champ', fdorg: 'ELC', tier: 2 },
  E2: { name: 'League One', country: 'Anglia', cc: 'GB', af: 41, odds: 'soccer_england_league1', tier: 3 },
  E3: { name: 'League Two', country: 'Anglia', cc: 'GB', af: 42, odds: 'soccer_england_league2', tier: 3 },
  EC: { name: 'National League', country: 'Anglia', cc: 'GB', af: 43, tier: 4 },
  SC0: { name: 'Premiership', country: 'Szkocja', cc: 'GB', af: 179, odds: 'soccer_spl', tier: 2 },
  SC1: { name: 'Championship', country: 'Szkocja', cc: 'GB', af: 180, tier: 3 },
  D1: { name: 'Bundesliga', country: 'Niemcy', cc: 'DE', af: 78, odds: 'soccer_germany_bundesliga', fdorg: 'BL1', tier: 1 },
  D2: { name: '2. Bundesliga', country: 'Niemcy', cc: 'DE', af: 79, odds: 'soccer_germany_bundesliga2', tier: 2 },
  I1: { name: 'Serie A', country: 'Włochy', cc: 'IT', af: 135, odds: 'soccer_italy_serie_a', fdorg: 'SA', tier: 1 },
  I2: { name: 'Serie B', country: 'Włochy', cc: 'IT', af: 136, odds: 'soccer_italy_serie_b', tier: 2 },
  SP1: { name: 'La Liga', country: 'Hiszpania', cc: 'ES', af: 140, odds: 'soccer_spain_la_liga', fdorg: 'PD', tier: 1 },
  SP2: { name: 'Segunda División', country: 'Hiszpania', cc: 'ES', af: 141, odds: 'soccer_spain_segunda_division', tier: 2 },
  F1: { name: 'Ligue 1', country: 'Francja', cc: 'FR', af: 61, odds: 'soccer_france_ligue_one', fdorg: 'FL1', tier: 1 },
  F2: { name: 'Ligue 2', country: 'Francja', cc: 'FR', af: 62, odds: 'soccer_france_ligue_two', tier: 2 },
  N1: { name: 'Eredivisie', country: 'Holandia', cc: 'NL', af: 88, odds: 'soccer_netherlands_eredivisie', fdorg: 'DED', tier: 1 },
  B1: { name: 'Pro League', country: 'Belgia', cc: 'BE', af: 144, odds: 'soccer_belgium_first_div', tier: 1 },
  P1: { name: 'Liga Portugal', country: 'Portugalia', cc: 'PT', af: 94, odds: 'soccer_portugal_primeira_liga', fdorg: 'PPL', tier: 1 },
  T1: { name: 'Süper Lig', country: 'Turcja', cc: 'TR', af: 203, odds: 'soccer_turkey_super_league', tier: 1 },
  G1: { name: 'Super League', country: 'Grecja', cc: 'GR', af: 197, odds: 'soccer_greece_super_league', tier: 1 },
  POL: { name: 'Ekstraklasa', country: 'Polska', cc: 'PL', af: 106, odds: 'soccer_poland_ekstraklasa', kind: 'extra', tier: 1 },
};
// European cups: no CSV of their own – each team is rated from its domestic
// league and the two ratings are put on one scale (engine/cross.js).
export const CUPS = {
  CL: { name: 'Liga Mistrzów', country: 'Europa', cc: 'EU', af: 2, odds: 'soccer_uefa_champs_league', fdorg: 'CL', cup: true, tier: 1 },
};
export const COMPS = { ...LEAGUES, ...CUPS };
// Domestic leagues searched for cup participants.
export const CUP_POOL = ['E0', 'SP1', 'I1', 'D1', 'F1', 'P1', 'N1', 'B1', 'T1', 'SC0', 'G1', 'POL', 'E1', 'D2', 'I2', 'SP2', 'F2'];
export const LEAGUE_CODES = Object.keys(LEAGUES);
export const fdorgToCode = Object.fromEntries(Object.entries(COMPS).filter(([, v]) => v.fdorg).map(([k, v]) => [v.fdorg, k]));
export const leagueLabel = (code) => (COMPS[code] ? `${COMPS[code].country} · ${COMPS[code].name}` : code);
