# Klikrapport per ondernemer

Elke maandag 07:00 (Nederlandse tijd) per app één weekrapport: kliks per ondernemer over de vorige week (ma t/m zo), gesplitst in Nieuwtjes en gewone vermeldingen. Elke app schrijft naar een eigen Google Sheet.

## Onderdelen

| Onderdeel | Waar | Taak |
|---|---|---|
| `kern.cjs` | deze map | Rekenkern: paginastructuur, ondernemersregister, toewijzing van kliks aan plaatsingen, weektelling met controlesom. Tests: `node --test n8n/klikrapport/kern.test.cjs` |
| `nodes/*.js` | deze map | Broncode van de Code-nodes van de rapportworkflow |
| `bouw.cjs`, `bouw-rapport.cjs` | deze map | Maken de n8n-workflowcode in `uit/` |
| Kern (subworkflow) | n8n `g43FD1PMuajsaXt8` | Draait `kern.cjs` in n8n (acties `structuur` en `rapport`) |
| Paginastructuur bijhouden | n8n `5NAa3GTFL3gAOhqy` | Houdt per CMS-pagina bij welke meetlinks en banners erop staan en controleert dagelijks elke pagina (tabel `linktracking_structuur`). Broncode van de Code-nodes: `structuur/*.js` |
| Eén app en week (subworkflow) | n8n `wsMyAzA4AUS3wdV5` | Rekent één app en één week uit en schrijft naar het werkblad van die app |
| Maandag 07:00 | n8n `6T9PCaOsL2sC1hbZ` | Start beide apps voor de vorige week; ook de handmatige herstel- of proefrun |
| Nieuwtjes direct verwerken | n8n `BWVSC9SIfyo6cfJ1` | Geeft nieuwe Nieuwtjes van beide apps binnen circa 5 minuten meetlinks. Broncode van de Code-nodes: `nieuwtjes/*.js`, bouwen met `node nieuwtjes/bouw-nieuwtjes.cjs` |

## Werkbladen

| App | App-ID | Bestand |
|---|---|---|
| ZeistApp | `zeist` | `15r-cOODvJrNFD92VPhiODPDjeCnYa0HsDBEdbI767B4` |
| GooiseMerenApp | `gooisemeren` | `1PjwB4XEifk35wdmXfTbBLBXMI9HaDGlmxZBi7ujgHWM` |

De koppeling staat vast in `nodes/instellingen.js`. Het werkblad zelf noemt zijn app in `Instellingen!B1`. Wijkt dat af van de app waarvoor gerekend wordt, dan stopt de run met een foutmelding en wordt er niets geschreven.

Zichtbaar: `Weekrapport ondernemers` en `Overzicht ondernemer` (met pdf-link). Verborgen: `Weekdata`, `Kliks per plaatsing`, `Plaatsingen`, `Ondernemers`, `Koppelingen`, `Weken`, `Meetcontrole`, `Instellingen`.

## Regels

- **Bron van een klik** is de plaatsing waarop getikt is (pagina plus positie), niet de bestemming.
- **Eén berekening per app en week.** Een nieuwe run vervangt de rijen van die week; de regel in `Weken` komt als laatste.
- **Eén weekmail per app en week.** `Weken!P` (mail_verstuurd) legt dat vast. Een herstelrun mailt niet.
- **Controlesom.** Totaal = bots + dubbel + geldig, en geldig = toegewezen + niet toegewezen. Klopt dat niet, dan wordt er niets geschreven.
- **Verdachte dag.** Minstens 30 geldige kliks en minstens 3,5 keer het geschatte aantal unieke bezoekers. De week krijgt dan `volledig = nee` en een zichtbare opmerking.
- **Dekking.** Zie "Dekking per week": te veel pagina's zonder meetlinks geeft ook `volledig = nee`.
- **Weekverschil** alleen als de week ervoor in `Weken` staat met `volledig = ja`.
- **Eerste bruikbare week** staat in `Instellingen!B3`. Een eerdere week wordt geweigerd.
- **Testpagina's** (titel begint met `[TEST]`) tellen niet mee, tenzij `Instellingen!B4` op `ja` staat.

## Vertragingen bij Nieuwtjes

| Situatie | Uiterlijk verwerkt |
|---|---|
| Nieuw Nieuwtje | circa 5 minuten tussen 06:00 en 24:00 (directe route, zie hieronder). Vangnet: de uurronde (07:10 tot 22:10, daarna de wachtrij: circa 70 minuten) en de nachtronde |
| Gewijzigd binnen 48 uur na publicatie | circa 70 tot 90 minuten (controle elk uur om :25, 07 tot 22 uur) |
| Oudere wijziging (tot 14 dagen) | 24 uur (controle 04:25) |
| Structuur bijwerken na verwerking | 10 tot 20 minuten |
| Dagelijkse herstelcontrole Nieuwtjes | 04:00, kijkt 26 uur terug |
| Herstelcontrole alle pagina's | elke pagina ongeveer één keer per dag (20 tot 25 uur) |

