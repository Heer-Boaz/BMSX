# Hoge bal benaderen en opvangen: `0x1e364`

M11 reconstrueert de werkelijk bereikte keeperactie **`0x1e364`** voor de
niet-mode2-tak. De keeper volgt het oorspronkelijke berekende baldoel,
controleert contact, neemt bij een geldige treffer het bezit over en voert de
opvanganimatie uit. De actie eindigt via haar echte RTS en de bestaande
vasthoudingang **`0x1e60a`**. De eerdere uitworp-, uittrap- en herstelroutes
blijven daardoor rechtstreeks bereikbaar.

De nieuwe code staat in [recovered_keeper.c](../logic/recovered_keeper.c).
De [routinekaart](../build/pwrgoal/keeper-approach/routine-map.json) koppelt
het toegevoegde coroutinegedeelte, de state13-dispatch en de private helper
`approach_turn` aan hun exacte ROM-bereiken, bytehashes, tabellen en
[validatiebewijs](../build/pwrgoal/keeper-approach/validation.json).
De [centrale assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) neemt de
records op met hun originele instructies en opcodebytes. De referentie is
Power Goal 2.5O, eerste 1 MiB SHA256:
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

De publieke keeper-API en het eventformaat zijn gelijk gebleven. De
**21.942 originele-instructievergelijkingen** en twee onafhankelijke
MAME-opnamen bewijzen deze nieuwe route. De omvangrijke afzonderlijke
contextmode2-actie blijft begrensd op haar echte ingang **`0x1ec66`**.

## State 13 heeft twee ingangen

De gewone lofted-ball-caller **`0x1c130..0x1c1bc`** roept planner
`0x22c1c` aan, schrijft diens doel naar context `+0x06/+0x08` en test of de
keeper het doel binnen de berekende tijd kan bereiken. De volledige caller
is eerder gereconstrueerd en wordt opnieuw gecontroleerd door
[lofted-caller-validation.json](../build/pwrgoal/keeper/lofted-caller-validation.json).
Voor de tijdvergelijking worden de oorspronkelijke `MULS.W`, de lage
productword en de unsigned afstandsvergelijking behouden. Alleen mode2
trekt vooraf twaalf van de geplande ticks af.

Bij een bereikbaar doel voert **`0x1c1ae`** precies het volgende uit:

1. Schrijf gevraagde state 13 naar actor `+0xe2`.
2. Bewaar fall-through-adres `0x1c1be` in actor `+0xde`.
3. Keer via RTS `0x1c1bc` terug naar de buitenste keepercaller `0x1bed0`.

Bij de volgende dispatch ziet **`0x1be9a`** het verschil tussen `+0xe2` en
`+0xe4`. De state13-pointer op **`0x1bf24`** vervangt dan de bewaarde
fall-through door **`0x1e364`**. Deze ingang betekent dus een benadering
van de hoge bal; state 13 alleen bewijst nog geen balbezit.

De eerdere lage vangst en duikvangst gebruikten de verpakte continuation
**`0x0d01e60a`**. De hoge byte zet daar eveneens state 13, terwijl de lage
24 bits rechtstreeks `0x1e60a` selecteren. Die bestaande route slaat de
nieuwe benadering bewust over. Beide vormen zijn afzonderlijk vergeleken
met de oorspronkelijke dispatcher.

Capture `keeper-approach-002` bewaart bovendien de echte
`0x1c1ae`-ingang, de terugkeer naar `0x1bed0` en de volgende `0x1e364`-
ingang. Alle **131.072 Work-RAM-bytes** van deze korte state-aanvraag
komen overeen met de C-uitvoering. De oorspronkelijke SP neemt bij de
RTS met vier toe; A2, A5 en A6 blijven gelijk.

## Live gegevens en registers

