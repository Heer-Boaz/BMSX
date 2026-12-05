# Doelpuntactors, echte aankomst en aftrap-idle

> **Historische M13/M14-beschrijving, met M17-vervolg.** De oude 29.195
> instructiegevallen en 593 natuurlijke intervallen hieronder beschrijven
> hun toenmalige bronversies. M17 heeft `10118` en `10296` inmiddels
> aangesloten: zie [scorer-variants.md](scorer-variants.md) en het
> [volledige kleine nieuwe bewijsrapport](../build/pwrgoal/scorer-variants/validation.json).
> De actuele native grenzen zijn `16142` en `fe08`; lees
> [next-m17-boundaries.md](next-m17-boundaries.md). De oude grote rapporten en
> captures zijn in de bronZIP alleen als historische attestatie aanwezig;
> gewijzigde bronbindings staan zichtbaar in [het bewijsregister](../evidence/index.json).

De in M13 gestarte en in M14 uitgebreide module vertaalt de daadwerkelijk benodigde actorzijde van de
doelpuntketen: de scorerkeuze op `0xf550`, de volledige varianten `0xf6f2`
`0xf7a0` en `0xff04`, reacties 10 en 12, de echte formatiebeweging van reactie 13,
de wachtende aftrapspeler van reactie 14 en de bijbehorende officiële
formatie-, idle- en fluitroutes. **29.195 oorspronkelijke-instructiegevallen**
en **593 opeenvolgende natuurlijke MAME-intervallen** slaagden op die bronversies. De
onafhankelijke scoreropname eindigt bij de echte aankomst en `0x14ba8`.

De controller `0xca22` was al afzonderlijk vertaald. De scoretoekenning op
`0xc9ca` is op de bevroren M12-native grens reeds uitgevoerd en wordt hier
**niet nogmaals uitgevoerd**. Deze uitbreiding vult de actorcallbacks en
beweging in; zij maakt geen resultaatpresentatie of aankomstsignalen aan
namens nog niet uitgevoerde taken.

| Bestand | Inhoud |
|---|---|
| [recovered_goal_actor.c](../logic/recovered_goal_actor.c) en [header](../logic/recovered_goal_actor.h) | Coroutine, levende registers, officiële dispatcher en toegewezen werkers |
| [routine-map.json](../build/pwrgoal/goal-actor/routine-map.json) | Elf C-records, vijf publieke functies, 32 exacte coderanges en 22 tabelverwijzingen met ROM-hashes |
| [Historische bewijsattestatie](../evidence/index.json) | Identiteit van goal-actor/validation.json, oorspronkelijke instructiegevallen en de 36 toenmalige bronhashes; volledige oude tijdlijnen zijn niet meegeleverd |
| [validate_goal_actor.py](../scripts/validate_goal_actor.py) | Herhaalbare MC68020-oracle, volledige C-vergelijking en natuurlijke bewijsbinding |
| [capture_goal_actor.py](../scripts/capture_goal_actor.py) | Passieve opname van een oorspronkelijke goalactor tot de echte reset |
| [scoreropname](../captures/goal-actor-scorer-002/run.json) | 593 volledige voor/na-intervallen, registers, gedeeld audioram en originele drawcalls |
| [taakvolgorde](../captures/goal-order-003/run.json) | Volledige natuurlijke goal→aftrap, inclusief echte callbackregistraties |
| [PEA-instructieproef](../captures/goal-retry-pea-oracle-001/run.json) | Onafhankelijke MAME-controle van de twee ongebruikelijke retryreturns |
| [native M12-herkomst](../captures/goal-keeper-native-m12-boundaries/provenance.json) | De al gescoorde native grens; uitdrukkelijk geen oorspronkelijke MAME-opname |
| [matchcontroller](match.md), [teamhost](team-host.md) en [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) | Controllercontract, actuele integratie en oorspronkelijke ASM naast de C-definities |

Alle adressen zijn oorspronkelijke MC68020-byteadressen; eindadressen van
ranges zijn exclusief. De referentie is de meegeleverde Power Goal 2.5O-ROM,
SHA256
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

