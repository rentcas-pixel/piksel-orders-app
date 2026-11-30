# Play Inbox: first release

Local implementation; not yet enabled in production. UI: `/inbox` (admin only). The first release processes only incoming subjects starting `Nauja media plano užklausa`. No automatic email sending, reservations, invoice creation or live-order mutations. Plans are review drafts stored with a `test-inbox-…` ID and accessible from Inbox, not browser-local test-order rows.

## Enable on Play only

1. Apply `supabase/migrations/20260921_play_inbox_jobs.sql` to the configured Supabase project after reviewing it. RLS denies browser access; server uses service role after admin/cron authorization.
2. Configure server environment on the **Play** deployment: `EMAIL_USERNAME` for the authorized mailbox, `EMAIL_PASSWORD`, IMAP settings if needed, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, existing `OPENAI_MODEL` (optional), `CRON_SECRET`, `PLAY_INBOX_SINCE` (ISO timestamp, excludes old mail), `PLAY_INBOX_ENABLED=1`, `PLAY_INBOX_DEPLOYMENT=play`.
3. Schedule `GET https://play.piksel.lt/api/cron/play-inbox` every 5 minutes with `Authorization: Bearer <CRON_SECRET>` using the hosting scheduler. This runs without an open browser. Do not add this schedule to Hub. Each run syncs mail and claims at most one plan. UI button executes the same worker manually.
4. Open `/inbox` as admin. Readiness appears as a persisted card and sidebar count. New cards refresh every 15 seconds; sidebar every minute while Play is open. Closed-browser desktop/email/push notifications are not implemented.
5. Test using a synthetic website inquiry to the configured mailbox; verify one job and one token across repeated runs, draft dates, all 119 grid cells, budget, owners, reload and recipient view. Confirm no outgoing email is produced. Then test an incomplete inquiry: it must show `Reikia patikslinimo`.

Missing city/dates, unsupported city inventory, full-city packages and invalid budgets are held for review. Defaults of 2000 EUR excluding VAT and 10 seconds are explicit assumptions, never silently added dates. This initial planner selects 4 Piksel and 1 Owexx standard screens; value share must be within 70–90% Piksel. Full-city requests deliberately require manual package selection; no 80/20 enforcement on them. AI rationales are preliminary, not verified demographic claims. Availability is always unconfirmed.

Pricing uses existing `createCampaignCalculator`, no AI arithmetic. Grid is weekday-major. Budget fitting cannot add weekend cells. Stored campaign, screens and grid are read back before setting ready. Stable tokens, unique email IDs and SQL leases prevent duplicate work; interrupted leases retry at most 3 times. Explicit failures remain visible for operator investigation.

Reply editing currently supports copying a draft; no automatic send. Draft price is a preparation snapshot and must be checked against the calculator after manual/client edits.

## Rollback

Set `PLAY_INBOX_ENABLED=0`, disable the Play-only schedule, remove the new Inbox link if desired. Existing plans and queue stay intact. Do not drop the table or delete plans as part of rollback. Existing Cursor changes and other email routes are not replaced.

## Validation on 2026-09-21

Local `/inbox` rendered in the existing admin session with the Play navigation. The database rejected the configured server credential with `Invalid API key`; no migration was applied, no actual email was ingested and the worker was not enabled. Replace the server credential for the configured Supabase project through server settings, not in client code or chat. Then apply the migration and run the synthetic-mail check above before production activation.

`vercel.play-inbox.json` is the optional Play deployment configuration with a five-minute schedule. Use it only for a deployment explicitly linked to the Play project; the shared `vercel.json` is unchanged. The route additionally requires `PLAY_INBOX_DEPLOYMENT=play` and the cron secret. Existing IMAP lookback (`EMAIL_SYNC_DAYS`, default 14) still applies in addition to `PLAY_INBOX_SINCE`; configure it for expected outages.

Checks passed: TypeScript (`tsc --noEmit --incremental false`), ESLint on the new Inbox files, and 19 focused tests covering pricing, owner share, all-week grid serialization, unchanged weekend additions, invalid briefs, publication read-back, duplicate-token protection, disabled worker and cron authorization. These are local/unit checks, not a passing production email-to-plan run. Local browser verified navigation and the honest configuration error state.

### Database activation update — 2026-09-21