De oorspronkelijke action-entry gebruikt **A2 voor de actor**, **A6 voor
de 58-byte keepercontext** en **A5=`0x410000`** voor de globale velden.
Er zijn voor deze entry geen verborgen inkomende D-registerargumenten.
De private draaier `0x1fa78` krijgt wel zijn doel in **D0.b**.

| Veld | Betekenis binnen deze route |
|---|---|
| Actor byte `+0x00`, bits 5 en 7 | Worden bij entry gewist vóór de mode2-test. |
| Actor byte `+0x01`, bit 6 | Werkelijk keeperbalbezit. |
| Actor `+0x04` | Bewegingssnelheid; pas de opvanginitialisatie wist dit veld. |
| Actor `+0x40` | Snelheid voor de benadering. |
| Actor `+0x58/+0x5a` | Animatie-index en countdown, afzonderlijk van de actieteller. |
| Actor `+0x5e` | Bewegings-/facingword; tijdens opvang draait alleen de lage byte `+0x5f`. |
| Actor `+0x70` | Reeds berekende referentierichting, gebruikt bij nabij doel en bewaard in context `+0x0a`. |
| Actor `+0xde`, `+0xe2/+0xe4` | Echte continuation, gevraagde state en laatst gedispatchte state. |
| Actor `+0xe6`, `+0xf6`, `+0xec` | Bodysequence, handbaloverlaytabel en directionele graphic-offset. |
| Context byte `+0x02` | Latch die bij afstand kleiner dan 64 naar 1 gaat. |
| Context byte `+0x03` | Lofted-plannermode; 2 heeft de afzonderlijke `0x1ec66`-route. |
| Context `+0x06/+0x08` | Het oorspronkelijke geplande wereld-XY-doel. |
| Context `+0x12` | Opvangteller, geïnitialiseerd op 30 en vóór tekenen verlaagd. |
| Context byte `+0x35` | Contactvervolg dat state 7 kan aanvragen. |
| `0x410090` | Wedstrijdstate; een geldige vrije-spelvangst publiceert 5. |
| `0x413b48` en opvolgende balvelden | Bezitflags, wereld-XYZ, hoek en snelheid van de bal. |

A6 is capturegebonden. De hier opgenomen actor **`0x412dc8`** gebruikt
context **`0x40a73c`**. Andere keeperopnamen hebben andere contextadressen;
de registers, niet een vaste hostaanname, bepalen welke context bij een
actor hoort.

## Eén benaderingsinterval

De ingang **`0x1e364`** wist flags 5 en 7. Bij mode2 verlaat hij direct
naar `0x1ec66`, vóór de gewone animatiereset. Andere modes zetten
frame/countdown naar `ffff/0000`, wissen contextbyte2 en vallen door naar
**`0x1e384`**.

Iedere gewone interval bewaart deze volgorde:

1. Selecteer de bodysequence volgens contextbyte2 en LOD.
2. Roep bodyinterpreter **`0x228e2`** aan met de bestaande directionele
   offset en de vooraf gecachte projectievelden.
3. Voer de gewone keepercontacttest **`0x213aa`** uit. Een negatief
   resultaat roept de oorspronkelijke bezitoverdracht **`0x2b22a`** aan,
   gevolgd door byte `0x41015d=ff`.
4. Test achtereenvolgens context35, een vrije stilstaande bal,
   keeperbalbezit en bezit door een ander.
5. Bereken alleen op de doorgaande vrije-baltak de richting/afstand naar
   context6/8 via de oudere keepergeometrie **`0x4ea8`**.
6. Bewaar `0x1e384` als volgende continuation en keer met RTS terug.

De geometrie gebruikt de oorspronkelijke Q15-tabellen en ratio-lookup;
er is geen hosttrigonometrie. **Unsigned afstand kleiner dan 64** zet
contextbyte2 op 1, reset de animatietellers en schrijft de gekwantiseerde
actor70-richting naar EC. Deze reset gebeurt bij iedere nabije interval.
De latch wordt in de loop niet alsnog gewist wanneer het doel verder weg
komt. Actor `+0x04` blijft in deze nabijtak ongewijzigd.