## Actietabel, callbacks en levende registers

De oorspronkelijke tabel op `0x5590` bevat onder meer:

| Actiewoord | Oorspronkelijke ingang | Huidig contract |
|---|---|---|
| 9 | `0xf550` | Echte registratie, camera-aanvraag, zichtbaarheidspoort en volledige RNG-variantkeuze; `f6f2/f7a0/ff04` volledig uitgevoerd |
| 10 | `0x10344` | Doorlopende verplaatsing en gewone of gelaagde beelden, tot een echte andere callback de actor onderbreekt |
| 11 | `0x1044e` | Andere oorspronkelijke goalreactie; blijft expliciet buiten deze module |
| 12 | `0x10584` | Volledige oorspronkelijke veldspeler-/keeperkeuze, registratie en doorlopende posetabel |
| 13 | `0x10608` | Formatiekeuze, draaien, bewegen, afremmen, echte aankomst en reset of aftrap-idle |
| 14 | `0x106be` | Registreert `0x10748`, voert de oorspronkelijke idle/draai uit en wacht daarna met beeld `0x11b8` |

De host mag deze ingangen pas starten nadat de echte callbackdispatcher
`0x168d6` of `0x1bedc` het betreffende actiewoord heeft gekozen. Een
callbackaanvraag en de uitvoering van de onderbroken actor zijn afzonderlijke
gebeurtenissen. De core levert de oorspronkelijke volgorde en de werkelijke
acceptatie uit het aangeleverde registratiemasker terug.

Een veldspeler registreert `0x168d6`. Reactie 12 registreert voor een actor
met byte `+1`, bit 5, juist **`0x1bedc`**. Die keepercallback springt bij
pendingbit 0 rechtstreeks naar de actietabel; zonder die bit gaat hij naar
`0x1bdf8`. Dat is een ander contract dan de veldspelerdispatcher, die ook
zijn eigen actorflagwrites uitvoert. De normale keeperreset blijft zichtbaar
als dezelfde-update voortzetting voor de host.

Het stateobject bewaart de oorspronkelijke levende waarden: D5, D6, D7,
de posetabelpointer en de geneste subroutinevoortzettingen. Actorvelden en
gedeelde waarden blijven in de oorspronkelijke RAM-indeling. Een `begin`
initialiseert uitsluitend dit native stateobject.

### Waarom D6 een expliciete ingang is

Reactie 10 overschrijft D6 niet op iedere route. Alleen bij een eigenaar van
dezelfde partij en een signed actorordinal kleiner dan 5 schrijft
`SCC.B D6` de lage byte, afhankelijk van het oorspronkelijke gewrapte
Y-venster. In de andere gevallen blijft de **onderbroken D6-byte** staan.
`TST.B D6` op `0x103e4` beslist vervolgens of de draai met acht wordt
vermenigvuldigd. Een standaardwaarde nul zou een andere beweging geven.

De oorspronkelijke `10d52/10d7c`-tekenstaart schrijft daarna:

```text
D6 = ((geschreven_fase & 0xff00) | (geschreven_fase & 0xf8)) >> 2
```

De hoge helft is nul door de eerdere `MOVEQ #80`. De eerste waarde en de
waarde na het tekenen zijn dus verschillende contracten. Gewone
AI-beelden laten D6 op 80 staan; diverse idle-/tabelhelpers bewaren D6.
De host moet de daadwerkelijk uitgevoerde voorganger bijhouden.

In de natuurlijke volgordeopname beginnen negen reactie-10-actors met D6=80,
evenals de tien vastgelegde reactie-12-actors. De scorer begint afzonderlijk
met D6=15. Alle D6- en D7-waarden van de 593 scorerintervallen zijn tegen
de oorspronkelijke registers vergeleken.

## De scorerkeuze en drie volledige varianten

`0xf550` registreert de callback, vraagt de oorspronkelijke camerawaarden
aan en alloceert de geluidswerker `0xf4f6`. Vervolgens voert `0xf570` een
echte projectietest uit:

```text
unsigned_word(projected_x + 288) < 576
```

