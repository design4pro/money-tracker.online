# Macierz parytetu funkcji: moneymatter -> money-tracker.online

Stan na 2026-12-04 (origin/staging z edycja przelewow i z `feat/sidebar-accounts-tree`). Zrodlo prawdy o upstreamie: `legacy/moneymatter` (README, `packages/backend/src/{routes,models,services,crons}`, `packages/frontend/src/pages`).
Kopia w repo: `docs/cloudflare-port/PARITY.md`. Cel: przeniesc wiekszosc funkcji, bez integracji bankowych, Stripe i Loki.

## Legenda

- **Zrobione**: dziala w API i w webie, z testami.
- **W toku**: czesc zrobiona, opis co brakuje.
- **Brak**: nie ruszone.
- **Wycinane**: swiadoma decyzja, nie przenosimy.
- Priorytet: **P0** domyka juz zaczete obszary, **P1** duze obszary rdzenia, **P2** wazne, ale niezalezne, **P3** pozniej.
- Wysilek: S (do ok. 1 PR), M (2-3 PR), L (kilka PR, osobny projekt).
- Mapowanie na Cloudflare: sekcja "Mapowanie na Cloudflare" ponizej.

## Mapowanie na Cloudflare

Upstream jest specyfikacja zachowania, nie kodem: opisujemy reguly i przypadki brzegowe (testy upstreamu jako kryteria akceptacji) i piszemy tylko nowy kod pod Workers, D1 i DO. Nie kopiujemy kodu Vue, Express, Sequelize, BullMQ ani Redis. Przeniesiona logika (wzory, reguly) zachowuje informacje AGPL w `NOTICE.md`.

| Upstream             | U nas                                        |
| -------------------- | -------------------------------------------- |
| Postgres + Sequelize | D1 + Drizzle                                 |
| Zapisy ledgera       | `LedgerDO` per uzytkownik                    |
| BullMQ, crony        | Cron Triggers, Queues dla duzych zadan       |
| Redis                | KV lub stan DO                               |
| S3, pliki            | R2                                           |
| SSE                  | DO z WebSocket Hibernation                   |
| Email                | Cloudflare Email lub Resend                  |
| AI                   | Workers AI + AI Gateway                      |
| MCP                  | Agents SDK `McpAgent` + OAuth na Better Auth |
| Stripe               | Webhooki Polar w Workerze                    |
| Loki                 | Workers Logs + Sentry                        |

Kwoty: TEXT decimal + big.js.

## Podsumowanie

| Obszar                                             | Status   | Priorytet |
| -------------------------------------------------- | -------- | --------- |
| Logowanie i konto                                  | W toku   | P1        |
| Waluty i kursy                                     | W toku   | P0        |
| Konta                                              | W toku   | P0        |
| Transakcje (rdzen)                                 | W toku   | P0        |
| Przelewy                                           | W toku   | P1        |
| Kategorie                                          | W toku   | P2        |
| Tagi, platnicy, podzialy                           | W toku   | P2        |
| Zalaczniki                                         | Brak     | P2        |
| Preferencje uzytkownika                            | Brak     | P1        |
| Widzety dashboardu                                 | W toku   | P1        |
| Szablony, automatyzacje, grupy transakcji          | Brak     | P2        |
| Zwroty (refunds)                                   | Brak     | P2        |
| Budzety                                            | W toku   | P2        |
| Cele                                               | W toku   | P2        |
| Platnosci cykliczne (subskrypcje, rachunki)        | W toku   | P1        |
| Trackery                                           | Brak     | P2        |
| Analityka i dashboard                              | W toku   | P1        |
| Pojazdy, pozyczki (inwestycje i venture wycinane)  | Brak     | P2        |
| Import i eksport, backup                           | W toku   | P2        |
| AI i MCP                                           | Brak     | P2        |
| Udostepnianie                                      | Brak     | P3        |
| Powiadomienia                                      | Brak     | P2        |
| Billing (Polar)                                    | Brak     | P2        |
| Obserwowalnosc (PostHog, Sentry, CF Observability) | Brak     | P2        |
| i18n                                               | Brak     | P3        |
| Strona marketingowa (Astro + emDash, osobny watek) | Brak     | P2        |
| Aplikacje mobilne (Expo)                           | Brak     | P3        |
| Integracje bankowe, Stripe, Loki, Docker, Redis    | Wycinane | -         |

## 1. Logowanie i konto

Upstream: Better Auth, email, Google, GitHub, passkeys, weryfikacja emaila, reset hasla, OAuth dla MCP, usuniecie konta, tryb demo.