Bij afstand ten minste 64 schrijft de code de berekende hoek naar
actor5e, kwantiseert EC en voert **`0x23448`** uit met actor40 als
snelheid. Hier volgt **geen** veldbegrenzingshelper. De body was vóór deze
verplaatsing aangevraagd; een nieuwe hoek of positie mag niet vooruit op
het oorspronkelijke tekenmoment worden toegepast.

### Guards en echte terugkeren

| Voorwaarde, in oorspronkelijke volgorde | State/vervolg |
|---|---|
| Context35 is niet nul | Vraag state7; bewaar `0x1e40c`; RTS. |
| Bal heeft geen bezitflag en snelheid is nul | Vraag state1; bewaar `0x1e42a`; RTS. |
| Keeper bezit de bal, wedstrijdstate is niet nul | Reset/selecteer standingbody, voer een tweede bodycall uit, wis keeper- en balbezit; vraag state1; bewaar `0x1e48c`; RTS. |
| Keeper bezit de bal, wedstrijdstate is nul | Stop baltaak31; publiceer wedstrijdstate5 en wek taak33; bewaar `0x1e520`; RTS. |
| Ander bezit terwijl keeper geen bezit heeft | Vraag state1; bewaar `0x1e4c0`; RTS. |
| Geen van bovenstaande | Volg het geplande doel; bewaar `0x1e384`; RTS. |

De hexadecimale taak-ID's zijn **`0x1f`** en **`0x21`**. De state-aanvraag
is geen toestemming om de opgeslagen fall-through onvoorwaardelijk uit
te voeren: bij een echte statewijziging kiest de volgende dispatcher de
state-tabelingang. De bezittak met matchconflict kan twee bodyrequests in
één interval produceren; de C-eventlijst behoudt beide in oorspronkelijke
volgorde.

De gewone contacthelper heeft voor een eigen-teambal de bestaande
argumentdragende grenzen **`0x2b0f0`** en **`0x2b01e`**. De keepermodule
stopt daar met de al uitgevoerde RAM-wijzigingen en D0.w/D1.w/D2.w-
argumenten. Deze nieuwe actie vervangt dat contract niet door een
verzonnen vangst of uittrap.

## Opvang en de tekenloze overdracht

Na een geldige vangst eindigt de bezitinterval werkelijk op RTS
`0x1e4a6`. **`0x1e520` begint pas in de volgende interval.** Die entry
wist actor4, vraagt sound **`0x6e`** aan, zet context12 op30 en reset de
animatie. De body wordt `0x21f24` bij LOD0 en `0x21f2c` bij andere LOD;
de overlaypointer is steeds `0x226f0`.

De balhoek wordt omgekeerd met **`ADDI.B #0x80`**. De hoge byte van de
hoekword blijft behouden. Deze word gaat naar actor5e en de balhoek;
een afzonderlijke `ADDI.B #0x10` gevolgd door `LSR.W #5` bepaalt EC.
Dit is niet hetzelfde als eerst de volledige word tot acht bits reduceren.

**`0x1e5ac` verlaagt de teller vóór het tekenen.** Bij een niet-nul
resultaat worden de balsnelheid nul, bal-XY gelijk aan actor-XY en bal-Z
`actorZ+0x100`, met oorspronkelijke woordoverloop. Hier wordt geen
handpositie-/veldclamphelper aangeroepen. Daarna draait `0x1fa78` de lage
facingbyte één stap naar0 voor team1 of128 voor team0. De handbaloverlay
wordt via **`0x22a2e`** aangevraagd vóór de body via **`0x228e2`**.
Er is in deze opvanglus geen grondschaduw, effect of actorbeweging.