Zolang die test faalt, volgt uitsluitend `wait1` en een nieuwe test. De RNG
wordt dan niet gebruikt en er is nog geen scorervariant gekozen. Dit is een
zichtbaarheidspoort, geen met een geschatte duur vervangbare pauze.

Bij zichtbaarheid kiest `seed & 0x78` één van de zestien doel-/tabelparen
op `0xf476`. D7 bewaart het gepakte doel `Y:X`; de zijdebit kan alleen het
X-woord negatief maken. D5 bewaart de oorspronkelijke renderword, inclusief
de apart gezette hoge bit voor de betrokken zijde. De echte RNG `0x1fbe`
werkt het seedwoord bij en selecteert via vermenigvuldiging en een signed
relatieve offset de variant.

De volledige keuze is vertaald. De na M17 nog niet vertaalde varianten behouden
hun letterlijke ingang als grens: `f84e`, `fc98`, `fe08` en `10036`.
`10118` en `10296` zijn nu aangesloten met eigen nieuw bewijs.
Ook het zeldzame effectpad `52be` en vervolg `f9f2`
blijven expliciet; de voorafgaande score-/zijdevergelijking en writes zijn
wel uitgevoerd en tegen de ROM vergeleken.

### `0xf7a0`

De actor loopt eerst via `10b7a` naar het oorspronkelijke doel en draait
via `10c20` in lage-bytestappen van acht. De normale variant zet het
duurwoord op **240 uitgevoerde tekenupdates**. Iedere update bevat beweging,
een `10d52`-onderbeeld en een afzonderlijk overlaybeeld via `dad4/10dd6`.

De posetabel op `0xf78e` bevat counts `6/6/6/6` en offsets `0/8/16/8`.
De echte `SUBQ.W` staat vóór de eerste draw, ook na de relatieve rewind.
Een cyclus levert daarom **5/6/6/6** beelden. Het onafhankelijke duurwoord
beëindigt de volledige loop na 240 beelden; er wordt geen gelijke hostcyclus
van 24 frames aangenomen.

### `0xf6f2`

Deze volledig geteste sibling gebruikt dezelfde benadering en onderbeelden,
maar tekent de overlay rechtstreeks via `31a0`. De drie LOD-bases op
`0xf6da` worden opgeteld bij de letterlijke pose `0/1/2/1`; er wordt geen
facingindex bijgeteld. De renderword komt uit **D5 hoog**, waardoor de
overlay bijvoorbeeld `0x8003` kan gebruiken naast onderbeeldword `0x0003`.

De counts `10/6/30/12` leveren daadwerkelijk **9/6/30/12** tekenupdates
per cyclus. De normale vier herhalingen geven **228 overlayupdates**.
Ook hier blijft de precieze signed countdown en de relatieve rewind staan.

### `0xff04`: glijden, callbacks en opstaan

De native cameravolger maakt de echte zichtbaarheidspoort op update 2619
vrij. De oorspronkelijke RNG kiest daar `ff04`; er wordt geen variantkeuze
aangepast. Deze route loopt eerst via `10b7a` naar haar ROM-doel, zonder de
extra `10c20`-uitlijning van de twee eerdere varianten.

De lage facingbyte bepaalt op `ff0e` of D5 laag de poseverschuiving 6 krijgt
of D5 bit 31 wordt gewist/gezet. D5 hoog blijft de renderword. De drie
bases op `fed6` zijn `1375`; de directe `31a0`-request gebruikt
`base + pose + D5.w`. Er is één body, met grondprojectie en zonder nieuwe
spelerprojectiecache, onderbeeld of `dad4`-offset.

De aanvankelijke posetabel `fedc` bevat `8:0,12:1,8:2,60:3,8:2,8:1,4:4,4:5`.
De marker `fff6` roept de levende A4-callback `ffa6` aan. Die verlaagt de
werkelijke teller op `410778`, aanvankelijk 30. Bij verder herhalen verwijdert
de ROM de eigen JSR-return van de stack, springt tien bytes terug in A3 en
herlaadt de teller vóór de volgende aftelling. Na de laatste herhaling zet
zij A4 op `ffbc` en leest eerst het slotpaar `8:2`; de volgende marker `8000`
roept die nieuwe callback aan. Een algemene negatieve-eindmarker zou hier
zowel timing als controlflow verkeerd reconstrueren.

