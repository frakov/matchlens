# MatchLens – Football Match Intelligence

Analityczna aplikacja webowa (PWA, mobile-first) do wielowymiarowej analizy meczów piłkarskich: model probabilistyczny, ~280 rynków na mecz, porównanie z kursami, ryzyko, jakość danych, automatyczne aktualizacje i śledzenie skuteczności.

Działa **bez żadnego klucza** na realnych danych football-data.co.uk (21 lig, 3 sezony: wyniki, xG, strzały, celne, rożne, faule, kartki, sędziowie, wyniki do przerwy, kursy Pinnacle/Bet365/średnia/maks. rynku + kursy zamknięcia).

## Kupony

Zakładka **Kupony** buduje gotowe kupony (Podbicie, Double, Trójka, Gole, Rożne, Tydzień) z meczów na dziś, 3 lub 7 dni. Każde zdarzenie jest sprawdzane modelem, rynkiem (gdy są kursy) i xG; ma ostrożne prawdopodobieństwo i **kurs minimalny**. „Mój kupon” zbiera zdarzenia z kuponów i z widoku meczu (+), liczy szansę, kurs uczciwy i EV dla Twoich kursów (np. Superbet), ostrzega przed zdarzeniami z tego samego meczu, a zapisane kupony rozlicza automatycznie po meczach.

## Aktualizacja wersji

GitHub → repozytorium → **Add file → Upload files** → przeciągnij całą zawartość folderu ponownie → **Commit changes**. Vercel wdroży nową wersję automatycznie.

## Uruchomienie na telefonie (Vercel)

1. Wgraj folder do repozytorium GitHub (lub `vercel deploy` z komputera).
2. vercel.com → **Add New → Project → Import** repozytorium. Framework: **Other**. Build command: puste. Output: puste.
3. (Opcjonalnie) Settings → Environment Variables → dodaj klucze z tabeli niżej → **Redeploy**.
4. Otwórz adres `*.vercel.app` na telefonie → Safari „Do ekranu początkowego” / Chrome „Zainstaluj aplikację”.

Lokalnie: `node scripts/dev-server.js` → http://localhost:3000 (Node ≥ 20, brak zależności npm). Testy: `npm test`.

## Klucze API (wszystkie opcjonalne)

| Zmienna | Co odblokowuje | Koszt |
|---|---|---|
| `FOOTBALL_DATA_ORG_KEY` | pełny terminarz 10 dni (12 rozgrywek), nie tylko mecze z pliku kursów | darmowy |
| `ODDS_API_KEY` | kursy na żywo wielu bukmacherów, dodatkowe linie O/U i AH, ruch kursów | darmowe 500 zapytań/mies. |
| `API_FOOTBALL_KEY` | oficjalne składy, absencje, sędzia, stadion → pogoda | bieżący sezon wymaga planu płatnego (Pro) |
| `GEMINI_API_KEY` | AI Analyst (Google Gemini) | **darmowy** (Google AI Studio) |
| `ANTHROPIC_API_KEY` | AI Analyst (Claude) – alternatywa dla Gemini | płatne za użycie |

Bez klucza: kontuzje, zawieszenia i % szans gry zawodników Premier League z oficjalnych danych Fantasy Premier League (z oceną wpływu absencji i sugerowaną korektą modelu).

Klucze są używane wyłącznie w funkcjach serwerowych (`/api`), nigdy w przeglądarce.

## Architektura

```
index.html, assets/        SPA (vanilla ES modules, bez builda), PWA + service worker
engine/                    silnik analityczny – wspólny dla serwera i przeglądarki
  data.js                  parser CSV football-data.co.uk → obiekty meczów
  ratings.js               ratingi atak/obrona (Maher, waga czasowa, shrinkage bayesowski), Dixon-Coles ρ
  model.js                 kontekst meczu: λ goli (xG+gole / celne+gole), statystyki, forma 5/10/15/20,
                           home/away, H2H, profile stylu, tabela, sędzia, pokrycie danych
  markets.js               siatka Dixon-Coles, Monte Carlo 10 000, NB dla strzałów/rożnych/kartek/fauli,
                           ~280 rynków, ryzyko, confidence, scenariusze, dokładne wyniki
  odds.js                  implied, usuwanie marży, EV, EV po kalibracji do Pinnacle, value rating
  explain.js               DATA COMPLETENESS, ranking, podsumowanie/NO BET, sprzeczności, analityk offline
  backtest.js              walk-forward vs zamknięcie Pinnacle: Brier, LogLoss, kalibracja, yield, CLV
  settle.js                rozliczanie rynków (post-match, tracking)
api/                       funkcje Vercel: fixtures, match, live, news, league, backtest, results, ask, status
  _lib/sources.js          adaptery dostawców (wymienne bez zmian w silniku), cache TTL, rate limit
```

Pipeline: lista meczów → dane ligi (3 sezony) → normalizacja/deduplikacja → pokrycie danych → ratingi (cache 30 min) → kontekst meczu → rynki + MC → kursy/EV → ryzyko/confidence → raport. Klient przelicza raport lokalnie przy zmianie kursów, korekt analityka i Twojego kursu (np. Superbet).

Aktualizacje: widok meczu odświeża dane co 30 min (>48 h do meczu) … co 3 min (<3 h), wykrywa zmiany kursów (≥3%), składów, absencji, sędziego, newsów i prognozy (≥2 pp), zapisuje historię zmian i alerty; obserwowane mecze sprawdzane co 10 min.

## Ograniczenia (świadome)

- Brak danych zdarzeniowych → „Taktyka” to profil statystyczny, nie formacje/pressing.
- Rożne/kartki w połowach, minuty goli, posiadanie, PSxG – nie ma w źródle, nie są szacowane.
- Projekcje zawodników – etap 2 (wymaga statystyk indywidualnych z API-Football).
- Superbet nie ma publicznego API – kurs wpisujesz ręcznie, EV liczy się natychmiast.
- Newsy (Google News RSS) są klasyfikowane automatycznie i nie zmieniają modelu bez Twojej korekty.
- Prognozy i obserwowane są zapisywane lokalnie na urządzeniu (eksport/import w Ustawieniach).

Aplikacja służy analizie, nie składa zakładów. Prawdopodobieństwo ≠ gwarancja, EV ≠ pewny zysk.
v0.5
