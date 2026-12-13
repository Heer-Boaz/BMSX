# M19: overtredingscontroller, keepersprong en volgende grenzen

De native teamhost passeert nu de voormalige `cdf0`- en `1c7e6`-grenzen.
CDF0 voert zijn eerste oorspronkelijke interval uit en wacht werkelijk op
de actor-ready-helper. De keeper doorloopt zijn ready-jump, contact en
vervolgstaarten. De volgende onbekende ingangen blijven expliciete stops:

| Invoer vanaf reset | Laatste complete native update | Onvoltooide poging | Werkelijke stop |
|---|---:|---:|---|
| Masker0 | **6.836** | **6.837** | `16cfe`, slachtoffer `412cc8`, component2 |
| Masker8 | **13.131** | **13.132** | `14c26`, actor `4125c8`, component1 |

Een gestopte poging behoudt alle eerder uitgevoerde RAM-writes en events,
maar verhoogt de complete-updateteller niet. Vóór-poging- en boundarybytes
zijn daarom afzonderlijke inputs. Een latere API-aanvraag hervat een onbekende
body niet stilzwijgend. Historische M18-grenzen en rapporten blijven hieronder
als hun eigen bronstand herkenbaar.

## M19: echte CDF0-wait en registerstatus

Update6836 voltooit de eerder gestopte contact-/controllerprefix. De aanvaller
vraagt `6c` aan; de nieuwe globale taak vraagt `03` en `87` aan en komt bij
het oorspronkelijke ready-wachtpad `d3fe/d400`. Zij wacht één update met de
echte return naar `ce32`. De callback naar het slachtoffer wordt via zijn
eigen actor-slot verwerkt. In de volgende poging stopt dat actor-slot op
`16cfe`, voordat de matchtaak verdergaat. Er is dus **geen volledige native
CDF0-uitvoering** of kunstmatige voltooiing van de actor-/announcementgates.

De oorspronkelijke dispatcher `557c` levert bewezen D0.low=3. Alleen dat
woord krijgt de bekende status `mask=0000ffff`; andere onbekende native
matchregisters worden niet uit een inactieve goalcontext of een andere
opname ingevuld. De natuurlijke oorspronkelijke opname hieronder meet een
andere echte taskcontext en behoudt haar eigen bekende registers.

## M19: hoogte, schaduw en bodymetadata van de keeper

De oorspronkelijke prefix `1c7e6` leest de ROM-hoogte uit `227e6`, tekent
schaduw `3d5` op de grond en vervolgt via de gedeelde `1c82a`-body. Een
baloverlay is voorwaardelijk en gaat vóór de body. De hardwareprojectie
van overlay/body blijft de cache van de eerdere actorfrontdoor; de ground-
shadowprojectie is apart. De preview bewaart daarnaast de wereldcoördinaten
van haar geselecteerde renderverzoek; zij herprojecteert geen oorspronkelijke
hardwarecache als nieuwe CPU-uitvoering.

| Complete update | Vastgelegd native moment |
|---:|---|
| 12.571 | Eerste nieuwe spronginterval, tekenhoogte69, schaduw opnul, sound `6e` |
| 12.582 / 12.583 | Hoogte432; gevangen-baloverlay en onafhankelijke grondschaduw |
| 12.595 | Counter24 leest werkelijk headerwoord14; tekenmetadata bewaart14 en oudeXY, terwijl de latere staart actor-RAM naar hoogte0/nieuweXY schrijft; sound `74` |
| 12.596 | Het volgende interval gebruikt eigen grondmetadata, zonder de eerdere sprongschaduw |
| 13.131 | Laatste complete held8-update vóór onbekende spelerbody `14c26` |

De gerichte assetinventaris hergebruikt alle217 benodigde keeperrecords op
vijf bestaande pagina's:192 bodyvarianten,24 overlays en één schaduw.
Er zijn nul nieuwe canonieke IDs/PNG's en geen oude atlasmutaties.
Details en recepten staan in [m19-assets.md](m19-assets.md).

## Gericht M19-bewijs en overdracht

[De native hostcontrole](../build/pwrgoal/m19-host/validation.json) bevat
**3.251 checks**,649 API-calls en72.107 complete updates over haar scenario's,
resets en batches. Zij bindt562 compacte intervallen en beide afzonderlijke
terminalpogingen. De recorder maakt11 benoemde checkpoints, ongeveer2,774MB
lokaal; de bronbundel selecteert alleen vier actuele grensparen.

[De clientcontrole](../build/pwrgoal/m19-host/client-validation.json) bevat
**127 checks**,zes beelden en tien gedecodeerde PNG-pagina's. Zij voert de
echte clientcode uit, controleert crops/ankers, body-/overlay-/schaduwvolgorde
en de overgang tekenhoogte14 → volgendeupdate0. Sounds `6c,03,87` komen hier
uit de **complete** update6836; het oude M18-terminalbewijs blijft apart.
De WAV-selectie is getest, geen hoorbare mix. Alle zes nieuwe beelden zijn
ook werkelijk bekeken. FOUL/CARD-tilemaprendering blijft buiten deze preview.

