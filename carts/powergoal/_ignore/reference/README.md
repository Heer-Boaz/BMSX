# Power Goal — broncode, originele assembly en automatische reconstructie

**M19 · 5 december 2026.** Een klein, zelfstandig hervatpakket voor het reconstrueren
van Taito Power Goal 2.5O. Het bevat de gereconstrueerde C-kern, de oorspronkelijke
assembly naast de C-code, bewijs en essentiële inputs, plus automatische extractie-
en herbouwscripts. De gebruiker levert `pwrgoal.zip` aan. Het einddoel is het hele
spel met animaties en geluid; de huidige reconstructie is nog gedeeltelijk.

Begin bij [CONTINUE-HERE.md](CONTINUE-HERE.md). De volgende agent heeft geen oude
chat of sandbox nodig. [START-HIER.html](START-HIER.html) is de lokale ingang;
[HANDOFF.json](HANDOFF.json) is de machineleesbare overdracht.

## Uitpakken en opbouwen

Vanuit `powergoal-pilot`:

```bash
python3 scripts/check_source_bundle.py
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target all
python3 scripts/play_pilot.py --mode team
```

De eerste controle hoort bij een vers uitgepakt bronpakket. `--plan` op de runner
is alleen-lezen. `--target preview` bouwt de speeldata; `--target analysis` de
codeanalyse. Laat `--install` weg als de bestaande omgeving al bruikbaar is.
De vastgezette installer richt zich op Debian 13 x86_64/WSL en vereist geen
GitHub-account of CLI. Als Python ontbreekt:

```bash
bash scripts/install_requirements.sh --bootstrap-only
```

[Rebuild-instructies](docs/rebuild-from-rom.md) beschrijven de afhankelijkheden,
uitvoer, deelstappen en recepten voor nieuwe opnamen. De ROM wordt niet gedownload.

## Wat M19 toevoegt

De [overtredingscontroller `cdf0`](docs/foul-controller.md) is vertaald met
haar echte actor-/announcement-waits, callbacks, taakargumenten, actorlijst,
geluiden en returns. De **2873 vergelijkingen** bestaan uit 2560 gerichte
originele-instructiegevallen en 313 intervallen uit een complete natuurlijke
MAME-opname. Zestien onafhankelijke injected MAME-intervallen bevestigen de
oracle en worden niet dubbel geteld. D458 en de penaltybranch blijven
expliciete externe grenzen.

De [keeper-ready-jump `1c7e6`](docs/keeper-ready-jump.md) gebruikt de echte
ROM-hoogte, onafhankelijke grondschaduw en gedeelde body/overlay/contact-
staart. Counter24 leest werkelijk hoogte 14 vóór de latere eindtak.
**2350 gerichte vergelijkingen** toetsen de oorspronkelijke instructies.
De [assetinventaris](docs/m19-assets.md) hergebruikt alle 217 benodigde
keeperrecords; geen bestaande atlasbytes of PNG's zijn veranderd.

De eerdere [nabijheidsactie](docs/near-action.md) en [FE08-scorer](docs/scorer-fe08.md)
blijven behouden, inclusief echte callerreturns, callbacks en de historische
natuurlijke FE08-opname. De exacte M18-prefixen zijn opnieuw intact bevonden.

## De daadwerkelijke nieuwe stopgrenzen

| Invoer vanaf reset | Laatste complete update | Eerste gestopte poging | Volgende oorspronkelijke routine | Context |
|---|---:|---:|---|---|
| Geen toetsen, masker0 | **6836** |6837| **`16cfe`** | Slachtoffer `412cc8`, component2 |
| Masker8 aangehouden | **13131** |13132| **`14c26`** | Menselijke speler `4125c8`, component1 |

**De native neutrale run voltooit slechts het eerste CDF0-interval.** Zij
wacht daarna werkelijk op de actor-ready-helper; het volgende slachtoffer-slot
stopt vóór de globale matchtaak hervat. De geïsoleerde CDF0-coroutine en de
natuurlijke oorspronkelijke opname zijn wel volledig vergeleken binnen hun
vermelde scopes. Dit zijn verschillende uitvoeringen.

Dispatch557c bewijst D0.low=3. Allocator D4 en inkomende match D7 blijven native
onbekend; registers uit een andere opname of inactieve goalcontext vullen die
kennis niet in. De [nieuwe werkbrief](docs/next-m19-boundaries.md) koppelt de
vier exacte grensparen aan de volgende oorspronkelijke callers en routines.

## Assembly en bewijs

De [offline assemblyviewer](build/pwrgoal/rebuilt-assembly/index.html) toont
instructies en opcodes naast de betreffende C-functie/helper, met ROM-tabellen
en bewijsstatus: **315 records, 180 publieke C-functies, 16.759 unieke
instructies, 60.908 opcodebytes, 350 tabelverwijzingen en 199 ASM/C-bloklinks**.
Alle180 functies uit de 37 C-modules zijn gekoppeld. Downloadbare tekstvormen:
[listing](build/pwrgoal/rebuilt-assembly/powergoal-recovered.asm) en
[routinekaart](build/pwrgoal/rebuilt-assembly/routine-map.csv).

Het [bewijsregister](evidence/summary.json) selecteert **48 suites met 648.485
vastgelegde gevallen** en bewaart de precieze scopes en bronbindingen.
De 3251 native hostchecks en 127 clientchecks worden geen extra instructiecases.
De clientcontrole gebruikt zes actuele frames/tien PNG-pagina's en exacte
WAV-selectie; alle zes beelden zijn ook werkelijk bekeken. Dit is geen
originele F3-pixelvergelijking of hoorbare audiomix. Historische passes blijven
historisch en gewijzigde bronbindings blijven zichtbaar.

Zie [resume-evidence.md](docs/resume-evidence.md) voor de precieze bewijsgrenzen.
De preview gebruikt een vereenvoudigde veldprojectie. FOUL/CARD-fontdata is
beschikbaar, maar oorspronkelijke announcement-tilemaprendering en de volledige
muziek-/audio-engine blijven werk voor het uiteindelijke spel.

## Kleine vaste invoer, afgeleide data lokaal

De ZIP bewaart alle actuele bronnen en installatie-/extractierecepten, kleine
beginfixtures, historische M16/M17/M18-grenzen en vier actuele M19-grensparen.
De natuurlijke FE08-opname blijft behouden in negen bestanden/467.562 bytes;
de complete gecorrigeerde CDF0-opname gebruikt negen bestanden/430.150 bytes.
Hun tracegzip bewaart de oorspronkelijke verslagen verliesloos, met echte
entry/finalfullRAM en kleine gehashte regiodiffs. De exacte M18-bronstand is
gearchiveerd met hergebruik van identieke oudere bytes; geen oud pakket nodig.

Grote ROM-regio's, tile- en sprite-atlassen, WAVs, per-frame geheugendumps,
Ghidra-projecten en volledige herhaalde historische traces blijven buiten de ZIP.
De [packager](tools/package_source.py) selecteert expliciet bestanden en handhaaft
64 MB vóór compressie en 15 MB ZIP. Hij controleert het kleine pakket zonder een
schone installatie of volledige oude testmatrix te starten. Zie
[source-package.md](docs/source-package.md).