De draaier behoudt de oorspronkelijke `SUB.B`-signkeuze. Bij gelijke
bytes verandert niets; een signed negatief verschil verhoogt de huidige
byte, anders verlaagt hij haar. Het verschil128 kiest dus verhogen.
Actor5e's hoge byte blijft altijd gelijk. **EC wordt tijdens dit draaien
niet opnieuw berekend**; de graphic-offset blijft die van de initialisatie.

| Opvanginterval vanaf `0x1e520` | Teller na decrement | Gebeurtenis |
|---|---:|---|
| 1 | 29 | Sound6e, balpositie, facingstap, overlay en body. |
| 2..29 | 28..1 | Balpositie, facingstap, overlay en body. |
| 30 | 0 | Alleen pointer `0x1e60a` bewaren en RTS `0x1e5fe`. |
| Volgende keeperdispatch | Bestaande held-timers | Werkelijke `0x1e60a`-initialisatie en eerste held-interval. |

De dertigste interval wijzigt dus geen balpositie of facing en vraagt
geen sprite aan. De continuation is de **gewone pointer `0x0001e60a`**;
state13 is al actief. Er vindt geen extra packed-statewissel plaats.
De bodyinterpreter houdt zijn normale zichtbaarheidstest; 29
animatie-intervallen betekenen niet voor iedere denkbare camera-invoer
29 zichtbare bodyrequests.

## Oorspronkelijke beelden

Deze route gebruikt reeds geëxporteerde tabellen. Er was geen nieuwe
animatie-API of geschatte pose nodig.

| Fase | LOD0 | LOD1 | Andere LOD | Bestaande familie |
|---|---|---|---|---|
| Naar doel, context2=0 | `0x21930` | `0x2195c` | `0x21988` | `ready` |
| Doel bereikt, context2!=0 | `0x21894` | `0x2189c` | `0x218a4` | `release_recovery` |
| Standingbody bij matchconflict | `0x218ac` | `0x218bc` | `0x218cc` | `standing` |
| Opvangbody | `0x21f24` | `0x21f2c` | `0x21f2c` | `held_ball` |
| Directionele handbal | `0x226f0` | `0x226f0` | `0x226f0` | Bestaande handbaloverlay |

De inhoud, directionele offsets en frame-/duurparen blijven onderbouwd
in de [keeperanimatiegalerij](../build/pwrgoal/keeper-animations/index.html)
en het bestaande [sequencebewijs](../build/pwrgoal/keeper-animations/atlases/sequence-validation.json).
Het actierapport bewaart de concrete E6/F6-keuzes onder
`animation_sequences`; de natuurlijke opnamen bevatten daarnaast de zes
rauwe spriteargumenten en volledige actorrecords per interval.

De preview gebruikt de bestaande atlasrenderer. Zij bewaart per actor/layer
de laatste body- of balrequest, terwijl de C-eventlijst alle oorspronkelijke
requests bewaart. Dit blijft een beperkte presentatie van de echte F3-queue;
het nieuwe bewijs claimt geen nieuwe volledige schermpixelvergelijking.

## Originele-instructietests

[scripts/validate_keeper_approach.py](../scripts/validate_keeper_approach.py)
compileert de C-code met strikte C11-waarschuwingen en vergelijkt haar met
de ongewijzigde originele MC68020-instructies. Alleen sound-, task-, effect-
en spriteallocatiebodies zijn expliciete eventgrenzen. Geometrie, contact,
bezitoverdracht, beweging, frameinterpreters en callers voeren hun echte
ROM-instructies uit.

**21.942 cases** vergelijken volledige128KiB Work RAM, afgezien van256
begrensde callstackbytes en de synthetische returnword, plus de echte
RTS/SP-grens, toegestane write-adressen en geordende events. De test telt
**372.493 originele writes**, nul onverwachte writes en **32.992
eventargumentvergelijkingen**. Bij de externe eigen-team-ballanceringen
worden D0.w/D1.w/D2.w eveneens rechtstreeks vergeleken. Ongebruikte
D-registerclobbers van private helpers worden niet als publieke C-uitvoer
geclaimd.

