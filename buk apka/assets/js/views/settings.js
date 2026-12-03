import { esc, icon, setTop, api, store, settings, toast, DISCLAIMER } from '../core.js';

const WHERE = {
  FOOTBALL_DATA_ORG_KEY: ['football-data.org → Register (darmowy)', 'https://www.football-data.org/client/register'],
  ODDS_API_KEY: ['the-odds-api.com → Get API key (darmowe 500 zapytań/mies.)', 'https://the-odds-api.com/'],
  API_FOOTBALL_KEY: ['dashboard.api-football.com (bieżący sezon: plan Pro)', 'https://dashboard.api-football.com/register'],
  ANTHROPIC_API_KEY: ['console.anthropic.com → API Keys', 'https://console.anthropic.com/'],
  GEMINI_API_KEY: ['aistudio.google.com → Get API key (darmowy)', 'https://aistudio.google.com/apikey'],
};

export async function renderSettings(view) {
  setTop('Ustawienia', '', true);
  const s = settings();
  let st = store.get('status');
  try { st = await api('status', { ttl: 0, force: true }); store.set('status', st); } catch {}
  const ints = st ? Object.values(st.integrations) : [];
  const used = (() => { try { let b = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); b += k.length + (localStorage.getItem(k) || '').length; } return b; } catch { return 0; } })();
  view.innerHTML = `
    <div class="h3">Źródła danych i klucze API</div>
    <div class="card">${ints.map((i) => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line);align-items:flex-start">
      <span class="pill ${i.configured ? 'good' : ''}" style="margin-top:2px">${i.configured ? icon('check', 11) + 'aktywne' : 'brak klucza'}</span>
      <div class="grow"><div class="bold small">${esc(i.label)}</div><div class="tiny muted">${esc(i.role)}</div>
      ${!i.configured && i.env ? `<div class="tiny mt">Zmienna: <span class="mono">${esc(i.env)}</span> · <a style="color:var(--acc)" target="_blank" rel="noopener" href="${WHERE[i.env]?.[1] || '#'}">${esc(WHERE[i.env]?.[0] || '')}</a></div>` : ''}</div></div>`).join('') || '<div class="small muted">Brak połączenia z serwerem.</div>'}
      <div class="note mt">Klucze dodajesz wyłącznie po stronie serwera: Vercel → Project → Settings → Environment Variables (potem Redeploy). Nigdy nie trafiają do przeglądarki.</div></div>

    <div class="h3">Diagnostyka</div>
    <div class="card"><button class="btn full" id="chk">Testuj połączenia</button><div id="chk-out" class="mt small"></div>
      <div class="note mt">Sprawdza na żywo każde źródło danych i AI. Pokazuje dokładny błąd, jeśli coś nie działa.</div></div>

    <div class="h3">Działanie</div>
    <div class="card">
      <label class="row" style="padding:6px 0"><span class="grow">Automatyczne odświeżanie analiz<br><span class="tiny muted">częstotliwość zależy od czasu do meczu: 30 min → 3 min przed startem</span></span><input type="checkbox" id="s-auto" ${s.autoRefresh ? 'checked' : ''}></label>
      <label class="row" style="padding:6px 0"><span class="grow">Powiadomienia systemowe o zmianach<br><span class="tiny muted">dla obserwowanych meczów, gdy aplikacja działa w tle</span></span><input type="checkbox" id="s-al" ${s.alerts ? 'checked' : ''}></label>
    </div>

    <div class="h3">Dane na tym urządzeniu</div>
    <div class="card small">
      Zajęte: ${(used / 1024).toFixed(0)} KB (obserwowane, zapisane analizy, historia kursów, prognozy do rozliczenia).
      <div class="row mt wrap-r"><button class="btn sm" id="exp">${icon('share', 15)}Eksportuj</button><label class="btn sm">Importuj<input type="file" id="imp" accept="application/json" hidden></label><button class="btn sm ghost" id="clr">${icon('trash', 15)}Wyczyść historię kursów i zmian</button></div>
    </div>

    <div class="h3">Zainstaluj na telefonie</div>
    <div class="card small">iPhone: Safari → Udostępnij → „Do ekranu początkowego”. Android: Chrome → menu ⋮ → „Zainstaluj aplikację”. Aplikacja działa w trybie pełnoekranowym i pamięta ostatnio pobrane dane.</div>
    ${DISCLAIMER}`;
  const save = (patch) => store.set('settings', { ...settings(), ...patch });
  document.getElementById('chk').onclick = async () => {
    const out = document.getElementById('chk-out');
    out.innerHTML = '<div class="skel" style="height:120px"></div>';
    try {
      const r = await api('status?check=1', { ttl: 0, force: true });
      const NAMES = { footballDataCoUk: 'football-data.co.uk', footballDataOrg: 'football-data.org', oddsApi: 'The Odds API', gemini: 'Google Gemini', fpl: 'Fantasy Premier League', googleNews: 'Google News' };
      out.innerHTML = Object.entries(r.checks).map(([k, c]) => `<div class="row" style="padding:7px 0;align-items:flex-start"><span class="pill ${c.skipped ? '' : c.ok ? 'good' : 'bad'}" style="margin-top:1px">${c.skipped ? 'brak klucza' : c.ok ? 'OK' : 'BŁĄD'}</span><div class="grow"><b>${esc(NAMES[k] || k)}</b><div class="tiny muted">${esc(c.skipped ? 'pominięto – nie ustawiono klucza' : c.ok ? `${c.info} · ${c.ms} ms` : c.error)}</div></div></div>`).join('') + `<div class="tiny dim mt">Wersja serwera ${esc(r.version)}</div>`;
    } catch (e) { out.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
  };
  document.getElementById('s-auto').onchange = (e) => save({ autoRefresh: e.target.checked });
  document.getElementById('s-al').onchange = async (e) => {
    if (e.target.checked && 'Notification' in window) {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { e.target.checked = false; toast('Brak zgody na powiadomienia'); return; }
    }
    save({ alerts: e.target.checked });
  };
  document.getElementById('exp').onclick = () => {
    const data = {};
    store.keys().forEach((k) => (data[k] = store.get(k)));
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: 'matchlens-backup.json' });
    document.body.appendChild(a); a.click(); a.remove();
  };
  document.getElementById('imp').onchange = async (e) => {
    try { const data = JSON.parse(await e.target.files[0].text()); Object.entries(data).forEach(([k, v]) => store.set(k, v)); toast('Zaimportowano dane'); } catch { toast('Niepoprawny plik'); }
  };
  document.getElementById('clr').onclick = () => { store.keys('odds:').concat(store.keys('changes:'), store.keys('snap:')).forEach((k) => store.del(k)); toast('Wyczyszczono'); renderSettings(view); };
}
