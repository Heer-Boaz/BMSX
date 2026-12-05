# Volledige reconstructie van Power Goal

## Doel

Het doel is een zelfstandige, begrijpelijke implementatie van **Taito Power Goal
2.5O**, met de oorspronkelijke spelregels, besturing, AI, animaties, muziek en
geluidseffecten. De aangeleverde ROM is de referentie voor gedrag en content.
MAME levert uitvoerbewijs en vergelijkingsmateriaal. De uiteindelijke
spelimplementatie voert gereconstrueerde logica uit en heeft geen originele
68020-instructiestroom nodig om de wedstrijd te spelen.

Dit document beschrijft het gehele doel. De actuele bewijsbestanden bepalen
wat al is aangetoond; een voornemen in dit document is geen voltooid resultaat.

## Actuele stand: M19

De zelfstandige kern telt **37 C-modules**. CDF0 en de keeper-ready-jump
`1c7e6` zijn toegevoegd met originele MC68020-assembly, opcodebytes,
ROM-tabellen en callercontracten rechtstreeks aan de C-code gekoppeld.
De complete spelreconstructie blijft het doel; deze mijlpaal voltooit niet
alle spelersreacties, wedstrijdregels, supershots of presentatie.

CDF0 heeft 2873 vergelijkingcases: 2560 gericht met originele instructies en
313 uit een complete natuurlijke oorspronkelijke taak. Zestien onafhankelijke
injected MAME-intervallen bevestigen de oracle en tellen niet opnieuw.
De keeper-ready-jump heeft 2350 gerichte cases, inclusief de hoogte 14-lezing
bij counter 24, grondschaduw, optionele overlay en gedeelde contactstaarten.
De ledger kiest **48 suites/648.485 vastgelegde gevallen**. Historische
uitvoering en nieuwe bronhashcontrole blijven verschillende bewijssoorten.

| Invoer vanaf reset | Laatste complete update | Eerste gestopte poging | Nog externe routine | Context |
|---|---:|---:|---|---|
| Masker0 | **6836** |6837| **`16cfe`** | Slachtoffer `412cc8`, component2 |
| Masker8 | **13131** |13132| **`14c26`** | Menselijke speler `4125c8`, component1 |

De exacte M18-prefixen zijn behouden. De native neutrale run voltooit alleen
het eerste CDF0-interval en wacht in de echte actor-ready-helper. Een volgende
slachtofferbody stopt vóór de globale taak hervat. De geïsoleerde CDF0-port
en natuurlijke MAME-opname zijn volledig vergeleken; dit is geen complete
native CDF0-scenarioverklaring. D458 en penalty10e50 blijven externe grenzen.
Dispatch557c bewijst D0.low=3; allocator D4 en inkomende match D7 blijven native
onbekend. Een andere echte opname geeft geen bekende registers aan deze task.

De native hostcontrole bevat 3251 checks en 562 compacte intervallen. De echte
clientcode is gericht gecontroleerd met 127 checks/zes frames/tien PNG-pagina's.
Alle 217 benodigde keeper-renderrecords bestonden al en zijn exact uit de ROM
gecontroleerd; geen canonieke atlasmutatie. Tekenmetadata 14 blijft op 12595
bewaard terwijl de latere actor-RAM al hoogte 0 heeft. Oorspronkelijke gecachete
hardwareprojectie en native wereldhoogteadapter blijven onderscheiden.

De actuele assemblyexport verbindt **315 records/180 publieke functies**
met16.759 unieke instructies, 60.908 opcodebytes, 350 tabelverwijzingen en 199
ASM/C-bloklinks. Alle publieke functies zijn gekoppeld. De kleine bronbundel
bevat vier actuele M19-grensparen naast de historische inputs en volledige
compacte natuurlijke CDF0-/FE08-opnamen. Zij gebruikt recepten voor grote
ROM-assets, WAVs en analyse; geen grote framedumphistorie of Ghidra-database.
Geselecteerde originele rapporten blijven bij herbouw bytegelijk bewaard,
nieuwe rapporten krijgen een apart bewijs-/uitvoerpad.

Lees [CONTINUE-HERE.md](CONTINUE-HERE.md), [de M19-werkbrief](docs/next-m19-boundaries.md),
[de CDF0-beschrijving](docs/foul-controller.md), [de keeperanalyse](docs/keeper-ready-jump.md)
en [het bewijsregister](evidence/summary.json). De algemene werkpakketten
hieronder blijven het plan voor het volledige spel. De daarna benoemde
mijlpalen beschrijven hun eigen historische bronstand.

## Werkwijze

1. Leg een concrete spelsituatie vast met de gebruikte ROM, emulatorversie,
   beginstate en inputevents.
2. Koppel waargenomen veranderingen aan geheugenvelden, instructieadressen,
   datarecords en externe effecten.
3. Reconstrueer één samenhangende routine of gegevensindeling in leesbare code,
   met de relevante oorspronkelijke assemblylijsten rechtstreeks ernaast.
4. Vergelijk met de oorspronkelijke instructies en met echte game-uitvoering.
5. Neem de reconstructie op in de zelfstandige runtime en controleer dezelfde
   situatie opnieuw met beelden, state en geluidsgebeurtenissen.

