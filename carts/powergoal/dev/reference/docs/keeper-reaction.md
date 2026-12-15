# Keeperduik: vangst, afweer en oorspronkelijke terugkeer

M9 vervolgt **`0x1cc36`**, de keepergrens die de M8-teamproef met ingedrukte
invoermasker8 na641 voltooide updates werkelijk bereikte. De oorspronkelijke
keeper kiest nu tussen een duikvangst en duikafweer, verwerkt contact en
balbezit, staat op en vervolgt de echte state9- of state13-dispatch. Ook de
benodigde dragende verplaatsing op **`0x1cace`** is gereconstrueerd. De
bestaande `powergoal_keeper_tick`- en `powergoal_keeper_continue`-API's en
hun eventstructuur blijven gelijk.

De nieuwe [routinekaart](../build/pwrgoal/keeper-reaction/routine-map.json)
koppelt zeven C-functies of helpers aan de oorspronkelijke MC68020-code,
ROM-bytebereiken, tabellen en het
[validatierapport](../build/pwrgoal/keeper-reaction/validation.json).
De [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) toont deze koppelingen
naast de oudere keeperroutes. De referentie is de aangeleverde Power Goal
2.5O-ROM, met SHA256 van de eerste1MiB:
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

## Werkelijke caller en invoer

De gewone ready-ingang **`0x1c714`** zet actorflag7 en reset de
animatietellers. Zijn signed bytevergelijking op **`0x1c722`** springt bij
mode `context+3 > 0x40` via **`0x1c728`** naar **`0x1cc36`**. Dat adres is
het begin van een actie met meerdere vervolgintervallen. Het is geen losse
balhelper die na één berekening volledig klaar is.

De ingang gebruikt **A2 voor de actor**, **A6 voor de58-byte keepercontext**
en **A5=`0x410000`** voor globaal spel-RAM. Er is geen verborgen inkomende
D-registerwaarde nodig. De context blijft behouden over iedere oorspronkelijke
RTS/yield. De actorvelden `+0xde`, `+0xe2` en `+0xe4` bepalen respectievelijk
het vervolgadres, de gevraagde state en de laatst uitgevoerde state.

| Ingang of bereik | Oorspronkelijk contract |
|---|---|
| `0x1cc36`, `0x1cc52`, `0x1cc6e` | Y- en teamguards vóór de duikkeuze |
| `0x1cc90..0x1cce6` | Voorspelling, random-/statvergelijking en animatiekeuze |
| `0x1cce6` | Eén vangstinterval, inclusief contact, beweging en teller |
| `0x1cddc`, `0x1ce02`, `0x1ce38`, `0x1ce72` | Bezit, eenmalige sound/taskcalls, balpositie en tellerstaart |
| `0x1ceb0`, `0x1cecc`, `0x1cee4` | Opstaan met bal en echte held-state-aanvraag |
| `0x1cf08`, `0x1cf1a` | Alternatieve duikafweer en gedeeld herstel zonder bal |
| `0x1cace`, `0x1cb66`, `0x1cbbc` | Dragend teruglopen tot de oorspronkelijke held-state-aanvraag |

De Y-guards vergelijken `context+0x18` signed met `0x1480` en `0x0b80`.
Een afgewezen positie, of een bal met hetzelfde team, tekent de bestaande
animatie, vraagt state10 aan en bewaart de volgende guard als vervolgadres.
De eigenlijke state10-body **`0x1e006`** blijft een expliciete externe actie.
De reconstructie springt daar niet overheen om alsnog een vangst af te dwingen.

## Voorspelling en keuze tussen vangen en afweren

Mode **`0x42`** behoudt de reeds berekende snelheid in `context+0x26`.
Andere modes nemen actorstat `+0xfa` over. Helper **`0x1fa2e`** voorspelt
met de oorspronkelijke Q15-hoektabel en dezelfde integerafronding als de
bewegingsroutine waar de keeper na **33 woordoptellingen** zou staan.
`MOVE.W #0x20` gevolgd door `DBRA` omvat ook de nuliteratie;32 stappen
zouden hier ander gedrag geven. Beide eindcoördinaten behouden16-bit wrap.
Deze voorspelling verplaatst de werkelijke actor niet.

