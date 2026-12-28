# Triad Admin

Invite-only admin at `portal.mcasolutions.se/admin` (also reachable as `www.mcasolutions.se/admin`). Next.js 15 App Router + Supabase SSR + TipTap.

## Modules
Översikt · Uppgifter (kanban) · Projekt · Möten (kalender + lista) · Kalender (planerad arbetstid) · Kunder · Dokument (TipTap) · Fakturering · Ekonomi · Bokföring · Grafisk Profil · Mallar (Dokumentmallar + Offerter).

### Kalender
Varje medlem planerar sin arbetstid vecka för vecka under `/admin/calendar`, i kvartsintervall. Dra i kalendern för att skapa en tid, dra i en tid för att flytta den och i dess kanter för att ändra längden; klicka på en tid för att ändra den exakt eller ta bort den (på telefon: tryck). Tider som överlappar eller möts slås ihop. Alla ser allas plan men ändrar bara sin egen, och Översikt visar veckans tider per medlem. "Tid per person" på Översikt och under kalendern jämför planerad tid med tid loggad i projekttimern, för veckan och totalt. Tiderna är väggklocka i svensk tid. Schema i `supabase/migrations/0042_work_blocks.sql` och `0043_member_time_summary.sql`.

### Offerter (under Mallar)
Skapa kundoffert med två fasta priskolumner — `project_price` (engångsavgift) och `monthly_price` (underhåll/månad). Live-uträkning av delsumma, moms och totaler i admin-UI:t. Export till Excel via `/admin/api/offers/[id]/export` — branded layout, live SUM-formler i kalkylbladet, A4 utskriftsklar. Statusflöde: utkast → skickad → accepterad/avslagen/utgången. Schema i `supabase/migrations/0015_offers.sql`; kör den migrationen i Supabase SQL-editorn för att aktivera modulen. Offertnummer auto-genereras per kalenderår (`YYYY-NNN`).

### Fakturering och Ekonomi
**Fakturering** (`/admin/invoices`) är allt som rör pengar från kunder, med flikarna Fakturor, Återkommande (planer) och Kunder. **Ekonomi** (`/admin/finance`) är företagets kassa och kostnader, med flikarna Översikt, Transaktioner, Kostnader (utlägg, leverantörsfakturor, fasta kostnader) och Underlag. Intäkter registreras inte för hand: de kommer från betalda fakturor.

### Fakturor
Kundfakturor under `/admin/invoices`, kopplade till kund, offert och avtal. Skapa från fakturalistan, från en kund ("Fakturera" i kundlistan) eller från offert-/avtalssidan — engångskostnad och/eller månadsavgift hämtas från offerten, med leveransperiod. Fakturanummer (`YYYY-NNN` per kalenderår) och OCR-nummer (fakturanumrets siffror + längdsiffra + Luhn-kontrollsiffra) sätts av databasen och är unika. PDF via `/admin/api/invoices/[id]/pdf` med bankgiro, OCR, momsreg.nr, F-skatt och styrelsens säte. Statusflöde: utkast → skickad (låst) → betald, eller kreditera med kreditfaktura; "Förfallen" räknas fram efter förfallodagen. Bara utkast kan raderas. Bankgiro, momsreg.nr m.m. fylls i under Inställningar → Fakturering. Schema i `supabase/migrations/0034_invoice_system.sql`.

### Ekonomin hänger ihop
Offert → avtal → fakturor → intäkter, med länkar åt båda håll (offertsidan visar sina avtal, avtalssidan sin offert, fakturan sitt avtal/sin offert/sin återkommande fakturering). Schema i `supabase/migrations/0036_economy_links_recurring_billing.sql`.

