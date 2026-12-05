# Oorspronkelijke doelpuntpresentatie: taken 2b en 2c

De twee resultaattaken die het woord `0x4106c4` vrijgeven zijn nu als
samenhangende oorspronkelijke programma's gereconstrueerd. De kern bevat de
schuivende panelen, hun poseprogramma's, doelpunt-/foulgegevens, echte
callbackregistraties, palettekopieën en het werkelijke einde van beide taken.
**3.385 C-versus-MC68020-gevallen** en **378 onafhankelijke natuurlijke
intervallen** zijn gecontroleerd. De individuele taak voltooit alleen wanneer
haar oorspronkelijke voorwaarden dat toelaten.

| Bestand | Functie |
|---|---|
| [recovered_goal_result.c](../logic/recovered_goal_result.c) en [header](../logic/recovered_goal_result.h) | Oorspronkelijke logica en expliciete coroutine-/eventinterface |
| [validate_goal_result.py](../scripts/validate_goal_result.py) | Originele instructie-, RAM-, register-, event- en capturevergelijking |
| [validation.json](../build/pwrgoal/goal-result/validation.json) | Definitieve tellingen, bronhashes, scenario's en natuurlijke tijdlijnen |
| [routine-map.json](../build/pwrgoal/goal-result/routine-map.json) | Exacte oorspronkelijke code-/databereiken, aliases, grenscalls en ROM-hashes |
| [capture_goal_result.py](../scripts/capture_goal_result.py) | Passieve natuurlijke opname tot de echte `JMP 0xb18` |
| [taak 2b](../captures/goal-result-2b-001/run.json) en [taak 2c](../captures/goal-result-2c-001/run.json) | Volledige before/afterbytes, registers, events, oorspronkelijke capturebron en inventaris |

De gebruikte Power Goal 2.5O-main-CPU-image is het eerste gevulde MiB met SHA256
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.
Alle hieronder genoemde adressen zijn originele byteadressen. Eindadressen
van intervallen in de routinekaart zijn exclusief.

## 1. Echte ingangen en samenwerking

De oorspronkelijke taaktemplate op ROM `0xdaa` wijst taak **2b** naar
`0x9dda`; het volgende longwoord op `0xdae` wijst taak **2c** naar
`0x4324c`. De bestaande matchcontroller heeft het scoreprefix en het
resultaatwoord al geschreven voordat hij deze taken via `0xaee` wekt.
Taak 2c krijgt de echte scorerpointer als stackargument. De nieuwe
`powergoal_goal_result_begin` herhaalt die eerdere scorewrites niet.

| Programma | Oorspronkelijke voortgang | Werkelijke wachtvoorwaarde |
|---|---|---|
| 2b, `0x9dda` | Initialiseer twee panelen en line-RAM-requests; eerste yield | Een originele update |
| 2b, `0x9e6a` | 26 schuifintervallen, twee onafhankelijke poseprogramma's | Oorspronkelijke signed WORD-teller |
| 2b, `0x9eb6` | Registreer `0x9ef6`; vraag callback aan taak 2c | Blijf poses uitvoeren tot die callback echt komt |
| 2c, `0x4324c` | Registreer `0x4326c`; lees scorerargument; zet `0x4123c2 = 0xffff` | De geregistreerde callback van 2b |
| 2c, `0x4326c` | Kies gegevens op grond van actoractie 9 of 1; begin palettekopie | Werkelijke acceptatie en completion van de rendererqueue |
| 2c, `0x4336a` | Teken logo, team-/persoonsnaam, speler, nummer en teller; vraag palette-effect aan | `0x4123c2.b` moet door de scorer worden gewist |
| 2c, `0x4345e` | Wis gegevens; herstel palette; extra oorspronkelijke yield | Werkelijke completion van de kopie |
| 2c, `0x43494` | Vraag callback aan 2b; wis het hele woord `0x4123c2`; eindig via `0xb18` | Geen verzonnen callbackretry |
| 2b, `0x9ef6` | Verplaats tegels terug; 26 uitgaande schuifintervallen | Oorspronkelijke teller en tekenvolgorde |
| 2b, `0x9f4e` | Wis beide panelen; **wis `0x4106c4` op `0x9f6c`**; eindig via `0xb18` | Dit is de echte resultaatvrijgave |

De drie callbackaanvragen op `0x9ec6`, `0x4332c` en `0x43498` testen de
carry van `0xb8a` niet. De kern bewaart de werkelijke acceptance in het event;
een geweigerde aanvraag verandert niet in een synthetische retry. Zonder
geaccepteerde callback naar 2c kan 2b dus werkelijk blijven wachten. Bij een
actoractie anders dan 9 of 1 volgt 2c de oorspronkelijke korte tak:
callback naar 2b, scrollwoorden wissen en taakexit.