De oorspronkelijke natuurlijke CDF0-opname staat volledig compact onder
`captures/m19-cdf0-compact/`: negen bestanden/430.150 bytes,313 intervallen,
626 samples en53 gemeten eventstacks. Echte gewone input bereikt `cdf0`
op framewoord1531 en het taakslot eindigt op `b18` bij16e9. In deze taskcontext
is D7=0 werkelijk gemeten. De corrected recorder bewaart echte callback-
en taakargumenten, geen afgeleide registervervanging. De CDF0-validator
vergelijkt deze313 intervallen eenmaal, met geordende externe events,
registers, stack en zes expliciete logica-regio's. Dit is niet een claim
van complete RAM-vergelijking voor alle oorspronkelijke frames.

De gerichte keeper- en CDF0-suitetotalen staan in hun eigen rapporten en
`evidence/summary.json`; client-/asset-/nativechecks worden daar niet als
extra oorspronkelijke-instructiegevallen bij opgeteld. De bronstand uit de
geleverde M18-ZIP is vóór M19 gearchiveerd onder
`reference/native-m18-boundaries/`, met168 bronidentiteiten en hergebruik van
146 reeds identieke archiefbronnen. De actuele kleine bewijs-/inputselectie
staat in `evidence/inputs.json`.

```bash
python3 scripts/capture_native_m19_boundaries.py --out build/rebuilt-captures/native-m19
```

Gebruik een nieuwe lege map en de bestaande omgeving. Er is voor M19 geen
nieuwe schone installatie of volledige oude matrix nodig om deze gerichte
uitbreiding te beoordelen.

## Historische M18-aansluiting: nabijheidscontact en FE08

**De rest van deze sectie beschrijft de M18-bronstand en toenmalige stops.**
De actuele M19-grenzen staan hierboven; oude cijfers en onvoltooide pogingen
worden niet naar de nieuwe code omgelabeld.

De native teamproef sluit nu de nabijheidsactie `16142` en scorer `fe08` aan.
De neutrale route bereikt via werkelijk contact de nog ontbrekende
matchcontroller `cdf0`. De held8-route voltooit FE08, de terugkeerformatie en
een volgende aftrap, en bereikt daarna een nieuwe keepergrens. De eerdere
scorerketens, acties en initialisatie blijven behouden.

| Invoer vanaf reset | Laatste complete native update | Onvoltooide poging | Werkelijke stop en tellers |
|---|---:|---:|---|
| Geen toetsen, masker 0 | **6.835** | **6.836** | `cdf0`, component 4, globale matchtaak zonder actoradres; score 0–2, 22 vrijgaven, 19 contacten, 80 selectiewissels en drie voltooide aftrappen. |
| Rechts aangehouden, masker 8 | **12.570** | **12.571** | `1c7e6`, actor `412dc8`, component 3; score 0–2, 44 vrijgaven, 43 contacten, 267 selectiewissels en drie voltooide aftrappen. |

De teller stijgt alleen na een volledig uitgevoerde update. De eerste
onvoltooide poging behoudt alle al uitgevoerde writes, callbacks en
gebeurtenissen. Bij de twee M18-grenzen zijn respectievelijk 143 en 113
RAM-bytes veranderd ten opzichte van vóór die poging. Verdere aanvragen
bevriezen de persistente toestand; er is geen rollback. De begin- en
boundarysnapshot zijn daarom afzonderlijke onderzoeksinputs.

## Nabijheidsactie en overtredingsroute

De exacte M17-prefix na 6.827 updates is behouden. Actor `412ec8` komt uit de
verdedigingsstrategie `315ba`: de echte caller `3163e` roept `30336` aan,
die via zijn indirecte JSR `16142` selecteert. De host bewaart het geneste
retour `3035e → 31644`; de andere twee ondersteunde AI-callers behouden
`313c8` en `31496`. Een normale body-RTS mag dus geen extra actorreset of
wachttick introduceren. De afzonderlijke menselijke `14db8 → 16142`-route
met haar eigen middendoorloop blijft nog niet aangesloten.

De eerste native pose wordt op update 6.828 getekend. Pose 0 duurt drie
intervallen, pose 1 vier; pose 2 verschijnt op 6.835. De contacttest volgt
pas ná die oorspronkelijke yield. Tijdens poging 6.836 wijst het echte contact
naar slachtoffer `412cc8`, schrijft actor+a6/+96, vraagt de geregistreerde
slachtoffercallback aan en accepteert de foul-route `7d98`. Daarna staan
matchstate 3, task-21-wake en geluid `6c` vast. De latere matchdispatch `557c`
bereikt `cdf0` en stopt expliciet.