De [assemblyviewer](build/pwrgoal/rebuilt-assembly/index.html) is de centrale ingang
voor deze keten: oorspronkelijke ROM-bytes en MAME-instructies → bijbehorende
C-functie/helpers → tabellen en uitvoeringsbewijs. Koppelingen kunnen op
routineniveau of op expliciet uitgewerkte blokken liggen. Een hostadapter
zonder oorspronkelijke ROM-body blijft als zodanig herkenbaar. De
[methodebeschrijving](docs/assembly-map.md) en
[geregistreerde bronbindingen](evidence/index.json) maken die grenzen
en de versies van het bewijs controleerbaar.

Code blijft in de eerste fase portable C met expliciete integerbreedtes.
Reconstructies beschrijven bewust de oorspronkelijke overflow, vaste-komma-
rekenregels, tabellen en updatevolgorde waar die zichtbaar gedrag bepalen.
Registergebruik en absolute hardware-adressen hoeven geen onderdeel van de
uiteindelijke publieke API te blijven. Bekende velden krijgen betekenisvolle
namen; onbekende velden behouden hun offset en bewijsstatus.

## Werkpakketten

| Onderdeel | Wat moet worden teruggewonnen | Wanneer het onderdeel gereed is |
|---|---|---|
| Uitvoerstructuur | Hoofdloop, objectpool, updatevolgorde, interruptsynchronisatie en dispatchtabellen | Alle gebruikte game-states en objecttypen hebben een verklaarde updateweg |
| Besturing | Vier spelers, randen van inputbits, spelerselectie, combinaties en timing | Opgenomen invoerscenario's geven dezelfde speltoestanden en acties |
| Bal | Bezit, snelheid, hoogte, zwaartekracht, stuiteren, curve, schoten en voorspelling | Normale en bijzondere trajecten matchen originele state per update |
| Spelers | Beweging, richting, pass/shot/tackle/jump, duels, blessures en tijdelijke effecten voor zover aanwezig | Alle aangetroffen speler-states en overgangen zijn gereconstrueerd en getoetst |
| Keepers en AI | Positionering, onderscheppen, vangen, duiken, teamgedrag en tactische keuzes | Gecontroleerde situaties verklaren de gekozen acties en uitkomsten |
| Regels | Score, timer, aftrap, uitballen, corners, vrije trappen, kaarten en bijzondere wedstrijdvormen voor zover aanwezig | Volledige wedstrijden verlopen met dezelfde relevante beslissingen |
| Animaties | Composite-frame-records, reeksen, duur, loops, eindes, effectkoppeling en richtingvarianten | Alle gebruikte reeksen kunnen zelfstandig met juiste timing en beelden worden afgespeeld |
| Graphics | Sprite- en achtergronddata, paletten, tilemaps, fonts, camera, schaal, prioriteit en menging | Representatieve scènes en speciale effecten vergelijken met de referentie |
| Geluid | Commando's, samplegrenzen, pitch, loops, kanalen, muzieksequenties, mix en DSP-effecten voor zover gebruikt | Dezelfde events spelen dezelfde content met dezelfde relevante timing en toonhoogte |
| Spelverloop | Attract-mode, credits, ace/teamselectie, wedstrijdintro, uitslag, vervolgwedstrijden en continues | Een volledige speelsessie werkt van starten tot einde/continue |
| Integratie | Gamecore, renderer, audio en invoerhost | Het spel is zelfstandig speelbaar met de gereconstrueerde implementatie |

"Voor zover aanwezig/gebruikt" voorkomt dat bekende voetbal- of arcadeconcepten
ten onrechte als aangetoonde Power Goal-features worden behandeld. De ROM en de
waarnemingen bepalen welke subgevallen echt bestaan.

## Animaties zijn eigen data en logica

Een verzameling losse tegels is onvoldoende. Per animatie bewaren we de
oorspronkelijke frame-ID's, samengestelde tile-layout, oorsprong/offset,
paletkeuze, duur in game-updates, overgangsregels, richtingvarianten en de
spelsituatie die de reeks selecteert. Een GIF is een preview. De eigenlijke
deliverable is de reeks plus de speler die hem correct uitvoert.

Een hardwarebuffer bevat het resultaat van de tekenlogica. Waar mogelijk gaan
we terug naar de ROM-records en het animatieprogramma dat die buffer vult.
Dat maakt complete reeksen en toekomstige poses beschikbaar zonder een pose
voor pose schermafbeelding te hoeven verzamelen.

## Geluid omvat meer dan WAV-bestanden

Een sample kan op meerdere toonhoogten, met andere grenzen, loops en volumes
worden afgespeeld. Muziek gebruikt daarnaast een volgorde en timing van events.
De reconstructie bewaart daarom de oorspronkelijke sampledata én de
aansturing. Een opgenomen audiomix is controlebewijs; hij vervangt de
afzonderlijke geluiden en muzieklogica niet.

## Bewijs en voortgang

Voor code zijn de nuttige statussen: **gedecodeerd**, **begrepen**,
**gereconstrueerd**, **gedifferentieerd getest** en **geïntegreerd**. Voor assets
worden structuurvalidatie, runtimegebruik en visuele/auditieve vergelijking
afzonderlijk geregistreerd.

