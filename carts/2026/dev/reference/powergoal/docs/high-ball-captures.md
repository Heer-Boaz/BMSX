# Hoge-balacties: oorspronkelijke opnamen en echte callers

Deze opnamen volgen de twee hoge-balfamilies `0x31c52/0x31c5a` en
`0x31f16/0x31f1e` in **MAME 0.276 met de ongewijzigde Power Goal 2.5O-ROM**.
Zij bewaren de echte actie-ingang, alle yields, de levende registers,
teken-/geluidsverzoeken en de oorspronkelijke `RTS` met zijn callerstack.
De C-port en vergelijking staan in [high-ball.md](high-ball.md), het
[validatierapport](../build/pwrgoal/high-ball/validation.json) en de
[assemblykaart](../build/pwrgoal/high-ball/routine-map.json).

Een specifieke voetbalnaam, bijvoorbeeld volley of kopbal, wordt hier niet
uit een plausibele animatie afgeleid. De twee families worden aangeduid met
hun oorspronkelijke ingangen. Ook de varianten met actor `+0x8a = 0xffff`
en `+0x8a = 0` behouden hun eigen ingangen en vrijgavekeuze.

## Voltooide oorspronkelijke acties

| Opname | Werkelijke ingang en actor | Intervallen | Framewoord, inclusief eindinterval | Actie-RTS en gestapelde return |
|---|---|---:|---|---|
| [high-ball-31c52-002](../captures/high-ball-31c52-002/run.json) | `0x31c5a`, actor `0x4130c8` | 87 | `0x09c6..0x0a1c` | `0x32ed4 → 0x2fcc2` |
| [high-ball-31f16-001](../captures/high-ball-31f16-001/run.json) | `0x31f1e`, actor `0x4131c8` | 86 | `0x0c4e..0x0ca3` | `0x32f2e → 0x2fd36` |
| [high-ball-31f16-002](../captures/high-ball-31f16-002/run.json) | `0x31f16`, actor `0x412fc8` | 86 | `0x0eeb..0x0f40` | `0x32f2e → 0x2fd40` |

Samen zijn dit **259 natuurlijke intervallen** uit beide families en drie
van de vier letterlijke ingangen. Alleen `0x31c52` heeft nog geen complete
natuurlijke opname. Alle vier ingangen zijn wel tegen de ongewijzigde
oorspronkelijke instructies vergeleken in de **25.569 gevallen** van de
C-suite. De onvoltooide pogingen hieronder verhogen geen van deze aantallen.

De laatste interval voert de echte return uit en voegt geen extra draw of
yield toe. Elke overgang tussen de opgeslagen één-update-yields verhoogt
het oorspronkelijke framewoord `0x408114` precies met één, inclusief
16-bit wrap. Dat is afzonderlijk controleerbaar in de volledige RAM-bestanden.
De captures zijn geen gereconstrueerde native hosttijdlijn: hun actors,
framewoorden, camerastand en contactmomenten worden niet met de nieuwe
aftrapopstelling gelijkgesteld.

Opname `31f16-001` is autonoom en schrijft geen inputpoorten. De twee
andere complete opnamen herhalen het reeds bewaarde menselijke scenario via
gewone inputpoorten en de oorspronkelijke NVRAM-seed. Het scenario geeft
credits, maakt de bestaande selectie en voert de eerder vastgelegde korte
richtingsinvoer uit. De latere hoge-balkeuzes ontstaan in het oorspronkelijke
spel. Er zijn geen game-RAM-, ROM- of CPU-registerwaarden geïnjecteerd.

### Contact, vrijgave en landing

| Opname | Claim | Vrijgave | Landing | Oorspronkelijke eventvolgorde bij vrijgave |
|---|---:|---:|---:|---|
| `31c52-002`, ingang `0x31c5a` | 5 | 9 | 34 | `0x32f42`, sound `0x68`, bezitclear `0x2b0f0` |
| `31f16-001`, ingang `0x31f1e` | 14 | 18 | 34 | `0x32f42`, sound `0x68`, bezitclear `0x2b0f0` |
| `31f16-002`, ingang `0x31f16` | 6 | 10 | 34 | `0x32f92`, sound `0x69`, bezitclear `0x2afb4` |

