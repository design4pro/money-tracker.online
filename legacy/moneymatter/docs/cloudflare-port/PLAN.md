# Plan v2: money-tracker.online (monorepo na Cloudflare)

Zmiany wzgledem v1: D1 wybrane, Enable Banking usuniete, Stripe -> Polar, dodane aplikacje Expo, strona Astro + EmDash, aplikacja webowa na TanStack Start + shadcn.
Repo docelowe: https://github.com/design4pro/money-tracker.online - jest PUBLICZNE i PUSTE (brak README, licencji, commitow). Nic nie utworzono, nie wypchnieto.

## 1. Licencja (AGPL)
- Start od kodu moneymatter (AGPL-3.0-only, od ok. kwietnia 2026) = caly monorepo jest dzielem pochodnym, wiec calosc musi byc AGPL-3.0. Dotyczy tez nowo napisanych czesci, ktore sa wiazane z przejetym kodem (backend/logika domenowa).
- Obowiazki: zachowac copyright "Dmytro Svyrydenko and MoneyMatter contributors", dodac notice o modyfikacjach z data, LICENSE w repo, udostepnic zrodlo uzytkownikom usilugi (sekcja 13 AGPL, np. link "Source" w stopce i w aplikacji).
- Pulapka: historia moneymatter sprzed relicencji jest CC BY-NC-SA 4.0 (zakaz komercji). Repo jest puste, wiec zalecam NIE robic forka ani nie importowac historii; kopiowac tylko stan HEAD po relicencji, w jednym commicie z plikiem NOTICE wskazujacym upstream i commit zrodlowy.
- Polar/platnosci: sprzedaz hostowanej wersji jest dozwolona przez AGPL, ale inni moga hostowac to samo za darmo. Jesli chcecie zamknac czesc (np. billing), zrobcie to jako osobny modul przez publiczne API, ale kod linkowany z AGPL i tak jest AGPL. Warto potwierdzic z prawnikiem.
- Strona marketingowa (Astro) i aplikacje Expo: jesli kopiuja kod/teksty/grafiki z moneymatter, tez AGPL / zalezne od licencji tresci. Zalecam wlasny branding, bez nazwy i logo MoneyMatter.
- Zaleznosci: sprawdzic licencje EmDash (strona Cloudflare jej nie podaje - do sprawdzenia w repo emdash-cms/emdash), shadcn (MIT), TanStack (MIT), Expo (MIT), Better Auth (MIT), Polar SDK. Wszystkie permisywne sa zgodne z AGPL; zawsze sprawdz, czy nie ma zaleznosci typu SSPL/BSL.
- Rekomendacja: napisac do autora upstreamu o wiedze/zgode (i ewentualne dual-license, jesli zamykacie czesci).

## 2. Struktura monorepo (pnpm + Turborepo)
```
apps/
  web/        TanStack Start (React) + shadcn - aplikacja po zalogowaniu (app.money-tracker.online)
  site/       Astro + EmDash CMS - strona marketingowa, blog, docs (money-tracker.online)
  mobile/     Expo (iOS + Android), Expo UI (SwiftUI / Jetpack Compose / universal)
  api/        Worker Hono: REST/RPC, MCP, webhooki Polar, Queues consumer, Cron
packages/
  db/         Drizzle schema + migracje D1 (jedno zrodlo prawdy)
  domain/     serwisy domenowe: ledger, salda, kursy, inwestycje (czysty TS, bez frameworka)
  shared/     typy, Zod schematy, kontrakty API (@bt/shared z upstreamu)
  auth/       konfiguracja Better Auth (serwer + klient), wspoldzielona
  api-client/ typowany klient (hono/client lub oRPC) dla web i mobile
  config/     tsconfig, eslint, vitest
```
Uwaga: frontend upstreamu to Vue 3, a tutaj React (TanStack Start). Nie da sie go przeniesc - UI jest pisany od nowa (ekrany, wykresy, formularze). To najwiekszy pojedynczy koszt projektu; z upstreamu zachowujemy logike i kontrakty API, nie komponenty.