De aansluitende helper **`0x22b32`** accepteert een X-magnitude tussen
`0x1800` en `0x1c00`, en signed Y tussen `0x0700` en `0x1900`. De
X-ondergrens wordt `0x1700` wanneer signed moeilijkheid `>=10` en het team
AI-bestuurd is, of wanneer globaal flagbit6 op `0x40f7b5` is gezet. Een
mislukte voorspelling zet contextbyte `+0x31`.

De caller kwantiseert de richting met de oorspronkelijke `ADD.B` en
`LSR.W`: alleen de lage hoekbyte wrapt tijdens de optelling, het hoge byte
blijft behouden tot de woordshift. Vervolgens bepaalt de bestaande randombyte
op **`0x40e860`** samen met actorbyte **`+0xfc`** de keuze. Een unsigned
randombyte boven de stat, of een mislukte positiecontrole, kiest de
afweeringang **`0x1cf08`**. Anders kiest de keeper via **`0x20312`** zijn
duikvangstanimatie. De core introduceert geen eigen randomgenerator.

De selector houdt de oorspronkelijke richting-, team-, facing- en LOD-keuzes
bij. De nieuwe families `dive_catch`, `dive_catch_recovery` en
`carrying_reposition` zijn opgenomen in de
[keepergalerij](../build/pwrgoal/keeper-animations/index.html).
Selector- en sequentiebewijs staat afzonderlijk in
[keeper-animation.md](keeper-animation.md).

## Contact en de twee duiklussen

De duik gebruikt contactingang **`0x213ce`**, met een eigen rechthoek op
**`0x2150c`** en hoogtelimiet **`0x0200`**. De gewone keepercontactingang
`0x213aa` blijft zijn eigen rechthoekkeuze en limiet `0x0220` gebruiken.
Beide prefixes bereiken dezelfde oorspronkelijke body **`0x213de`**;
de C-helper `contact_window` bewaart die gedeelde code.

De duikrechthoek bestaat uit vier woorden: X-bias96, unsigned extent193,
Y-bias272 en unsigned extent545. Voor gewone coördinaten betekent dit
inclusief X±96 en Y±272. Alle optellingen en vergelijkingen blijven
woordbewerkingen. De relatieve hoogte `ball.z - keeper.z` moet signed
kleiner zijn dan512; een negatieve relatieve hoogte wordt dus niet door
een extra hostvoorwaarde afgewezen.

De bestaande match-, actor-, bal- en bezitguards blijven actief. Een
geaccepteerde bal van de tegenpartij levert oorspronkelijk `D0.w=0xffff`.
De vangstcaller roept daarop de echte bezitstransfer **`0x2b22a`** aan en
zet het oorspronkelijke veld op `0x41015d`. Contact met een bal van het
eigen team behoudt de afzonderlijke clearancegrenzen **`0x2b0f0`** en
**`0x2b01e`**, inclusief hun argumenten en voorafgaande RAM-/soundwrites.
Die callerbranches zijn hier niet vervangen door een verzonnen vangst.

### Vangstlus `0x1cce6`

De oorspronkelijke volgorde is hoogte/effect, eventuele baloverlay,
keeperbody, grondschaduw, contact, eventuele bezitstransfer, overnamecontrole,
beweging, veldbegrenzing en teller-/bezitstaart. De beweging gebruikt
actorhoek `+0x5e` en contextsnelheid `+0x26`.

Een eerste geldige vangst vraagt **sound `0x6e` gevolgd door `0x89`** aan,
zet de eenmalige contextflag `+0x34`, maakt de balsnelheid nul, stopt de
originele baltaak **`0x1f`** via `0x9e4` en publiceert matchstate5 via de
bestaande helper `0x5514`. De host kan de baltaak daardoor op het werkelijke
stop-event pauzeren. Bij een ander actief matchstate dan0 of5 wist de
originele bezitstaart het bezit weer.