Elke glij-update beweegt eerst met de huidige snelheid. Daarna verlaagt
`SUBI.W #c0` het afzonderlijke 8.8-snelheidswoord; alleen het teken van het
gewrapte resultaat bepaalt het wissen. De hoge byte daarvan vervangt
uitsluitend actorbyte `+89`. De finalecallback `ffbc` gebruikt bases `0f7c`,
de poses `16/24`, counts `8/8` en de richtingafhankelijke `10dd6`-body. Het
nulwoord springt rechtstreeks naar **`f5f0`**. Deze variant voert dus geen
veertig-updatebewegingsstaart op `f5d8` uit.

De volledige slide telt **321 beelden**:111 bij de eerste traversatie,
29×7 bij de rewinds en7 bij het slotpaar. De finale telt **15 beelden**.
Acht volledige oorspronkelijke ketens, één per doelrichting, vergelijken
beweging, renderrequests en echte formatieaankomst. Op iedere glij- en
finaleyield matchen bovendien **A3, A4, D5, D6 en D7**. Nog 1.024 gerichte
gevallen vergelijken bytefacing, D5-bit/woordgedrag, callbackrewinds en
snelheids-/counterranden met de oorspronkelijke instructies. De bestaande
593 natuurlijke intervallen betreffen `f7a0`; er wordt hier geen afzonderlijke
natuurlijke `ff04`-opname geclaimd.

### Gemeenschappelijke voltooiing

De varianten `f6f2/f7a0` gaan naar `0xf5d8`: veertig echte beweeg-/tekenupdates
met de oorspronkelijke `DBRA`-teller 39. Daarna stopt de actor de geluiden
`9e`, `89`, `b8`, `be` en `ba`, vraagt de afzonderlijke `b1`-werker aan,
verplaatst de oorspronkelijke cameravolger en zet de bal volgens `f630`
op zijn beginpositie. Andere toegewezen werkers vragen de officiële
formatiecallback en de normale camera aan.

`0x1086e` schrijft actiewoord 13 en pendingbit 0 bij de twintig
veldspelers, met uitzondering van de huidige actor en niet-positieve
actorflags. De aanvragen blijven in oorspronkelijke volgorde staan;
geweigerde callbacks worden niet als uitgevoerd behandeld. De scorer
schrijft daarna zijn eigen actiewoord 13 en begint de formatiebeweging
**zonder een extra yield**.

## Formatie en werkelijke aankomst

Reactie 13 gebruikt de bestaande, oorspronkelijk geteste helper `0x2d662`
voor het doel. Die helper kan de echte aftrapbal claimen, inclusief de
oorspronkelijke bezitsgeschiedenis. De core meldt die call als een geordend
claim-event; de host mag de claim niet een tweede keer uitvoeren.

De eerste fase bepaalt richting en afstand opnieuw, versnelt met de
oorspronkelijke signed begrenzing en tekent na de beweging. Na de
unsigned gewrapte richtingtest volgt de echte `10ace`-benadering. De
remdrempel bewaart de opmerkelijke combinatie van `ADDQ.W`, `ADDQ.B`,
`LSR.W`, `ADDX.W`, `MULU.W` en `ADD.W`. Vooral bij `0xff/0x100` zou een
gewone gehele-getalformule andere resultaten geven.

Pas na de echte subroutineretour voert **`0x106b0`** het volgende uit:

1. Verhoog het aankomstwoord `0x4106de` met één.
2. Vergelijk de actor met de echte eigenaar op `0x411b8a`.
3. Ga voor de eigenaar door naar `0x106be`; spring voor andere veldspelers
   naar `0x14ba8`.

Een keeper die rechtstreeks actie 13 krijgt, gaat volgens de oorspronkelijke
bit-5-test naar `0x1bdf8`. Die route verhoogt de veldspeleraankomstteller niet.
Een inactieve actor waarvoor `2d662` de inkomende D0/D1 zou bewaren, valt
buiten dit actieve-veldspelercontract en houdt die originele grens expliciet.