## 3. Deploy na Cloudflare - kazda czesc
| Czesc | Runtime | Bindingi |
|---|---|---|
| apps/web (TanStack Start) | Worker przez @cloudflare/vite-plugin (oficjalnie wspierane) | D1 (przez packages/db), KV (sesje/rate limit), R2, service binding do api |
| apps/site (Astro + EmDash) | Worker z @astrojs/cloudflare, output server | D1 (osobna baza EmDash), R2 `MEDIA`, KV `SESSION`, Images; admin pod /_emdash/admin |
| apps/api (Hono) | Worker | D1 `DB`, R2, KV, Queues (producer+consumer), Cron Triggers, AI/AI Gateway, Durable Object dla MCP (McpAgent) |
| apps/mobile | Poza Cloudflare: EAS Build/Submit (App Store, Google Play); API przez publiczny Worker | - |
Domeny: money-tracker.online (site), app.money-tracker.online (web), api.money-tracker.online (api/MCP). Better Auth musi dzielic cookies lub uzywac bearer/expo plugin dla mobile.
Deploy button: Cloudflare "Deploy to Cloudflare" dziala dla pojedynczego Workera; monorepo z 3 Workerami + D1/R2/KV/Queues wymaga skryptu (`pnpm deploy:all`, wrangler + prowizjonowanie zasobow) albo wyboru jednego "app" jako przycisku. Dla self-hosterow: jeden Worker "all-in-one" (web + api) bez strony marketingowej.

## 4. Dane i zadania
- D1 + Drizzle zamiast Sequelize/Postgres. Kwoty: integer w minor units albo tekst decimal + big.js (upstream ma DECIMAL(36,18) - trzeba zdecydowac precyzje; krypto potrzebuje >15 cyfr, wiec zalecam TEXT z big.js lub integer skalowany 1e18 w BigInt przez string).
- Transakcje: D1 nie ma interaktywnych transakcji, tylko `batch()` (atomowy). Ledger (aktualizacja sald, historii) trzeba przepisac na batch lub przeniesc do Durable Object z SQLite (jeden DO per uzytkownik = serializacja zapisow). To glowny punkt spike'a.
- Limit D1: 10 GB na baze; per-user DO SQLite to alternatywa skalujaca, ale zmienia model (dane uzytkownika w jego DO, brak globalnych zapytan). Na start: jedna baza D1.
- BullMQ -> Queues; cron -> Cron Triggers; Redis -> KV/DO; S3 -> R2 (binding).
- Import/eksport: ciezkie parsery w Workerze (CPU/pamiec) - XLSX/CSV ok z lzejszymi bibliotekami, `mdb-reader`, `@napi-rs/canvas`, `unpdf` do sprawdzenia; ewentualnie Cloudflare Containers/Browser Rendering dla trudnych przypadkow.
- Dane rynkowe: yahoo-finance2 i inne HTTP API zwykle dzialaja w Workerach; weryfikacja w spike'u.

## 5. Auth i platnosci
- Better Auth: jedna konfiguracja w packages/auth z adapterem Drizzle/D1, sesje w KV (secondary storage), passkeys, Google/GitHub, plugin Expo dla mobile, oauth-provider dla MCP (upstream ma juz oauth-provider).
- Polar zamiast Stripe: oficjalny plugin @polar-sh/better-auth (checkout, customer portal, webhooki, usage); webhook pod /polar/webhooks na Workerze api; osobne tokeny sandbox/production. Apple/Google in-app purchase: Polar tego nie obsluguje - subskrypcje kupowane w aplikacji musza przejsc przez zasady sklepow (patrz ryzyka). Wyciac @apple/app-store-server-library.
- Wycinamy: Enable Banking, Monobank, SimpleFIN, LunchFlow, Walutomat, Stripe, PostHog/Loki (zastapic Workers Observability/Logs).

## 6. UI
- Web: shadcn/ui + Tailwind v4, wspolny pakiet `packages/ui` jesli strona Astro tez ma uzywac komponentow (Astro moze renderowac React islands).
- Mobile: Expo UI jest stabilne od SDK 56 (SwiftUI `@expo/ui/swift-ui`, Compose `@expo/ui/jetpack-compose`, warstwa universal `@expo/ui`). Warstwa universal to pierwsza iteracja, a web jest eksperymentalny, wiec: uzywac universal tam, gdzie wystarczy, a natywnych wariantow dla zlozonych ekranow (formularze transakcji, wykresy, pickery). Wykresy: osobna biblioteka (Skia / Victory Native), Expo UI ich nie dostarcza.
- Wspolna logika: packages/shared + api-client; UI nie jest wspolne web<->mobile (React DOM vs React Native).