## Nieuwtjes direct verwerken

Workflow `BWVSC9SIfyo6cfJ1`, elke 5 minuten van 06:03 tot 23:58 (minuten :03, :08, ...: zo valt een ronde nooit samen met de wachtrij op :20 en :50, de uurronde op :10 of de foutenlijst op :07).

1. Leest lijstpagina 1 van Nieuwtjes van beide apps (twee CMS-verzoeken per ronde).
2. Kandidaat is elk zichtbaar bericht dat korter dan 3 uur geleden is gepubliceerd. Vaste (sticky) pagina's, concepten, ingeplande berichten en testpagina's doen niet mee.
3. Zoekt elke kandidaat op in `linktracking_migratie`. Bestaat de rij al, dan gebeurt er niets (ook niet bij `wachtend`: dan is de wachtrij aan zet).
4. Nieuw bericht: rij toevoegen en meteen de subworkflow voor één pagina (`6reP2sta5W8X18O6`) aanroepen, met bellen en mailen meten aan.

- **Status tijdens het verwerken.** De nieuwe rij krijgt status `fout` met de tekst `Verwerking afgebroken: ...`; de subworkflow overschrijft dat met het echte resultaat. Zo pakt de wachtrij de pagina niet tegelijk op. Blijft de verwerking steken, dan staat de pagina op de foutenlijst als "Afgebroken" en zet de nachtronde haar terug in de wachtrij.
- **Opnieuw proberen.** Mislukt de directe verwerking (bijvoorbeeld een 429 of 502 van het CMS), dan probeert deze workflow het opnieuw: hooguit eens per 10 minuten en tot 60 minuten na publicatie. Fouten in de controle na opslaan worden nooit automatisch herhaald.
- **Lijst niet leesbaar.** De ronde slaat die app over en geeft geen foutmelding; de uurronde en de nachtronde melden een blijvende storing wel.
- **Wat blijft.** De eerste minuten na publicatie (tot de eerstvolgende ronde) hebben de links nog geen meetadres. Dat verdwijnt pas als de links al vóór publicatie worden omgezet, en dat kan nu niet: de verwerking slaat pagina's over die nog niet live staan.
- **Kosten.** 216 runs per dag, ruim 6.500 per maand. Is de n8n-bundel krap, zet het schema dan op elke 10 minuten (`3-53/10 6-23 * * *`).
- **Proefstand.** `PROEF = true` in de node Beslissen toont alleen wat er zou gebeuren. `node nieuwtjes/bouw-nieuwtjes.cjs --proef` bouwt die variant.
- De workflow "Nieuwtjes elk uur in de wachtrij" (`IulAHRRBzfSUus4p`) is niet gewijzigd en blijft als vangnet draaien.

## Herstelrun of proefrun

1. Open in n8n de workflow "Klikrapport per ondernemer (maandag 07:00)".
2. Zet in de node "Handmatige keuze" de app(s), de week (`2026-W49`) en `PROEF` (`true` rekent alleen, `false` schrijft).
3. Start met de handmatige trigger. Er gaat geen weekmail uit.
4. Zet `PROEF` daarna terug op `true`.

Na het samenvoegen van twee ondernemers in het register kloppen eerdere weken pas weer na een herstelrun van die weken.

## Linklijst

De rapportworkflow haalt alle links in één keer op via `/api/export/links` (vaste volgorde) en vraagt het aantal links van de app apart op. Zijn er minder links binnen dan dat aantal, dan stopt de run en wordt er niets geschreven. De gebladerde lijst `/api/links` is hiervoor niet geschikt: bij gelijke aanmaaktijd gaf bladeren dubbele en ontbrekende links.

## Paginacontrole (tabel `linktracking_structuur`)

De workflow "Paginastructuur bijhouden" draait elke 10 minuten en leest hoogstens 250 pagina's per ronde:

1. **Nieuw of net verwerkt** (`aantal = -1`): pagina's die de verwerking heeft aangeraakt of die nieuw gepubliceerd zijn.
2. **Herstelcontrole**: pagina's die langer dan 20 uur niet gelezen zijn (node "Lang niet gecontroleerd", hoogstens 100 per ronde). Zo wordt elke pagina van beide apps ongeveer één keer per dag opnieuw bekeken, gespreid over de dag.

