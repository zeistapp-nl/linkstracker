# BuurtApps Linktracker

Centrale linktracking voor ZeistApp, GooiseMerenApp en volgende lokale apps. Eén Node.js/TypeScript-service met één PostgreSQL-database; per app een eigen redirectdomein (`go.zeistapp.nl`, `go.gooisemerenapp.nl`).

## Werking in het kort

1. Een publicatieworkflow in n8n laat de Pagina Wizard (ongewijzigd) HTML maken.
2. De subworkflow **Linktracking | Links tracken** stuurt die HTML naar `POST /api/rewrite`.
3. De service vervangt alleen geschikte externe `href`'s door `https://go.<app>/r/<id>`. Alle andere tekens blijven byte-voor-byte gelijk (gecontroleerd vóór opslaan).
4. De gebruiker klikt in de app, de service stuurt direct door (302) en registreert de klik asynchroon.
5. Elke maandag 07:00 zet n8n de cijfers in Google Sheets.

## Plaatsingen: wanneer krijgt een link een nieuw meet-ID

Een plaatsing is een link op een vaste plek van een pagina, binnen één campagne. De identiteit is app + CMS-item + bestemming (zonder UTM) + volgnummer + campagne.

- **Opnieuw verwerken** van dezelfde pagina geeft dezelfde meet-ID's; er komen geen dubbele links bij.
- **Twee banners of knoppen naar dezelfde bestemming** op één pagina krijgen elk een eigen ID (volgnummer 1, 2, ...).
- **Andere bestemming of andere campagne** (`utm_campaign` of `utm_content` zoals de redactie die in de link zet) op dezelfde plek geeft een **nieuw ID**. De oude link houdt zijn kliks en blijft doorsturen naar zijn oude bestemming; `op_pagina` wordt `false`. Alleen een andere `utm_source` of `utm_medium`, of de UTM die de linktracker zelf toevoegt, geeft geen nieuw ID.
- **Gekopieerde meetlink**: staat in een pagina een `/r/<id>` die bij een andere pagina of app hoort (pagina of blok gekopieerd), of staat hetzelfde ID vaker in de pagina, dan krijgt die plek een eigen link naar dezelfde bestemming en wordt de href vervangen. Uitzondering: links met een voorlopige paginasleutel (`tmp:...`) blijven staan tot ze zijn omgekoppeld. Bel- en maillinks worden bij elke verwerking met `contact_meten` op hun nummer of adres herkend en krijgen op een gekopieerde pagina vanzelf een eigen ID.
- `op_pagina` (in `GET /api/links`, `GET /api/stats?groep=link` en de export) zegt of de link bij de laatste verwerking nog in de pagina stond. Een link die is weggehaald blijft `actief` (doorsturen) en houdt zijn cijfers. `GET /api/links?op_pagina=true` geeft alleen wat nu in de pagina's staat. Dezelfde uitvoer bevat `volgnr` en `campagne`.

## Wat telt als geldige klik

- **Dubbele klik**: dezelfde link vanaf hetzelfde toestel binnen `DUBBEL_VENSTER_SEC` (standaard 10 seconden) telt één keer. Het toestel wordt herkend aan IP-adres, volledige user-agent en taalinstelling; dat kenmerk bestaat alleen als hash in het geheugen en wordt niet opgeslagen. Twee toestellen op hetzelfde wifi met een andere user-agent of taal tellen dus allebei. Beperking: twee toestellen van exact hetzelfde type, met dezelfde versie en taal, achter hetzelfde adres, die binnen het venster op dezelfde link tikken, zijn niet uit elkaar te houden; de tweede telt dan als dubbel.
- **Uitbarsting**: een toestel dat binnen `UITBARSTING_VENSTER_SEC` (60) op `UITBARSTING_LINKS` (8) of meer verschillende links klikt is automatisch verkeer (een crawler die zich als gewone browser voordoet). Ook de kliks die het in dat venster al deed worden alsnog bot, en het toestel telt daarna nog `UITBARSTING_BLOK_SEC` (600) als automatisch verkeer. In de cijfers herkenbaar aan apparaatklasse `bot:uitbarsting`; de teller `uitbarsting` staat in `GET /api/status`.
- Bots, linkpreviews en mailscanners worden herkend aan hun user-agent; `HEAD`-verzoeken tellen nooit.

## Bellen en mailen meten

Een bel- of maillink (`tel:`, `mailto:`) kan niet via een omleiding lopen: dat geeft in de app een tussenpagina. Daarom blijft de href staan en meldt de pagina de klik op de achtergrond:

```
<a href="tel:0301234567" ping="https://go.<app>/m/<id>">Bel ons</a>
```

