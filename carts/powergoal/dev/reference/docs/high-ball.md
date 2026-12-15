# Hoge-balacties `0x31c52/0x31c5a` en `0x31f16/0x31f1e`

De M12-module voert beide daadwerkelijk bereikte families volledig uit: de
voorbereiding, oorspronkelijke hoogteboog, balcontact, eventuele pass of schot,
landing, herstelbeelden en de echte terugkeer naar de aanroeper. Ook de twee
naastgelegen passingangen zijn vertaald en tegen de originele instructies
vergeleken. **25.569 oorspronkelijke-instructiegevallen**, waaronder **128
complete actiecoroutines**, en **259 natuurlijke MAME-intervallen** zijn groen.
De term *hoge-balactie* beschrijft het geteste hoogte- en contactgedrag; aan de
families wordt geen onbewezen specifieke voetbalnaam toegekend.

| Bestand | Contract of bewijs |
|---|---|
| [recovered_high_ball.c](../logic/recovered_high_ball.c) en [header](../logic/recovered_high_ball.h) | Vier ingangen, oorspronkelijke RAM-velden, levende registers en geordende events |
| [routine-map.json](../build/pwrgoal/high-ball/routine-map.json) | Zes C-records, exacte code-/dataintervallen, ROM-bytehashes, callers en hergebruikte helpers |
| [validation.json](../build/pwrgoal/high-ball/validation.json) | Alle gevarieerde gevallen, complete tijdlijnen, natuurlijke vergelijkingen en 22 actuele bronhashes |
| [validate_high_ball.py](../scripts/validate_high_ball.py) | Herhaalbare oorspronkelijke MC68020-oracle en C-vergelijking |
| [high-ball-captures.md](high-ball-captures.md) | Onafhankelijke MAME-opnamen, echte stackreturns, captureherkomst en onvoltooide pogingen |
| [native invoerherkomst](../captures/high-ball-native-m11-boundaries/provenance.json) | Bevroren M11-grensstates, uitdrukkelijk native invoer en geen MAME-bewijs |
| [historische callerreproductie](../reference/native-m11-caller/README.md) | Zelfstandig opnieuw bouwen en vergelijken van de oorspronkelijke M11-host en zijn uitleesprobe |
| [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) | Oorspronkelijke bytes en instructies naast C, tabellen, blokannotaties en receipts |

Alle ROM-intervallen hieronder hebben een exclusief eindadres. De module is
gebonden aan de meegeleverde gedecodeerde Power Goal 2.5O-maincpu-ROM met SHA256
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

## Ingangen, registers en echte callers

| Ingang | Variantwoord actor `+0x8a` | Familie en eind-RTS | Oorspronkelijke AI-call → return |
|---|---|---|---|
| `0x31c52` | `0xffff`: schot | Eerste familie → `0x32ed4` | `0x2fcd6 → 0x2fcdc` |
| `0x31c5a` | `0`: pass | Eerste familie → `0x32ed4` | `0x2fcbc → 0x2fcc2` |
| `0x31f16` | `0xffff`: schot | Tweede familie → `0x32f2e` | `0x2fd3a → 0x2fd40` |
| `0x31f1e` | `0`: pass | Tweede familie → `0x32f2e` | `0x2fd30 → 0x2fd36` |

A2 is de actorpointer; A5 is de werkbasis `0x410000`. De ingangen herladen hun
actiegegevens uit RAM en initialiseren zelf **D7.w = 42**. De bij de call
toevallig aanwezige D0/D1/D2 zijn geen verborgen actieparameters. D7 blijft
daarna wel levend over iedere yield. In het herstel blijven ook tabelpointer
A3 en posewoord D5 levend. Het C-stateobject bewaart precies die waarden;
tellers `+0x58`, actorpose `+0x5a` en hoogteaccumulator `+0x9a` blijven op
hun oorspronkelijke plek in de actor.