| Kolom | Betekenis |
|---|---|
| `aantal` | `-1` nog lezen, `-2` lezen mislukt (elke nacht 04:00 opnieuw), `-3` pagina bestaat niet meer (404), `-4` geen toegang (403, adrespagina's van Welzijnsorganisaties en Business Connect), `0` of meer = aantal links |
| `status` | `klaar`, `niet_live`, `poging_N`, `niet_leesbaar`, `verdwenen`, `geen_toegang`, `niet_omgezet` |
| `reden` | Foutmelding van de laatste mislukte leesactie |
| `meetbaar`, `los` | Aantal meetbare links op de live pagina en hoeveel daarvan geen meetadres hebben |
| `ongemeten_sinds`, `hersteld_op` | Periode waarin de pagina meetbare links had maar geen enkele met meetadres |
| `sha_verwerkt`, `aangeboden_sha`, `aangeboden_op` | Paginaversie die de verwerking zag, en de versie die opnieuw is aangeboden |

Regels:

- Een mislukte leesactie laat de vorige structuur staan. Na vijf pogingen krijgt een nooit gelezen pagina `aantal = -2`.
- Handmatige trigger **"Herstel nu"** zet alle mislukte pagina's terug op "nog lezen".
- Het meetadres van een bel- of maillink staat in het attribuut `ping`. Wordt een pagina na de verwerking opnieuw opgeslagen via het CMS of de Pagina Wizard, dan kan dat attribuut wegvallen terwijl de weblinks hun meetadres houden. De controle telt zulke links in `los`.
- `CONTACT_METEN` in de node "Naar kern" volgt de instelling per app: bij `true` horen ook bel- en maillinks een meetadres te hebben. Bellen en mailen meten staat sinds 13-12-2026 ook voor GooiseMerenApp aan in de verwerking (workflow "Rubriek verwerken", node "Pagina verwerken"). Zet hier `gooisemeren: true` zodra alle GooiseMeren-pagina's daarna één keer verwerkt zijn; eerder zou de controle pagina's die nog in de wachtrij staan als ongemeten tellen.
- **Opnieuw aanbieden staat aan** sinds 13-12-2026 (`AANBIEDEN = true` in de node "Rijen", akkoord Martijn). De controle zet pagina's zonder meetlinks, en gewijzigde pagina's met nieuwe links zonder meetadres, één keer per paginaversie terug in de wachtrij van de verwerking (hoogstens 60 per ronde). Die herschrijft dan de live pagina. Staat de pagina 48 uur na het aanbieden nog steeds zonder meetlinks, dan krijgt ze de status `niet_omgezet` en telt ze niet meer mee in de dekking. Twee dagen, omdat de wachtrij rond de zondagse hercontrole ruim een dag kan achterlopen.
- De wachtrij verwerkt de nieuwste rijen eerst. Een oude pagina die opnieuw is aangeboden kan daardoor rond de zondagse hercontrole een dag of langer wachten. Moet het direct, gebruik dan de workflow "Pagina direct opnieuw verwerken" met de sleutels van die pagina's.
- Het CMS weigert verzoeken (429) als er te veel tegelijk komen. Draai "Pagina direct opnieuw verwerken" daarom niet tijdens een ronde van de wachtrij (zondag elke 5 minuten, doordeweeks op :20 en :50) en houd het bij enkele tientallen pagina's per run. Op 13-12-2026 kregen 12 pagina's zo een leesfout; er is dan niets geschreven en de nachtrun zet zulke fouten vanzelf terug in de wachtrij.
- De zondagse hercontrole ("Nieuwe pagina's zoeken") zet losse Nieuwtjes niet terug in de wachtrij, alleen vaste (sticky) pagina's en fouten. Voor GooiseMerenApp zijn de live Nieuwtjes daarom op 13-12-2026 eenmalig direct verwerkt met bellen en mailen meten aan.
- Welzijnsorganisaties en Business Connect van GooiseMerenApp: de CMS-lijst geeft een 403 (gezien op 13-12-2026, in de nachtrun en in een handmatige run). Die 42 pagina's komen daardoor niet terug in de wachtrij en staan in de paginacontrole als `geen_toegang`. Bellen en mailen meten gaat daar pas aan als de toegang is hersteld.

## Dekking per week

Het rapport telt per week de pagina's die (een deel van) die week meetbare links hadden maar geen enkele met meetadres. Bij 5 of meer pagina's én 2% of meer van de pagina's met meetbare links krijgt de week `volledig = nee` met een zichtbare opmerking. De pagina's staan per week in `Meetcontrole` (soort "Pagina zonder meetlinks"), de tellingen onder soort "Dekking". Oude meetlinks van eerdere paginaversies tellen niet als meetgat.