**De neutrale native proef voltooit `16142` dus nog niet.** Zij bewijst acht
tekenintervallen en de contact/foul-route tot die stop. De oorspronkelijke
volledige body, idle-staart en geneste returns zijn afzonderlijk tegen
MC68020-instructies vergeleken; de native stop mag niet als een voltooide
hostreturn worden geteld. Zie [near-action.md](near-action.md) en
[next-m18-foul.md](next-m18-foul.md).

Een callback wordt geconsumeerd en voor het ontvangende actor-slot klaargezet,
niet vanuit de aanvallende actor recursief uitgevoerd. Het slachtoffer heeft
in deze poging zijn slot al gehad. De globale matchtaak komt later in de
update; daardoor zijn de contact- en geluidswrites al aanwezig wanneer zij
bij `cdf0` stopt.

## FE08, gedeelde afsluiting en echte terugkeer

De held8-prefix op 11.107 complete updates is eveneens exact behouden.
De actie begint op 11.108 met benaderen en op 11.321 met afremmen. Het werkelijk
gekozen programma is `fdba`:

| Onderdeel | Native updates | Resultaat |
|---|---|---|
| Eerste beeldfamilie | 11.352–11.519 | 168 body-aanvragen via `fe6a`, tien `fe9c`-callbacks met geluid `86` |
| Afsluiting via `feb6/fcd4` | 11.520–11.598 | 79 body-aanvragen; geluid `89` op 11.539 via `fd40` |
| Formatie | Vanaf 11.599 | Gedeelde staart begint in hetzelfde interval; geen verzonnen extra yield |
| Echte reset en AI | 11.782 | `14ba8` en normale AI volgen in hetzelfde actor-slot |
| Volgende aftrap voltooid | 11.967 | Derde aftrap voltooid; normaal spel hervat |
| Volgende nog onbekende keeperactie | Poging 12.571 | Stop `1c7e6` bij actor `412dc8` |

De programma-offsets zijn relatief aan het adres van hun eigen WORD.
`goal.sequence` bewaart de fysieke posecursor A3 en `goal.table` callback A4.
D6 wordt bij `fe3e` volledig als programmacursor geïnitialiseerd en blijft
in `goal.d6` behouden; het wordt tijdens deze bodyfase geen loopposeadapter.
`feb6` verwijdert het werkelijke callbackretouradres vóór de sprong naar
de gedeelde lus. Inkomende onbekende fixturestatus wordt niet alleen door
het selecteren van FE08 bekend verklaard. Zie [scorer-fe08.md](scorer-fe08.md).

Beide nieuwe beeldroutes gebruiken grondprojectie en één bodylaag, zonder
extra shadow of overlay. Bij `16142` is de opgeslagen actorhoogte 1 geen
tekenhoogte. Alle drie verschillende nabijheidsfamilies en de twee FE08-families
zijn uit de ROM geëxporteerd: 32 nieuwe ID's en 192 records, met behoud van
alle 23.816 bestaande records en 25 PNG-pagina's. De vaste volledige-veldweergave
gebruikt LOD 2; `4730` en onbekende/clipped D4-cachewaarden blijven expliciete
presentatiegrenzen. De export en review staan in [m18-assets.md](m18-assets.md).

## Gericht M18-bewijs en overdracht

[De native hostcontrole](../build/pwrgoal/m18-host/validation.json) bevat
**7.189 checks**, 683 compacte intervallen en 68.775 uitgevoerde updates over
de verschillende scenarioherhalingen, batches en resets. Zij vergelijkt de
exacte M17-prefixen, volledige benoemde RAM/snapshots, nieuwe continuations,
getypeerde ROM-poses, registerstatus, geluiden en expliciete terminalpogingen.
Batchgrootten 1 en 8 leveren dezelfde persistente toestand; drie resets
vertrekken uit actieve nieuwe fasen. Geen van deze native updates wordt
als extra oorspronkelijke-instructiecase geteld.

[De clientcontrole](../build/pwrgoal/m18-host/client-validation.json) voert
de echte renderer uit voor zes native momenten: **82 checks en tien werkelijk
gedecodeerde PNG-pagina's**. Zij controleert crop, renderwoord, ankers,
grondhoogte en afwezige extra lagen. Geluid `86` en `89` komt uit voltooide
native intervallen. `6c` komt expliciet uit `terminal_attempt.row` van poging
6.836, bevestigd door de boundarysnapshot; die poging blijft onvoltooid.
Alle drie aanvragen kiezen via de echte `audition`-functie een geldige WAV.
Dit is een DOM/native-canvascontrole, geen browser-engine- of hoorbare mixtest.