Iedere ingang schrijft contextwoord `0x410836 = 0x11`, zet bit 5 van
actorbyte `+0x00`, wist snelheden `+0x88` en `+0x04`, en initialiseert
actorhoogte en accumulator op nul. Beide families tellen eerst 16 bij de
**lage byte** van richting `+0x5c`. De eerste gebruikt vervolgens `LSR.W 5`
en de acht facingwoorden op `0x31e12`; de tweede gebruikt `ANDI.W 0xc0`.
Dit verschil blijft behouden, ook bij niet-nulle hoge richtingbytes in de
randgevallen.

Na de actie-RTS voert elk van de vier selectorreturns de staart `0x2fe7e`
uit: **`MOVEQ #-1,D0; RTS`**. De volgende stap hoort bij de oorspronkelijke
caller:

| Callercontext | Vervolg |
|---|---|
| Buitenste speciale AI-selector | Return `0x2f798`, NOP en beslisbranch `0x2f79a`; daarna choice-reset via `0x2f778/0x2f98a` en terug naar `0x2f77e` |
| Geneste aanval via `0x310fa` | Return `0x31100`, dan `0x3110e`: schrijf actor `+0x28 = 0xffffff00` en `+0xc2 = 0xffff`, gevolgd door de bestaande return |
| Geneste aanval via `0x31256` | Return `0x3125c`, dan dezelfde twee writes op `0x3125e`, RTS via `0x3127c` en `0x2f7b0 → 0x2f77e` |

De twee geneste staarten gebruiken de reeds geteste
`powergoal_aerial_attack_return`. Zij voeren geen choice-reset uit. De
actie zelf springt ook nergens naar spelerreset `0x14ba8`. De host bewaart
dus de caller over alle yields en hervat hem **in dezelfde actorupdate**
waarin de echte eind-RTS wordt bereikt.

Beide bevroren M11-native grenzen komen uit de geneste aanvallende caller.
Alle drie complete natuurlijke opnamen bewaren onafhankelijk de stack met
hun eigen actiereturn, `0x3125c` en `0x2f7b0`. De twaalf gerichte callertests
voeren beide echte actie-RTS'en, alle vier selectorreturns en beide geneste
aanvalstaarten uit; het buitenste resetcontract blijft afgebakend op
beslispunt `0x2f79a`.

## Hoogte, poses en volledige duur

De gedeelde integrator **`0x31e70..0x31e82`** telt D7 met `ADD.W` bij
actor `+0x9a`, leest dat gewrapte woord terug, voert `ASR.W 1` uit en
schrijft de uitkomst naar hoogte `+0x0a`. Daarna verlaagt `SUBQ.W #3,D7`
de impuls. De actor-X/Y veranderen in deze actie niet. De bal krijgt wel
zijn eigen oorspronkelijke positieaanpassingen.

Bij de normale beginimpuls 42 zijn er **29 niet-negatieve hoogtebeelden**,
met een maximum van **157**. De 29e integratiestap levert hoogte nul; pas
de 30e levert een negatief woord en neemt de landingsbranch. Met de vier
voorbereidingsbeelden is dat **interval 33: hoogte 0**, gevolgd door
**interval 34: landing en sound `0x74`**. Hoogte nul alleen is daarom geen
betrouwbare aanduiding van de landingsgebeurtenis.

Onderstaande referentie gebruikt een vrije bal buiten contactafstand. De
complete oracle heeft daarnaast vroeg contact, later contact, reeds bestaand
bezit, ontbrekend bezit bij vrijgave en gewijzigde match-/inputwaarden.

| Fase | Eerste familie `31c52/31c5a` | Tweede familie `31f16/31f1e` |
|---|---|---|
| Voorbereiding | 4 beelden, pose 0 | 4 beelden, pose 0 |
| Contactfase | Maximaal 14 beelden, pose 1 | Maximaal 8 beelden pose 1, daarna 8 beelden pose 2 |
| Bal vasthouden | 3 beelden, pose 2 | 3 beelden, pose 2 |
| Vrijgave en vervolg | 10 beelden, pose 2 | 6 beelden, pose 3 |
| Resterende valhoogten | Pose 3; in deze referentie 2 beelden | Pose 4; in deze referentie 4 beelden |
| Eerste landingsherstel | Tabel `31e08`: 2 beelden pose 3 en 7 beelden pose 2 | 6 beelden pose 5; daarna oorspronkelijke facingconversie `3217c` |
| Gedeeld opstaan | `32e9a`, tabel `32ed6`: 20 / 8 / 6 / 10 beelden | `32ee8`, tabel `32f30`: 20 / 10 / 6 / 10 beelden |
| Voltooiing | 86 tekenupdates, daarna RTS in interval 87 | 85 tekenupdates, daarna RTS in interval 86 |