- `POST /api/rewrite` met `"contact_meten": true` registreert deze links (soort `bellen` of `mailen`) en zet het `ping`-attribuut. Zonder die optie verandert er niets aan bel- en maillinks.
- `POST /m/<id>` telt de melding en antwoordt met 204, zonder omleiding. Bots, dubbele kliks en bron werken zoals bij `/r/<id>`. Alleen POST telt; wie het adres opvraagt krijgt 405.
- Twee keer hetzelfde nummer op één pagina geeft twee id's (volgnummer), net als bij weblinks.
- Rapportage: groep `soort` in `GET /api/stats` (bijv. `groep=app,pagina,soort`) en `per_soort` in het weekrapport.
- De dode-linkcontrole slaat bel- en maillinks over en controleert een link nooit twee keer binnen een uur. `GET /api/links?actief=true&soort=web` geeft het aantal te controleren links.
- Het weekrapport heeft naast `per_soort` ook `per_soort_vorige`. Let op: de bestaande totalen tellen bellen en mailen mee zodra pagina's het meetadres hebben; `per_soort` geeft het cijfer voor alleen web.
- Een tik op bellen of mailen zegt dat de knop is aangetikt, niet dat er werkelijk is gebeld of gemaild.

## Deployment (Railway)

- Service: deze repository, `railway.json` regelt build, start en healthcheck (`/health`).
- Database: Railway PostgreSQL in hetzelfde project. Migraties draaien automatisch bij opstarten.
- Regio: EU.
- Replica's: 1 (dubbele-klikcontrole, uitbarstingsregel en cache zijn per proces; bij meer replica's gelden ze per replica).

### Omgevingsvariabelen

| Variabele | Verplicht | Uitleg |
|---|---|---|
| `DATABASE_URL` | ja | Referentie naar de Railway-Postgres (`${{Postgres.DATABASE_URL}}`) |
| `ADMIN_API_KEY` | ja | Beheersleutel, lang en willekeurig. Alleen gebruiken om andere sleutels aan te maken |
| `RETENTIE_DAGEN` | nee | Standaard 395 (13 maanden) |
| `UTM_UITZONDERINGEN` | nee | Hosts waar nooit UTM bij komt, komma-gescheiden |
| `NIET_HERSCHRIJVEN` | nee | Hosts die nooit getrackt worden |
| `EXTRA_BOT_PATRONEN` | nee | Extra user-agentfragmenten die als bot tellen |
| `DUBBEL_VENSTER_SEC` | nee | Venster voor de dubbele klik, standaard 10 |
| `UITBARSTING_LINKS` | nee | Aantal verschillende links binnen het venster waarbij een toestel als automatisch verkeer telt, standaard 8 (0 = regel uit) |
| `UITBARSTING_VENSTER_SEC` | nee | Venster voor de uitbarstingsregel, standaard 60 |
| `UITBARSTING_BLOK_SEC` | nee | Hoe lang het toestel daarna nog als automatisch verkeer telt, standaard 600 |

### Domeinen

Per app in Railway een custom domain toevoegen en bij de registrar een CNAME naar het Railway-doel zetten. Vóór DNS werkt de service ook op het `*.up.railway.app`-adres (klikken worden dan als `neutrale_host` geregistreerd).

## n8n

| Workflow | Status | Functie |
|---|---|---|
| Linktracking \| Links tracken (subworkflow) | klaar | Herschrijft HTML. Bij storing gaat de originele HTML terug en komt de pagina in data table `linktracking_onverwerkt` |
| Linktracking \| Weekrapport naar Google Sheets | inactief | Maandag 07:00, upsert op `sleutel`, statusmail |
| Linktracking \| Dode links en back-up (dagelijks) | inactief | 06:30, mail bij ernstige problemen, zondag CSV-export als bijlage |
| Linktracking \| Uptimecontrole (elke 15 min) | inactief | Mailt alleen bij storing en herstel |

Vereiste n8n-variabelen: `LINKTRACKER_URL` (bijv. `https://go.zeistapp.nl`), `LINKTRACKER_KEY` (sleutel met recht `schrijven`), optioneel `LINKTRACKER_TESTLINK` (een bestaande trackinglink voor de uptimecontrole).

### Nieuwe CMS-items

Een nieuw item heeft pas een id na opslaan. Werkwijze in een publicatieworkflow:

1. Herschrijven met `cms_item_id = "tmp:<workflow>:<unieke waarde>"`.
2. Item opslaan in het CMS.
3. `POST /api/links/herkoppel` met `van_cms_item_id` = de voorlopige sleutel en `naar_cms_item_id` = het echte id. Link-id's blijven gelijk, de HTML hoeft niet opnieuw opgeslagen te worden.

## Gefaseerd inschakelen