Alle drie vragen bij de landing sound `0x74` aan. De twee passvarianten
geven `D1.w = 0x0900` en `D2.w = 0x002a` aan de oorspronkelijke passhelper.
De vastgelegde `0x31f16`-variant geeft `D1.w = 0x0042` en
`D2.l = 0x000c0000` aan de oorspronkelijke schothelper. Dit zijn de gemeten
takken; andere inputbits en grenswaarden hebben de afzonderlijke
oorspronkelijke-instructietests van de C-port.

De body-/schaduwverzoeken gebeuren vóór de contacttest. Bij bezit wijzigen
de opvolgende instructies de balpositie volgens de eigen XY- of XYZ-tabel
van de familie. De logger bewaart de release-entry vóór de bezitclear,
naast de volledige na-RAM. Hij verplaatst geen sound naar een later
render- of hostmoment.

## Een echte RTS heeft een echte caller

Beide acties keren terug via een gedeelde herstelstaart. `0x31c52/0x31c5a`
gebruikt eerst de tabel op `0x31e08`, daarna herstel `0x32e9a` en
**`RTS 0x32ed4`**. `0x31f16/0x31f1e` gebruikt richtingherstel `0x3217c`,
de staart `0x32ee8` en **`RTS 0x32f2e`**. Geen van deze twee eindpunten is
een universele spelerreset `0x14ba8`.

De vier oorspronkelijke AI-calls zijn rechtstreeks in de ROM terug te vinden:

| Actie | JSR-adres | Oorspronkelijke opcodebytes | Returnadres | Vervolg |
|---|---|---|---|---|
| `0x31c52` | `0x2fcd6` | `4e b9 00 03 1c 52` | `0x2fcdc` | `BRA 0x2fe7e` |
| `0x31c5a` | `0x2fcbc` | `4e b9 00 03 1c 5a` | `0x2fcc2` | `BRA 0x2fe7e` |
| `0x31f16` | `0x2fd3a` | `4e b9 00 03 1f 16` | `0x2fd40` | `BRA 0x2fe7e` |
| `0x31f1e` | `0x2fd30` | `4e b9 00 03 1f 1e` | `0x2fd36` | `BRA 0x2fe7e` |

Op `0x2fe7e` staan de bytes **`70 ff 4e 75`**: `MOVEQ #-1,D0` en `RTS`.
Dat resultaat bepaalt vervolgens welke callerstaart wordt uitgevoerd:

| Caller van de selector | Oorspronkelijk vervolg bij `D0 = -1` |
|---|---|
| Buitenste AI-call `0x2f794 → 0x2fb9a` | Return `0x2f798`, NOP, `BNE` op `0x2f79a` naar `0x2f778`, choice-reset `0x2f98a`, daarna de AI-lus. |
| Geneste aanvallende call `0x310fa → 0x2fb6a` | Return `0x31100`, `BNE → 0x3110e`; actor `+0x28 = 0xffffff00`, `+0xc2 = 0xffff`, daarna RTS zonder choice-reset. |
| Geneste aanvallende call `0x31256 → 0x2fb6a` | Return `0x3125c`; de BEQ wordt niet genomen, `0x3125e` schrijft dezelfde input-/statusvelden en retourneert via `0x3127c`, zonder choice-reset. |

Alle drie complete opnamen bewaren daadwerkelijk de tweede geneste variant:
de eerste drie longwords op de oorspronkelijke actiestack zijn het
actiereturnadres, **`0x3125c`** en **`0x2f7b0`**. Na de action-RTS en
selectorstaart stopt de opname op `0x3125c` met **`D0 = 0xffffffff`**.
De action-RTS gebruikt hetzelfde SP als bij de entry en verhoogt SP precies
met vier. De aanvullende caller-oracle in de validator vergelijkt ook de
andere twee contexten tot hun eigen oorspronkelijke vervolggrens.