The user supplied a working local Supabase server secret. Applied `20260921_play_inbox_jobs.sql` to project `titkwifsatjemnquyrij` using the dashboard SQL editor in one transaction. The existing `processed_emails` table lacks `archived_at`; enqueue now reads that optional field through `to_jsonb(e)` for compatibility. The successful transaction created the queue, index, both functions and restricted grants. Verified REST access: server role HTTP 200; anonymous access denied. No inquiries were enqueued or processed, and the scheduler remains disabled.

### Manual inquiries — 2026-09-21

`Nauja užklausa` accepts pasted text independently of email sync and cron. It stores a private `MANUAL` source row and a stable job/token. AI extracts facts; missing/contradictory fields become clarification questions, and answers are appended to the stored conversation. Explicitly delegated budget/duration suggestions are recorded as assumptions. Complete requests immediately create a plan and draft. Existing ready plans are not overwritten by repeat submits. Local manual jobs carry `result.environment=local` and are hidden by the production listing.

A live local browser test asked only for the missing budget. Answering 1200 EUR excluding VAT produced a 1196.57 EUR plan (77/23 owner value split), saved link and reply draft. Opening and reloading the link preserved the total and all 119 schedule cells. OpenAI analysis and IMAP authentication were verified against their services. Selection explanations now use catalog facts only; audience/footfall assertions are not presented as verified evidence.

The SQL claim function must use the latest migration's INBOX source filter before enabling cron, so it never claims manual processing leases. Full-city packages and unsupported inventories still require manual planning. Production deployment is not implied by the local test.

## 2026-09-21: vietinė pokalbio būsena v2

Tik vietinis pakeitimas, nedeployintas. Rankinis Inbox saugo `result.conversation`
su sutartais brief laukais, biudžeto režimu, neišspręstu PVM klausimu ir klausimais.
AI gauna sutartą santrauką ir tik naują žinutę; tušti išskirti laukai netrina faktų.
ISO savaitės apskaičiuojamos kodu UTC (2026 W49 = 11-30–12-06), min. 7 dienos.
Nežinomas biudžetas leidžia siūlyti 2000 EUR be PVM, aiškiai pažymint prielaidą.
Trukmei siūloma 10 s, galima pakeisti. Vartotojo klausimai apie tikrą konfliktą
(PVM, negaliojanti data) išlieka, kol išsprendžiami.

Prieš katalogo/kainos veiksmus būsena išsaugoma su užklausos lease patikra;
nesėkmė jos nebeištrina. Taisymas kuria atskirą versiją iš struktūruotų faktų,
nesiunčia seno pokalbio su JSON į AI. Tik biudžeto / datos pakeitimas išlaiko
ankstesnius ekranus, o miestų / tikslo pakeitimas leidžia naują parinkimą.
Kiekvienas prašytas miestas turi būti atstovaujamas. Owexx variantai lyginami
pagal skaičiuoklės vertę ir artumą 80/20. Vis dar taikomas ribotas 5 ekranų
pradinio pasiūlymo formatas, iki 4 miestų; pilno miesto paketai siunčiami peržiūrai.
Ekranų užimtumas ir demografinė atitiktis automatiškai nepatvirtinami.

Regresijos: pokalbio tęstinumas, ISO savaitės/metai, nežinomas biudžetas,
miesto pakeitimas, PVM klausimo išlaikymas, min. trukmė, nesėkmės/retry,
read-back patikra, esamos nuorodos apsauga, keli miestai, ekranų išlaikymas.
Testai naudoja imituotus AI/katalogo atsakymus; jie nepakeičia gyvo AI patikros.

## Plano aptarimas

Prie paruošto plano yra „Aptarkime planą“. `discuss` veiksmas skaito aktualią
kampaniją pagal token, sutartą brief, išsaugotus motyvus ir ekranų katalogą.
Diskusija saugoma `result.discussion` (iki 80 žinučių; AI gauna paskutines 20).
Kampanija, nuoroda ir būsena nekeičiami. `updated_at` palyginimas apsaugo nuo
lygiagrečios diskusijos / plano rezultato perrašymo. AI atsakymas negali vykdyti
pakeitimų; tam paliktas atskiras naujos versijos veiksmas. Pirminio pasirinkimo
pagrindimas neišgalvojamas, jei jo nėra; srautai, auditorija, užimtumas ir alternatyvų
kainos negali būti teigiami be pateiktų duomenų. Katalogui neveikiant galima
aptarti turimą planą, aiškiai pažymint alternatyvų informacijos trūkumą.
Vietiniai testai su AI pakaitalu tikrina dabartinio plano naudojimą, istorijos
perdavimą, klaidas ir konfliktų apsaugą. Gyvas AI atsakymas šiam papildymui dar netikrintas.