De scorer wist zijn eigen gereedvlag bij de bestaande `0xf630`-staart. De
resultaatkern wist deze vlag niet namens de scorer. De automatische
goalcontroller blijft daarnaast afhankelijk van de echte formatieaankomsten;
de resultaatvrijgave maakt die beweging niet overbodig. Zie
[goal-actor.md](goal-actor.md), [goal-task-order.md](goal-task-order.md) en
[goal-host.md](goal-host.md) voor de afzonderlijke contracten.

## 2. Registers, breedtes en originele tabellen

Beide taken maken een **18-byte A6-context** op hun eigen oorspronkelijke
stack. De native state bewaart die bytes afzonderlijk. Bij 2b zijn dit de
twee tilemapadressen, twee WORD-posities, snelheid, snelheidsverschil en
teller. De eerste initialisatie schrijft alleen de eerste 16 bytes; de laatste
twee worden pas bij de echte start van de schuiflus geïnitialiseerd. De
capturevergelijking houdt rekening met dat oorspronkelijke verschil.

`A3` en `A4` bewaren de twee programmawijzers van 2b. De lage en hoge helft
van `D7` zijn afzonderlijke tellers; de originele `SWAP`-instructies wisselen
ze tijdelijk uit. De zes pointers op `0x9dc2..0x9dda` verwijzen naar programma's
op `0x9d66..0x9dc2`. Een positief WORD geeft een telwaarde, het volgende WORD
de pose. Een negatief WORD is een **signed relatieve sprong in de tabel**.
Die sprong beëindigt de animatie niet. De signed branch na `SUBQ.W` bewaart
ook het oorspronkelijke overflowgedrag.

De helper `0xa4ae` combineert de pose met het teken van de appearancebyte en
de WORD-verschuiving daarvan. Hij gebruikt 48 recordpointers vanaf **`0xa38e`**
en 48 signed bestemmingsafstanden vanaf `0xa44e`: drie appearancevarianten
met zestien poses. Byte `team+0x17` kiest stijl `0xc420` of `0x8422`. De
bestaande [announcementkern](../logic/recovered_announcement.c) voert het
oorspronkelijke gecomprimeerde tilemapformaat van `0x3664` uit.

De detailtaak bewaart de originele keuze tussen actie 9 en actie 1, inclusief
de verschillende beginposities, tekstpointer en oorspronkelijke teller uit
actor `+0x2c` of `+0x30`. Haar selectie verwijst ook naar `0x4322c`; die A3
wordt bewaard, maar de nabijgelegen helper `0x434a6` wordt in deze bereikte
taakflow niet aangeroepen en wordt niet als uitgevoerde animatie geclaimd.

De naam-/nummerlogica volgt de oorspronkelijke gegevens:

- De logotabel vanaf `0x430b2` heeft 44 slots, inclusief het speciale
  persoons-/customteamslot. Er zijn 43 gewone afkortingen vanaf `0x417ec`.
- Land-ID 25, de bytes `MAX\0`, persoonlijke teamflags en de werkelijk
  opgeslagen naam bepalen welke tekstbron wordt gebruikt.
- Actorbyte 0, bit 1, het signed controllerwoord `+0x10` en index `+0x12`
  kiezen eventueel een controllernaam. De index **0..3 wordt met vier
  vermenigvuldigd** bij `0x41956`.
- Andere namen volgen de oorspronkelijke relatieve land-/rosterpointers en
  het actorordinal. Tijdens de wedstrijd verschuift `0x41966` de tekst met
  het originele even gemaakte aantal bytes.
- `0x269c` schrijft één WORD per werkelijk karakter, achteruit in VRAM, met
  behoud van de hoge stijlbyte in D6. Een nulbyte eindigt de tekst zonder write.
- `0x434be` formatteert de lage byte van het nummer. Voorloopcijfers leveren
  **geen lege cellen** op; alleen de echte één tot drie cijfers worden
  geschreven. Zijn relevante callers hebben D4.high nul.

Ongeldige of buiten het geteste ROM-recorddomein vallende indices behouden
een concreet oorspronkelijk grensadres, zoals `0x9e4c`, `0x432c0` of
`0x41956`. Er worden daarvoor geen vervangende voetbalregels of namen bedacht.

## 3. Video, palette en expliciete renderergrenzen

De kern levert dezelfde eventstructuur als de announcementmodule. Iedere
directe WORD-/LONG-write blijft in de oorspronkelijke volgorde staan. De
videomirror wordt gelezen op adres `video[origineel_adres - 0x400000]`; het
eigenlijke toepassen van events is het hostcontract.