De gevangen bal volgt tabel **`0x1ce90`**, met acht originele X/Y-offsetparen.
Zijn hoogte wordt keeperhoogte+`0x80`; zijn richting volgt actor `+0x5e`.
De originele vergelijking van `context+0x0a - 1` met125 voegt daarna één
bij de bal-Y of trekt één af. De gedeelde offsethelper **`0x1fcda`**
behoudt een opvallende asymmetrie: alleen negatieve X buiten de grens wordt
op magnitude `0x1c00` teruggeschreven. Een positieve X boven die grens
wordt door deze helper niet gecorrigeerd.

### Afweerlus `0x1cf1a`

Deze route kiest eerst de bestaande selector **`0x20800`** en wist
contextbyte `+0x32`. Zij tekent de grondschaduw vóór het contact. Een
werkelijke treffer vraagt **`0x6f`** aan, plaatst de bal via **`0x21770`**
en roept de gereconstrueerde afweerhelper **`0x2162e`** aan. Die helper
behoudt zijn eigen sounds **`0x89` en `0x6b`** en oorspronkelijke
balberekening. Zijn details staan in [keeper-deflect.md](keeper-deflect.md).
De duikcaller vervolgt vervolgens zijn eigen beweging en teller.

De bodycall staat in deze branch ná beweging en veldbegrenzing. Zijn
projectievelden komen nog steeds uit de buitenste keeperloop van vóór deze
actie; de nieuwe actorpositie wordt niet stilzwijgend opnieuw geprojecteerd.

## Tellers, hoogte en echte einddispatch

| Contextveld | Betekenis binnen deze route |
|---|---|
| `+0x12` | Duik-/herstelteller; unsigned fasegrens en afzonderlijke signed increment/clamp |
| `+0x24` | Bestaande jump-/wachtwaarde; nul kan opstaan met bal meteen starten |
| `+0x26` | Behouden bewegingssnelheid |
| `+0x31` | Voorspelde positie afgewezen |
| `+0x32` | Bestaande afweervariant; op de alternatieve duikingang gewist |
| `+0x34` | Eenmalige vangst-sound/taskpublicatie al gedaan |
| `+0x36` | Grondvariant in plaats van de hoogtecurve |

Wanneer een andere actor de bal bezit, voert **`0x21872`** eerst zijn
bestaande overnamegedrag uit: contextsnelheid vanaf signed4 verminderen
met4 en de teller met3 verhogen. De gewone lus telt daarna zelf één bij.
De unsigned vergelijking met30 die de fase afsluit is onderscheiden van
de signed vergelijking die de teller verhoogt of naar30 schrijft.

Bij contextbyte `+0x36 == 0` leest de routine de originele hoogtecurve op
**`0x22820`**, geïndexeerd met de signed teller. Anders zet zij de hoogte
nul en vraagt zij, op bit0 van byte `0x408115`, het oorspronkelijke effect0
op actor-XYZ aan. Die effectaanvraag is getest; de volledige effectallocator
en de uiteindelijke FX-rendering blijven afzonderlijk werk.

**De hoogtecurve bevat30 woorden, maar teller30 wordt vóór de eindtest
nog gelezen.** Adres **`0x2285c`** is al het begin van de volgende
code, `MOVE.B D0,$0875(A5)`, met opcodewoord **`0x1b40`**. Het origineel
leest op die grens dit woord als hoogte. De reconstructie bewaart dat gedrag;
het is ook zichtbaar in de ongewijzigde MAME-capture003, interval31. De
routinekaart houdt de normale hoogtegegevens en deze aangrenzende
opcode-read uit elkaar. Er wordt geen31e bedoeld hoogtewoord verzonnen en
de gelezen instructie wordt niet uitgevoerd door de hoogtelookup.

De opbrengst van de fasegrens hangt af van de caller:

| Route aan het einde | Werkelijk vervolg |
|---|---|
| Vangstlus, geen bezit, unsigned teller≥30 | Hoogte nul; `+de=0x1cd94`; RTS. Opstaan begint in de volgende interval. |
| Vangstlus, wel bezit, unsigned teller≥30 | Actorflag7 wissen en dezelfde interval naar `0x1ceb0`. |
| Vangstlus, wel bezit en `context+0x24==0` | Dezelfde interval naar `0x1ceb0`, ook vóór de30-grens. |
| Afweerlus, unsigned teller≥30 | Dezelfde interval naar gedeeld opstaan `0x1cd94`. |
| Opstaan zonder bal voltooid | State9 aanvragen; volgende echte dispatcher voert `0x1de34` uit. |
| Opstaan met bal voltooid en positie toegestaan | `+de=0x0d01e60a`; volgende echte dispatcher voert held-state13 uit. |
| Opstaan met bal buiten de oorspronkelijke positiegrens | Dezelfde interval naar dragend teruglopen `0x1cace`. |

Het opstaan met bal gebruikt selector **`0x20d2c`**, sound **`0x6d`** en
de oorspronkelijke terminale animatieflag. De dragende route kiest
`0x219b4`, `0x219e0` of `0x21a0c` volgens LOD, met baloverlaytabel
`0x22780`. Zij zet de teamafhankelijke hoek0/128, gebruikt snelheid16,
plaatst de bal op keeperhoogte+`0x100` en telt vanaf20 af. Omdat tekenen en
bewegen vóór de nulcontrole gebeuren, omvat deze route21 intervals. Daarna
wordt hoogte nul en de encoded held-state aangevraagd. Er komt geen extra
veldbegrenzingscall bij: die staat niet in de oorspronkelijke dragende lus.

## Renderercontract en overgang met meerdere tekenverzoeken

De core levert de oorspronkelijke requests in volgorde. De vangstlus kan
**drie lagen** tegelijk vragen: baloverlay, body en afzonderlijke
**grondschaduw `0x3d5`, renderwoord0**. Eventsoort9 bewaart daarvoor de
wereld-X/Y van vóór de beweging, met grondhoogte0. Body en bal gebruiken
de al gecachte actorprojectie. Een host heeft daarom een apart schaduwkanaal
nodig naast de baloverlay; één gedeeld overlayslot verliest een echte laag.

Op de overgang naar opstaan kunnen binnen één interval twee body-/balparen
worden aangevraagd. Capture003 bewijst op interval31 exact deze volgorde:

| Volgorde | Origineel verzoek | Renderwoord |
|---:|---|---:|
| 1 | Baloverlay `0x2360` | `0x0000` |
| 2 | Duikbody `0x1f7a` | `0x0002` |
| 3 | Grondschaduw `0x03d5` | `0x0000` |
| 4 | Sound `0x006d` | — |
| 5 | Opstaan-baloverlay `0x2341` | `0x0000` |
| 6 | Opstaanbody `0x2072` | `0x0002` |

De duikcalls zien wereld-XY `0x187c/0x12b0` en tijdelijke hoogte`0x1b40`;
de opstaancalls volgen na beweging op `0x186f/0x12c8` en hoogte0. Beide
paren gebruiken dezelfde bewaarde projectie-X/Y `1/0x5c`, drawwoord
`0x6b6b` en sortwoord `0x12b0`. Op interval32 zijn alleen de opstaanbal en
body aanwezig. De native events behouden alle vijf renderrequests in
interval31; de schaduw verdwijnt niet door de latere posewissel.

De huidige atlaspreview toont per actor/layer de laatste body- en balpose
van de interval en bewaart de apart gevraagde schaduw. Dat is nog geen
volledige vervanging van de oorspronkelijke F3-spritequeue. De capture en
C-eventstroom bewaren de informatie die nodig is om ook die queue later
exact te reconstrueren. In de teamproef correspondeert dit met de
overgang op update672 en de volgende update673; actuele host-/clientproeven
staan in [team-host.md](team-host.md) en [native-preview.md](native-preview.md).

## Bewijs tegen oorspronkelijke instructies

De permanente receipt bevat **31.479 geslaagde vergelijkingsgevallen**,
**590.872 geobserveerde originele memorywrites**,
**56.082 callargumentvergelijkingen** en nul onverwachte writes.