De onafhankelijke natuurlijke FE08-opname staat in
`captures/m18-fe08-compact/`: negen bestanden, samen 467.562 bytes, met exact
begin-/eind-RAM en 1.016 gehashte samples over 508 MAME-intervallen. Zij hoort
bij actor `412fc8` en framewoord `117e → 1379`; dit is een andere beginsituatie
dan de native held8-proef. De 508 natuurlijke vergelijkingen zijn al opgenomen
in de FE08-suite en worden niet daarnaast opnieuw geteld. Voor `16142` wordt
geen natuurlijke MAME-opname geclaimd.

De recorder bij deze historische M18-bronstand kon de overige benoemde checkpoints en compacte native
traces opnieuw maken:

```bash
python3 scripts/capture_native_m18_boundaries.py --out build/rebuilt-captures/native-m18
```

Gebruik een nieuwe lege map en de bestaande asset/toolomgeving. Het pakket
behoudt vier M18-grensparen, de historische M16-/M17-paren, de kleine originele
rapporten en de volledige compacte natuurlijke FE08-invoer. Exacte selectie
staat in `evidence/inputs.json`; het pakketreceipt bepaalt de afleveromvang.

## Historische M17-aansluiting: twee scorerketens

De onderstaande M17-tijdlijn en toenmalige grenzen blijven historische
referentie. De historische M18-grenzen staan hierboven; actuele M19-informatie staat aan het begin.

De native teamproef voert nu ook de twee eerder bereikte scoreracties
`10296` en `10118` uit. Zij lopen vanuit echte selectie en natuurlijke native
invoer via hun animaties, callbacks en gedeelde staarten door naar formatie
en volgende aftrap. De publieke C-ABI is ongewijzigd.

| Invoer vanaf reset | Laatste complete native update | Nog externe routine | Stand en tellers |
|---|---:|---|---|
| Geen toetsen, masker0 | **6827** | `16142`, actor `412ec8`, component6 | Score0–2;22 vrijgaven,19 contacten,80 selectiewissels;3 aftrappen compleet. |
| Rechts aangehouden, masker8 | **11107** | `fe08`, actor `412ec8`, component4 | Score0–2;42 vrijgaven,41 contacten,248 selectiewissels;2 aftrappen compleet. |

`16142` komt uit de verdedigende AI. De achtergebleven goalcontext is daar
inactief en voltooid; haar registers zijn geen actuele CPU-input. `fe08`
heeft wel actieve scorercontext, met gekozen A3-adapter en expliciet onbekende
inkomende D6-status. Zie [next-m17-boundaries.md](next-m17-boundaries.md).
De eerste onbekende poging kan eerdere slots uitvoeren zonder de teller te
verhogen. Er is geen rollback; verdere aanvragen bevriezen persistente state.

### Geïntegreerde M17-contracten

De oude volledige M16-RAM-prefixen en gedeelde publieke JSON op5526/8741 zijn
bytegelijk gebleven. De eerdere officiële reacties, frontbalacties, keepers,
goal/result/camera- en aftrapketens blijven dus onderdeel van dezelfde uitvoer.

- `10296`: benadering5527, align5604,285 overlayintervallen5607–5891,
  drie rondes met eerste tellerdecrement vóór het eerste beeld. Body en
  `dad4`-overlay blijven apart. Facingherstel en40 gedeelde walkupdates
  volgen5892–5931; formatie5932, echte `14ba8`/AI6055, aftrap compleet6279.
- `10118`: benadering8742,162 bodyintervallen8942–9103 uit het LONG-programma.
  Echte callback-JSRs voegen geen yield toe. Lichaamhoogte piekt255 op9057;
  geluid89 volgt9058, landing/geluid74 volgt9074. De grondschaduw blijft apart.
  Directe formatiestaart9104, echte AI9285, volgende aftrap compleet9469.
- De host publiceert `render.height` uit de werkelijke D4-hoogte. Bij fase nul
  kan actor+0a zijn oudere waarde behouden; deze specifieke tak is in de
  oorspronkelijke routineoracle getest en blijft correct in de rendereradapter.
- Een body met tabel100ae volgt pas na de oorspronkelijke D6-initialisatie.
  Alleen die concrete body of een echte walkhelper maakt de live-D6-status
  bekend. De M17-selector bewaart de actie-A3 na `f5c8 ADDA.W`; historische
  M16-contexten met f470/f474 blijven ongewijzigd.

### Gericht M17-bewijs en reproduceerbaarheid

`scripts/validate_m17_host.py` slaagt voor **16.109 controles**: alle1.073
compacte intervallen, de twee volledige oude prefixes, ROM-timed poses,
sounds, laagankers, echte returns/aftrappen, batch1/8 met geordende geluiden,
alle persistente RAM/video/JSON/contexten en vier resets tijdens nieuwe acties.
De tracevalidator eist exact de volledige chronologische ticklijst en schema;
ontbrekende of dubbele rijen kunnen het gerapporteerde totaal niet verkleinen.