De aantallen functies van een automatische decompiler vormen geen betrouwbare
noemer voor een voltooiingspercentage. Onbekende indirecte targets, ongeziene
spelstates en onbegrepen data blijven expliciet open staan. Tests vermelden
welke registers, geheugenvelden, outputevents en randgevallen ze vergelijken.

De eerste opleveringen leverden originele tegeldata, samengestelde sprites,
animatiereeksen, PCM-bronnen, een codekaart en geverifieerde invoer-/bewegingscode.
Daarna volgden spelerbesturing, stilstand, omkeren, de gewone grondtrap, bezit,
dribbelen, integer-geometrie en de main-CPU-geluidsdispatch.

### Historische stand bij M18

De kern telt **36 C-modules**. Twee eerder bereikte grenzen zijn vertaald en
in de zelfstandige runtime aangesloten: nabijheidsactie `16142` en scorer `fe08`.
De oorspronkelijke assembly, opcodebytes, tabellen en callercontracten zijn aan
de C-code gekoppeld. De volledige spelreconstructie blijft het doel; deze
mijlpaal rondt niet alle wedstrijdregels, spelersacties of audio af.

De nabijheidsactie bevat de vier hoofdposes, contacttest `51ce`, overtredings-
beslissing `7d98/5514`, callbacks, geluid `6c`, idle-staart en de echte AI-return.
De directe menselijke route heeft een andere return (`14c4c`) en is nog niet
aangesloten. Fysieke D6/D7 en de echte yieldgrenzen worden in de routineoracle
getoetst; native blijft D7.high expliciet onbekend. Een achtergebleven inactieve
goalcontext levert daarvoor geen geldige registers.

Scorer `fe08` volgt vier ROM-programma's met respectievelijk 168, 193, 168 en 191
hoofdbeelden, steeds gevolgd door 79 terugvalbeelden. D6 wordt een volledige
32-bits programmacursor; de oorspronkelijke `EXG`-bewerkingen, zelfrelatieve
WORDs, callbackwissels en het verwijderen van één stackreturn op `feb6` zijn
behouden. De bestaande goalactor-ABI blijft intact. De natuurlijke originele
MAME-opname omvat 508 vergelijkbare intervallen en is verliesloos bewaard in
negen kleine bestanden, samen 467.562 bytes.

Het register kiest **643.262 vastgelegde gevallen in 46 suites**: 626.109
historisch plus 8.858 near-action- en 8.295 FE08-gevallen. Van FE08 zijn 7.787
gevallen originele MC68020-oracle-uitvoering en 508 natuurlijke MAME-intervallen.
De 58 afzonderlijke geïnjecteerde MAME-near-fixtures bevestigen de oracle en
tellen niet opnieuw mee. Native integratie (7.189 checks) en client/canvas
(82 checks) hebben hun eigen scope en verhogen de instructietelling niet.
Gewijzigde historische bronbindings blijven zichtbaar als gewijzigd; een
historische pass wordt niet als nieuwe uitvoering voorgesteld.

Beide native M17-prefixen, op 6827 en 11107 complete updates, blijven bytegelijk.
De neutrale run bereikt daarna contact en overtreding; de aanvaller blijft nog
actief wanneer de nieuwe matchcontroller stopt. Met masker 8 voltooit de scorer
168 hoofdbeelden, 79 terugvalbeelden, formatie en een volgende aftrap. De nieuwe
werkelijk bereikte grenzen zijn:

| Invoer vanaf reset | Laatste complete update | Afgebroken poging | Nog externe routine | Context | Score |
|---|---:|---:|---|---|---|
| Geen toetsen, masker 0 | **6835** |6836| **`0xcdf0`** |Matchtaak 21, vrije trap|0–2|
| Masker8 aangehouden | **12570** |12571| **`0x1c7e6`** |Keeper **`0x412dc8`**|0–2|

De [vervolganalyse](docs/next-m18-boundaries.md) en
[foulcontext](docs/next-m18-foul.md) koppelen deze checkpoints aan 485 originele
MAME-instructies, 1.844 opcodebytes en 8 tabellen. De eerste controller moet op
de bestaande actieve aanvaller wachten. De keeper leest een hoogtetabel en
vervolgt dezelfde interval in zijn gedeelde body/overlay/contactpad. Deze twee
nieuwe bodies zijn voorbereid voor verdere reconstructie, niet al vertaald.

32 nieuwe graphic-ID's voegen 192 renderrecords toe; alle 23.816 eerdere records
en 25 bestaande PNG's blijven identiek. De actuele assemblyexport verbindt
**309 records / 176 publieke C-functies** met **16.473 unieke instructies,
59.860 opcodebytes, 340 tabelreferenties en 144 ASM/C-bloklinks**. De 42 nieuwe
bloklinks selecteren ook de juiste helperdefinitie in de viewer.

De kleine bronbundle bevat alle bronnen, essentiële beginfixtures, historische
M16/M17-grenzen, vier actuele M18-grensparen en de compacte natuurlijke
scoreropname. De exacte vorige bronstand is gehashd gearchiveerd met hergebruik
van identieke oudere bestanden. Grote afgeleide assets, WAVs, framedumps en
Ghidra-projecten worden lokaal opnieuw gemaakt. De actuele native recorder
maakt 22 checkpoints en twee compacte traces met 683 intervallen, ongeveer 4,09 MB;
de ZIP selecteert alleen de vier nieuwe grensparen van 706.453 bytes.