Vroeg balbezit verkort de contactfase. De latere valfase neemt de resterende
integratiestappen over, waardoor de normale totale duur gelijk blijft.
Het bezitbit van de **bal** kan die fase ook beëindigen wanneer een andere
actor eigenaar is. Alleen het eigen bezitbit van actorbyte `+0x01`, bit 6,
beslist of deze actor tijdens de vrijgave werkelijk een pass of schot uitvoert.

De lussen verlagen het oorspronkelijke woord vóór de voortgangstest en
gebruiken de N-vlag met `BMI/BPL`. Zo gaat `0x8000 → 0x7fff` door met tekenen.
Een gewone signed vergelijking van de oude teller zou bij die rand anders
werken. De hersteltabellen laden na een negatieve teller meteen een nieuw
count/posepaar en tekenen in dezelfde interval: de opgeslagen tellers
19/7/5/9 betekenen daarom 20/8/6/10 beelden. De nieuwe tests vergelijken
de nul-, teken- en wrapgrenzen op dertien echte loopingangen.

Tijdens het gedeelde opstaan is **D5** de actuele pose. Actor `+0x5a`
behoudt dan zijn eerdere waarde. De eerste familie gebruikt de basis
`0x0f7c + (D5 << 3)`. De tweede gebruikt bij D5 < 2 basis `0x1044` en
anders `0x0f7c`, telkens met dezelfde pose-offset. Het sentinelwoord
`0xffff` wist uitsluitend bits 7 en 5 van actorbyte `+0x00` en voert
de echte `RTS32ed4` of `RTS32f2e` uit.

## Contact, balplaatsing en vrijgave

Beide contacthelpers verwerpen een reeds bezeten bal en een **unsigned**
actorafstand `+0x72` groter dan `0xf0`. Vervolgens gebruiken zij gesigneerde
hoogtevergelijkingen op afzonderlijk gewrapte woorden:

| Helper | Ondergrens | Bovengrens |
|---|---|---|
| `0x31e42` | Actorhoogte | Actorhoogte + `0x260` |
| `0x3219e` | Actorhoogte + `0x20` | Gewrapte ondergrens + `0x220` |

De gedeelde staart `0x31bd6` weigert contact bij een niet-nul matchwoord
`0x410090`. Anders voert zij de oorspronkelijke claim `0x2b22a` uit,
zet bit 3 van de hoge balflagbyte en wist balsnelheid en verticale snelheid.
De echte eigenaarpointer, eigenaarflags en bezitsgeschiedenis komen uit de
bestaande claimhelper. De body en voorwaardelijke schaduw zijn in deze
interval **al aangevraagd vóór de contacttest**.

Na een bodyaanvraag tijdens het vasthouden wordt de balpositie aangepast
zolang de actor eigenaar is. De eerste familie gebruikt de XY-paren op
`0x31e22` en hoogte `actorhoogte + 0x180`. Haar indexpad is bijzonder:
`ADDI.B #0x90` en `LSR.B #5` behouden de hoge byte van D0; de uiteindelijke
`D0.w` wordt voor de geïndexeerde `MOVEM.W` gesigneerd uitgebreid.
De tweede familie gebruikt de XYZ-triples op `0x32026`, met eerst lage-byte-
afronding met 16 en daarna `LSR.W 5`. Vlak vóór haar release volgt nog een
afzonderlijke plaatsing uit `0x320f8`, nu zonder die afronding. Alle
positieoptellingen behouden de oorspronkelijke 16-bit wrap.