`scripts/validate_m17_client.cjs` voert de echte rendercode uit op nativecanvas
met de source-bound snapshots:85 checks/tien frames/negen gedecodeerde PNG-pagina's.
Hij controleert exacte crops, ankers, hoogte, overlayoffset, shadow/bodyvolgorde
en de89/74-WAV-aanvragen. De PNG-pixels worden vóór de bewijsframe afgewacht.
Dit is een DOM-harnas, geen browserengine- of hoorbare audiotest.

De recorder `scripts/capture_native_m17_boundaries.py` maakt dertig benoemde
checkpoints en twee compacte traces, ongeveer5,25 MB samen. De toenmalige M17-bronZIP bewaarde
alleen de vier M17-grensparen en de vier ongewijzigde M16-paren. M18 behoudt
deze historische selectie en voegt zijn eigen vier grensparen toe. Nieuwe
opnamen krijgen een nieuwe outputmap. De volledige kleine toenmalige host- en
clientrapporten worden bewaard; grote historische tracearrays blijven weg.
Geen nativecheck wordt als oorspronkelijke instructievergelijking geteld.

## Historische M16-teamhost en eerder aangesloten routes

Het onderstaande beschrijft de M16-implementatie en haar toenmalige grenzen.
De actuele M19-grenzen en afzonderlijke M18-/M17-geschiedenis staan hierboven. Historische
rapportlinks kunnen alleen als attestatie in de kleine bronbundle aanwezig zijn.


> **Bronpakket:** grote afgeleide uitvoer en volledige historische rapporten/captures
> zijn niet allemaal meegeleverd. Hun identiteit en bronbindingen staan in
> [het compacte bewijsregister](../evidence/index.json). Zie
> [rebuild-from-rom.md](rebuild-from-rom.md) en [resume-evidence.md](resume-evidence.md)
> voor automatisch opbouwen en de vereisten van volledige bewijsherhaling.

De native teamproef voert nu ook de frontgerichte balacties
`0x31810/31818/319CE/319D6` en beide officialreacties `0x71EA/738A` uit.
De twee vaste invoerscenario's bereiken daardoor nieuwe, precies vastgelegde
scorervarianten. De host gebruikt vertaalde C-routines, eigen expliciete
continuations en de oorspronkelijke ROM-tabellen. Hij voert geen verborgen
MC68020-emulator uit en gebruikt geen latere captureframes als wedstrijdscript.

| Invoer vanaf reset | Laatste complete update | Nieuw extern vervolg | Stand en tellers bij die poging |
|---|---:|---|---|
| Geen toetsen, masker 0 | **5526** | `0x10296`, actor `0x412EC8` | Score 0–2; 18 veldspelervrijgaven, 14 contacten, 66 selectiewijzigingen |
| Rechts aangehouden, masker 8 | **8741** | `0x10118`, actor `0x412EC8` | Score 0–1; 34 veldspelervrijgaven, 33 contacten, 200 selectiewijzigingen |

Deze gegevens komen uit de [toenmalige brongebonden fixtures](../captures/native-m16-boundaries/run.json)
en [gerichte native controle](../build/pwrgoal/m16-host/validation.json).
De teller stijgt alleen na een volledig uitgevoerde update. De onbekende
poging kan al eerdere taakslots hebben uitgevoerd: bij de twee nieuwe grenzen
veranderen respectievelijk 40 en 39 RAM-bytes. Daarna blijven extra aanvragen
bevroren; er wordt geen rollback van de gedeeltelijke poging geclaimd.

De volledige eerdere tijdlijnen, inclusief oorspronkelijke M15-cijfers,
blijven beschikbaar in de [bewaarde M15-versie](../reference/plans/m15/docs/team-host.md).
De [exacte M15-bronnen, invoer en receipts](../reference/native-m15-boundaries/README.md)
zijn historisch bewijs. De huidige documenten presenteren die oude stops
niet meer als actuele grenzen.

## Nieuwe samenhangende routes

Zonder toetsen is de eerdere goal-/resultaat-/aftrapketen behouden: score
0–1 op 2535, tweede aftrap voltooid op 3498, daarna keeperstate5, echte
balvrijgave op 4130 en normale keeper op 4209. De volledige RAM en gedeelde
publieke snapshot op 4277 zijn gelijk aan M15. Op **4278** verbruikt de
geregistreerde official zijn callback en begint `0x738A`. De spin gaat op
4319 over in de sprong, landing volgt op 4335, herstel op 4515 en herregistratie
van `0x70E0` op 4546. Op **4552** loopt de echte gedeelde staart `0x6FA8`
door naar de normale official in hetzelfde taakslot. Na verder spel ontstaat
een tweede goal; de scorer bereikt de nieuwe `0x10296`-grens.