De automatische rebuild beschermt geselecteerde originele bewijsrapporten en
bewaart nieuwe exportresultaten apart. Een volledige clean-install of herhaling
van alle oude tests is volgens de gebruikersafspraak niet als opleverpoort
herhaald. Lees [CONTINUE-HERE.md](CONTINUE-HERE.md),
[near-action.md](docs/near-action.md), [scorer-fe08.md](docs/scorer-fe08.md) en
[het bewijsregister](evidence/summary.json) voor de precieze stand en grenzen.

De browser toont een vereenvoudigd volledig veld. Andere acties en regels,
supershots, algemene scheduler/F3-weergave en muziek-/audio-engine blijven
onderdeel van het einddoel. Historische mijlpalen verderop zijn onderzoekscontext.


### Historische mijlpalen M5–M12

De onderstaande tijdlijnen beschrijven wat op de genoemde mijlpalen al werkte
en waar die versies toen stopten. De actuele M16-grenzen staan bovenaan dit
document; eerdere stoppunten zijn geen huidige beperkingen.

M5 liet de bal na een redding of doelpunt weer in het spel komen. Die
geïntegreerde ketens blijven beschikbaar. Een lage keepervangst loopt via
vasthouden of stuiten door naar de oorspronkelijke uitworp of uittrap, herstel
en normale positionering. Een goal
loopt via de oorspronkelijke geregistreerde overslaanroute naar formatie,
aftrap, balontvangst en hervatte besturing. De score blijft behouden.
Die vier oefeningen blijven beschikbaar: keeper met uitworp, keeper met uittrap,
leeg doel en vrij bewegen. Zij gebruiken dezelfde teruggewonnen C-modules als de
afzonderlijke oorspronkelijke-instructievergelijkingen.

M6 verbond daarnaast de oorspronkelijke aftrap- en teamketen met 22 spelers.
De vijfde oefening gebruikt beide oorspronkelijke selectortaken,
twintig veldspelers, twee keepers en de bal. De ontvanger neemt de aftrap aan,
dribbelt en kiest een pass volgens de teruggewonnen aanvallende routines.
Formatiedoelen, verdedigende keuzes, zichtbaarheid, nabijheidsvelden,
controllerbindingen en de benodigde frame-/random-/doelrelatieprefixen zijn
aangesloten. De host behoudt de werkelijk waargenomen volgorde tussen beide
teams en de bal; hij voert nog niet het hele oorspronkelijke taakprogramma uit.

**M7 voegde vier oorspronkelijke staande luchtbalacties toe**, van hun
beslisingang via opvang, pass of schot, zes poses en herstel tot de echte
return. De speler springt in deze actie niet: body en afzonderlijke schaduw
gebruiken de grondprojectie. De inputloze teamtijdlijn voltooide twee van deze
acties, inclusief een pass en schot, waarna de keeper ving, de bal weer
vrijgaf en een veldspeler ontving. De **historische M7-grenzen** waren
953 complete updates bij speleractie `0x15b18` voor actor `0x4130c8`, en
480 complete updates bij keeperreactie `0x2162e` voor `0x412dc8` met
menselijke beweging. Die tweede keten was toen nog vóór haar luchtbalreturn
gestopt.

**M8 voerde beide oude grenzen als samenhangende vervolgketens uit.** Het
[grondduel](docs/ground-action.md) omvat zes actieposes, bal- en
opponentcontacten, callbacks, korte balvrijgave, effectrequests, twee
herstelposes en de echte return. Zonder toetsen begint de eerste actie op
954 en keert zij op 1007 via de verdedigende caller terug. Een tweede duel
op 1577 geeft de bal op 1579 vrij; vervolgens bereikte M8 de toen nog
onvoltooide slachtofferreactie `0x16b66` van actor `0x4128c8`, na
**1.579 complete updates**.

De [keeperafweer](docs/keeper-deflect.md) omvat de synchrone helper,
zes oorspronkelijke callercontracten, herstelbeweging met body en schaduw,
opstaan en de state9-beslissingen. Met menselijke beweging voert de keeper
de afweer uit op 481, begint opstaan op 511 en hervat normale uitvoering
op 546. De luchtbalactor voltooit ondertussen zijn return op 501. Nieuwe
ontvangst en schot volgen op 526 en 554; een tweede afweer begint op 572,
opstaan op 602 en state 9 op 629. Na nog een ontvangst en schot bereikt de
M8-host keeperreactie `0x1cc36` bij `0x412dc8`, na **641 complete updates**.
De losse keeperproef met twaalf updates spatie loopt eveneens door:
afweer 31, opstaan 61, normale continuation `0x1bfa8` op 92, zonder reset.
De overige vaste vangst-/release-/goalproeven behouden hun eigen tijdlijnen.

**M9 voerde de slachtofferreactie en de keeperduik door tot hun oorspronkelijke
vervolgen.** De [spelerreactie](docs/player-reaction.md) begint in de inputloze
teamketen op update 1580: achterwaartse beweging, zes valposes, een levende
hoogteboog, landingsgeluid, ligpauze en opstaan. De hoogte bereikt 145 op 1590,
het landingsgeluid klinkt op 1600, liggen begint op 1613 en opstaan op 1631.
Op **1666** voert de host de oorspronkelijke reset en AI-dispatch dezelfde
update uit. De aanvallende grondduelactor heeft intussen zijn eigen herstel
op 1616 en return op 1630 voltooid. De M9-keten bereikte daarna keepervervolg
**`0x1cfc6`**, actor `0x412dc8`, na **1.912 complete updates**.