- **Betalda fakturor bokförs som intäkter.** När en faktura registreras som betald (välj bankkonto i betalningsrutan) skapar en databastrigger en intäkt i Ekonomi med fakturans belopp inkl. moms, så Kassa, Intäkter och Cashflow stämmer utan dubbelregistrering. Ångrad betalning, återställt utkast eller kreditering tar bort intäkten. På sådana intäkter kan bara projekt och bankkonto ändras.
- **Inbetalningar från banken betalar fakturor.** Bokförda inbetalningar från bankkopplingen jämförs med obetalda fakturor (`src/lib/bank-match.ts`). Stark träff = fakturans OCR- eller fakturanummer står i bankens referens/meddelande och beloppet är exakt detsamma — synken markerar då fakturan som betald (bokföringsdag, bankkonto) om paret är entydigt. Svag träff = samma belopp och avsändaren liknar kundens namn — visas bara som förslag. Under Ekonomi → Transaktioner syns kopplingen med "Ångra", förslag med "Markera som betald" (× avfärdar), och "Koppla till faktura med samma belopp" för resten. Ångrade/avfärdade par kopplas aldrig automatiskt igen; "Ångra betalning" på fakturan släpper också kopplingen. En inbetalning betalar en faktura och tvärtom. Schema i `supabase/migrations/0040_bank_invoice_matching.sql`.
- **Återkommande fakturering.** Under Fakturering → Återkommande, eller "Lägg upp" på avtals-/offertsidan: kund, avtal/offert, frekvens (månadsvis, kvartalsvis, halvårsvis, årsvis), fakturarader per period (hämtas från offertens återkommande kostnad × periodens månader), moms, betalningsvillkor och förskott (utkast X dagar före perioden) eller efterskott (dagen efter). Ett fakturautkast per period skapas automatiskt när Ekonomi, Fakturor, en offert eller ett avtal öppnas, och dyker upp under Fakturor för granskning. "Fakturera nästa period nu" skapar nästa utkast direkt. Under "Fakturera flera perioder på en faktura" i planen kryssar man i ofakturerade perioder i följd (t.ex. fyra månader som aldrig fakturerades) och får en samlingsfaktura: raderna får antalet × antal perioder och leveransperioden går från första periodens start till sista periodens slut. En period räknas som fakturerad när en av planens fakturor har en leveransperiod som omfattar periodens första dag, så genereringen hoppar över perioder som en samlingsfaktura täcker. Raderade utkast skapas inte igen. När ett avtal sätts till Avslutad pausas dess återkommande fakturering. Äldre planer som bara skapade intäktsrader byter till fakturering när de öppnas och sparas.
- **Offertens faktureringsintervall** ("Underhållet faktureras") står i offert-PDF/Excel och avtalet och blir förval för avtalets återkommande fakturering.
- Ekonomi visar "Återkommande / mån" (alla aktiva planer omräknade per månad), och kundlistan visar återkommande intäkt per kund.

### Bokföring
Dubbel bokföring enligt BAS 2026 under `/admin/bookkeeping`, med fakturametoden och K2 som tänkt regelverk (kontoplanen saknar konton som inte får användas i K2). Schema i `supabase/migrations/0044_bookkeeping.sql`, logik i `src/lib/accounting/`.

- **Att godkänna.** Fakturor, banktransaktioner, leverantörsfakturor (Betalningar) och utlägg blir förslag med förifyllda konton, moms och datum. Kontona har en lista som går att ändra, och "Ändra rader" öppnar belopp, text och fler rader. Godkänn bokför posten som en verifikation. Förslagen räknas fram vid varje sidladdning och sparas inte (`proposals.ts`), bara besluten.
- **Regler.** Motpart → konto + moms (`accounting_rules`). Väljer någon ett annat konto eller annan moms i kön sparas valet och gäller nästa gång. Okända motparter hamnar på 2999 OBS-konto och märks "Kontrollera".
- **Banken är sanningen för pengarna.** Samma avgränsning som cashflow: på kopplade konton bokförs 1930 bara från banktransaktioner, så att inget räknas två gånger. Godkänd inbetalning kopplas till fakturan, godkänd utbetalning markerar leverantörsfakturan eller utlägget som betalt.
- **Omvänd moms.** BAS 2026 saknar motkonto till 4531/4535, så utländska tjänster bokförs på kostnadskontot (t.ex. 6540) med ruta 21 eller 22 på raden (`journal_lines.vat_box`), plus 2645/2614. Rutan följer med som radtext i SIE-filen.
- **Verifikationer.** Löpande nummer per räkenskapsår utan luckor, sätts vid bokföring. Kan inte ändras eller raderas (triggers): fel rättas med "Gör rättelse", som lägger tillbaka underlaget i kön. Debet = kredit kontrolleras i databasen. Manuella verifikationer för ingående balans, lön, periodiseringar och bokslut.
- **Moms.** Momsdeklarationens rutor per period i hela kronor (ören faller bort), sista dag och momsavslut. Avslutet nollar momskontona mot 2650, bokför ören på 3740 och låser perioden. Sedan kommer "Moms till skattekontot" i kön. Inget skickas till Skatteverket.
- **Kundfordringar.** Åldersanalys av obetalda fakturor, leverantörsskulder och skuld till ägare, avstämda mot bokföringen.
- **Rapporter.** Resultat- och balansräkning, varning när eget kapital är under halva aktiekapitalet, och SIE 4-export (`/admin/api/accounting/sie`, codepage 437) till konsult eller bokslutsprogram. Årsbokslut, lön och avskrivningar görs som manuella verifikationer eller av konsulten.