Met masker 8 zijn de eerdere keeperstate6-keten, de bewegende veldactie
`0x32722` en haar echte return op 2829 behouden. De volledige RAM en gedeelde
publieke snapshot op **5088** zijn gelijk aan M15. Frontactie `0x31810`
voor actor `0x4132C8` tekent 37 keer op 5089–5125. Claim gebeurt op **5103**,
de extra schotpose op 5107 en de ongecurveerde vrijgave met geluid `0x69`
op **5108**. De werkelijke RTS en geneste caller hervatten AI op **5126**.
Later loopt officialreactie `0x71EA` gedurende 7549–7807; herregistratie komt
op 7802 en normale uitvoering op **7808**. De eerste goal in dit scenario
leidt uiteindelijk tot de nieuwe scorervariant `0x10118`.

[front-ball.md](front-ball.md) en [official-contact.md](official-contact.md)
beschrijven de volledige oorspronkelijke routes, arithmetic, beeld-/geluidstiming,
code/data-bereiken en zelfstandige MAME-opnamen. De andere eerder aangesloten
routes blijven uitgewerkt in [keeper-route.md](keeper-route.md),
[field-action.md](field-action.md), [keeper-state6.md](keeper-state6.md),
[high-ball.md](high-ball.md) en [goal-host.md](goal-host.md).

## Beginstate en daadwerkelijke taakvolgorde

De basis is `scenario-player-right-early-001/frame-002580-workram.bin`.
De host bewaart 22 oorspronkelijke actorrecords, statistieken, teams,
cameracoëfficiënten en de 58-byte keepercontexten op `0x40A73C/0x40BF3C`.
Scenarioreset wist eerdere acties, callbackverzoeken, controllerbindingen en
score, en voert spelerreset `0x14BA8` en formatiehelper `0x2D662` uit.
Team 0 heeft controllermasker 1, team 1 masker 0. Matchstate 1 en aftrapzijde
`FF` geven team 1 de aftrap.

Actor `0x412EC8` krijgt de echte actie14-dispatch via `0x168D6` naar
`0x106BE`, registreert `0x10748` en begint de aftrapcoroutine. De oorspronkelijke
doelkeuze zoekt zijn teamgenoot; de host kiest geen vervangende ontvanger.
Deze opstelling is een native scenarioinitialisatie, geen hervatting van een
volledige originele opgeslagen wedstrijd.

De gemeten volgorde uit [runtime-order-002](../captures/runtime-order-002/run.json)
is:

1. Team 0-selector, taak-ID `0x20`.
2. Tien veldspelers van team 0, daarna hun keeper.
3. Team 1-selector, eveneens ID `0x20`, in een ander taakslot.
4. Tien veldspelers van team 1, daarna hun keeper.
5. Baltaak `0x1F`: fysica, actorrelaties, contact, veldgrenzen en doelrelaties.

De [natuurlijke corneropname](../captures/restart-corner-order-001/run.json)
legt de relevante taken na de bal vast: de bestaande aankondigingsflow,
monitorworker `0xE438`, dan matchtaak `0x21`. De richtingsworker `0x1091A`
hergebruikt later het vrijgekomen aankondigingsslot. Vanaf een goal komen
de camera-, official-, resultaat- en workerposities uit de afzonderlijke
[goal-taakvolgorde](goal-task-order.md); [goal-host.md](goal-host.md) beschrijft
de native aansluiting daarvan.

Callbacks veranderen het vervolg van een echte actor of geregistreerde taak.
Een al gepasseerd slot reageert pas in de volgende update; een later slot kan
nog dezelfde update uitvoeren. De host sorteert niet simpelweg op taak-ID en
roept resultcores niet recursief vanuit callbacks aan. Een niet-geaccepteerd
verzoek blijft ook als zodanig zichtbaar. Dit contract is gebaseerd op de
bereikte originele taken; de algemene taakallocator en volledige scheduler
zijn nog afzonderlijk reconstructiewerk.

## Actievervolgen en aanroepers

Iedere actor heeft zijn eigen opslag voor menselijke besturing, AI,
balontvangst, aftrap, keeperstatus, corner en de gereconstrueerde contact-/
balacties. De oorspronkelijke RAM-velden, live registerwoorden en echte
caller bepalen hoe een voltooide actie verdergaat. Een universele reset of
extra wachttick na een actie zou de wedstrijdlogica veranderen.

Bij de nieuwe `0x31810`-uitvoering zijn de originele retouradressen
`0x2FC2E`, `0x3125C`, `0x2F7B0`. De geneste aanvalstaart schrijft
`actor+0x28=FFFFFF00` en `+0xC2=FFFF` en hervat `0x2F77E`. Hij roept geen
choice-reset aan. De buitenste selectorroute is anders: het echte retouradres
is `0x2F798`, gevolgd door NOP/BNE naar de aanroep van `0x2F98A`.
Beide contracten zijn apart tegen de oorspronkelijke instructies vergeleken.

De officialreactie eindigt met een sprong naar gedeelde staart `0x6FA8`,
geen RTS. De native aansluiting publiceert voorafgaande events en voert de
bestaande normale officialcode nog in hetzelfde slot uit. Herregistratie van
`0x70E0` gebeurt al tijdens de laatste zes herstelbeelden; die oorspronkelijke
onderbreekbaarheid blijft behouden.