Met menselijke beweging begint de keeper op **642** zijn duik, claimt de bal
op **656** en toont vanaf **657** body, vastgehouden bal en grondschaduw als
drie afzonderlijke lagen. Opstaan begint op **672**. De eerste opstaaninterval
tekent nog met de eerder gecachte bodyhoogte 30 terwijl de actorhoogte al nul
is. Vanaf **673** ontbreekt de schaduw en is ook de bodyrenderhoogte nul.
De packed overgang naar vasthouden volgt op **737**; state 13 wordt op
**738** uitgevoerd. Daarna volgen uittrap op **1014**, ontvangst door actor
`0x4125c8` op **1103** en normale keeperuitvoering op **1114**. De toenmalige M9-grens was veldspeleractie **`0x32bd8`**,
actor `0x4133c8`, na **1.192 complete updates**. M10 heeft beide oorspronkelijke vervolgen inmiddels uitgevoerd.

**M10 reconstrueert de contactsprong en gekoppelde voorwaartse val, plus de
sprongafweer van de keeper.** In de inputloze keten begint `0x1cfc6` op
**1913**, met contact en geluiden `0x6f/0x89/0x6b`. Op **1937** begint
opstaan met geluid `0x6d`; de eerder aangevraagde schaduw blijft die interval
staan en de body gebruikt nog gecachte hoogte 69 terwijl actorhoogte nul is.
Op **1938** ontbreekt de schaduw, is bodyhoogte nul en volgt de echte
**uitbalmelding, matchstate 4**. M10 stopte hier met uitkomst 3, zonder extern routine- of actoradres; M11 voert de corner nu uit.

Met input 8 neemt actor `0x4133c8` op **1193** de bal over via de
[contactsprong](docs/contact-action.md). De sprong begint op **1197**, herstel
op **1207** en de echte callerreturn hervat AI op **1213**. Slachtoffer
`0x4125c8` begint zijn eigen `16ab2`-reactie op **1194**, landt op **1214**,
ligt vanaf **1227**, staat op vanaf **1244** en hervat na reset dezelfde-update
AI op **1279**. Beide actors lopen onafhankelijk verder. De toenmalige M10-keepergrens was **`0x1e364`**, actor `0x412dc8`, na **1.655 complete
updates**. M11 voert deze benadering uit. De [teamtijdlijnen](docs/team-host.md) leggen ook terminale
bevriezing en de vergelijking van losse en gebundelde updates vast.

**Historische M11-stap: de werkelijk bereikte cornerregel en normale hoge-balopvang.**
Matchtask `0x557c → 0xd160 → 0xd2a8` begint op update **1938** na de baltaak.
De cornernemer wordt op **1939** gekozen; de echte callback volgt op **1969**
en actoractie `0xe810` op **1970**. De actor claimt de bal op **2047**, wacht
op het einde van de echte aankondiging op **2112**, richt vanaf **2113** en
begint de trap op **2205**. De lange reeks heeft **65 tekenupdates**, met
vrijgave op **2234**. De oorspronkelijke reset `0x14ba8` en AI vinden op
**2270** in dezelfde update plaats. Daarna bereikt de proef **`0x31f16`**,
actor `0x4132c8`, na **2.411 complete updates**.

Met input 8 voert de keeper **`0x1e364`** vanaf **1656** uit en bereikt zijn
wachtpose op **1700**. Een andere actor bereikt na **1.701 complete updates**
**`0x31c52`**, actor `0x412fc8`. De native tijdlijn claimt vóór die grens geen
vangst. De volledige normale keeperroute is wel afzonderlijk gereconstrueerd:
benadering, claim, 29 overlay-/bodybeelden, een beeldvrije oorspronkelijke
return en held-init op de volgende dispatch. Beide natuurlijke keeperopnamen
hebben 98 intervallen; zij zijn herhalingen van dezelfde keten.

De [selectie](docs/selection.md), [AI-keuzes](docs/ai.md),
[formatie/verdediging](docs/ai-support.md), [acties](docs/ai-actions.md) en
[teamhost](docs/team-host.md) hebben eigen contracten en bewijsbestanden.
Een controllerbinding betekent daarbij niet automatisch menselijke uitvoering:
de oorspronkelijke routes onderscheiden de binding en bit 7 van het actorrecord.
Ook een actie die klaar is, keert via het juiste oorspronkelijke dispatchadres terug; de host
voegt geen wachttick of neutrale-knoppenroute toe om die overgang te vervangen.

De [luchtbalmodule](docs/aerial.md) bewaart bovendien de echte caller.
De buitenste selector gebruikt na de actie een choice-reset; de geneste
aanvallende callers gebruiken hun eigen returnstaart zonder die reset.
De aanvallende acties in de vaste inputloze proef volgen die laatste
route. Een onafhankelijke, natuurlijk bereikte MAME-actie in attract-mode
keert via een derde caller terug. Identieke actiebeelden maken deze verschillende
vervolgcontracten niet onderling uitwisselbaar.

