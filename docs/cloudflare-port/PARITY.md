# Macierz parytetu funkcji: moneymatter -> money-tracker.online

Stan na 2026-12-02 (po PR #14). Zrodlo prawdy o upstreamie: `legacy/moneymatter` (README, `packages/backend/src/{routes,models,services,crons}`, `packages/frontend/src/pages`).
Kopia w repo: `docs/cloudflare-port/PARITY.md`. Cel: przeniesc wiekszosc funkcji, bez integracji bankowych, Stripe i Loki.

## Legenda

- **Zrobione**: dziala w API i w webie, z testami.
- **W toku**: czesc zrobiona, opis co brakuje.
- **Brak**: nie ruszone.
- **Wycinane**: swiadoma decyzja, nie przenosimy.
- Priorytet: **P0** domyka juz zaczete obszary, **P1** duze obszary rdzenia, **P2** wazne, ale niezalezne, **P3** pozniej.
- Wysilek: S (do ok. 1 PR), M (2-3 PR), L (kilka PR, osobny projekt).
- Mapowanie na Cloudflare: D1 (SQL), DO (zapis ledgera i sesje real-time), R2 (pliki), Cron Triggers i Queues (zadania z BullMQ), Workers AI lub zewnetrzny model (AI), Email (powiadomienia).

## Podsumowanie

| Obszar                                             | Status              | Priorytet |
| -------------------------------------------------- | ------------------- | --------- |
| Logowanie i konto                                  | W toku              | P1        |
| Waluty i kursy                                     | W toku              | P0        |
| Konta                                              | W toku              | P0        |
| Transakcje (rdzen)                                 | W toku              | P0        |
| Przelewy                                           | W toku              | P0        |
| Kategorie                                          | W toku              | P0        |
| Tagi, platnicy, podzialy, zalaczniki               | Brak                | P1        |
| Szablony, automatyzacje, grupy transakcji          | Brak                | P2        |
| Zwroty (refunds)                                   | Brak                | P2        |
| Budzety                                            | W toku              | P1        |
| Cele                                               | Brak                | P1        |
| Platnosci cykliczne (subskrypcje, rachunki)        | Brak                | P1        |
| Trackery                                           | Brak                | P2        |
| Analityka i dashboard                              | W toku              | P1        |
| Pojazdy, pozyczki (inwestycje i venture wycinane)  | Brak                | P2        |
| Import i eksport, backup                           | W toku              | P1        |
| AI i MCP                                           | Brak                | P2        |
| Udostepnianie                                      | Brak                | P3        |
| Powiadomienia                                      | Brak                | P2        |
| Billing (Polar)                                    | Brak                | P2        |
| Obserwowalnosc (PostHog, Sentry, CF Observability) | Brak                | P2        |
| i18n                                               | Brak                | P3        |
| Strona marketingowa (Astro + emDash)               | Brak (osobny watek) | P2        |
| Aplikacje mobilne (Expo)                           | Brak                | P3        |
| Integracje bankowe, Stripe, Loki, Docker, Redis    | Wycinane            | -         |

## 1. Logowanie i konto

Upstream: Better Auth, email, Google, GitHub, passkeys, weryfikacja emaila, reset hasla, OAuth dla MCP, usuniecie konta, tryb demo.

| Funkcja                                                                      | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                 |
| ---------------------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------ |
| Rejestracja i logowanie emailem                                              | Zrobione | -                   | Better Auth na D1, scrypt (plan Workers Paid)                      |
| Wylogowanie, ochrona tras                                                    | Zrobione | -                   |                                                                    |
| Weryfikacja emaila, reset hasla                                              | Brak     | P1 / S              | Dostawca poczty (Cloudflare Email lub Resend), decyzja do podjecia |
| Google i GitHub OAuth                                                        | Brak     | P1 / S              | Klucze aplikacji OAuth od wlasciciela                              |
| Passkeys                                                                     | Brak     | P2 / S              | Wtyczka Better Auth                                                |
| Usuniecie konta po eksporcie (`POST /account/delete`, potwierdzenie emailem) | Zrobione | -                   | Jedna paczka D1 w LedgerDO; bez ponownego hasla i okresu karencji  |
| Tryb demo (dane przykladowe, wygasa po 4 h)                                  | Brak     | P3 / M              | Potrzebuje seedowania przykladowych danych                         |

## 2. Waluty i kursy

| Funkcja                                                          | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                         |
| ---------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------------------------------ |
| Lista walut (30 zasianych)                                       | Zrobione | -                   | Upstream ma pelna liste i waluty wlasne                                                    |
| Waluta bazowa uzytkownika (UI)                                   | Zrobione | -                   |                                                                                            |
| Kursy dzienne (Frankfurter/EBC, Cron), kursy krzyzowe przez EUR  | Zrobione | -                   |                                                                                            |
| Automatyczny `refAmount`                                         | Zrobione | -                   |                                                                                            |
| Waluty wybrane przez uzytkownika (`users-currencies`)            | Zrobione | -                   | Ogranicza liste przy dodawaniu konta                                                       |
| Wlasne kursy uzytkownika (`user-exchange-rates`)                 | Brak     | P2 / S              | Nadpisuje kurs dostawcy                                                                    |
| Krypto i inne zrodla kursow (CoinGecko, HTTP)                    | Brak     | P2 / M              | Bylo zalezne od inwestycji (wycinane); wrocimy do tego tylko przy osobnej potrzebie kursow |
| Przeliczenie po zmianie waluty bazowej (`balance-revalue-sweep`) | Zrobione | -                   | W tle w Durable Object, kurs z dnia transakcji                                             |
| Blokada zmian podczas przeliczania (`checkBaseCurrencyLock`)     | Brak     | P1 / S              | Razem z przeliczeniem                                                                      |

## 3. Konta

| Funkcja                                                                   | Status         | Priorytet / wysilek | Zaleznosci i uwagi                                           |
| ------------------------------------------------------------------------- | -------------- | ------------------- | ------------------------------------------------------------ |
| Tworzenie, lista, szczegoly, nazwa/status                                 | Zrobione       | -                   | Pole `status` (archiwizacja) jest w API, w UI brak przycisku |
| Edycja w UI (nazwa, kategoria, archiwizacja, wyłączenie ze statystyk)     | Brak           | P0 / S              | Endpoint PATCH jest                                          |
| Usuniecie konta (z liczba transakcji)                                     | Brak           | P0 / S              | Upstream: `DELETE /accounts/:id`, `transaction-count`        |
| Korekta salda (balance adjustment)                                        | Brak           | P0 / S              | Tworzy transakcje korygujaca w kategorii domyslnej           |
| Grupy kont                                                                | Brak           | P2 / S              |                                                              |
| Typy kont, limity kredytowe, sortowanie, podsumowania                     | W toku         | P0 / S              | Pola w schemacie sa, brak widoku podsumowan                  |
| Historia salda (`balances`)                                               | Zrobione w API | P1 / S              | Wykres w analityce                                           |
| Konta bankowe (Monobank, SimpleFIN, LunchFlow, Walutomat, Enable Banking) | Wycinane       | -                   | Decyzja wlasciciela                                          |

## 4. Transakcje

| Funkcja                                                                               | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                |
| ------------------------------------------------------------------------------------- | -------- | ------------------- | --------------------------------------------------------------------------------- |
| Dodanie, edycja (kwota, typ, data, notatka, kategoria), lista z kursorem, filtr konta | Zrobione | -                   |                                                                                   |
| Kosz, przywracanie                                                                    | Zrobione | -                   |                                                                                   |
| Trwale usuniecie z kosza i cron czyszczacy (`transactions-trash-purge`)               | Brak     | P0 / S              |                                                                                   |
| Zmiana konta istniejacej transakcji                                                   | Brak     | P0 / M              | Dwa CAS na dwoch kontach, korekta `refAmount` i walut                             |
| Operacje masowe (kategoria, notatka, wykluczenie ze statystyk, kosz, usuniecie)       | Brak     | P0 / M              | Upstream: `bulk-update`, `bulk-delete`; w ledgerze jedna paczka na konto          |
| Pelne filtrowanie i wyszukiwanie (daty, kwoty, kategoria, typ, tekst)                 | Brak     | P0 / M              | `get-transactions` upstream; indeksy w D1                                         |
| Podsumowanie transakcji, planowane (planned) i ich UI                                 | Brak     | P0 / S              | Flaga `isPlanned` jest w ledgerze, brak UI i podsumowania                         |
| Wykluczenie ze statystyk, oryginalna waluta                                           | Brak     | P1 / S              |                                                                                   |
| Tagi                                                                                  | Zrobione | P2 / S              | Tagi i filtr gotowe; brak przypomnien (`tag-reminders`) i tagow kategorii         |
| Platnicy (payees) i aliasy: strona, wybor w formularzu, filtr                         | Zrobione | -                   |                                                                                   |
| Ignorowane nazwy platnikow                                                            | Brak     | P2 / S              | Import CSV juz tworzy platnikow z pliku; lista ignorowanych nazw jeszcze nie      |
| Podzialy (splits)                                                                     | Zrobione | -                   | Czesci sumuja sie do kwoty, statystyki i budzet licza po czesciach; CSV je pomija |
| Zalaczniki (R2), faktury                                                              | Brak     | P2 / M              | R2, limity, skan nieuzywanych (cron)                                              |
| Dopasowanie faktur i odczyt paragonow (AI)                                            | Brak     | P3 / M              | Zalezy od AI                                                                      |
| Szablony transakcji                                                                   | Brak     | P2 / S              |                                                                                   |
| Automatyzacje (reguly dla nowych transakcji)                                          | Brak     | P2 / M              |                                                                                   |
| Grupy transakcji                                                                      | Brak     | P2 / S              |                                                                                   |
| Zwroty (refunds) i rekomendacje                                                       | Brak     | P2 / M              |                                                                                   |
| Wykrywanie duplikatow, uzgadnianie (reconciliation), wiszace pending                  | Brak     | P3 / M              | Czesc ma sens tylko z bankami                                                     |
| Powiazanie z portfelem i venture                                                      | Wycinane | -                   | Inwestycje i venture nie sa budowane (decyzja 2026-12-02)                         |

## 5. Przelewy

| Funkcja                                                              | Status         | Priorytet / wysilek | Zaleznosci i uwagi                       |
| -------------------------------------------------------------------- | -------------- | ------------------- | ---------------------------------------- |
| Utworzenie przelewu miedzy kontami (dwie nogi, dwie waluty, atomowo) | Zrobione w API | -                   | Brak formularza w UI                     |
| Formularz przelewu w UI, lista z noga przeciwna                      | Brak           | P0 / S              |                                          |
| Edycja, kosz i usuniecie calego przelewu (obie nogi)                 | Brak           | P0 / M              | Dzis noga jest odrzucana przez API       |
| Rekomendacje przelewow i odrzucenia                                  | Brak           | P2 / M              | Zgadywanie par z istniejacych transakcji |

## 6. Kategorie

| Funkcja                                                         | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                    |
| --------------------------------------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lista, dodanie (nazwa, kolor), archiwizacja                     | Zrobione | -                   |                                                                                                                                                       |
| Edycja (nazwa, kolor, ikona) w UI                               | Brak     | P0 / S              | PATCH w API jest                                                                                                                                      |
| Usuniecie z przeniesieniem transakcji (`replaceWithCategoryId`) | Brak     | P0 / M              | Upstream przepina: transakcje, podzialy, szablony, subskrypcje, trackery, budzety; automatyzacje sa wstrzymywane. Zaczynamy od transakcji i szablonow |
| Zagniezdzanie (poziomy do 3, walidacja rodzica, brak petli)     | Brak     | P0 / M              | Upstream: `MAX_CATEGORIES_NESTING = 3`, kategoria z dziecmi nie moze byc usunieta                                                                     |
| Kategoria domyslna ("bez kategorii") i kategorie systemowe      | Brak     | P0 / S              | Potrzebna do korekt salda i importow                                                                                                                  |
| Domyslny zestaw kategorii dla nowych uzytkownikow               | Brak     | P0 / S              | Pole `key` w schemacie                                                                                                                                |
| Tagi kategorii                                                  | Brak     | P2 / S              |                                                                                                                                                       |
| Liczba transakcji w kategorii                                   | Brak     | P0 / S              | Ekran usuwania                                                                                                                                        |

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

Pierwszy wycinek jest zrobiony: regula "co N dni/tygodni/miesiecy/lat" od daty startu (dzien miesiaca jest zachowany, w krotkich miesiacach przycinany), opcjonalna data konca, konto, kategoria i kwota w walucie konta. Kazde wystapienie mozna zapisac recznie (`record`) lub pominac (`skip`); reguly z auto-zapisem zapisuje dzienny Cron (do 60 zaleglych wystapien na przebieg). Zapis jest idempotentny: transakcja niesie `recurringId` i `occurrenceDate` z unikalnym indeksem, wiec przerwany przebieg nie zdubluje transakcji. Harmonogram i konto reguly sa niezmienne (zmiana = nowa regula).

| Funkcja                                                 | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                    |
| ------------------------------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| Reguly cykliczne (okres, data konca, pauza, strona)     | Zrobione | -                   | `/recurring`, `POST /recurring/:id/record` i `/skip`                                                  |
| Auto-zapis transakcji (`subscription-auto-record`)      | Zrobione | -                   | Cron `30 16 * * *`, doganianie do 60 wystapien                                                        |
| Typy: subskrypcja, rachunek, rata (installment)         | Brak     | P2 / M              | Dzis jedna regula bez typu i bez liczby rat                                                           |
| Okresy z oplaceniem, powiazanie istniejacych transakcji | Brak     | P1 / M              | Dopasowanie transakcji do wystapienia                                                                 |
| Kwoty zmienne, waluta inna niz konto                    | Brak     | P2 / S              |                                                                                                       |
| Wykrywanie kandydatow z historii                        | Brak     | P2 / M              |                                                                                                       |
| Przypomnienia (mail, push)                              | Brak     | P2 / M              | Zalezy od powiadomien i poczty (Resend)                                                               |
| Widok "Planowane" (lista wystapien w przod)             | Zrobione | -                   | Tabela "Upcoming" na /recurring: 30/90/365 dni, wyliczana w przegladarce z regul; zalegle na poczatku |

## 10. Trackery

Upstream: limity wydatkow z liniami i kategoriami, reguly synchronizacji, smart scan, sugestie.

| Funkcja                              | Status | Priorytet / wysilek | Zaleznosci i uwagi  |
| ------------------------------------ | ------ | ------------------- | ------------------- |
| Trackery z limitami i wykorzystaniem | Brak   | P2 / L              | Zalezy od kategorii |

## 11. Analityka i dashboard

Pierwszy wycinek jest zrobiony: `GET /analytics/overview?month=&months=` zwraca wartosc netto (salda w walucie bazowej kont nie wylaczonych ze statystyk), sumy przychodow i wydatkow miesiaca, wydatki netto wg kategorii (wydatki minus zwroty) i trend ostatnich miesiecy (domyslnie 6, max 24). Strona Dashboard pokazuje to jako tabele z paskami; liczby sa zawsze tekstem, paski sa tylko ozdoba. Wspolne zapytanie `countedTransactions` (bez planowanych, w koszu, przelewow, wykluczonych transakcji i kont) uzywaja tez budzety. Przychod bez kategorii (pensja) nie jest zwrotem i nie pomniejsza wydatkow.

| Funkcja                                                                        | Status    | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                                                                          |
| ------------------------------------------------------------------------------ | --------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard: wartosc netto, miesiac, struktura wydatkow, trend miesieczny        | Zrobione  | -                   | `/analytics/overview`, strona `/dashboard`                                                                                                                                                  |
| Dashboard: saldo w czasie (wykres), ostatnie transakcje, obserwowane kategorie | Brak      | P1 / M              | Saldo w czasie z tabeli `balances` z przenoszeniem                                                                                                                                          |
| Cash flow, money flow (Sankey), wartosc netto w czasie                         | Czesciowo | P1 / M              | Wartosc netto na koniec miesiaca jest w `GET /analytics/overview` (`netWorthTrend`) i na dashboardzie; brak wykresu liniowego i Sankeya; pojazdy i pozyczki nie sa jeszcze w wartosci netto |
| Zakres dat inny niz miesiac, porownania okres do okresu                        | Brak      | P2 / S              |                                                                                                                                                                                             |
| Raporty i tabela przestawna                                                    | Brak      | P2 / L              |                                                                                                                                                                                             |
| Pre-agregaty dla duzych historii (dzis suma w Workerze z wierszy miesiecy)     | Brak      | P2 / M              | Przy tysiacach transakcji w miesiacu                                                                                                                                                        |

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

Pierwszy wycinek jest zrobiony. Eksport: `GET /export/transactions.csv` (transakcje poza koszem i bez przelewow; kolumny date, account, type, amount, currency, category, payee, tags, note; komorki tekstowe chronione przed formulami arkusza). Import: `POST /import/transactions` z kolumnami date, account, type, amount oraz opcjonalnie currency, category, payee, tags i note; kolumny znajdowane po naglowku albo wskazane w `mapping` (pole -> naglowek), nieznane pomijane; odpowiedz zawiera `headers` i `mapping`, wiec UI pokazuje wybor kolumny dla kazdego pola. Platnik po nazwie lub aliasie, tagi rozdzielone srednikiem; brakujacych platnikow i tagi import tworzy (podglad podaje ile). Plik jest sprawdzany w calosci (podglad `dryRun`), jeden zly wiersz odrzuca caly plik z lista wierszy. Konto i kategoria po nazwie (kategoria tez jako "Rodzic / Dziecko"), niejednoznaczna nazwa jest bledem. Wartosc w walucie bazowej z kursu z dnia transakcji. Import to partia (`import_batches`), ktora mozna cofnac (przeniesienie do kosza). Maksymalnie 500 wierszy na plik: kazdy wiersz to osobny zapis ledgera.

| Funkcja                                             | Status   | Priorytet / wysilek | Zaleznosci i uwagi                                                                                                                               |
| --------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Eksport CSV transakcji                              | Zrobione | -                   | Bez przelewow; zakres dat w API (`from`, `to`), w UI caly zbior                                                                                  |
| Import CSV (sprawdzenie, import, partie i cofanie)  | Zrobione | -                   | Mapowanie kolumn w UI, platnicy i tagi z pliku                                                                                                   |
| Import CSV duzych plikow                            | Brak     | P2 / M              | Queues + R2; dzis limit 500 wierszy na plik; ignorowane nazwy platnikow z sekcji 4                                                               |
| Pelny backup JSON (`GET /export/backup.json`)       | Zrobione | -                   | Wszystkie dane uzytkownika; przywracanie i XLSX: brak (P1 / M)                                                                                   |
| Przywracanie z backupu JSON (`POST /import/backup`) | Zrobione | -                   | Tylko do konta bez kont i transakcji; wszystko albo nic, id z pliku sa zachowane, max 20 000 wierszy. Migracja z moneymatter (inny format): brak |
| Import OFX/QFX, YNAB, Wallet, MS Money              | Brak     | P2 / M              |                                                                                                                                                  |
| Import z dowolnego tekstu/wyciagu (AI)              | Brak     | P3 / M              | Zalezy od AI                                                                                                                                     |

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

**Faza A (P0, domykanie zaczetego)**, kazdy punkt to osobny PR z testami API, jednostkowymi i e2e:

1. Kategorie: edycja w UI, kategoria domyslna i zestaw domyslny, zagniezdzanie, usuwanie z przeniesieniem.
2. Transakcje: zmiana konta, operacje masowe, trwale usuniecie i cron, pelne filtry.
3. Przelewy: formularz, edycja i kosz obu nog.
4. Konta: edycja, usuniecie, korekta salda, podsumowania.
5. Waluty: waluty uzytkownika, przeliczanie po zmianie waluty bazowej.

**Faza B (P1)**: tagi i platnicy, podzialy, budzety, cele, platnosci cykliczne i planowane, analityka i dashboard, eksport i backup, import CSV, weryfikacja emaila i OAuth.

**Faza C (P2/P3)**: zalaczniki, szablony i automatyzacje, trackery, pozyczki i pojazdy (inwestycje i venture wycinane), MCP i AI, udostepnianie, powiadomienia, Polar, PostHog/Sentry.

Zaleznosci krytyczne: kategorie zagniezdzone i splits przed budzetami i trackerami; planned i Cron przed platnosciami cyklicznymi; eksport przed usunieciem konta; model uprawnien (udostepnianie) wplywa na kazde zapytanie, wiec nowe zapytania pisac z jednym punktem sprawdzania dostepu.