| Groep | Cases |
|---|---:|
| Alle lage facingbytes, beide teamtargets en vier behouden hoge bytes | 2.048 |
| Alle modebytes, beide teams en LOD-keuzes | 2.048 |
| Bodysequencekeuze volgens latch/team/LOD | 24 |
| Afstand64, latch, geometrie en signed snelheidsranden | 672 |
| Volgorde van contact-, stilstand-, bezit- en matchguards | 320 |
| Echte contacthoogte-, snelheid- en teamgrenzen | 280 |
| Opvanginitialisatie, bytehoeken, hoogteoverloop en LOD | 408 |
| Tellerdecrement, nul-yield, wrap en facing | 4.608 |
| 288 volledige benadering→vangst→opvang→heldscenario's | 11.520 |
| Gewone state13-dispatch | 6 |
| Verpakte held-entry die benadering overslaat | 6 |
| Bevroren werkelijk bereikte M10-native-invoer | 1 |
| Natuurlijk opgenomen state13-callerinvoer | 1 |

De volledige scenario's combineren beide teams, mens/AI-keuze, drie LODs,
acht balrichtingen en drie oorspronkelijke seedkeuzes. Ieder scenario
bevestigt29 opvangintervallen en precies één tekenloze overdrachtsinterval.
De bestaande eerdere suites zijn opnieuw uitgevoerd op dezelfde finale
keeperbron: basis4.679, release4.464, lofted caller3.100,
deflect9.172, dive/reaction31.479 en jump32.369. Hun receipts bevatten
actuele bronhashes.

## Natuurlijke MAME-opnamen

De mappen [keeper-approach-001](../captures/keeper-approach-001/run.json)
en [keeper-approach-002](../captures/keeper-approach-002/run.json) bevatten
elk een **98-intervalopname** uit een verse, geïsoleerde MAME-run. Zij
herhalen dezelfde natuurlijke mode1-keten; de196 opgeslagen intervallen
stellen dus niet196 verschillende gameplayfasen voor. De tweede opname
voegt de echte voorafgaande state13-caller en taaklogging toe.

Er zijn geen game-RAM-, ROM-, register- of inputpoortwaarden geschreven.
De breakpointconditie observeert alleen de daadwerkelijk ontstane mode1.
Elke opname bewaart haar exacte runnerbron, debuggercommando's, registergrenzen,
volledige Work RAM en gedeeld sound-RAM voor/na iedere interval, logs,
configuratie/NVRAM, runtimeargumenten en checksuminventaris.

| Oorspronkelijke interval | Waargenomen resultaat |
|---|---|
| Caller, alleen opname002 | `0x1c1ae` vraagt state13, bewaart1c1be en keert terug naar1bed0. Volgende dispatch bereikt1e364. |
| 1..28 | Benadering van het geplande doel. |
| 29..66 | Context2=1; keeper wacht bij het doel. |
| 67 | Claim; bodyrequest, taskstop1f en matchwake21; continuation1e520 en matchstate5. |
| 68 | Sound6e; overlay2324/word0 vóór body1faa/word2; teller29. |
| 69..96 | Dezelfde oorspronkelijke opvangvolgorde; teller daalt tot1. |
| 97 | Teller0, geen events, gewone continuation1e60a. |
| 98 | Echte held-initialisatie; overlay22b8/word0 vóór body1f60/word2; continuation1e93c. |

Elke opname heeft **92 spritecalls**, sound6e en geen schaduw- of
FX-call. Opname002 registreert en vergelijkt ook één taskstop en één
matchwake, in dezelfde cross-kind-volgorde als de C-events.

De natuurlijke vergelijking omvat actor, context, bal, vorige eigenaar
waar verschillend, betrokken globale spelvelden en de main-CPU-soundstate.
Op de laatste interval is dat **991 Work-RAM-bytes**; waar nodig komt het
256-byte record van de vorige eigenaar erbij. Alle opgeslagen128KiB blijven
beschikbaar, maar ongerelateerde globale scratch, schedulerstacks en
renderer-/effectallocatoren vallen buiten deze natuurlijke gelijkheidsclaim.
Alle zes renderargumenten — graphic-ID, renderword, geprojecteerd XY,
drawword en sortword — worden vergeleken.