Dat geldt ook voor de M8-uitbreiding. Het grondduel vanuit de verdedigende
sprong `0x316fa` keert via `0x15b94`, `0x2f7b8` en `0x2f77e` terug zonder
choice-reset. Alleen een oorspronkelijke expliciete tak voert de actorreset
uit. De keeperafweerhelper yieldt zelf niet: drie callers beginnen herstel
dezelfde update, drie bewaren het vervolg tot de volgende update. De code
verbindt deze verschillen met de echte instructiebytes en gerichte tests.
Een callback naar de tegenstander is een verzoek aan diens taak. De in M9
aangesloten reactie `0x16b66` begint bij zijn volgende oorspronkelijke
actorupdate, bewaart D4 over yields en eindigt via `0x14ba8`. Haar reset en
nieuwe dispatch lopen dezelfde update door; andere actors behouden hun eigen
continuations. De algemene scheduler is daarmee nog niet integraal vertaald.

### Historische geïntegreerde werking en assetdekking tot M17

De goalroute omvat de controller, tekst-/cijferdecoder, aankondigingen,
effecttaken, fade- en paletteworkers. Hun video-opdrachten worden in een
hostgeheugenmodel uitgevoerd. De browser toont eigen banners en een eenvoudig
veld; de oorspronkelijke F3-achtergrondweergave is hiermee nog niet nagebouwd.
De eerste doelpuntketen in de neutrale teamproef loopt automatisch door:
doelpunt op update 2535, resultaatwissen op 3179, alle 21 echte aankomsten op
3314, aftrapvrijgave op 3474 en hervatte uitvoering na de reset op 3498.
De twee oorspronkelijke geregistreerde skiproutes blijven afzonderlijk
beschikbaar; de automatische keten gebruikt echte actorvervolgen en
aankomsten. M17 verbindt ook de later bereikte scoreracties `0x10296` en `0x10118` aan hun echte formatie- en aftrapstaarten.
De volledige verzameling doelpuntvarianten en de replay blijven open.

De gewone-loop-/trap-/stilstandatlas bevat 960 posevermeldingen en 928 verschillende
graphic-ID's. De aanvullende keeper-/opvangatlas bevat 1.447 verschillende ID's,
in 4.489 rendervarianten, inclusief duikende vangst, afweer, opstaan,
baloverlay en grondschaduw. De aftrap
heeft 12 eigen graphic-ID's; zijn atlas bevat 1.104 beelden inclusief bestaande
loop-/opvangondersteuning voor de ontvangers.
Deze tellingen overlappen met eerdere exports en hebben
verschillende scopes; ze worden niet als totaal aantal unieke animaties
opgeteld. De oorspronkelijke PCM-bronnen omvatten 166 waargenomen vensters;
het volledige muzieksysteem en de synthesizer blijven open.

De aanvullende [AI-/contact-/pass-/luchtbal-/grondduel-/reactieatlas](build/pwrgoal/ai-animations/index.html)
bevat **4.401 verschillende graphic-ID's in 23.816 rendervarianten**, inclusief
val-, lig- en opstaanposes, grondduel-/herstelposes, cornerloop-/trapbeelden,
tien richtpuntbeelden, grondschaduw, frontgerichte balacties,
scheidsrechterreacties en bestaande loop-, opvang- en aftrapondersteuning.
M16 voegt 622 atlasrecords met 302 verschillende ID's toe; alle 23.074 eerdere
records en 12 bestaande PNG-pagina's bleven bytegelijk. M17 voegt twintig ID's
en 120 records toe, opnieuw met exact behoud van alle eerdere records/pagina's. Ook deze verzameling
overlapt met eerdere exports en is geen extra telling van unieke animaties.

De interactieve proef blijft een expliciete host met vastgelegde beginstates
en eenvoudige weergave. De vier kleine oefeningen en de nieuwe volledige
rosteropstelling hebben verschillende scopes. In de teamopstelling lopen
selectie en AI daadwerkelijk; de twee kleine aftrapontvangers in de afzonderlijke
lege-doeloefening behouden hun eerdere beperkte contract. De keeper stopt en
hervat de balloop via oorspronkelijke taak-events. Deze concrete koppelingen
bewijzen nog geen volledige wedstrijd of algemene scheduler. De teruggewonnen
camerataken bewegen de originele projectiecamera vanaf de eerste doelpuntketen;
daarvoor blijft de camera van de capture vast. Volledige camera-initialisatie
en F3-weergave blijven open, en de browser toont een vereenvoudigd volledig veld.

De toenmalige M17-codebasis bestond uit **35 C-modules**. Het toenmalige
[validatieoverzicht](evidence/summary.json) telt **626.109
vastgelegde oorspronkelijke-instructievergelijkingen in 44 geselecteerde suites**.
Native integratie-, client- en pixelchecks worden afzonderlijk bijgehouden
en worden niet bij deze instructiegevallen opgeteld.

### Historische opbouw van instructiebewijs en opnamen

Historisch telde M5 173.433 gevallen in achttien suites,
M6 232.610 in 25, M7 259.437 in 26 en M8 **304.881 in 28 suites**. M8 voegde
17.968 grondduelgevallen, 9.172 keeperafweer-/vervolggevallen, 16.192 aanvullende
keeperanimatiegevallen en 2.112 grondduelbeeld-lookups toe.