## Projectie en afzonderlijke beeldlagen

De logica gebruikt oorspronkelijke projectiecoëfficiënten, rijschalen,
hoogtecorrecties en clipafhankelijke cachewrites. De veldweergave heeft een
vaste, bredere camera en detailstand 2. Voor een beeldkandidaat mag zij de clip
openen; zij verandert daarmee niet de echte logische projectiecache of
beslissingsinvoer.

Body, overlay en grondschaduw bewaren ieder hun eigen renderanker. Actorhoogte
kan al zijn gewijzigd terwijl een eerder aangevraagd bodybeeld nog zijn oude
hoogte gebruikt. De keeperpresentatie kan een afzonderlijke RAM-kopie met
geopende projectieclip raadplegen: alleen beeld-ID en renderwoord worden
gebruikt, overige effecten worden weggegooid. Er komt geen extra game-update
of write in de levende RAM bij.

De nieuwe frontactie gebruikt `0x31C1A/0x31C32` en de bodyhelpers
`0x179D0/0x179C4`. Haar grondschaduw wordt onafhankelijk aangevraagd, ook
wanneer de echte bodyclip afwijst. De official heeft eveneens een aparte
luchtbody en grondschaduw; de alternatieve `0x74C4`-route kan een tweede
bodylaag op hetzelfde grondanker aanvragen. De C-events bewaren alle
originele aanvragen. De vereenvoudigde atlaspreview bewaart de laatst
gevraagde body-/overlay-/schaduwbeelden en reconstrueert nog niet de volledige
F3-renderqueue.

Overlayoffsets zijn oorspronkelijke pixels vóór screenflip. De atlassen
hebben `screen_flip=true`; de client trekt beide offsets van het bodyanker af
voordat zij schaalt. Cornerindicatoren zijn zelfstandige grondpunten vóór de
actorlagen, geen bodyoverlay of door de client berekende richtlijn.

## Publieke snapshotcontracten

De interfaces in [team_host.inc](../preview/team_host.inc),
[team_goal_host.inc](../preview/team_goal_host.inc) en
[play_pilot.py](../scripts/play_pilot.py) zijn read-only. Zij veranderen geen
animatietellers, spelerkeuze of game-RAM.

| API | Omvang en betekenis |
|---|---|
| `powergoal_demo_snapshot` | 49 int32-waarden; volgt in teammodus de werkelijk geselecteerde speler. |
| `powergoal_demo_team_snapshot` | 404 int32: acht kopwaarden en 22 rijen van 18 waarden. |
| `powergoal_demo_shadow_snapshot` | 69 int32: 23 tripels voor geïsoleerde keeper en 22 rosteractors; schaduw-ID, signed wereld-X/Y. |
| `powergoal_demo_restart_snapshot` | 212 int32: twintig kopwaarden en maximaal 48 zelfstandige richtingspunten. |
| `powergoal_demo_goal_snapshot` | 208 int32; doelpuntstatus, official, resultaatworkers en acht woorden per rosteractor. |
| `powergoal_demo_camera_snapshot` | 32 int32; geïmporteerde camerastatus, projectieparameters, taak36 en counters. |
| `powergoal_demo_official_layers_snapshot` | **8 int32**, nieuw in M16; afzonderlijke officialoverlay en grondschaduw. |
| `powergoal_demo_goal_context(actor, out)` | **20 uint32**, nieuw in M16; expliciet getransporteerde native goalstate van één rosteractor of official. |
| `powergoal_demo_near_context(actor, out)` | **16 uint32**, nieuw in M18; read-only nabijheidscontinuation, werkelijk opgeslagen callerreturns en D7-known-mask. De bestaande buffers zijn niet vergroot. |

De rosterkop bevat ingeschakeld, aftrap actief, voltooide aftrappen,
geselecteerd adres, slotindex (`-1` bij geen binding), externe actor,
selectiewijzigingen en actor-aantal.

| Rijoffset | Rosterwaarde |
|---:|---|
| 0–2 | Actoradres, teamzijde, lokale actorindex |
| 3–4 | Body graphic-ID en volledig renderwoord |
| 5–7 | Actuele wereld-X/Y/hoogte |
| 8–10 | Afzonderlijk wereldanker van het beeld |
| 11–14 | Overlay-ID (`-1` indien afwezig), renderwoord, ruwe pixel-X/Y-offset |
| 15 | Fase: 0 AI, 1 mens, 2 ontvangst, 3 aftrap, 4 keeper, 5 extern, 6 staande luchtbalactie, 7 grondduel, 8 slachtofferreactie, 9 contactsprong, 10 corner, 11 hoge-balactie, 12 goal/formatie, 13 bewegende veldactie, **14 frontgerichte balactie, 15 nabijheidsactie** |
| 16–17 | Signed controllerindex en oorspronkelijke menselijke actorvlag |

