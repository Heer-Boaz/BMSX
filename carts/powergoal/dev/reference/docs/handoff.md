# Power Goal — overdracht van het reproduceerbare bronpakket

**M19, 5 december 2026.** Het actuele pakket bewaart alle bronnen, exacte
assemblykoppelingen, essentiële inputs en automatische extractie. De gebruiker
levert de ROM aan. De volledige hervatcontext en het kopieerbare bericht staan
in [CONTINUE-HERE.md](../CONTINUE-HERE.md); de machineleesbare versie staat in
[HANDOFF.json](../HANDOFF.json).

## Beginnen

Pak de ZIP uit en werk vanuit `powergoal-pilot`:

```bash
python3 scripts/check_source_bundle.py
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target all
python3 scripts/play_pilot.py --mode team
```

Gebruik een bestaande omgeving zonder `--install`. De runner heeft een
alleen-lezen `--plan`, gerichte targets en herstartbare stappen. De installatie
richt zich op Debian 13 x86_64/WSL, vereist geen GitHub-CLI/account en downloadt
geen ROM. Zie [rebuild-from-rom.md](rebuild-from-rom.md). Als Python ontbreekt,
begin met `bash scripts/install_requirements.sh --bootstrap-only`.

## Actuele uitbreiding en nieuwe grenzen

[CDF0](foul-controller.md) is vertaald als eigen overtredingscoroutine, met
echte actor-/announcement-waits, callbacks, taakargumenten, actorlijst,
geluiden en returns. [Keeper-ready-jump1c7e6](keeper-ready-jump.md) gebruikt de
oorspronkelijke ROM-hoogte en afzonderlijke schaduw vóór de gedeelde
body/overlay/contact-/bewegingstaart. Alle 217 benodigde keeper-renderrecords
zijn al aanwezig en exact gecontroleerd; nul canonieke atlasmutaties.

| Invoer | Laatste complete update | Eerste gestopte poging | Volgende routine | Context |
|---|---:|---:|---|---|
| 0 |6836|6837| `16cfe` | Slachtoffer `412cc8`, component2 |
| 8 |13131|13132| `14c26 → 15dc4` | Menselijke speler `4125c8`, component1; selector 2 |

Beide exacte M18-prefixen zijn behouden. **De native neutrale run voltooit
alleen het eerste CDF0-interval** en wacht op de actieve aanvaller; het
volgende slachtoffer-slot stopt vóór de globale taak hervat. De geïsoleerde
CDF0-port en de complete natuurlijke MAME-opname zijn wel volledig vergeleken
binnen hun expliciete grenzen. Een gestopte native poging kan al writes/events
bevatten zonder een complete update te zijn.

Dispatch557c bewijst D0.low=3. Allocator D4 en inkomende match D7 blijven native
onbekend. De eigen register-/stackcontext van de foultaak mag niet als
slachtoffer- of spelercontext worden gebruikt. Lees
[next-m19-boundaries.md](next-m19-boundaries.md) voor de exacte callers,
ROM-tabellen en afzonderlijke staarten. De oude M18-werkbrief is historie.

## Wat de bewijzen zeggen

Het register kiest **48 suites/648.485 vastgelegde gevallen**. M19 voegt toe:

- CDF0: 2873 cases,2560 gericht en 313 gemeten natuurlijke intervallen;16
  aanvullende injected MAME-intervallen bevestigen dit en tellen niet dubbel.
- Keeper-ready-jump: 2350 gerichte oorspronkelijke-instructievergelijkingen.
- Native host:3251 checks,649 API-calls,72107 complete updates over de
  scenarioherhalingen en 562 compacte intervallen; geen extra CPU-cases.
- Client:127 checks,zes werkelijk bekeken frames,tien PNG-pagina's en exacte
  WAV-selectie. Dit is geen oorspronkelijke F3- of hoorbare mixtest.

De 37 C-modules hebben 180 publieke functies, allemaal gekoppeld in de
assemblyviewer:315 records,16.759 unieke instructies, 60.908 opcodebytes,
350 tabelverwijzingen en 199 ASM/C-bloklinks. Uitvoer staat in
`build/pwrgoal/rebuilt-assembly/`; actuele receipts binden de tellingen aan
hun bronversies. `evidence/index.json` bewaart63 actieve en twee vervangen
rapportidentiteiten. Historische bronhashafwijkingen blijven zichtbaar;
archiefbewijs is geen nieuwe testuitvoering.

## Hervatbare inputs

De drie begin-RAMs en het palet blijven samen416KiB. Historische M16/M17/M18-
grensbytes blijven opgenomen naast vier actuele M19-grensparen. De exacte
M18-bronstand is uit de geleverde ZIP gearchiveerd onder
`reference/native-m18-boundaries/`, met hergebruik van identieke oudere bytes.

De complete natuurlijke CDF0-opname staat in `captures/m19-cdf0-compact/`:
negen bestanden/430.150 bytes,313 intervallen/626 samples en 53 echte eventstacks.
Alle 6260 regiosamples zijn verliesloos gehasht; de gzip is byte-exact het
originele `run.json`. Alleen de gecorrigeerde definitieve opname telt in het
vergelijkingsbewijs. De eerste recorder behoudt zijn kleine scopeverklaring
en exacte bron. De historische natuurlijke FE08-opname blijft apart:
negen bestanden/467.562 bytes en508 oorspronkelijke intervallen.

De huidige native recorder maakt11 checkpoints en 562 compacte intervallen,
ongeveer2,774MB lokaal. Alleen vier grensparen zijn geselecteerd. Nieuwe runs
krijgen een nieuwe map:

```bash
python3 scripts/capture_native_m19_boundaries.py --out captures/native-m19-new
python3 scripts/validate_m19_host.py --capture captures/native-m19-new --out build/pwrgoal/m19-host/new-validation.json
```

Alle exacte inputs staan in `evidence/inputs.json`; pakketreceipt en hashes
bepalen de aflevering. Lees [resume-evidence.md](resume-evidence.md) vóór
historische validators. De rebuild-runner beschermt geselecteerde originele
rapporten en bewaart nieuwe exportresultaten onder `build/rebuilt-evidence/`;
de bewijsledger wordt niet automatisch vervangen. Recepten voor assets,
kleine natuurlijke captures en inspectie staan in
[rebuild-from-rom.md](rebuild-from-rom.md) en [m19-assets.md](m19-assets.md).

## Volgende oplevering

Reconstrueer de volgende samenhangende routine met haar echte caller, live
registers, yield/return, ROM-tabellen en assemblylinks. Controleer concrete
wijzigingen gericht. Werk ledger, viewer en overdracht bij en bouw:

```bash
python3 tools/package_source.py --out ../powergoal-pilot.zip --receipt ../powergoal-pakketcontrole.json
```

De packager handhaaft 64 MB geselecteerde bytes vóór compressie en 15 MB ZIP.
Hij verwerkt geen gigabytes aan gegenereerde data. Een schone toolinstallatie of
volledige herhaling van oude captures is geen standaard opleverpoort.