| Groep | Gevallen |
|---|---:|
| Duikrechthoek en relatieve hoogtegrenzen | 784 |
| Contactguards en eigen-team-clearancegrenzen | 2.048 |
| Y-/teamguards van de reactieprefix | 36 |
|33-stapsvoorspelling en vangst-/afweerkeuze | 2.240 |
| Volledige vangst-, afweer- en herstelreeksen | 25.632 |
| Bezitstaarten en tellergrenzen | 216 |
| Terminale held-get-up en dragend teruglopen | 522 |
| Exacte opgeslagen M8-native grensinput | 1 |

De volledige acties bestaan uit384 scenario's: beide teams, drie LODs,
acht richtingen en acht contact-/bezit-/matchvarianten. Iedere interval
wordt opnieuw tegenover de oorspronkelijke MC68020-instructies gezet,
inclusief de werkelijke dispatcher naar state9 of13. De vergelijking
omvat het volledige128KiB Work RAM buiten256 begrensde stackbytes en het
synthetische retourwoord, toegestane write-adressen, originele RTS/SP en
geordende sound-, task-, sprite-, schaduw- en effectargumenten. Een gewone
terugkeer van directe contactingang `0x213ce` vergelijkt ook `D0.w`.

De oracle voert de originele beweging, contactbody, balberekening,
frame-interpreters, camera-instructies `0x4580/0x4716` en callerbranches
ongewijzigd uit. Alleen de benoemde sound/task/effect/sprite-allocatorbodies
zijn afgebakende call-events. De testbridge maakt de private contacthelper
alleen voor deze vergelijking aanroepbaar. De bronbestanden en transitieve
headers zijn vóór compilatie gehasht en na afloop ongewijzigd bevonden.

De opgeslagen native grensinput staat in
`captures/keeper-reaction-native-m8-001`. Zij komt werkelijk uit de oude
M8-host na641 updates, met actor `0x412dc8`, context `0x40a73c` en
invoermasker8. Deze fixture is **geen oorspronkelijke MAME-capture**.
Haar herkomst, oude binary-/archiefhash en inputchecksums staan in
`run.json`; de nieuwe test vergelijkt juist die opgeslagen input met de
originele instructies. De fixture is verplicht voor de validatierun en
wordt niet stilzwijgend overgeslagen als zij ontbreekt.

De vier bestaande keeperregressies zijn opnieuw uitgevoerd op dezelfde
core:4.679 gewone keepergevallen,4.464 releasegevallen,3.100 lofted-caller-
gevallen en9.172 afweergevallen. Hun eigen permanente rapporten behouden
hun afzonderlijke scope en actuele bronhashes.

## Onafhankelijke, ongewijzigde MAME-captures

De drie nieuwe captures omvatten samen **239 oorspronkelijke intervallen**.
Elke run begint met lege, geïsoleerde configuratie/NVRAM. De capture doet
geen writes naar spel-RAM, ROM, CPU-registers of inputpoorten. De optie
`--eligible-random` filtert alleen welke werkelijk bereikte ingang de
debugger observeert; zij verandert de randombyte niet.

| Capture onder `captures/` | Intervallen | Spritecalls | Schaduwcalls | Werkelijk waargenomen route |
|---|---:|---:|---:|---|
| `keeper-reaction-dive-001` | 94 | 93 | 50 | Afweerpoging zonder treffer; matchreset onderbreekt eerste herstel op37; tweede duik mist, staat op en bereikt state9. |
| `keeper-reaction-dive-002` | 48 | 48 | 19 | Vangstpoging zonder treffer, opstaan en echte state9-beslissing. |
| `keeper-reaction-dive-003` | 97 | 182 | 31 | Vangst op14, opstaan vanaf31, encoded held-return op96 en echte state13 op97. |

Capture001 is dus geen bewijs dat zijn eerste herstel ononderbroken tot
het einde loopt. Alle94 daadwerkelijk geregistreerde intervallen, inclusief
de oorspronkelijke reset en tweede reactie, worden wel opnieuw vergeleken.
Capture003 bewaart de volledige geslaagde duikvangst van keeper
`0x412dc8` met context `0x40a73c`. Haar182 spritecalls zijn **98 bodycalls
en84 baloverlaycalls**, geen182 afzonderlijke keeperposes. De soundreeks
is `0x6e, 0x89, 0x6d`;84 intervallen eindigen met keeperbezit.