Van de2.048 gedeelde soundbytes worden **2.046 main-CPU-producerbytes**
vergeleken. De twee audio-CPU-consumercursorbytes op `0x482..0x484` blijven
in de native invoer behouden en worden afzonderlijk gecontroleerd. In deze
twee opnamen verplaatst de cursor tijdens de gemeten intervallen niet.
Dit bewijs is geen volledige audio-CPU of gemengde soundtrack.

## Bevroren native-invoer en reproduceerbaarheid

[captures/keeper-approach-native-m10-boundary/provenance.json](../captures/keeper-approach-native-m10-boundary/provenance.json)
labelt de eerdere hostinvoer expliciet als
**`native_M10_host_fixture_not_original_MAME_evidence`**. Het gaat om de
werkelijke M10-grens na1.655 complete updates met input8, actor412dc8,
context40a73c en entry1e364. De keeper heeft nog geen balbezit; contextmode
is1 en het doel is `(6281,4379)`.

De fixture bewaart de benodigde128KiB, het M10-snapshot, archief-/binary-
/sourcehashes en bronmetadata zonder afhankelijkheid van een bestand buiten
het project. Haar RAM-SHA256 is
`f2a7e67d14270026c6d21955151163dcd0db8e4962b337773e80e97c9d0deb26`.
De nieuwe validator vergelijkt ook deze exacte invoer met de originele
instructies. De eerste nieuwe interval vervolgt naar1e384.

Vanuit de projectroot:

```bash
PYTHONPATH=/absoluut/pad/naar/analysis-deps \
  python3 scripts/validate_keeper_approach.py
```

Voor een nieuwe opname van de caller en de natuurlijke mode1-actie:

```bash
LD_LIBRARY_PATH=/absoluut/pad/naar/mame-bibliotheken \
  python3 scripts/capture_keeper_approach.py \
  --mame /absoluut/pad/naar/mame --frame 1000 --mode 1 \
  --out captures/keeper-approach-new --timeout 360

PYTHONPATH=/absoluut/pad/naar/analysis-deps \
  python3 scripts/validate_keeper_approach.py \
  --capture captures/keeper-approach-new
```

De uitvoermap moet nieuw en leeg zijn. Het bibliothekenpad moet absoluut
zijn, omdat de runner MAME vanuit de capturemap start. Gebruik de
meegeleverde `reference/tools/ENVIRONMENT.json` en [handoff.md](handoff.md)
voor het herstellen van MAME en de analyseafhankelijkheden. De normale
validatie gebruikt de bewaarde captures en heeft geen draaiende MAME nodig.

## Grenzen en integratie

De uitgevoerde entry1e364 is nu verbonden met de bestaande vasthoud-/release-
code. Contextmode2 blijft op1ec66 staan; die code is een eigen getimede
luchtactie en wordt niet naar een van de bestaande vangstvarianten omgeleid.
Ook1c7e6, de afzonderlijke state10-body1e006 en de eigen-team-contactgrenzen
houden hun bestaande expliciete contracten.

De native volledige teamketen kan vóór een nieuwe keepervangst een andere
actorgrens bereiken. Daarom worden natuurlijke opvangtimings hierboven
uitdrukkelijk aan de MAME-opnamen gekoppeld. De actuele geïntegreerde
metingen en volgende spelgrens staan in
[team-host/validation.json](../build/pwrgoal/team-host/validation.json) en
[team-host.md](team-host.md). De nieuwe actie is een verdere coherente
reconstructie; volledige wedstrijdregels, alle resterende actoracties,
F3-rendering, muziek en geluidsuitvoer blijven onderdelen van het einddoel.