## Šablonai ir orientacinis BU (vietinis papildymas)

Planuotojas naudoja skaičiuoklės bazinės fazės Max (119 langelių), Medi (60),
Min (42) grafikus. Pirmiausia palygina jų kainas, pasirenka artimiausią BU,
tada pakeičia iki 6 skirtingų savaitinio grafiko valandų langelių. Kiekviena
korekcija turi mažinti absoliutų atstumą iki BU. Savaitgalio valandos nepridedamos.
Galutinė suma gali viršyti orientacinį BU iki 3%; daugiau negalima.

Ekranų skaičius nebėra fiksuotas penki: iš surikiuoto katalogo lyginami Piksel
ir Owexx ekranų rinkiniai, išlaikant miestų atstovavimą. Palyginamos bazinės
šablonų kainos, 8 artimiausi rinkiniai tikslinami pagal valandas, BU ir 80/20
vertės santykį. Tai ribota paieška, ne visų galimų kombinacijų optimizacija.
Ankstesni ekranai išlieka, jei jų šabloninis variantas nuo BU nutolsta ne daugiau
kaip 10%; kitu atveju ieškoma tinkamesnio rinkinio. Didesnis nei 10% likutis
aiškiai pažymimas peržiūrai. `result.planning` saugo visų šablonų kainas,
pasirinktą bazę, konkrečias korekcijas ir skirtumą nuo BU; tai matoma prielaidose.

## Vientisas pokalbis ir užsakymų istorija — vietinė eiga

`PlayInbox` turi vieną žinutės lauką, pokalbių sąrašą ir plano kortelę. Pasirinktas
pokalbis žymimas `?chat=<id>`. `sendInboxChat` atskiria diskusiją, istorijos paiešką
ir siūlomą korekciją; korekcija kuria `pendingChange` su stabiliu naujos versijos ID.
Tik „Pritaikyti pakeitimą“ arba aiškus „gerai, pritaikyk“ kuria naują versiją.
Ankstesnė versija išlieka, `parentId` leidžia ją atidaryti. Rankinio planavimo
žinutės ir klausimai saugomi kartu su struktūruota būsena. Agentūra saugoma brief
ir kampanijoje. Frazė „datos 46“ tikrinama kaip visa ISO savaitė.

Istorija: admin-only esamos API apsauga, papildoma vietinės / produkcinės užklausos
aplinkos patikra. `findOrderHistory` reikalauja kliento ar agentūros, saugiai koduoja
PocketBase filtrus, nuskaito 30 naujausių atitikmenų ir atmeta testinius orderius.
Šaltiniai turi tik peržiūros puslapį `/inbox/history?order=<id>`. „Naudoti kaip pagrindą“
kuria naują pasiūlymą, seno užsakymo nekeičia. Senas laikotarpis automatiškai
nekopijuojamas į naują užklausą. Planavimo kaina skaičiuojama dabartiniu kainynu.
Aktyvaus plano kortelė / laiško juodraštis skaito dabartinį kampanijos įrašą per GET.

Vietų infrastruktūra: serveris gali skaityti `.data/inbox-client-locations.json`.
Masyvo elementai: client, name, address, latitude, longitude, sourceUrl, checkedAt.
Naudojami tik tiksliai atitinkantys klientą įrašai su HTTPS šaltiniu, galiojančiomis
koordinatėmis ir ne senesne nei 180 dienų patikra. Skaičiuojamas tiesus atstumas;
matomumas / važiavimo maršrutas iš jo neišvedamas. Tikrų vietų rinkinys šiame darbe
NEBUVO sukurtas: laukiama patikimo šaltinio pasirinkimo. Be rinkinio artumas
nepatvirtinamas. Tai dar nėra automatinis oficialių svetainių importas.

Patikra: 89 testai (Inbox, kliento plano išsaugojimas, cron), TypeScript ir ESLint
praėjo. Chrome patikrintas prisijungusio administratoriaus lango atidarymas ir
esamo plano kortelė, konsolės klaidų nebuvo. AI žinučių gyvai nesiųsta; saugos
patikra anksčiau atmetė išorinį testą, leidimo fiktyviam bandymui klausimas lieka
neatsakytas. Produkcija nediegta. Pilno miesto paketai vis dar nukreipiami į
rankinę peržiūrą; faktinis ekranų užimtumas nepatvirtinamas. Ši būsena nėra
patvirtinimas, kad visa gyva vartotojo eiga jau praėjo.