De eerste twee captures vergelijken ID en renderwoord van de spritecalls,
plus de schaduw-/sound-/effectargumenten en hun onderlinge volgorde. De
nieuwere capture003 bewaart en vergelijkt bovendien alle zes argumenten
van elke echte `0x31a0`-call: graphic-ID, renderwoord, projectie-X/Y,
drawwoord en sortwoord. De hele actor,58-byte context, bal, eventuele vorige
eigenaar, betrokken match-/contactvelden en soundproducerstate worden
vergeleken binnen de expliciet gerapporteerde RAM-bereiken. Die omvatten
op de laatste interval1.247 bytes in001/002 en991 bytes in003; het vorige
ownerrecord wordt toegevoegd wanneer die interval dat vereist.

Per interval is alle2.048-byte gedeelde sound-RAM bewaard. De vergelijking
schrijft de oorspronkelijke commands met de bestaande native producer en
controleert **2.046 main-CPU-producerbytes**. De onafhankelijke audio-CPU
beheert de twee cursorbytes op offset **`0x482..0x484`**. De native producer
moet die invoercursor ongemoeid laten; werkelijk waargenomen externe
cursorstappen staan apart in het rapport. Capture001 heeft twee zulke
stappen,002 één en003 geen. Dit is geen claim dat de main CPU ook de
audio-CPU-update, alle schedulerstacks, allocators of uiteindelijke audiomix
heeft gereconstrueerd.

Iedere capture bewaart volledige RAM voor/na de interval, registers,
debuggercommando's, logs, de werkelijk gebruikte runnerbron, runtimeargumenten,
configuratie/NVRAM en SHA256-inventaris met relatieve paden. Daardoor is de
bewijsinhoud zonder de vorige chat te controleren en opnieuw af te spelen.

## Opnieuw uitvoeren en nog open grenzen

Vanuit de projectmap:

```bash
PYTHONPATH=/pad/naar/analysis-deps python3 scripts/validate_keeper_reaction.py
```

De standaardrun gebruikt alle drie meegeleverde natuurlijke captures en de
verplichte native fixture. Voor een nieuwe onafhankelijke opname:

```bash
python3 scripts/capture_keeper_reaction.py \
  --mame /pad/naar/mame --frame 2500 --eligible-random \
  --out captures/keeper-reaction-dive-new
PYTHONPATH=/pad/naar/analysis-deps python3 scripts/validate_keeper_reaction.py \
  --capture captures/keeper-reaction-dive-new
```

Gebruik een nieuwe lege uitvoermap. Wanneer MAME zijn meegeleverde
bibliotheken nodig heeft, geef `LD_LIBRARY_PATH` als absoluut pad mee:
de capturerunner start MAME vanuit zijn eigen uitvoermap. De originele
ROM staat in `roms/`; setup en versies staan in [handoff.md](handoff.md).

De sprongafweer **`0x1cfc6`**, die aan het einde van M9 nog extern was,
is in M10 gereconstrueerd; zie [keeper-jump.md](keeper-jump.md). De
afzonderlijke jump-/hoogtelus **`0x1c7e6`**, state10-body **`0x1e006`**,
de mode2-luchtactie **`0x1ec66`** en de genoemde eigen-team-contactcallers
blijven expliciete vervolggrenzen.
De in M10 bereikte niet-mode2-ingang **`0x1e364`** is in M11 gereconstrueerd;
zie [keeper-approach.md](keeper-approach.md).
De bestaande state9-, held-, uitworp-, uittrap- en normale terugkeer werken
voor hun al gereconstrueerde branches. De grotere spelreconstructie vereist
nog verdere oorspronkelijke speler-/keeperacties, wedstrijdregels,
rendererqueue, camera, FX, scheduler, muziek en audio-uitvoer. Deze uitbreiding
neemt een werkelijk bereikte actiegrens weg en bewaart de volgende grens
met haar originele adres; zij is geen voltooid zelfstandig spel.