Er is bovendien een attractcaller: de indirecte sprong op `0x15152` leest
de tabelpointer `0x00031c52` op **`0x151b6`** of `0x00031f16` op
**`0x151ba`**. Dit zijn **datawoorden**, geen extra instructies. De
gestapelde return komt daar van `BSR 0x14bfa → 0x150a8` en is `0x14bfe`;
die caller springt vervolgens naar `0x14bf0`. De onvoltooide attractpogingen
hieronder worden niet als bewijs van een bereikte eind-RTS gebruikt.

## Wat elke interval bewaart

[capture_high_ball.py](../scripts/capture_high_ball.py) gebruikt de actuele
taakslotpointer op `0x40e776` samen met actor A2 als identiteit. A6 wordt
wel volledig opgeslagen, maar niet ten onrechte als algemeen taakslotadres
geïnterpreteerd. `ENTRY_CONTEXT` in `debug.log` bewaart het actuele slot,
taak-ID, framewoord, de twee eerste returnwoorden en de oorspronkelijke LOD.

Elke `beforeNNNN` en `afterNNNN` heeft **128 KiB volledige Work RAM** en
**2.048 bytes gedeeld geluids-RAM**. De registers omvatten PC, SR, alle
D0–D7, A0–A6 en SP. Daardoor zijn vooral de levende **D7**, hersteltabelpointer
**A3**, eventuele oorspronkelijke **A4** en herstelpose **D5** opnieuw na te gaan.
De `run.json` bevat de begin-/eindregisters en geordende events per interval.

De gewone eindgrens van een interval is de entry van de oorspronkelijke yield
`0x974`. De volgende beginstate wordt genomen op het werkelijke gestapelde
returnadres van die yield, vóór de stackopruiming door de caller. De laatste
`after` is een expliciet benoemde kopie van `finished-workram.bin` en
`finished-shared.bin`. Zij correspondeert met het werkelijke actiereturnadres,
niet met een nagebootste yield.

De bestanden `action_rts-*` bewaren de state **vóór** de echte eind-RTS.
`finished-*` bewaren de state **na** die RTS. `callerafter-*` bewaren het
vervolg na de selector-RTS. `caller-return.trace` geeft de bijbehorende
oorspronkelijke instructies. De vroege intervaltraces en de volledige
`probe.debug` blijven eveneens bewaard.

### Kandidaten, projectie en echte spritequeue

| Event | Waarneming |
|---|---|
| `BODY` | Entry `0x31e82` of `0x321d0`, vóór projectie en clipping: letterlijke actorpose `+0x5a`, teller `+0x58`, wereld-XYZ, facing, LOD, eerdere cache `+0x54` en D7. |
| `PROJECT` | De werkelijke D2/D3/D4-input bij `0x45fa`; de frame-/actor-/taakidentiteit blijft gekoppeld. |
| `DIRECT` | Gedeelde herstelrenderer `0x1796e`, met de echte basisgraphic in D0.w. Actor `+0x5a` kan daar een oude pose blijven; live D5 en de basis bepalen het herstelbeeld. |
| `SHADOW` | De oorspronkelijke `0x177fa`-aanvraag met zijn offset en wereld-XY. Deze wordt alleen bereikt als de custombodyclip slaagt; de schaduw heeft daarna zijn eigen queuevoorwaarden. |
| `SPRITE` | Werkelijke calls op `0x31a0` of `0x3220`: graphic-ID, renderwoord, geprojecteerd X/Y, drawword en sortword, plus de gestapelde callreturn. |

De volledige RAM bewaart ook de geactualiseerde schaalcache `actor+0x54`,
projectiecache `+0x4c/+0x4e` en global LOD `0x40fc48`. De hoogteintegrator
`0x31e70` wordt in de vluchtfase vóór de custombody uitgevoerd: de body ziet de zojuist
berekende actorhoogte. Hij begint met `D7 = 42`, voegt het woord aan
`actor+0x9a` toe, schrijft de `ASR.W 1`-hoogte en vermindert D7 met drie.
Herstel gebruikt zijn oorspronkelijke grondrenderer. De logger leidt de
tekenhoogte niet achteraf af uit een latere balloop of hostframe.