Elke app heeft `rewrite_modus`: `uit`, `dry_run` (standaard, alleen rapporteren) of `aan`.

```
PUT /api/apps/zeist        { "rewrite_modus": "aan" }
```

## Beheer

| Taak | Hoe |
|---|---|
| Doel-URL wijzigen | `PATCH /api/links/{id}` met `{ "doel_url": "https://..." }`. Wordt direct actief en vastgezet tegen overschrijven bij een latere paginaverwerking |
| Link uitschakelen | `PATCH /api/links/{id}` met `{ "actief": false }` (bezoeker gaat naar de app-website) |
| Statistieken bekijken | Google Sheets-dashboard, of `GET /api/stats?van=...&tot=...&groep=app,rubriek` |
| Problematische links herstellen | Tab *Problematische links* of `GET /api/broken-links`; daarna doel-URL wijzigen of de pagina aanpassen. Er wordt nooit iets automatisch gewijzigd |
| Ondernemer koppelen | `POST /api/ondernemers` met `app`, `naam`, `hosts` en/of `cms_items` |
| API-sleutel vervangen | `POST /api/clients` met dezelfde `naam`: de oude sleutel vervalt direct, nieuwe wordt eenmalig getoond. Daarna n8n-variabele bijwerken. Intrekken: `DELETE /api/clients/{naam}` |
| Beheersleutel vervangen | `ADMIN_API_KEY` wijzigen in Railway en opnieuw deployen |
| Back-up terugzetten | Railway Postgres: backups-tab, herstel naar een nieuw volume en `DATABASE_URL` omzetten. Daarnaast elke zondag een CSV-export per mail |
| Nieuwe app toevoegen | Zie hieronder |

### Nieuwe lokale app toevoegen (3e, 4e, 5e app)

1. `PUT /api/apps/<slug>` met `naam`, `redirect_domein` (bijv. `go.nieuweapp.nl`), `fallback_url`, `utm_source`, `rewrite_modus: "dry_run"`.
2. Custom domain in Railway toevoegen, CNAME bij de registrar.
3. In de publicatieworkflows van die app de subworkflow aanroepen met `app = <slug>`.
4. Na controle `rewrite_modus` op `aan`.

Geen nieuwe service, database of n8n-rapportageworkflow nodig: rapportage groepeert al per app.

## Herstelprocedure bij uitval

Omdat CMS-pagina's naar de redirectdomeinen verwijzen, is beschikbaarheid bedrijfskritisch.

1. Melding komt binnen via de uptimecontrole (n8n Cloud, onafhankelijk van Railway).
2. Railway: logs bekijken, service herstarten. Een draaiende instantie blijft bekende links doorsturen uit de cache als alleen de database weg is.
3. Database kapot: back-up terugzetten (zie Beheer).
4. Langdurige uitval van Railway: de redirectdomeinen tijdelijk naar een andere host met deze code verwijzen (DNS), of als uiterste maatregel de oorspronkelijke URL's terugzetten in de pagina's met de CSV-export (`oorspronkelijke_url` per `redirect_url`).

## Privacy (AVG)

Welke verwerking plaatsvindt:

- Per klik: link-id, tijdstip, bron, een grove apparaatklasse (bijv. `ios_webview`, `bot:whatsapp`) en een gepseudonimiseerde bezoekers-id.
- De bezoekers-id is een HMAC van IP-adres en apparaatklasse met een **dagelijks wisselende willekeurige sleutel**. Sleutels worden na 2 dagen gewist; daarna is de id niet meer te herleiden of over dagen te koppelen.
- Volledige IP-adressen en volledige user-agents worden niet opgeslagen. Geen cookies. Voor de dubbele klik en de uitbarstingsregel houdt de service kort (seconden tot minuten) een hash van IP-adres, user-agent en taal in het geheugen; die wordt nergens weggeschreven.
- Bewaartermijn 13 maanden, automatisch verwijderd.

Aandachtspunten voor juridische toets (niet door mij beoordeeld):

- Een gepseudonimiseerde id is nog steeds een persoonsgegeven zolang de dagsleutel bestaat. Grondslag is waarschijnlijk gerechtvaardigd belang; leg dat vast en neem de verwerking op in de privacyverklaring van de apps.
- Geen cookies betekent niet automatisch dat er niets gemeld hoeft te worden. Vermeld de doorkliktelling in de privacyverklaring.
- Ledenrapportages bevatten alleen geaggregeerde aantallen.

## Lokaal ontwikkelen en testen

```
npm ci
npm test         # vereist een PostgreSQL op TEST_DATABASE_BASIS (standaard postgres://postgres@localhost:5433)
npm run build && npm start
```

API-specificatie: `GET /openapi.yaml`.