| Gebied of helper | Exacte betekenis in deze taak |
|---|---|
| `0x611448`, `0x610414`, tijdelijk `0x611414` | Tilemapankers van de twee panelen |
| `0x61c32e`, `0x61c428`, `0x61c52a` | Tekstankers voor label/teller, speler en team/nummer |
| `0x62a260 + signed WORD(0x40810c)` en 0x200 eerder | Twee line-RAM-fills van 64 LONGs; iedere positie wordt met `0x003f` ge-XOR'd en als dubbel WORD geschreven |
| `0x375e` | 7×8 bestaande LONG-tegels: read, copy naar signed verplaatst adres, daarna bron wissen |
| `0x3744` | 7×8 LONG-tegels wissen, in de oorspronkelijke rij-/kolomvolgorde |
| `0x381e` / `0x37b8` → `0x363e` | 48 gepakte palettewoorden kopiëren en via de bestaande `0x34a8`-/ROM-lookup naar 32-bit kleuren omzetten |
| `0x38f8` | Eerste vrije van negen descriptors, busycounter verhogen, echte palette-taak 3 aanvragen |

De kopie-/wishelper leest ook eerdere directe writes uit dezelfde native
interval. Daardoor blijft de instructievolgorde betekenisvol wanneer een
latere read afhankelijk is van een eerdere write. De werkelijk bereikte
rechthoeken liggen 0x1000 uit elkaar en overlappen niet.

De initialisatiekopie gebruikt ROM `0x3c40`, palettegroep 8 en 48 kleuren.
De uiteindelijke herstelkopie gebruikt ROM `0x45f52`, groep 5 en eveneens
48 kleuren. Een succesvolle blocking copy maakt altijd eerst de echte yield
bij `0x380e`; daarna test `0x3816` de toestand van de geaccepteerde queuejob.
Een volle queue herhaalt de oorspronkelijke aanvraag. Een nog positieve
busybyte houdt de taak tegen. De host kan completion alleen melden wanneer
hij de concrete geaccepteerde kopie werkelijk heeft uitgevoerd.

Het effectrequest via `0x38f8` gebruikt stijl `0x0408`, bron `0x4317e` en
timing `0x00040010`. De kern schrijft de echte descriptor en verhoogt de
WORD-counter `0x40f546`, inclusief wrap. Bij negen bezette descriptors wordt
geen taak aangevraagd. De bestaande
[palettekern](../logic/recovered_presentation.c) voert taak `0x394c` apart uit.
De resultaatkern schrijft geen extra geluidcommando's; de natuurlijke
opnamen bevestigen het uitblijven van zulke requests in deze twee taken.

Dit is oorspronkelijke tilemap-, tekst-, queue- en paletteprogrammatuur.
Het bewijs omvat geen volledige F3-schermcompositie, zichtbare displaymix
of audio-CPU-emulatie. Een eventuele paneelpreview moet de oorspronkelijke
tile-/palette-/scrollgegevens gebruiken en haar eigen weergavegrens benoemen.

## 4. Natuurlijke volledige MAME-opnamen

Beide nieuwe captures herhalen de gewone coin/start/knopinvoer van
`mame/announcement_probe.lua`, dezelfde invoer als `goal-order-003`.
De scripts wijzigen geen ROM, spel-RAM of CPU-registers. Zij herkennen zowel
de normale resume-PC als de echt tussengekomen callback en controleren dat
alle opeenvolgende wait-1-intervallen werkelijk het volgende frame zijn.

| Capture | Complete intervallen | Oorspronkelijke framewoorden | Directe videowrites |
|---|---:|---|---:|
| `goal-result-2b-001` | 202 | 2.983–3.184 | 1.511 |
| `goal-result-2c-001` | 176 | 2.983–3.158 | 134 |

De opname van 2b bevat één initialisatie-interval, 26 inkomende
schuifintervallen, 148 echte wacht-/pose-intervallen, 26 uitgaande
schuifintervallen en de uiteindelijke clear/exit. Deze 148 intervallen zijn
gemeten duur in dit scenario; zij zijn geen constante in de C-code.

In de originele taakvolgorde ligt **2c vóór 2b**. Daardoor wordt de callback
van 2b op frame 3.010 pas op 3.011 door 2c uitgevoerd. De scorer wist zijn
gereedbyte op 3.156. Taak 2c voltooit de herstelkopie en vraagt op 3.158 de
callback naar 2b; die latere taak kan nog in hetzelfde frame verder. De
resultaatclear volgt op **3.184**. De latere werkelijke 21 formatieaankomsten
en controllerhervatting blijven afzonderlijke voorwaarden.

Per interval worden vergeleken:

- De volledige 128 KiB Work RAM, uitgezonderd de afzonderlijke oorspronkelijke
  schedulerrecords/-stacks `0x408776..0x40e778` en rendererqueuedescriptors
  `0x40f446..0x40f546`.
- De relevante 18-byte A6-context afzonderlijk, met de hierboven beschreven
  eerste 16-byte-initialisatie van 2b; daarnaast live A3/A4/D7.