Allt skrivs av servern (service role) via `/admin/api/accounting/*`. Medlemmar läser.

### Fakturamejl
Fakturor mejlas med PDF:en bifogad via [Resend](https://resend.com): "Skicka faktura" på ett utkast, "Mejla igen" på en skickad faktura, schemalagt på fakturadatumet ("Schemalägg till …" på ett utkast med framtida datum, migration `0046_scheduled_invoice_email.sql`), och automatiskt för återkommande fakturering med "Mejla fakturorna automatiskt" påslaget. Varje morgon (06:00 UTC) anropar Vercel Cron `/api/cron/invoices`, som mejlar schemalagda utkast vars fakturadatum har kommit, skapar periodernas utkast och mejlar dem för planer med automatiskt utskick (och markerar dem som skickade). Ett misslyckat utskick görs inte om automatiskt — felet syns i fakturalistan, på planen eller utkastet och i fakturans utskickslogg, och fakturan skickas för hand när det är åtgärdat. Schema i `supabase/migrations/0038_recurring_invoice_email.sql`.

Miljövariabler i Vercel (triad-admin):
- `RESEND_API_KEY` — från Resend, med domänen mcasolutions.se verifierad (DNS-poster för SPF/DKIM).
- `INVOICE_EMAIL_FROM` — t.ex. `MCA Solutions <faktura@mcasolutions.se>`. Svar går till företagets e-post under Inställningar.
- `INVOICE_EMAIL_BCC` (valfri) — kopia av varje fakturamejl.
- `CRON_SECRET` — valfri lång slumpsträng; Vercel skickar den till cron-routerna (samma hemlighet som banksynken använder).
- `SUPABASE_SERVICE_ROLE_KEY` — finns redan (används av analytics).

## Local setup
```bash
cd admin
npm install
cp .env.local.example .env.local   # fill in Supabase URL + anon key
npm run dev                         # http://localhost:3100/admin
```

## Supabase bootstrap
1. Create a project named `triad-admin` in the Pro org, region `eu-north-1`.
2. In the Supabase SQL editor, run `supabase/migrations/0001_init.sql` then `supabase/migrations/0002_seed.sql`.
3. **Disable public signups**: Authentication → Providers → Email → toggle off "Enable Signups". Invite-only is enforced by RLS (`profiles` membership + `is_member()`).
4. Invite founders via Authentication → Users → Invite user (rayan/sahil/firas). The `on_auth_user_created` trigger auto-creates profile rows.

## Deployment
The main marketing site (`/index.html`) is untouched. `vercel.json` at the repo root rewrites `/admin/*` to a separate Vercel project that deploys this `admin/` folder.

1. Create a new Vercel project, root directory = `admin/`.
2. Set env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Deploy — note the production URL (e.g. `triad-admin.vercel.app`).
4. If that URL differs, update `vercel.json` at the repo root.
5. Redeploy the main site to activate the rewrite.

## Auth flow
- `src/middleware.ts` redirects unauthenticated requests to `/admin/login?next=<path>`.
- Login supports both password and magic link.
- `src/app/admin/auth/callback/route.ts` exchanges the magic-link code.
- Access control is defense-in-depth: middleware blocks routes, RLS blocks data.

## Files of note
- `next.config.js` — `basePath: '/admin'`
- `src/lib/supabase/{server,client}.ts` — Supabase SSR + browser clients
- `supabase/migrations/0001_init.sql` — schema + RLS
- `supabase/migrations/0002_seed.sql` — Notion-sourced docs & templates