| Vrijgavekeuze | Oorspronkelijke argumenten |
|---|---|
| Schot, inputbyte `+0x29` bit 4 gezet | Richting na `0x303ba`, snelheid 64, verticale longword `0xffe60000` |
| Schot, bit 4 niet gezet | Richting na `0x303ba`, snelheid 66, verticale longword `0x000c0000` |
| Pass, inputbyte bit 5 gezet | Afstand `0x0500`, snelheid 34 |
| Pass, bit 5 niet gezet | Afstand `0x0900`, snelheid 42 |

De module gebruikt de bestaande, afzonderlijk gekoppelde launchwrappers
`powergoal_aerial_shot` (`0x32f92`) en `powergoal_aerial_pass` (`0x32f42`).
Hun oorspronkelijke tabel `0x32fe2` kiest de curve. Een rechte pass of schot
vraagt respectievelijk één sound `0x68` of `0x69` aan; een curve kan dezelfde
sound tweemaal aanvragen. Die dubbele request blijft behouden.

De geordende release-event benoemt de werkelijke bezitclear op `0x2afb4`
of `0x2b0f0`: eerst de soundaanvragen, dan de clear, vervolgens het nieuwe
bodybeeld. Het landinggeluid `0x74` komt vóór het eerste landingsbeeld.
Deze families vragen zelf geen slachtofferreactie, callback of nieuwe
actor-/effecttaak aan.

## Oorspronkelijk beeldcontract

De actie bewaart de wereldpositie en hoogte van de daadwerkelijke drawcall.
De bijbehorende selector
`powergoal_ai_high_ball_images` staat in de bestaande
[AI-animatiemodule](../logic/recovered_ai_animation.c) en heeft eigen
[instructiebewijs](../build/pwrgoal/ai-animations/original-instruction-validation.json).

| Helper | Pose- en richtingkeuze | Zes ROM-basissen |
|---|---|---|
| `0x31e82` | `((facing >> 4) & 12) + actorpose` | Tabel `31ef2`: `09c6 / 1261 / 1261 / 18da / 18da / 18da` |
| `0x321d0` | Tabel `32242[facing >> 5] + actorpose`; waarden `0 / 6 / 6 / 12 / 18 / 24 / 30 / 30` | Tabel `32252`: `08ee / 1136 / 1136 / 17e8 / 17e8 / 17e8` |

Beide helpers gebruiken oorspronkelijke XYZ-projectie `0x45fa`. Hun
unsigned clip test `(projected_x + 224) < 448` en
`(projected_y + 128) < 384`, telkens modulo 16 bits. Buiten die clip
vervallen zowel body als de daaropvolgende `0x177fa`-schaduwaanvraag.
Binnen de clip kiest een schaal onder `0x20000` tabelslot **LOD + 3**,
ook voor LOD 0, en verdubbelt de schaal vóór `0x4730`.
Het volledige actor-renderwoord `+0x20` blijft behouden.

De body gebruikt de werkelijke hoogte; de afzonderlijke schaduw gebruikt
dezelfde wereld-X/Y en grondhoogte nul. Die schaduwhelper heeft daarna
nog eigen projectie- en queuevoorwaarden. De directe herstelrenderer
`0x1796e` gebruikt zijn oorspronkelijke facing-/clipcontract, grondhoogte
nul en geen schaduwaanvraag. Een helper-entry-kandidaat is daarom geen
bewijs dat er werkelijk een spritequeuecall volgde.

De gameplaymodule maakt camera-/queuewrites niet na. De aangesloten
teamhost voert de oorspronkelijke cacheoverdracht apart uit: `+0x4c/+0x4e`
worden bijgewerkt, `+0x54` alleen wanneer de customclip slaagt en `+0x50/+0x52`
blijven behouden. Het [teamrapport](../build/pwrgoal/team-host/validation.json)
bevat daarvoor 81 nieuwe vergelijkingen met de originele projectie.
Dit onderscheid bewaart de gameplay-core, de concrete projectie en het
atlasbeeld als afzonderlijk controleerbare onderdelen.