### De officiële eenentwintigste aankomst

De official heeft zijn eigen actor op `0x413ac8`, taak 24, en registreert
**`0x70e0`**. Die dispatcher gebruikt de eerste gezette bit in het
16-bitflagwoord. Alleen een nieuwe prioriteit start een andere handler;
dezelfde prioriteit of geen flags registreert de callback opnieuw en keert
terug naar de onderbroken taak.

De werker `0xf694` zet de hoge flagbit en vraagt callback 24 opnieuw aan
zolang de echte callbackcarry weigering meldt. Index 0 van tabel `70a0`
selecteert `0x7108`; dit mag niet worden vervangen door een onvoorwaardelijke
formatie-entry voor iedere callback 24.

`0x7108` bepaalt zijn oorspronkelijke maximumsnelheid uit afstand/60,
loopt via `0x7c60` naar `(0,0x1200)` en draait daarna in stappen van vier.
Pas nadat de draai echt gereed is, verhoogt **`0x7172`** het aankomstwoord.
Daarna volgen de eigen reset `6fa8`, callbackregistratie en gewone idle.
Twintig echte veldspeleraankomsten plus deze officiële aankomst kunnen dus
de oorspronkelijke doelwaarde 21 bereiken.

De normale officialroute `6fd0` en haar werkelijke beweging/idle zijn
eveneens vertaald. De aparte blikanimatie `7ae6` blijft een expliciete grens
wanneer de oorspronkelijke match-/timergates en RNG haar selecteren.
Tijdens matchstate 2 neemt `7b30` die blikroute niet.

## Aftrap-idle en fluitroute

`0x106be` registreert onmiddellijk de echte aftrapcallback **`0x10748`**.
Daarna roept de speler `15510/1556c` aan. Die idlehelper bevat zelf een
`wait1`; de draai `10a8c` wordt pas na het hervatten uitgevoerd. Na uitlijning
tekent `10700` beeld `11b8` met de oorspronkelijke renderword en wacht
op de echte callback. De al bestaande aftrapcoroutine behandelt vervolgens
`10748` tot zijn eigen reset.

De officiële fluitroute `0x7a64` gebruikt tabel `7a3e`. De marker `0x8028`
wordt via `EXT.W` van de lage byte **40**, vraagt geluid **`0x71`** aan
en wist `0x4107a2`. De volledige eerste-entryreeks bevat **79 tekenupdates**;
het geluid hoort bij draw 22. De volgende interval bereikt de werkelijke
reset naar `6fa8`. Deze timing komt rechtstreeks uit de originele loop,
inclusief het aftellen vóór de eerste draw.

## Renderercontract: onderbeeld, overlay en officiële cache

De core levert geordende renderrequests. `event_index` koppelt elk
metadatarecord aan hetzelfde `MATCH_RENDER`-event; het zijn geen twee
onafhankelijke drawlijsten.

| `cache_projection` | Oorspronkelijk contract | Taak van de renderer |
|---|---|---|
| 0 | Directe sprite of `dad4`-overlay zonder nieuwe actorcache | Projecteer met het originele anker; behoud afzonderlijke overlayclip |
| 1 | Spelergrondhelper schrijft `+4c/+4e` en ruwe schaal `+54` vóór de late clip | Schrijf precies die cachevelden; de core heeft fase en snelheid al aangepast |
| 2 | Official `7b76/7ba2`: vroege clip vóór fase-/snelheidswrites | Pas de officiële beeldhelper eenmaal toe op echte RAM en echte projectie; de corekandidaat gebruikt een vooraf gekopieerde actor |
| 3 | Official `7bd6`: direct beeld zonder facingoptelling | Voer de oorspronkelijke clip en zichtbare `+28/+2a`-cachewrite uit |
| 4 | Speler `179d0`: tabel-/pose-aanvraag met schaalafhankelijke LOD-keuze | Gebruik tabel/pose en echte projectieschaal; `graphic` is hier alleen de gewone kandidaat |