## 7. Fazy
0. Spike (3-5 dni): (a) ledger na D1 batch vs DO; (b) test dzialania parserow importu w Workerze; (c) szkielet TanStack Start + Better Auth + D1 na Workerze; (d) EmDash na Workerze. Wyjscie: decyzje o transakcjach i parserach, korekta szacunkow.
1. Fundament repo: pnpm/Turbo, LICENSE AGPL + NOTICE, CI, wrangler configs, packages/db, domain, shared.
2. API: Hono, endpointy z upstreamu (konta, transakcje, budzety, kategorie, kursy), testy integracyjne na Miniflare/vitest-pool-workers zamiast Docker e2e.
3. Auth + Polar + plany/limity.
4. Web app: rdzen (logowanie, konta, transakcje, dashboard), potem budzety, subskrypcje, pozyczki, inwestycje, raporty.
5. Zadania w tle: kursy walut, ceny akcji/krypto (Queues + Cron), import/eksport (R2).
6. MCP + AI (OAuth, narzedzia MCP z upstreamu, AI Gateway / BYO key).
7. Strona Astro + EmDash: landing, cennik (Polar), blog, docs, SEO, link do zrodla (AGPL).
8. Mobile: najpierw MVP (logowanie, lista transakcji, dodawanie, saldo), potem reszta; EAS, TestFlight/Play internal.
9. Hardening: rate limit, CSP, a11y (WCAG 2.2), Playwright e2e, deploy button/skrypt, dokumentacja self-host.

Szacunek: web + API (fazy 1-6) to 2-4 miesiace dla jednej osoby; mobile i strona to kolejne 1-2 miesiace kazde. Zalecam dostarczac fazami (web MVP najpierw).

## 8. Ryzyka
- Przepisanie frontendu Vue -> React oraz ledger Sequelize/Postgres -> D1 to dwa najwieksze koszty; ryzyko rozjazdu z upstreamem (brak latwego mergowania poprawek).
- D1: brak interaktywnych transakcji, limit 10 GB, limity zapytan; ledger wymaga starannego projektu i testow property-based.
- Biblioteki natywne/ciezkie w Workerach (patrz 4).
- EmDash: stosunkowo mlody projekt (1.0 stabilny), licencja do potwierdzenia; wymaga Node 22.23.4+. Passkeys EmDash sa zwiazane z hostem.
- Sklepy Apple/Google: subskrypcje cyfrowe w aplikacji zwykle wymagaja IAP; Polar tego nie pokrywa. Opcja: aplikacja mobilna dostepna bez zakupu w aplikacji (logowanie do konta kupionego na stronie) - nalezy sprawdzic aktualne zasady sklepow.
- Expo UI universal jest mlody; web eksperymentalny. Mozliwe luki komponentow.
- Deploy button i monorepo z wieloma Workerami (patrz 3).
- AGPL a ewentualna komercjalizacja (patrz 1).

## 9. Pytania otwarte
1. Czy zgoda na NIE-forka i start od czystego commita z HEAD upstreamu (AGPL, NOTICE)?
2. Wolisz pnpm + Turborepo (moja rekomendacja) czy Bun/Nx?
3. Kwoty: TEXT + big.js (precyzja jak upstream) czy integer w minor units?
4. Subskrypcje w aplikacjach mobilnych: bez IAP (konto z strony) czy dodajemy RevenueCat/IAP obok Polar?
5. Wycinamy tez PostHog/Sentry/Loki na rzecz Cloudflare Observability, czy zostawiamy Sentry?
6. Kolejnosc: web+API najpierw, potem strona, na koncu mobile - zgoda?

---
# AKTUALIZACJA v3 (nadpisuje sprzeczne punkty powyzej)

## Decyzje
- Brak forka: czysty start, jeden commit ze stanem HEAD upstreamu + NOTICE (AGPL).
- Billing: RevenueCat zamiast Polar, takze dla web (Polar usuniety z planu; pkt 5 powyzej nieaktualny).
- Kwoty w D1: TEXT decimal + big.js (precyzja jak upstream).
- Kolejnosc: web + API -> strona (Astro + EmDash) -> mobile.
- Observability: PostHog + Sentry + Cloudflare Observability (zakladam: zostawiamy PostHog i Sentry i DODAJEMY Cloudflare Observability; Loki/winston-loki wycinamy). Do potwierdzenia.