- Alle **100 KiB** in de opgenomen videovoetafdruk: 64 KiB tilemap,
  4 KiB line-RAM en 32 KiB palettegeheugen.
- Geordende queue-, registratie-, callback- en task3-requests, echte waits
  en het bereiken van de oorspronkelijke `0xb18`-exit.
- De 2.046 main-CPU-producerbytes van shared sound-RAM, afzonderlijk van de
  twee audio-CPU-cursorbytes.

De twee eigen opname-inventarissen bevatten samen **3.818 bestanden**. Iedere
hash wordt opnieuw gecontroleerd; de uiteindelijke ZIP-inventaris vervangt
deze oorspronkelijke captureherkomst niet. De originele registers,
debuggeropdrachten, runnerkopieën, gewone inputs, configuratie en NVRAM zitten
bij de snapshots. Deze aanvullende natuurlijke intervallen worden niet bij
de 3.385 oorspronkelijke-instructiegevallen opgeteld.

## 5. Instructieproef en integratie

| Testgroep | Gevallen |
|---|---:|
| Volledige panelcoroutines, beide richtingen en alle sequence-ingangen | 1.296 |
| Volledige goal-/fouldetails en korte andere-actietak | 68 |
| WORD-posities, versnelling, signed tellers, beide D7-helften en queueuitkomsten | 1.024 |
| Alle zes sequences, appearancevarianten en teamstijlen | 144 |
| Logo-/land-/persoonlijke namen, controllerpointers en nummergrenzen | 704 |
| Queueweigering en echte completionwacht | 24 |
| Alle negen descriptors bezet/vrij en busycounterwrap | 40 |
| Geweigerde panelcallback blijft echt wachten | 72 |
| Geweigerde detailcallbacks worden niet kunstmatig herhaald | 13 |
| **Totaal** | **3.385** |

De oracle draait de ongewijzigde taak-, tekst-, nummer- en rectangle-
instructies en de bestaande volledige `0x3664`-decoder. Alleen yield,
taakbeheer en rendererqueueacceptatie zijn expliciete grenzen. De proef
vergelijkt de volledige synthetische Work RAM buiten de begrensde taakstack,
elke geordende directe videowrite, de hele videovoetafdruk en de behouden
context/registers. De oorspronkelijke bytes en bronhashes staan in de
routinekaart en receipt.

De host gebruikt drie publieke functies:

1. `powergoal_goal_result_begin(state, task_id, actor)` wanneer de echte wake
   taak 2b of 2c start. Het actorargument van 2c komt uit het oorspronkelijke
   matchrequest.
2. `powergoal_goal_result_signal(state)` bij een werkelijk geregistreerde
   callback. Deze functie retourneert nul wanneer er geen registratie is en
   consumeert een geaccepteerde registratie één keer.
3. `powergoal_goal_result_resume(ram, state, program, video, queue_accept,
   queue_complete, callback_mask)` op het echte taakslot. Pas de geordende
   events één keer toe en respecteer de teruggegeven wait.

Een callback wordt geaccepteerd vóór de volgende uitvoering van die taak;
de host mag de actor niet recursief een extra beurt geven. Het callbackmask
bevat echte registraties, ook wanneer een skip eerder een taak heeft gedood.
Een taskkill deactiveert de coroutine en bedenkt geen resultaatclear.
De nieuwe resultaatcode heeft geen afhankelijkheid van oude native binaries
of de huidige scoreranimatievariant.

## 6. Zelfstandig herhalen

Na installatie van de dependencies uit [handoff.md](handoff.md):

```bash
python3 scripts/validate_goal_result.py
```

Dit bouwt een tijdelijke library, draait alle instructie- en capturechecks
en schrijft de actuele `validation.json` en `routine-map.json`. Een run met
`--quick` is expliciet ontwikkelbewijs en vervangt de definitieve suite niet.

Nieuwe natuurlijke opnamen gebruiken telkens een nieuwe, lege map:

```bash
LD_LIBRARY_PATH=/pad/naar/mame/usr/lib/x86_64-linux-gnu \
python3 scripts/capture_goal_result.py --mame /pad/naar/mame/usr/games/mame \
  --task 0x2b --out captures/goal-result-2b-new --timeout 300

LD_LIBRARY_PATH=/pad/naar/mame/usr/lib/x86_64-linux-gnu \
python3 scripts/capture_goal_result.py --mame /pad/naar/mame/usr/games/mame \
  --task 0x2c --out captures/goal-result-2c-new --timeout 300
```

Gebruik een absoluut library-pad: MAME draait vanuit de eigen capturemap.
De runner en validator bewaren hun broninventaris. Wijzig een bronhash nooit
om een oude uitvoering als actueel te presenteren; voer de getroffen proef
opnieuw uit voordat de centrale assemblyexport en overdracht worden gebouwd.