`10d52/10d7c` wijzigen hun fase ook als de latere clip faalt. De official
doet juist de vroege clip vóór fasewrites. Een host die beide helpers met
dezelfde volgorde behandelt, verandert de animatiefase.

`dad4` levert **geprojecteerde pixeloffsets**, afhankelijk van LOD, facing,
de reeds bijgewerkte fase en het oorspronkelijke conversiewoord D4.
Die offsets zijn geen wereldcoördinaten. Onderbeeld en overlay behouden
hun eigen zichtbaarheid. Bij de geëxporteerde schermomkering worden de
offsets op de daarvoor beschreven manier aan het schermanker toegepast;
er wordt geen nieuwe hoogte of schaduw verzonnen.

De gewone doelpuntbeelden gebruiken grondprojectie, dus renderhoogte nul.
De officiële beelden gebruiken facing `+2c`, loopfase `+36` en renderword
nul. Hun zichtbare cache ligt op `+28/+2a`, niet op de spelerscache.
De aanvullende M13-beeldhelpers hebben hun eigen originele-instructiebewijs
in [AI-animatie](ai-animation.md).

## De onverwachte retryreturn blijft zichtbaar

De taken op `0xcd64` en `0xcd76` verwerken callbacklijsten met een signed
count en de oorspronkelijke `failed_count - 1`-conventie. Bij een
negatieve count gaan zij direct naar taakexit `0xb18`. De C-port wijzigt
die conventie niet.

Hun `PEA 0(PC)` is ongebruikelijk: de eerste pusht **`0xcd66`**, de
tweede **`0xcd78`**. Dat zijn de adressen van hun eigen extensiewoord,
niet de veronderstelde lijstherlaadingangen. De gerichte
[MAME-proef](../captures/goal-retry-pea-oracle-001/debug.log) voert beide
oorspronkelijke instructies afzonderlijk uit en bewaart de echte stackwaarden.
Dit is een **gecontroleerde instructieproef**, met expliciet ingestelde PC
en SP, en wordt niet als natuurlijke gamecapture geteld.

Als een lijst werkelijk `wait1` uitvoert, bewaart de port daarom de letterlijke
volgende RTS-grens `cd66/cd78`. Het vervolg van die onverwachte byteflow is
niet vervangen door een gerepareerde retrylus. De volledige natuurlijke
goalopname start beide werkers met negatieve counts; er zijn daar geen
`cdc0`-retrywaits. De gewone bewezen goalroute wordt dus niet door deze
zeldzame expliciete grens onderbroken.

## Bewijs en natuurlijke tijdlijn

| Testgroep | Originele gevallen |
|---|---:|
| Reactie 10: levende D6, zijde/ordinal en woord-snelheid | 512 |
| Volledige `f7a0/f6f2/ff04`-beweging, poses en formatie | 19.683 |
| `ff04`: A4-callbacks, bytefacing, D5 en woord-snelheidsranden | 1.024 |
| Overige daadwerkelijke actor-/officialcoroutines en aftrap-idle | 584 |
| Gedeelde beweging, draai- en remranden | 4.608 |
| Scorerzichtbaarheid, RNG-tabel en expliciete varianten | 512 |
| Reactie 12: alle veldspeler-/keepertabellen en registraties | 512 |
| Officiële prioriteitsdispatch en herregistratie | 256 |
| Callbacklijst-, geluid- en camerawerkers | 1.504 |
| **Totaal** | **29.195** |

De oracle voert de oorspronkelijke actiebytes uit en vergelijkt het volledige
128 KiB werk-RAM, behalve de benoemde synthetische stack en de acht externe
spelerprojectiecachebytes. Geordende callback-, taak-, geluid- en
renderrequests, waits, levende D6 en echte eindadressen worden eveneens
vergeleken. Alle oorspronkelijke geheugenwrites worden op hun volledige
adresbreedte gecontroleerd en in het rapport geïnventariseerd. Dit is geen
claim dat de door de C-compiler gekozen machine-storevolgorde identiek is.