## API en integratie

`powergoal_high_ball_begin(state, entry)` initialiseert uitsluitend de
native coroutine-state. `powergoal_high_ball_tick(ram, actor, state, rom,
cosine_q14, atan_table)` loopt vervolgens door tot de volgende echte
yield `0x974` met wachtwoord 1, de eind-RTS of een expliciete externe grens.

De uitvoer geeft `continuation`, `yielded`, `finished` en het geordende
eventarray. `player` is een samenvatting van **dezelfde** requests en mag
niet als een tweede eventreeks worden afgespeeld. Per interval is er
maximaal één bodykandidaat. Voor `31e82/321d0` benoemt `render_table` de
zes-basistabel en is `pose_offset` de letterlijke pose; de host mag die
waarde niet nogmaals met acht vermenigvuldigen. Voor `1796e` is
`render_base` reeds de oorspronkelijke directe basis en is de tekenhoogte nul.

De host verwerkt body-/schaduwprojectie en soundpublicatie, laat de normale
balloop en overige actors doorgaan en bewaart de caller. Een voltooiing op
`32ed4/32f2e` krijgt geen extra wachtupdate. Onbekende ingangen en
hervatpunten blijven `player.external_entry`; een foutadres van de bestaande
launchberekening blijft `fault_entry`. Er wordt geen vervangende spelregel
of willekeurige balvlucht gekozen.

## Wat precies is vergeleken

| Oorspronkelijke-instructiegroep | Gevallen |
|---|---:|
| Vier ingangen, byteafronding en initialisatie | 4.096 |
| D7, woordaccumulator, `ASR.W` en overflow | 4.096 |
| Signed hoogtevensters, unsigned afstand en echte claim | 1.920 |
| Drie balplaatstabellen, byte-/woordindexering | 3.072 |
| Pass-/schotprofielen, curves, geluid en launch | 1.024 |
| Dertien loopingangen met nul-, teken- en wrapranden | 104 |
| 128 complete actiecoroutines van alle vier ingangen | 11.072 |
| Twee bevroren native M11-invoeren via oorspronkelijke actiebytes | 173 |
| Echte RTS'en, selectorreturns en geneste callerstaarten | 12 |
| **Totaal** | **25.569** |

De geïsoleerde oracle voert de oorspronkelijke MC68020-instructies uit in
Unicorn. Alleen de benoemde bodyhelpers `31e82`, `321d0`, `1796e` en
soundbody `1886` worden requestgrenzen. Beslissingen, hoogte, contact,
bezitswijzigingen, launch, counters en stacks blijven oorspronkelijke
instructies. Alle 128 KiB Work RAM buiten 544 begrensde synthetische
stackbytes worden vergeleken. Iedere oorspronkelijke geheugenwrite wordt
ook op adres en volledige accessbreedte tegen de toegestane scope getoetst.
Het rapport bewaart die write-inventaris en de geordende body-/schaduw-,
claim-, sound- en release-events. D7, A3, D5 en echte yield-/RTS-eindpunten
worden apart gecontroleerd.

### Drie volledige natuurlijke MAME-opnamen

| Capture | Werkelijke ingang | Intervallen | Claim | Release | Landing met sound 74 |
|---|---|---:|---:|---:|---:|
| [31f16-001](../captures/high-ball-31f16-001/run.json) | `0x31f1e`, actor `0x4131c8` | 86 | 14 | 18, sound 68 | 34 |
| [31c52-002](../captures/high-ball-31c52-002/run.json) | `0x31c5a`, actor `0x4130c8` | 87 | 5 | 9, sound 68 | 34 |
| [31f16-002](../captures/high-ball-31f16-002/run.json) | `0x31f16`, actor `0x412fc8` | 86 | 6 | 10, sound 69 | 34 |

Per interval vergelijkt de C-replay **875 expliciet opgesomde WorkRAM-bytes**
en **2.046 gedeelde soundproducerbytes**. De twee bytes van de onafhankelijk
bewegende audio-CPU-consumerpointer worden afzonderlijk vastgelegd. De C-state
blijft over de hele actie bestaan; de oorspronkelijke before-RAM levert
iedere interval de echte tussentijdse wijzigingen van andere game-taken.
Alle framewoordovergangen zijn gecontroleerd op precies één update.