## Billing przez RevenueCat - konsekwencje
- Mobile: react-native-purchases (Expo, wymaga dev buildu, nie dziala w Expo Go) -> Apple/Google IAP. Rozwiazuje problem sklepow z v2.
- Web: RevenueCat Web Billing. Silnik platnosci do wyboru: RevenueCat Billing (wymaga konta STRIPE jako bramki, Stripe 2.9% + 30c, Ty jestes merchant of record), Stripe Billing lub Paddle Billing (Paddle = merchant of record, bez Stripe). UWAGA: wczesniej zdecydowales "Stripe -> Polar"; teraz Stripe wraca jako ukryta bramka, chyba ze wybierzesz Paddle. Rekomenduje sprawdzic Paddle (MoR zdejmuje VAT/podatki z Ciebie).
- Jedno zrodlo prawdy o uprawnieniach: entitlements RevenueCat. Worker api odbiera webhooki RevenueCat (/webhooks/revenuecat, weryfikacja Authorization header), zapisuje stan subskrypcji w D1 (tabela subscriptions) i opcjonalnie odpytuje REST API RevenueCat przy watpliwosciach. Identyfikator: app_user_id = id uzytkownika Better Auth.
- Better Auth: nie ma gotowego pluginu RevenueCat; wlasny cienki modul w packages/billing (webhook -> D1, helper hasEntitlement()). Plugin Polar usuwamy.
- Self-host: wersja self-hosted bez billingu (feature flag BILLING_ENABLED=false, wszystkie funkcje odblokowane). Zgodne z duchem AGPL.
- Koszt: RevenueCat ma wlasny cennik (sprawdz aktualny), plus prowizje sklepow 15-30%.

## Observability
- Cloudflare: Workers Observability (logs, traces) wlaczone w wrangler (observability.enabled), Logpush opcjonalnie.
- Sentry: @sentry/cloudflare dla Workerow, @sentry/react dla web, sentry-expo/@sentry/react-native dla mobile.
- PostHog: posthog-js (web), posthog-react-native (mobile); po stronie Workera wysylka zdarzen przez fetch/ctx.waitUntil (posthog-node nie jest zalecany w Workerach). Zgodnosc z RODO: consent banner, opcja wylaczenia w self-host (domyslnie OFF).
- Wycinamy winston/winston-loki; logowanie przez console + Cloudflare Observability.

## Zaktualizowane fazy
1. Fundament + licencja/NOTICE + CI.
2. API + D1 (Drizzle, TEXT decimal) + ledger (po spike'u).
3. Auth (Better Auth) + billing RevenueCat (web) + Observability.
4. Web app (TanStack Start + shadcn).
5. Zadania w tle, import/eksport, MCP + AI.
6. Strona Astro + EmDash (cennik z RevenueCat Web Billing).
7. Mobile (Expo, IAP przez RevenueCat).

## Pytania otwarte po v3
1. Web billing: Paddle (MoR) czy RevenueCat Billing przez Stripe?
2. Czy dobrze rozumiem Observability: zostaja PostHog i Sentry, dodajemy Cloudflare Observability?
3. Czy mam wreszcie zaczac (po Twojej akceptacji) od Fazy 0 spike'a i fundamentu repo? Przed tym potrzebuje zgody na push do design4pro/money-tracker.online.

---
# AKTUALIZACJA v4 (nadpisuje v3 tam, gdzie sprzeczne)

- Billing: **Polar** na web i mobile (RevenueCat/IAP odrzucone). Na mobile uzytkownik jest co najwyzej przekierowywany do web, aby kupic plan; aplikacja tylko czyta uprawnienia z API. Plugin @polar-sh/better-auth, webhook /polar/webhooks. Uwaga do sprawdzenia: zasady sklepow dla aplikacji bez zakupu w aplikacji (reader-style) - zalecane potwierdzenie przed wydaniem.
- Observability: PostHog + Sentry + Cloudflare Observability. Loki/winston-loki wyciete.
- Start bez forka: gotowe (commit 33b90cc na main: snapshot upstreamu ddbec6b + NOTICE).
- Faza 0 (spike ledgera): patrz `spikes/ledger-d1/README.md`. Wniosek: D1 + wersjonowany CAS dziala poprawnie, ale pod kontencja jest kwadratowy; zapisy ledgera per uzytkownik powinny isc przez Durable Object.