M9 voegde **15.994** spelerreactiegevallen toe: de werkelijke callbackdispatch,
richting en voorwaardelijke balvrijgave, levende hoogte-/impulswoorden,
96 complete coroutines en de originele-instructiereplay van de native M8-grens.
De [keeperduik](docs/keeper-reaction.md) voegt **31.479** gevallen toe,
keeperanimatie **16.392** en de drie reactiebeeldtabellen in de host **2.640**.
M9 kwam daarmee op **371.386 gevallen in 30 suites**. De keeperanimatiesuite
telt in M10 **42.310** gevallen, inclusief 296 nieuwe sprongbeeld-/tabelgevallen. M10 voegt **19.140** contact-/reactiegevallen,
**32.369** keeper-spronggevallen, **1.536** directe actiebeeldkeuzes en **1.584**
voorwaartse-reactiebeeldlookups toe. Inclusief de keeperanimaties groeit het
totaal daarmee met **54.925** gevallen. De AI-animatiesuite telde daarmee **8.064**
gevallen en de hostsuite **12.778**. M11 voegt **21.942** keeperbenaderingsgevallen,
**28.600** corner-/workergevallen, **3.820** beeldkeuzes en **332**
corneraankondigingsgevallen toe: samen **54.694**. De AI-animatiesuite telde inM11
**11.884** gevallen en de aankondigingssuite **3.505**. Het aantal cases zegt iets over beschreven variaties en bewijscontracten;
het is geen telling van unieke oorspronkelijke functies of voltooiingspercentage.

M12 voegt **25.569** hoge-balgevallen, **7.752** exacte beeldkeuzes en **81**
controles van de daadwerkelijk toegepaste hoge-balprojectiecache toe, samen
**33.402**. De nieuwe module behoudt beide schot-/passkeuzes, levende D7,
woordoverflow, contact, balplaatsing, release, landing, herstel en echte RTS.
De AI-beeldsuite telt19.636 gevallen en de hostsuite12.859. Drie complete
natuurlijke MAME-opnamen dekken259 intervallen; de aanvullende afgebroken
attractopnamen blijven expliciet onvolledig. Zie [high-ball.md](docs/high-ball.md)
en [high-ball-captures.md](docs/high-ball-captures.md).

De natuurlijke MAME-luchtbalactie omvat 43 intervallen, waarvan 42 met body
en schaduw, een balclaim op interval 8 en een schot op interval 12. De nieuwe
natuurlijke grondduelcapture omvat 54 intervallen en de echte return; zij
mist de bal en de tegenstander, waarvan de contactbranches afzonderlijk in
de instructiesuite worden getoetst. De nieuwe keepercapture bevat de
synchrone afweer met return `0x1c62c` en 105 vervolgintervallen, inclusief
34 body- en 30 schaduwverzoeken. Deze onafhankelijke opnames gebruiken
expliciete RAM-/event-/soundscopes en worden niet opnieuw bij de gevarieerde
instructiegevallen opgeteld.

De onafhankelijke M9-spelerreactie omvat **87 intervallen**: 33 val-, 18 lig-
en 35 opstaanyields, gevolgd door de echte resetgrens. Zij vergelijkt 706
relevante Work RAM-bytes, 2.046 gedeelde soundbytes en alle body-/schaduw- en
geluidsevents per interval. De twee audio-consumerbytes worden als state van
de onafhankelijk lopende audio-CPU afzonderlijk beschreven. De sequence-export
koppelt de originele poses en hoogtes rechtstreeks aan deze natuurlijke opname.

Drie natuurlijke M9-keeperopnames omvatten **94, 48 en 97 intervallen**,
samen **239**. De laatste opname legt een volledige vangketen vast: bezit op
interval 14, opstaan op 31, de packed held-overgang op 96 en daadwerkelijke
state 13 op 97. Zij hebben eigen RAM-/event-/soundscopes; de 2.046 gedeelde
producerbytes en twee onafhankelijke audiocursorbytes worden onderscheiden.

De M10-contactopnames bevatten **21 aanvaller- en 87 slachtofferintervallen**,
met exact dezelfde oorspronkelijke beginstate voor het duel. Zij vergelijken
callback, bezit, beweging, levende registers, body/schaduw en soundproducer.
De twee [keeper-sprongopnames](docs/keeper-jump.md) bevatten **53 en 26
intervallen**, samen **79**. Zij tonen zowel onmiddellijk opstaan bij
matchstate nul als de andere eindtak die state 1 aanvraagt en echt retourneert.
Native grensfixtures blijven afzonderlijk als invoer uit de C-host gelabeld.

M11 voegt twee natuurlijke keeperopnamen van **98 intervallen** toe, samen
**196 opgenomen intervallen** met **184 renderrequests**. De corner heeft twee
complete matchopnamen van **3 intervallen** en één complete actoropname van
**301 intervallen**; de aparte taakcapture bewaart **3.513 events**. De
actoropname bevat **300 tekenupdates**: 85 aanloop-, 136 wacht-, 14 richt- en
65 trapbeelden. De vroege gedeeltelijke actorcapture van 208 intervallen
blijft expliciet als onvolledig bewaard en telt niet als bewijs van een
complete corner. [restart.md](docs/restart.md) en
[keeper-approach.md](docs/keeper-approach.md) bewaren de precieze scopes.