De opgeslagen scenario's bevatten 24 volledige scorerketens, vier
volledige formatieaankomsten, de officiële formatie en fluitroute tot hun
gewone idle en twee begrensde doorlopende idle-/reactiereeksen. Die laatste
twee wachten van nature op een externe callback en worden niet als
zelfstandig eindigende acties gepresenteerd.

De onafhankelijke opname gebruikt de behouden gewone coin/start/buttoninputs.
Er worden geen ROM-, spel-RAM- of CPU-registerwaarden geschreven. De
scorer is actor **`0x4130c8`** en de werkelijk gekozen variant is **`f7a0`**:

| Actorinterval | Oorspronkelijk gedrag |
|---|---|
| 1–131 | Oorspronkelijke doelbenadering |
| 132–138 | Uitlijning in stappen van acht |
| 139–378 | 240 oorspronkelijke onderbeeld-/overlayupdates |
| 379–418 | Veertig echte beweeg-/tekenupdates uit de gedeelde staart |
| 419 | Stop de vijf geluiden; vraag werkers en 19 andere veldspelercallbacks aan; begin eigen formatie in dezelfde interval |
| 419–439 | Eerste formatiebeweging en richtingtest |
| 440–592 | Gedeelde eindbenadering en afremmen |
| 593 | Exacte doelpositie, aankomst `106b0` en echte `14ba8`-resetgrens |

Per interval matchen **931 actie-/audiogerelateerde RAM-bytes** en
**2.046 audio-producerbytes**. De twee audio-consumercursorbytes worden
afzonderlijk bewaard als eigendom van de onafhankelijke audio-CPU; er is
één gemeten cursorverandering. Alle **832 beeldkandidaten** en **712
daadwerkelijke spritecalls** matchen, inclusief graphic, renderword,
geprojecteerde X/Y, conversiewoord en sorteerveld. Ook de negentien
geaccepteerde callbackregistraties worden tegen de oorspronkelijke
taakslots gecontroleerd. De capture-inventaris bevat 2.385 gehashte
artefacten en wordt bij iedere validatie opnieuw gecontroleerd.

De afzonderlijke volledige [volgordeopname](../captures/goal-order-003/run.json)
legt 32.137 events vast. Daar begint `ca22` op oorspronkelijk frame 2707;
de actorcallbacks starten op 2738. De scorer start de formatiebatch op
3156, andere actors hervatten op 3156 of 3157 volgens hun echte taakslot.
Het aankomstwoord 21 is op frame 3346 zichtbaar; de controller bereikt
`c92c` op **3347**, met resultaatwoord nul. De echte `10748`-aftrap begint
op frame **3491**. Dit is oorspronkelijke schedulerwaarneming en geen
door deze module geïmplementeerde algemene scheduler.

## Historische M14-integratiegrenzen

De M14-nativehost hervat de werkelijk opgeslagen camera bij de eerste
scoretoekenning. Het oorspronkelijke spel-RAM vóór het doelpunt blijft
bytegelijk aan de bewaarde M12-invoerroute. Vanaf de volgende update lopen
de cameravolger en projectietaak vóór de actors. Resultaattaken `2c/2b` en
de settle-taak `36` voeren hun eigen herstelde programma's uit. Daarmee
loopt de gekozen `ff04`-viering automatisch door tot 21 echte aankomsten,
het fluitsignaal, de tweede aftrap en de hervatting van het spel. De echte
skipcallback blijft daarnaast beschikbaar. Zie [goal-host.md](goal-host.md)
voor de volledig gecontroleerde native tijdlijn.

De native scenarioroute is een samengestelde reconstructie met vaste camera
vóór het doelpunt en een apart volledig-veldbeeld in de browser. Zij is geen
herhaling van alle oorspronkelijke taken van één MAME-frame. De andere
scorervarianten, overige spelregels en actions, complete achtergrond-/F3-
weergave en de zelfstandige audio-CPU blijven open. De nieuwe native grens
na de automatische tweede aftrap was keeperingang `1d85e`; die is in latere
mijlpalen aangesloten. De actuele M17-grenzen staan bovenaan deze pagina.