| Funkcja                                                                      | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                             |
| ---------------------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Rejestracja i logowanie emailem                                              | Zrobione | -                   | Better Auth na D1, scrypt (plan Workers Paid)                                                                                  |
| Wylogowanie, ochrona tras                                                    | Zrobione | -                   |                                                                                                                                |
| Weryfikacja emaila, reset hasla                                              | Zrobione | -                   | `packages/auth/src/auth.ts`, `routes/forgot-password.tsx`, `routes/reset-password.tsx`; dziala, gdy skonfigurowana jest poczta |
| Google i GitHub OAuth                                                        | W toku   | P1 / S              | Kod w `packages/auth/src/auth.ts`; wymaga kluczy aplikacji OAuth od wlasciciela                                                |
| Passkeys                                                                     | Brak     | P2 / S              | Wtyczka Better Auth                                                                                                            |
| Usuniecie konta po eksporcie (`POST /account/delete`, potwierdzenie emailem) | Zrobione | -                   | Jedna paczka D1 w LedgerDO; bez ponownego hasla i okresu karencji                                                              |
| Tryb demo (dane przykladowe, wygasa po 4 h)                                  | Brak     | P3 / M              | Potrzebuje seedowania przykladowych danych                                                                                     |
| Preferencje uzytkownika (uklad dashboardu, obserwowane kategorie, FIRE)      | Brak     | P1 / S              | `user_settings` trzyma tylko `baseCurrencyCode`                                                                                |

## 2. Waluty i kursy

| Funkcja                                                          | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                   |
| ---------------------------------------------------------------- | -------- | ------------------- | ---------------------------------------------------------------------------------------------------- |
| Lista walut (30 zasianych)                                       | Zrobione | -                   | Upstream ma pelna liste i waluty wlasne                                                              |
| Waluta bazowa uzytkownika (UI)                                   | Zrobione | -                   |                                                                                                      |
| Kursy dzienne (Frankfurter/EBC, Cron), kursy krzyzowe przez EUR  | Zrobione | -                   |                                                                                                      |
| Automatyczny `refAmount`                                         | Zrobione | -                   |                                                                                                      |
| Waluty wybrane przez uzytkownika (`users-currencies`)            | Zrobione | -                   | Ogranicza liste przy dodawaniu konta                                                                 |
| Wlasne kursy uzytkownika (`user-exchange-rates`)                 | Brak     | P2 / S              | Nadpisuje kurs dostawcy                                                                              |
| Krypto i inne zrodla kursow (CoinGecko, HTTP)                    | Brak     | P2 / M              | Bylo zalezne od inwestycji (wycinane); wrocimy do tego tylko przy osobnej potrzebie kursow           |
| Przeliczenie po zmianie waluty bazowej (`balance-revalue-sweep`) | Zrobione | -                   | W tle w Durable Object, kurs z dnia transakcji                                                       |
| Blokada zmian podczas przeliczania (`checkBaseCurrencyLock`)     | W toku   | P0 / S              | Zapisy ledgera sa szeregowane z przeliczeniem w `LedgerDO`; zapisy ustawien i walut nie sa blokowane |

## 3. Konta