| Opname | Body-/direct-kandidaten | Schaduwhelperrequests | Echte bodyqueuecalls | Echte achtergrondqueuecalls |
|---|---:|---:|---:|---:|
| `31c52-002` | 42 + 44 | 42 | 45 | 42 |
| `31f16-001` | 39 + 46 | 39 | 52 | 39 |
| `31f16-002` | 39 + 46 | 39 | 85 | 39 |

Een kandidaat is dus geen bewijs dat een sprite zichtbaar is getekend.
De beperkte camera onderdrukt bijvoorbeeld veel herstelbodycalls in de
eerste twee opnamen. De aparte
[graphicscontrole](../build/pwrgoal/ai-animations/high-ball-sequence-validation.json)
koppelt de oorspronkelijke ID's, woorden, poses, duurtellers en ankers aan de geëxporteerde atlas.
Dit bewijs claimt geen identieke volledige F3-screenshot.

### Geluid en geheugenvergelijking

`SOUND` bewaart de oorspronkelijke `0x1886`-aanvragen. `CLAIM`, `LAUNCH` en
`RELEASE` worden gelogd op hun echte helperingangen, met actor-/balgegevens
of de levende D0/D1/D2-parameters. Callback-, effect- en taakrequests worden
eveneens gelogd wanneer ze optreden; hun afwezigheid in een specifieke
opname is geen claim dat alle andere branches ze missen.

De natuurlijke C-vergelijking gebruikt **875 relevante Work RAM-bytes** per
interval uit de actor-, bal-, globale en main-CPU-soundvelden die het
[validatierapport](../build/pwrgoal/high-ball/validation.json) opsomt.
De validator controleert ook de **364, 374 en 370 bestandschecksums** van
respectievelijk `31f16-001`, `31c52-002` en `31f16-002`. Alle 128 KiB blijven beschikbaar;
dat is geen claim dat ongerelateerde
rendererallocators, taakstacks en andere wedstrijdtaken volledig identiek
worden gereconstrueerd. Van het gedeelde geluidsgeheugen worden 2.046
producerbytes vergeleken; de twee consumerpointerbytes op `+0x482/+0x483`
hebben de onafhankelijk lopende audio-CPU als eigenaar en blijven apart
vastgelegd. De volledige audio-CPU, sequencer en hoorbare mix vallen buiten
dit bewijs.

## Onvoltooide en native opnamen blijven herkenbaar

[high-ball-31c52-001](../captures/high-ball-31c52-001/run.json) bereikte de
attractentry `0x31c52`, maar niet haar eind-RTS. Na zestig opeenvolgende
intervallen kwam dezelfde resume-PC pas duizenden frames later opnieuw
voor, met opnieuw ingestelde hersteltellers. Die latere episode mag niet
aan de eerdere actie worden vastgeplakt. De run stopte op zijn wall-timegrens
en blijft **`complete: false`**. De log en alle ontvangen bytes zijn behouden.

[high-ball-31c52-003](../captures/high-ball-31c52-003/run.json) herhaalde het
gewone inputscenario met de exacte `0x31c52`-filter. De gevonden entry kwam
pas uit de latere attracttabel; zestig intervallen werden opgeslagen vóór
de harde screenframegrens 18.000. Ook deze poging bewijst geen volledige RTS.