### Historische assemblydekking bij M16

De [assemblykaart](build/pwrgoal/assembly/validation.json) bevat **302
routine- en adapterkoppelingen**, alle **171 publieke C-functies**, **16.056
unieke instructies**, **58.480 gecontroleerde opcodebytes**, **319 tabelreferenties**,
**38 gekoppelde bronbestanden** en **89 inhoudelijke blokkoppelingen**.
Hostadapters blijven expliciet benoemd en krijgen geen oorspronkelijke ROM-body
toegeschreven. De aanvullende listings voor de nog externe scoreracties zijn
onderzoekscontext en worden niet als gereconstrueerde dekking meegeteld.
Hostscenario's, JavaScript-/canvascontroles en oorspronkelijke-instructiegevallen
hebben hun eigen bewijsgrens. De Node-controles voeren geen volledige
browserengine of hoorbare audioweergave uit.

## Historische M12-grenzen en hoge-balacties

Zonder invoer begint `31f16` op2412, claimt2424, schiet2428, landt2445 en
retourneert via32f2e op2497 naar dezelfde aanvallende AI-update. De eerstvolgende
toen nog open controller was `ca22` bij actor412fc8 na2534 complete updates; de
scoreprefix schrijft0–1 en matchstate2. Met input8 begint `31c52` op1702.
De keeper claimt1713, terwijl de veldspeler landt1735 en via32ed4/AI1788 eindigt.
De keeper voltooit29 opvangtekeningen, retourneert tekenloos1743, begint held1744,
geeft vrij2020 en hervat normale positionering2120. Keeper1daac bij actor4138c8
was na2359 complete updates de andere M12-grens. Beide toenmalige terminale
toestanden bleven stabiel bij acht extra aanvragen.

De echte oorspronkelijke assembly, opcodebytes, tabellen, callers en zinvolle
ASM/C-blokken zijn gekoppeld. De twee herstelstaarten gebruiken geen14ba8-reset.
Ook de hoogteafhankelijke beeldbasis en clipafhankelijke projectiecache zijn
behouden; de host toont wel een vereenvoudigd volledig veld opLOD2.

## Historisch vervolgvoorstel na M12: doelpuntcontroller `0xca22` en keeperroute `0x1daac`

Het vervolgvoorstel na M12 was de afzonderlijk bewezen goalcontroller op alle
22 actors en de echte callback-/hervattingsketen aansluiten, zonder tweede
scoretoekenning of verzonnen aankomstmeldingen. Daarnaast moest de keeperroute
vanaf haar werkelijke state6-invoer tot haar echte return worden gereconstrueerd.
Die vervolgketens zijn inmiddels aangesloten; hun oorspronkelijke grensinputs
en brongebonden bewijs blijven bewaard. De actuele volgende stap is het
uitwerken van AI-actie `0x16142` en scorer `0xfe08`.
[docs/next-steps.md](docs/next-steps.md) en
[docs/next-m17-boundaries.md](docs/next-m17-boundaries.md) bevatten daarvoor de
concrete invoer, oorspronkelijke listings, registercontracten en beperkingen.

## Huidige controle- en overdrachtsafspraak

Voor iedere uitbreiding blijven de relevante code-/data-afbakening,
registerwaarden over yields, geteste C-code, animaties en geluidsevents direct
verbonden met de oorspronkelijke instructies. Een schotrelease, RTS en sprong
naar reset hebben verschillende vervolgcontracten. De ZIP wordt na iedere
samenhangende mijlpaal opnieuw compleet gemaakt. Herhaal de gerichte controles
waarvan de afhankelijkheden zijn gewijzigd of waarvoor een concreet risico
openstaat; een volledige schone installatie of herstelproef vanuit een verse
map is geen standaard opleverpoort. De pakketreceipt vermeldt de daadwerkelijk
uitgevoerde verpakkingscontroles.

Bij de start van M16 moest de verloren werkmap wel uit de opgeslagen M15-ZIP
worden hersteld: alle 38.845 bestanden kwamen met hun oorspronkelijke hashes
terug. Dat noodzakelijke startupherstel en de beperkte toolrecovery staan
afzonderlijk geregistreerd en zijn geen nieuwe schone proef van het M16-pakket.
De actuele overdracht is één klein, volledig reproduceerbaar bronpakket.
De gebruiker kan de ROM aanleveren; `scripts/rebuild_from_rom.py` bouwt de
benodigde assets en analysebestanden automatisch. Alle huidige bronnen,
assemblykoppelingen, essentiële exacte inputs, bewijsidentiteiten en hervatcontext
zijn opgenomen. Volledige historische frame-dumps, uitgepakte assets en de
Ghidra-database worden niet opnieuw gecomprimeerd of geüpload. De oude chat,
werkmap of een ouder pakket is niet vereist. Gebruik `tools/package_source.py`
met zijn harde omvangsgrens en lees `docs/source-package.md`.

De historische testtellingen in dit plan beschrijven daadwerkelijk uitgevoerd
onderzoek. De compacte bewijsregisters bewaren hun identiteit en bronbindingen;
zij claimen geen nieuwe herhaling van de weggelaten ruwe opnamehistorie.