Het official-layerbuffer bevat achtereenvolgens overlay-ID, renderwoord,
pixeloffset X/Y, schaduw-ID, grond-X/Y en een gereserveerd nulwoord. De schaduw
heeft renderwoord en hoogte nul. De nieuwe API behoudt de bestaande
208-waardeninterface zonder uitbreiding buiten haar buffer.

| Contextindex | Native waarde |
|---:|---|
| 0–2 | Gevraagde actor, goalstate actief, entry |
| 3–4 | `sequence` en `table` |
| 5–8 | Bewaarde D5, D6, D7 en variant |
| 9–13 | Return-diepte en vier native `return_pc`-velden |
| 14–17 | Finished, wachtwaarde, pending callback, geregistreerde callback |
| 18–19 | Apart bijgehouden live D6-woord en known-status |

Dit is **native coroutineopslag**, geen ongefilterde dump van een echte CPU.
Bij de historische M16 `0xF570`-grenzen bewaarde `sequence` nog `0xF470/0xF474`, het
adres van het displacementwoord. De oorspronkelijke `ADDA.W` zou A3 daarna
naar `0x10118/0x10296` verplaatsen. Een onbekende actor of niet-teammodus
geeft twintig nulwoorden. De [nieuwe vervolgcontext](next-scorer-context.md)
verbindt de concrete dumps met deze assemblybetekenis.

Voor de M18-nabijheidscontext gelden de volgende afzonderlijke velden:

| Contextindex | Native waarde |
|---|---|
| 0–3 | Actor, actie actief, ingang, volgende continuation |
| 4–5 | Pose- en tellercursor |
| 6–8 | D6, D7, expliciet `d7_known_mask` |
| 9–10 | Binnenste `3035e` en werkelijk bewaarde buitenste callerreturn |
| 11–13 | Finished, apart live D6-woord, diens known-status |
| 14–15 | Geregistreerde callback en native fase |

Na de oorspronkelijke MOVE.W is alleen D7.low bekend; D7.high houdt zijn
onbekendheidsmasker. Een inactieve oude goal- of near-context is historische
coroutineopslag en wordt geen inkomende CPU-context voor een nieuwe actie.
De veldomvang is met canaries gecontroleerd. De nog niet volledig
geëmuleerde D4/projectiecache wordt niet als gemeten CPU-register voorgesteld.

## Historisch M16-controlebewijs en resterend werk

De [M16-hostsuite](../build/pwrgoal/m16-host/validation.json) slaagt voor
**31.230 controles**, met 5.536 publieke advancecalls en 47.811 uitgevoerde
updates. Zij vergelijkt alle 37 frontactietekenupdates, 274 officialupdates in
de neutrale route en 259 in held8, inclusief echte callerreturns, claim,
geluid, callbackregistratie, body en grondschaduw. Beide volledige nieuwe
scenariovensters hebben geen ontbrekende-assetmelding.

Daarnaast worden beide exacte M15-prefixen gecontroleerd, evenals de
historische 83 bronbestanden, dertien invoerbestanden, vijf receipts en 36
oude fixturebestanden. Het nieuwe bewijs heeft 26 meetpunten met 52
RAM-/JSON-bestanden. Batchgrootten 1 en 8 leveren dezelfde persistente JSON,
128 KiB RAM, 3 MiB video en publieke contexten. Canaries bewaken de twee
nieuwe buffers; vier resets vertrekken uit actieve front-/officialfasen en
vergelijken een verse teamstart plus de eerste veertig aftrapupdates.
De per-API geaggregeerde geluiden zijn alleen bij de persistente
batchvergelijking apart behandeld; de relevante geluidsmomenten zijn per
update gecontroleerd.

De uitgebreide [native suite](../build/pwrgoal/native-preview/validation.json),
[team-oracle](../build/pwrgoal/team-host/validation.json) en
[client/canvascontrole](../build/pwrgoal/native-preview/client-validation.json)
behouden hun eigen scope. Native scenario's voegen geen nieuwe
MC68020-equivalentiegevallen toe en zijn geen volledige oorspronkelijke
schedulerreplay. Voor deze uitbreiding zijn geen nieuwe schone installatie
of volledige archive-restoretests uitgevoerd.

Die toenmalige volgende acties `0x10296/0x10118` zijn in M17 aangesloten; andere invoer kan
andere open routines bereiken. Het algemene taakprogramma, resterende
scorervarianten, overige hervattingen/keepers, volledige supershots,
F3-schermopbouw en zelfstandige audio-CPU blijven werk. De volledige
bron-, assembly- en bewijsstructuur staat in de ZIP; voortzetting gebruikt
[CONTINUE-HERE.md](../CONTINUE-HERE.md) en [next-steps.md](next-steps.md).