| Funkcja                                                                   | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tworzenie, lista, szczegoly, nazwa/status                                 | Zrobione | -                   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Edycja w UI (nazwa, kategoria, archiwizacja, wylaczenie ze statystyk)     | Zrobione | -                   | `PATCH /accounts/:id`, `components/account-panels.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Usuniecie konta (z liczba transakcji)                                     | Zrobione | -                   | `DELETE /accounts/:id` tylko dla konta bez transakcji; inaczej 409 z liczba, UI proponuje archiwizacje                                                                                                                                                                                                                                                                                                                                                                                            |
| Korekta salda (balance adjustment)                                        | Zrobione | -                   | `POST /accounts/:id/adjust-balance`, `packages/ledger/src/adjust.ts`; transakcja bez kategorii                                                                                                                                                                                                                                                                                                                                                                                                    |
| Grupy kont                                                                | Brak     | P2 / S              | Grupowanie wg typu konta jest w sidebarze; wlasne grupy uzytkownika pozniej                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Typy kont, limity kredytowe, sortowanie, podsumowania                     | W toku   | P0 / S              | Przeniesione: typ konta w formularzu (etykiety zamiast slugow), sortowanie po nazwie i sumy wg typu w sidebarze; limit kredytowy konta (`creditLimit` w `AccountDto`, w formularzu konta i w edycji, zapis przez `LedgerDO`) i jego wartosc w walucie bazowej (`refCreditLimit`), przeliczana przy zmianie waluty bazowej; widzet wykorzystania kredytu jest na dashboardzie (wiersz widzetow dashboardu). Brakuje: ustawienia `includeCreditLimitInStats` (salda i sumy liczone razem z limitem) |
| Historia salda (`balances`)                                               | W toku   | P1 / S              | Tabela jest aktualizowana; brak endpointu historii (`GET /analytics/balance-history` w roadmapie)                                                                                                                                                                                                                                                                                                                                                                                                 |
| Konta bankowe (Monobank, SimpleFIN, LunchFlow, Walutomat, Enable Banking) | Wycinane | -                   | Decyzja wlasciciela                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## 4. Transakcje

Zapis transakcji (formularz, API) to jedno zadanie `LedgerDO` i jeden batch D1: wiersz, platnik i tagi razem, z kontrola wlasnosci kategorii, platnika i tagow oraz wycena w walucie bazowej (`refAmount`) w kolejce, wiec rownolegla zmiana waluty bazowej nie zostawi wartosci w starej walucie. Tak samo kolejke przechodza zmiana platnika, tagow i podzialow oraz `bulk-update`; tworzenie konta i korekta salda wyceniaja saldo poczatkowe, limit i korekte tez w kolejce.

| Funkcja                                                                               | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                    |
| ------------------------------------------------------------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dodanie, edycja (kwota, typ, data, notatka, kategoria), lista z kursorem, filtr konta | Zrobione | -                   |                                                                                                                                                       |
| Kosz, przywracanie                                                                    | Zrobione | -                   |                                                                                                                                                       |
| Trwale usuniecie z kosza i cron czyszczacy (`transactions-trash-purge`)               | Zrobione | -                   | `bulk-delete`, `lib/purge-trash.ts` w dziennym Cronie                                                                                                 |
| Zmiana konta istniejacej transakcji                                                   | Zrobione | -                   | `PATCH /transactions/:id` z innym `accountId`, wybor konta w formularzu                                                                               |
| Operacje masowe (kategoria, notatka, wykluczenie ze statystyk, kosz, usuniecie)       | W toku   | P0 / S              | API zrobione (`bulk-update`, `bulk-trash`, `bulk-restore`, `bulk-delete`); w UI kategoria, kosz, przywracanie i usuniecie, brak notatki i wykluczenia |
| Pelne filtrowanie i wyszukiwanie (daty, kwoty, kategoria, typ, tekst)                 | Zrobione | -                   | `GET /transactions`, `components/transaction-filter-bar.tsx`                                                                                          |
| Podsumowanie transakcji, planowane (planned) i ich UI                                 | W toku   | P0 / S              | Filtr planowanych zrobiony; brak przelacznika w formularzu i podsumowania sum                                                                         |
| Wykluczenie ze statystyk, oryginalna waluta                                           | W toku   | P0 / S              | Wykluczenie jest w API (`bulk-update`), brak w formularzu; oryginalna waluta: brak                                                                    |
| Tagi                                                                                  | Zrobione | -                   | Tagi i filtr gotowe; tagi kategorii w sekcji 6; tagi i platnik zapisuja sie atomowo z wierszem (jeden `LedgerDO`, jeden batch D1)                     |
| Przypomnienia tagow (`tag-reminders`)                                                 | Brak     | P2 / S              | Zalezy od powiadomien (sekcja 16)                                                                                                                     |
| Platnicy (payees) i aliasy: strona, wybor w formularzu, filtr                         | Zrobione | -                   |                                                                                                                                                       |
| Ignorowane nazwy platnikow                                                            | Brak     | P2 / S              | Import CSV juz tworzy platnikow z pliku; lista ignorowanych nazw jeszcze nie                                                                          |
| Podzialy (splits)                                                                     | Zrobione | -                   | Czesci sumuja sie do kwoty, statystyki i budzet licza po czesciach; CSV je pomija                                                                     |
| Zalaczniki (R2), faktury                                                              | Brak     | P2 / M              | R2, limity, skan nieuzywanych (cron)                                                                                                                  |
| Dopasowanie faktur i odczyt paragonow (AI)                                            | Brak     | P3 / M              | Zalezy od AI                                                                                                                                          |
| Szablony transakcji                                                                   | Brak     | P2 / S              |                                                                                                                                                       |
| Automatyzacje (reguly dla nowych transakcji)                                          | Brak     | P2 / M              |                                                                                                                                                       |
| Grupy transakcji                                                                      | Brak     | P2 / S              |                                                                                                                                                       |
| Zwroty (refunds) i rekomendacje                                                       | Brak     | P2 / M              |                                                                                                                                                       |
| Wykrywanie duplikatow, uzgadnianie (reconciliation), wiszace pending                  | Brak     | P3 / M              | Czesc ma sens tylko z bankami                                                                                                                         |
| Powiazanie z portfelem i venture                                                      | Wycinane | -                   | Inwestycje i venture nie sa budowane (decyzja 2026-12-02)                                                                                             |

## 5. Przelewy

| Funkcja                                                              | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------- | -------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Utworzenie przelewu miedzy kontami (dwie nogi, dwie waluty, atomowo) | Zrobione | -                   |                                                                                                                                                                                                                                                                                                                              |
| Formularz przelewu w UI, lista z noga przeciwna                      | Zrobione | -                   | `components/transfer-form.tsx`                                                                                                                                                                                                                                                                                               |
| Edycja, kosz i usuniecie calego przelewu (obie nogi)                 | Zrobione | -                   | `PATCH /transfers/:transferId` zmienia obie nogi i do 4 kont atomowo w `LedgerDO`; `DELETE /transfers/:transferId` tylko dla przelewu w koszu; edycja i trwale usuniecie w UI. `refAmount`: jedna wartosc z kwoty nogi zrodlowej po kursie z dnia, taka sama na obu nogach (upstream liczy osobno dla kazdej nogi, test 192) |
| Polaczenie dwoch transakcji w przelew i rozlaczenie (link/unlink)    | Brak     | P1 / M              | Upstream `PUT /transactions/link` i `PUT /transactions/unlink`; nowy kod przez `LedgerDO`                                                                                                                                                                                                                                    |
| Rekomendacje przelewow i odrzucenia                                  | Brak     | P2 / M              | Zgadywanie par z istniejacych transakcji                                                                                                                                                                                                                                                                                     |

## 6. Kategorie

| Funkcja                                                         | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                                      |
| --------------------------------------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lista, dodanie (nazwa, kolor), archiwizacja                     | Zrobione | -                   |                                                                                                                                                                         |
| Edycja (nazwa, kolor, ikona) w UI                               | Zrobione | -                   | `PATCH /categories/:id`, `components/category-form.tsx`                                                                                                                 |
| Usuniecie z przeniesieniem transakcji (`replaceWithCategoryId`) | Zrobione | -                   | `DELETE /categories/:id?replaceWith=` (`none` zostawia transakcje bez kategorii), `routes/categories.ts`; nowe obszary (szablony, trackery) dopisuja wlasne przepinanie |
| Zagniezdzanie (poziomy do 3, walidacja rodzica, brak petli)     | Zrobione | -                   | `packages/shared/src/category-tree.ts` (`MAX_CATEGORY_DEPTH = 3`)                                                                                                       |
| Kategoria domyslna ("bez kategorii") i kategorie systemowe      | Brak     | P3 / S              | Brak kategorii systemowych; korekty salda i importy zostawiaja transakcje bez kategorii (`categoryId` null), "Other" z zestawu domyslnego to zwykla kategoria           |
| Domyslny zestaw kategorii dla nowych uzytkownikow               | Zrobione | -                   | `packages/db/src/default-categories.ts`, pole `key`                                                                                                                     |
| Tagi kategorii                                                  | Brak     | P2 / S              |                                                                                                                                                                         |
| Liczba transakcji w kategorii                                   | Zrobione | -                   | `GET /categories/:id/transaction-count`, ekran usuwania                                                                                                                 |

## 7. Budzety

Upstream: plany budzetu (`budget-plans`), linie, grupy linii, okresy, przypisania, notatki, cele linii, konta planu, czyszczenie planow (cron).

Pierwszy wycinek (miesieczny budzet z limitami na kategorie) jest zrobiony: jeden plan na uzytkownika w walucie bazowej, linie z kategoriami, kwota przypisana na miesiac, wydane (wydatki minus zwroty z kategorii linii, liczone po `refAmount`) i pozostalo. Kategoria nalezy do jednej linii; podkategoria idzie do najblizszej linii w gore drzewa.

| Funkcja                                                        | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                  |
| -------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------- |
| Linie budzetu z kategoriami, kwota na miesiac, wydane i reszta | Zrobione | -                   | `GET /budget?month=`, `PUT /budget/lines/:id/assignments/:month`    |
| Widok budzetu (tabela miesieczna, nawigacja po miesiacach)     | Zrobione | -                   |                                                                     |
| Wiele planow, kadencje inne niz miesiac (dni, pol miesiaca)    | Brak     | P2 / M              | Dzis tylko miesiac kalendarzowy (UTC)                               |
| Grupy linii, notatki linii i okresow                           | Brak     | P2 / S              |                                                                     |
| Przenoszenie reszty (carry: floor, signed, none)               | Zrobione | -                   | Tryb na linii; lancuch od pierwszego przypisania linii. Brak resetu |
| Pula do przydzielenia (Ready to Assign), zero-sum, ignorowane  | Brak     | P2 / M              |                                                                     |
| Cele linii (budget_another, refill_up_to, reach_balance)       | Brak     | P2 / L              | Razem z celami (sekcja 8)                                           |
| Konta planu (podzbior kont), kosz planow i cron czyszczacy     | Brak     | P2 / M              | Dzis liczone sa wszystkie konta                                     |
| Kopiowanie przypisan z poprzedniego miesiaca                   | Zrobione | -                   | `POST /budget/copy`; nie nadpisuje istniejacych przypisan           |

## 8. Cele

Pierwszy wycinek jest zrobiony: cel w jednej walucie z kwota docelowa i opcjonalna data, wspierany przez konta w tej samej walucie. Konto wspiera cel udzialem procentowym albo kwota stala; kwoty stale sa pobierane z salda najpierw (w kolejnosci tworzenia celow), udzialy dziela reszte, suma udzialow na koncie nie przekracza 100% (cele zarchiwizowane nie trzymaja udzialu). Postep, brakujaca kwota i miesieczna kwota potrzebna do daty sa liczone na zywo.

| Funkcja                                                                | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                  |
| ---------------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Cele, konta celu (udzial lub kwota stala), postep, strona              | Zrobione | -                   | `GET/POST /goals`, `PUT /goals/:id/accounts`                                                                        |
| Konta w innej walucie niz cel (przeliczenie po kursie)                 | Zrobione | -                   | Najnowszy zapisany kurs; brak kursu: konto liczy sie jako 0 z flaga `rateMissing`. Kwota stala jest w walucie konta |
| Osiagniecie celu: `achievedAt`, okres trzymania, `goals-reached-check` | Brak     | P2 / M              | Cron; dzis "osiagniety" jest liczony na zywo                                                                        |
| Planowana wplata miesieczna, status wzgledem planu (ahead/behind)      | Brak     | P2 / M              | Wymaga historii sald                                                                                                |
| Kolejnosc reczna celow, logo celu                                      | Brak     | P3 / S              |                                                                                                                     |

## 9. Platnosci cykliczne

Upstream: `subscriptions`, okresy, kandydaci (wykrywanie), tagi, powiadomienia, auto-zapis, planowane.

Pierwszy wycinek jest zrobiony: regula "co N dni/tygodni/miesiecy/lat" od daty startu (dzien miesiaca jest zachowany, w krotkich miesiacach przycinany), opcjonalna data konca, konto, kategoria i kwota w walucie konta. Kazde wystapienie mozna zapisac recznie (`record`) lub pominac (`skip`); reguly z auto-zapisem zapisuje dzienny Cron (do 60 zaleglych wystapien na przebieg). Zapis jest idempotentny: transakcja niesie `recurringId` i `occurrenceDate` z unikalnym indeksem, wiec przerwany przebieg nie zdubluje transakcji. Harmonogram i konto reguly sa niezmienne (zmiana = nowa regula). `GET /recurring` podaje tez `refAmount`: kwote reguly w walucie bazowej po najnowszym zapisanym kursie, `null` bez kursu; widzet Recurring na dashboardzie sumuje tylko te kwoty i mowi, ile platnosci pominal.

| Funkcja                                                 | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                        |
| ------------------------------------------------------- | -------- | ------------------- | --------------------------------------------------------------------------------------------------------- |
| Reguly cykliczne (okres, data konca, pauza, strona)     | Zrobione | -                   | `/recurring`, `POST /recurring/:id/record` i `/skip`                                                      |
| Auto-zapis transakcji (`subscription-auto-record`)      | Zrobione | -                   | Cron `30 16 * * *`, doganianie do 60 wystapien                                                            |
| Typy: subskrypcja, rachunek, rata (installment)         | Brak     | P2 / M              | Dzis jedna regula bez typu i bez liczby rat                                                               |
| Okresy z oplaceniem, powiazanie istniejacych transakcji | Brak     | P1 / M              | Dopasowanie transakcji do wystapienia                                                                     |
| Kwoty zmienne, waluta inna niz konto                    | Brak     | P2 / S              |                                                                                                           |
| Wykrywanie kandydatow z historii                        | Brak     | P2 / M              |                                                                                                           |
| Przypomnienia (mail, push)                              | Brak     | P2 / M              | Zalezy od powiadomien i poczty (Resend)                                                                   |
| Widok "Planowane" (lista wystapien w przod)             | Zrobione | -                   | Tabela "Upcoming" na /recurring: 30/90/365 dni, wyliczana w przegladarce z regul; zalegle na poczatku     |
| Widzet dashboardu: platnosci na 30 dni                  | Zrobione | -                   | Suma wyplywow, pasek dni, 5 najblizszych wystapien z oznaczeniami "overdue" i "due soon" wg lokalnej daty |

## 10. Trackery

Upstream: limity wydatkow z liniami i kategoriami, reguly synchronizacji, smart scan, sugestie.

| Funkcja                              | Status | Priorytet / wysilek | Zaleznosci i uwagi  |
| ------------------------------------ | ------ | ------------------- | ------------------- |
| Trackery z limitami i wykorzystaniem | Brak   | P2 / L              | Zalezy od kategorii |

## 11. Analityka i dashboard

Pierwszy wycinek jest zrobiony: `GET /analytics/overview?month=&months=` zwraca wartosc netto (salda w walucie bazowej kont nie wylaczonych ze statystyk), sumy przychodow i wydatkow miesiaca, wydatki netto wg kategorii (wydatki minus zwroty) i trend ostatnich miesiecy (domyslnie 6, max 24). Dashboard pokazuje to jako siatke widzetow (wartosc netto, ostatnie transakcje, cash flow, struktura wydatkow); kazdy wykres ma obok tabele z tymi samymi liczbami. Wspolne zapytanie `countedTransactions` (bez planowanych, w koszu, przelewow, wykluczonych transakcji i kont) uzywaja tez budzety. Przychod bez kategorii (pensja) nie jest zwrotem i nie pomniejsza wydatkow.

| Funkcja                                                                                                                                                                          | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard: siatka widzetow (wartosc netto, cash flow, struktura wydatkow, ostatnie transakcje, cykliczne, budzet, cele, wykorzystanie kredytu), miesiac i 6/12 miesiecy historii | Zrobione | -                   | `components/dashboard/*`, dane z `/analytics/overview`, `/budget`, `/goals` i `/recurring`; kolumny siatki wg szerokosci tresci (1-4), 6/12 miesiecy w `?months=12`, kazdy wykres z tabela                                                                                                                                    |
| Dashboard: saldo w czasie (wykres)                                                                                                                                               | Brak     | P1 / M              | Saldo w czasie z tabeli `balances` z przenoszeniem                                                                                                                                                                                                                                                                            |
| Dashboard: ostatnie transakcje                                                                                                                                                   | Zrobione | -                   | `components/dashboard/latest-transactions-widget.tsx`; awatary z inicjalami, tagi, przelew jako jeden wiersz                                                                                                                                                                                                                  |
| Sidebar: 5 pozycji (Planowanie: budzet, cele, cykliczne), konta pogrupowane wg typu z sumami w walucie bazowej, podstrony Ustawien                                               | Zrobione | -                   | `components/app-sidebar.tsx`, `components/sidebar-accounts.tsx`, `lib/account-groups.ts`; portfele, venture i wlasne grupy wycinane lub pozniej                                                                                                                                                                               |
| Ukrywanie kwot (przycisk oka w stopce sidebara)                                                                                                                                  | Zrobione | -                   | `components/hide-amounts.tsx`, `components/money.tsx`; stan w ciasteczku `mt_sidebar` (`ha`), wiec serwer od razu renderuje ukryte kwoty (upstream: localStorage); kwoty bez znaku i koloru, czytnik ekranu slyszy "amount hidden"; pola w oknach edycji nie sa ukrywane, a pole "Assigned" w budzecie zastepuje ukryta kwota |
| Sidebar: menu uzytkownika (wylogowanie), zwijanie i rozwijanie wszystkich grup kont, ikony typow kont                                                                            | Zrobione | -                   | `components/user-menu.tsx`, `components/sidebar-accounts.tsx`, `lib/account-group-icons.ts`; szczegoly konta i pomoc pozniej                                                                                                                                                                                                  |
| Sidebar: zmiana szerokosci przeciaganiem krawedzi (256-420 px, domyslnie 320, zapis w ciasteczku), pasek ikon (Ctrl/Cmd+B) z grupami kont w okienkach z saldami                  | Zrobione | -                   | `components/sidebar-resize-handle.tsx`, `hooks/use-sidebar-resize.ts`, `lib/sidebar-width.ts`; ponad upstream: klawiatura (separator wg APG) i wybor szerokosci w menu uzytkownika (WCAG 2.5.7); na telefonie bez zmian                                                                                                       |
| Strona Analityka: cash flow 12 miesiecy i wydatki wg kategorii, kazdy wykres z tabela                                                                                            | Zrobione | -                   | `routes/_app/analytics.tsx`, dane z `GET /analytics/overview?months=12`                                                                                                                                                                                                                                                       |
| Dashboard: obserwowane kategorie (watchlist)                                                                                                                                     | Brak     | P1 / M              | Miesieczne serie wg kategorii i preferencje uzytkownika                                                                                                                                                                                                                                                                       |
| Widzety dashboardu: trend salda, cash flow, watchlist, wykorzystanie kredytu, platnosci cykliczne na 30 dni, FIRE, wlasny uklad                                                  | W toku   | P1 / M              | Siatka i 8 widzetow sa (`feat/dashboard-grid`, `feat/dashboard-cheap-widgets`): wartosc netto, ostatnie transakcje, cash flow, struktura wydatkow, cykliczne 30 dni, budzet, cele, wykorzystanie kredytu; brakuje: trend salda, watchlist, FIRE, wlasny uklad; uklad w preferencjach uzytkownika (sekcja 1)                   |
| Cash flow, money flow (Sankey), wartosc netto w czasie                                                                                                                           | W toku   | P1 / M              | Wartosc netto na koniec miesiaca jest w `GET /analytics/overview` (`netWorthTrend`) i na dashboardzie; brak wykresu liniowego i Sankeya; pojazdy i pozyczki nie sa jeszcze w wartosci netto                                                                                                                                   |
| Zakres dat inny niz miesiac, porownania okres do okresu                                                                                                                          | Brak     | P2 / S              |                                                                                                                                                                                                                                                                                                                               |
| Raporty i tabela przestawna                                                                                                                                                      | Brak     | P2 / L              |                                                                                                                                                                                                                                                                                                                               |
| Pre-agregaty dla duzych historii (dzis suma w Workerze z wierszy miesiecy)                                                                                                       | Brak     | P2 / M              | Przy tysiacach transakcji w miesiacu                                                                                                                                                                                                                                                                                          |

## 12. Inwestycje, venture, pojazdy, pozyczki

Inwestycje i venture sa poza zakresem (decyzja 2026-12-02): nie budujemy ich ani dostawcy cen. Pojazdy i pozyczki zostaja na liscie.

| Funkcja                                    | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                 |
| ------------------------------------------ | -------- | ------------------- | ------------------------------------------------------------------ |
| Portfele, pozycje, transakcje inwestycyjne | Wycinane | -                   | Decyzja 2026-12-02: nie budujemy inwestycji, wiec bez dostawcy cen |
| Dzienne ceny (cron), alerty obserwowanych  | Wycinane | -                   | Dotyczylo inwestycji                                               |
| Venture (transakcje prywatne)              | Wycinane | -                   | Decyzja 2026-12-02: nie budujemy venture                           |
| Pojazdy                                    | Brak     | P3 / S              |                                                                    |
| Pozyczki z prognoza splaty                 | Brak     | P2 / M              |                                                                    |

## 13. Udostepnianie

| Funkcja                                                                    | Status | Priorytet / wysilek | Zaleznosci i uwagi                                                                  |
| -------------------------------------------------------------------------- | ------ | ------------------- | ----------------------------------------------------------------------------------- |
| Udostepnianie konta lub trackera, dostep czlonka gospodarstwa, zaproszenia | Brak   | P3 / L              | Wplywa na model uprawnien we wszystkich zapytaniach; planowac wczesniej niz pozniej |

## 14. Import i eksport

Pierwszy wycinek jest zrobiony. Eksport: `GET /export/transactions.csv` (transakcje poza koszem i bez przelewow; kolumny date, account, type, amount, currency, category, payee, tags, note; komorki tekstowe chronione przed formulami arkusza). Import: `POST /import/transactions` z kolumnami date, account, type, amount oraz opcjonalnie currency, category, payee, tags i note; kolumny znajdowane po naglowku albo wskazane w `mapping` (pole -> naglowek), nieznane pomijane; odpowiedz zawiera `headers` i `mapping`, wiec UI pokazuje wybor kolumny dla kazdego pola. Platnik po nazwie lub aliasie, tagi rozdzielone srednikiem; brakujacych platnikow i tagi import tworzy (podglad podaje ile). Plik jest sprawdzany w calosci (podglad `dryRun`), jeden zly wiersz odrzuca caly plik z lista wierszy. Konto i kategoria po nazwie (kategoria tez jako "Rodzic / Dziecko"), niejednoznaczna nazwa jest bledem. Wartosc w walucie bazowej z kursu z dnia transakcji. Import to partia (`import_batches`), ktora mozna cofnac (przeniesienie do kosza). Import to jedna operacja `LedgerDO.importTransactions`: w kolejce ledgera wartosc w walucie bazowej jest liczona jeszcze raz, a platnicy, tagi, wiersze, partia i salda trafiaja do jednego `db.batch()` (wszystko albo nic, z straznikiem wersji kont; `import_interrupted` usuniete, historia sald przebudowana raz na konto). Trasa tylko czyta CSV, mapuje kolumny i sprawdza kursy (takze w `dryRun`). Maksymalnie 500 wierszy na plik.

| Funkcja                                             | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                                                                                                                                     |
| --------------------------------------------------- | -------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eksport CSV transakcji                              | Zrobione | -                   | Bez przelewow; zakres dat w API (`from`, `to`), w UI caly zbior                                                                                                                                                                                                        |
| Import CSV (sprawdzenie, import, partie i cofanie)  | Zrobione | -                   | Mapowanie kolumn w UI, platnicy i tagi z pliku                                                                                                                                                                                                                         |
| Import CSV duzych plikow                            | Brak     | P2 / M              | Queues + R2; dzis limit 500 wierszy na plik; ignorowane nazwy platnikow z sekcji 4                                                                                                                                                                                     |
| Pelny backup JSON (`GET /export/backup.json`)       | Zrobione | -                   | Wszystkie dane uzytkownika                                                                                                                                                                                                                                             |
| Eksport XLSX                                        | Brak     | P2 / S              |                                                                                                                                                                                                                                                                        |
| Przywracanie z backupu JSON (`POST /import/backup`) | Zrobione | -                   | Tylko do konta bez kont i transakcji; wszystko albo nic w `LedgerDO.restoreBackup` (jeden `db.batch()` ze straznikiem pustego konta, historia sald przebudowana raz na konto), id z pliku sa zachowane, max 20 000 wierszy. Migracja z moneymatter (inny format): brak |
| Import OFX/QFX, YNAB, Wallet, MS Money              | Brak     | P2 / M              |                                                                                                                                                                                                                                                                        |
| Import z dowolnego tekstu/wyciagu (AI)              | Brak     | P3 / M              | Zalezy od AI                                                                                                                                                                                                                                                           |

## 15. AI i MCP

| Funkcja                                                                                         | Status | Priorytet / wysilek | Zaleznosci i uwagi                    |
| ----------------------------------------------------------------------------------------------- | ------ | ------------------- | ------------------------------------- |
| Zdalny serwer MCP (OAuth, poziomy dostepu)                                                      | Brak   | P2 / L              | Workers, OAuth provider z Better Auth |
| Wlasny model (OpenAI, Anthropic, Google, Ollama, zgodny z OpenAI) do kategoryzacji i parsowania | Brak   | P3 / L              | Klucze uzytkownika szyfrowane w D1    |

## 16. Powiadomienia

| Funkcja                        | Status | Priorytet / wysilek | Zaleznosci i uwagi                   |
| ------------------------------ | ------ | ------------------- | ------------------------------------ |
| Powiadomienia w aplikacji, SSE | Brak   | P2 / M              | SSE przez Durable Object lub polling |
| Email (przypomnienia, alerty)  | Brak   | P2 / S              | Dostawca poczty                      |
| Push (tokeny urzadzen)         | Brak   | P3 / M              | Razem z aplikacja Expo               |

## 17. Billing, obserwowalnosc, administracja

| Funkcja                                                                     | Status | Priorytet / wysilek | Zaleznosci i uwagi                        |
| --------------------------------------------------------------------------- | ------ | ------------------- | ----------------------------------------- |
| Plany i uprawnienia (Polar zamiast Stripe), webhooki, wykorzystanie funkcji | Brak   | P2 / L              | Decyzje o planach i cenach od wlasciciela |
| PostHog, Sentry, Cloudflare Observability                                   | Brak   | P2 / S              | Klucze projektow                          |
| Panel administracyjny, logi klienta, logotypy marek                         | Brak   | P3 / M              |                                           |
| i18n (EN, UK, ES, ID, RU)                                                   | Brak   | P3 / M              | Na razie tylko angielski                  |

## 18. Swiadomie wycinane

- Integracje bankowe: Monobank, SimpleFIN, LunchFlow, Walutomat, Enable Banking, wraz z uzgadnianiem pending i synchronizacja kont.
- Stripe (zastapione Polar), Loki (zastapione Cloudflare Observability), Docker/self-hosting i Redis/BullMQ (zastapione Workers, Cron, Queues).

## Plan kolejnosci

Kolejnosc prac, fazy i zasady (mapowanie na Cloudflare, UI tylko z shadcn/ui w stylu Kumo) opisuje `docs/plans/moneymatter-gap-roadmap.md`.

Pozostale P0: przelaczniki planowanych i wykluczenia w formularzu transakcji, masowe wykluczenie i notatka w UI, podsumowanie sum, podsumowania kont, pelna blokada waluty bazowej.

Zaleznosci krytyczne: kategorie zagniezdzone i splits przed budzetami i trackerami; planned i Cron przed platnosciami cyklicznymi; eksport przed usunieciem konta; model uprawnien (udostepnianie) wplywa na kazde zapytanie, wiec nowe zapytania pisac z jednym punktem sprawdzania dostepu.