[high-ball-31c52-004](../captures/high-ball-31c52-004/run.json) gebruikte de
extra gameplayfilter. Zij vond de echte `0x31c52`-entry bij actor `0x412fc8`
met dispatchwoord nul. Veertien complete intervallen lopen van framewoord
`0x662f` tot `0x663c`. De volgende overeenkomstige resume-PC werd pas bij
`0x6fa0` bereikt, met dispatchwoord `0x0400`. De guard bewaart die state als
`INTERRUPTED_RESUME` en stopt met **`complete: false`**. De vijftiende
vóórsnapshot is dus geen volledig actie-interval. Dit is waargenomen
onderbreking en latere attractuitvoering; de exacte tussenliggende
resetinstructie is niet getraceerd. Ook deze poging wordt uitsluitend als
begrensde, onvoltooide opname bewaard.

De capturer controleert nu bij iedere één-update-yield de volgende
oorspronkelijke framewaarde. Een andere waarde wordt als
`INTERRUPTED_RESUME` vastgelegd en beëindigt die poging. Daarnaast gelden
een maximale intervaltelling, een emulated-framegrens en een wall-timegrens.
`--gameplay-only` filtert alleen entries waarvoor het oorspronkelijke
dispatchwoord `0x410126` nul is; het verandert die waarde niet.

De map
[high-ball-native-m11-boundaries](../captures/high-ball-native-m11-boundaries/provenance.json)
heeft een andere herkomst: **native M11-hostinvoer, geen oorspronkelijke
MAME-opname**. Zij bewaart de exacte inputloze grens `0x31f16/0x4132c8`
na 2411 complete updates en input-8-grens `0x31c52/0x412fc8` na 1701
complete updates, met M11-archief-/bronhashes en beide volledige RAM-bestanden.
Het afzonderlijke `caller-probe.json` is diagnostiek van de native host;
het bewijst voor beide grenzen caller 2, maar wordt niet als oorspronkelijke
instructie-uitvoering meegeteld. Buiten het project opgeslagen oude libraries
of tijdelijke checkouts zijn geen vereiste invoer voor deze fixtures.

## Reproductie vanuit de overdracht

Voer de opdrachten uit vanuit de projectmap. Gebruik steeds een nieuwe,
lege uitvoermap; de capturer weigert bestaande inhoud te overschrijven.
Installeer de analyseomgeving volgens [handoff.md](handoff.md). Vervang de
absolute voorbeeldpaden door de eigen installatie; `LD_LIBRARY_PATH` moet
absoluut zijn doordat MAME vanuit de capturemap wordt gestart. Laat die
variabele weg wanneer de MAME-installatie haar libraries zelf kan vinden.

```bash
LD_LIBRARY_PATH=/absolute/path/mame-libraries \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_high_ball.py \
  --mame /absolute/path/mame --family 31c52 --human --frame 2500 \
  --max-frame 36000 --timeout 180 --out captures/high-ball-31c52-recheck

LD_LIBRARY_PATH=/absolute/path/mame-libraries \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_high_ball.py \
  --mame /absolute/path/mame --family 31f16 --frame 1000 \
  --max-frame 36000 --timeout 180 --out captures/high-ball-31f1e-recheck

LD_LIBRARY_PATH=/absolute/path/mame-libraries \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_high_ball.py \
  --mame /absolute/path/mame --family 31f16 --entry 0x31f16 --human \
  --frame 2500 --max-frame 18000 --timeout 180 \
  --out captures/high-ball-31f16-recheck
```

Iedere run bewaart haar eigen `capture-source.py`, `capture-driver.lua`,
debuggercommando's, logs, registers, RAM, configuratie/NVRAM, scenario en
checksuminventaris. Een eerdere runnerkopie blijft gekoppeld aan de run die
haar daadwerkelijk gebruikte. De actuele validator controleert de
framecontinuïteit en broninventarissen onafhankelijk opnieuw.

De bewaarde oorspronkelijke uitvoeringen kunnen zonder draaiende MAME opnieuw
met de C-port worden vergeleken:

```bash
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/validate_high_ball.py
```

De oorspronkelijke-instructiesuite, natuurlijke captures, native grensfixtures
en nieuwe geïntegreerde hosttijdlijn zijn afzonderlijke bewijslagen. Een
capture-interval wordt niet nogmaals als extra geïsoleerd instructiegeval
opgeteld bij het projecttotaal.