De drie captures bewaren 91, 87 en 124 werkelijke spritequeuecalls naast
hun helperkandidaten. De grafische bewijslaag koppelt die IDs, poses,
renderwoorden en tijdlijnen afzonderlijk aan de atlas. De finale interval
bewijst de echte actie-RTS; de volledige 128 KiB RAM vóór die RTS, na haar
return en na de selectorstaart zijn gelijk. SP verbruikt twee returnadressen
en D0 is daarna `0xffffffff` op de echte caller `0x3125c`.

Deze 259 natuurlijke intervallen worden niet opnieuw bij de 25.569
gevarieerde instructiegevallen opgeteld. De onvoltooide pogingen
`high-ball-31c52-001`, `-003` en `-004` blijven herkenbaar als
`complete:false`; een later hergebruikte resume-PC wordt nooit aan een
onderbroken actie vastgeplakt. Een volledige natuurlijke opname van de
exacte schotingang `31c52` wordt hiermee niet geclaimd. Die ingang heeft
wel de complete oorspronkelijke-instructieoracle, de gedeelde natuurlijke
familie-opname en de afzonderlijk geteste vrijgavebranches.

### Native M11-invoer en geïntegreerd vervolg

De historische neutrale fixture stopt na 2.411 complete updates op
`31f16`, actor `4132c8`; de input-8-fixture stopt na 1.701 updates op
`31c52`, actor `412fc8`. Beide volledige RAM-bestanden, oorspronkelijke
bron-/archiefhashes en callerprobe zijn meegeleverd. De twee geïsoleerde
actie-replays houden overige actors en de vrije balloop stil en bewijzen
86/87 actie-intervallen zonder balclaim. Zij zijn geen tijdlijn van de
hele wedstrijd.

De aangesloten host laat die overige taken wel doorlopen. Het actuele
[teamrapport](../build/pwrgoal/team-host/validation.json) en
[team-host.md](team-host.md) bewaren de daardoor verschillende contact-
en vrijgavemomenten. In het neutrale scenario volgt bijvoorbeeld claim
2424, schot 2428 en echte return met AI op 2497. In het input-8-scenario
claimt de keeper de bal op 1713; de veldspeler maakt zijn actie af zonder
eigen release en hervat de AI op 1788. De verdere expliciete grenzen
`ca22` en `1daac` behoren tot de volgende controllers, niet tot een
onafgemaakt herstel van deze module.

## Herhalen en verdere scope

Vanuit de projectmap, met de analyseafhankelijkheden geïnstalleerd:

```bash
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/validate_high_ball.py

python3 reference/native-m11-caller/reproduce.py \
  --out /tmp/powergoal-m11-caller-replay.json
```

De eerste opdracht controleert standaard alle drie complete captures en
schrijft de permanente receipt. `--capture` kan een nieuwe complete opname
opgeven; gebruik `--out` voor een afzonderlijk experimenteel rapport.
`--quick` is alleen een verkorte ontwikkelcontrole en vervangt de volledige
suite niet. De natuurlijke capturer, inputscenario's, NVRAM, debuggercommando's
en de herhaalopdrachten staan in [high-ball-captures.md](high-ball-captures.md).
De historische callerreproductie bouwt beide M11-varianten uit meegeleverde
bronnen en voegt geen MC68020-gevallen aan de nieuwe suite toe.

De algemene scheduler, onderbreking door andere actorprogramma's, originele
F3-queuecompositie, volledige audioprocessor en overige spelacties zijn geen
impliciet onderdeel van dit subsystembewijs. De volgende daadwerkelijk
bereikte controllers en de bestaande grenzen staan in
[next-steps.md](next-steps.md). De volledige byte-/C-/bewijskoppeling blijft
in de routinekaart en assemblyviewer beschikbaar om daar verder te bouwen.
