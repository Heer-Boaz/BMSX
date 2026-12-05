# Hier verdergaan met Power Goal — M19

**Actuele overdracht: 5 december 2026.** Dit pakket bevat de bronnen, originele
assemblykoppelingen, essentiële begin- en grensgegevens, bewijsidentiteiten en
scripts om assets en analyse opnieuw uit de ROM te halen. Een eerdere chat,
oude sandbox of ouder pakket is niet nodig. De gebruiker levert `pwrgoal.zip`
zelf aan. Het volledige spel is nog niet gereconstrueerd.

## 1. De afspraak met de gebruiker

Het einddoel is Power Goal 2.5O privé kunnen nabouwen: alle logica, animaties,
beelden, geluiden en muziek, met de echte MC68020-assembly rechtstreeks aan de
vertaling gekoppeld. De gebruiker wil steeds één **klein, compleet en automatisch
herbouwbaar bronpakket**. Geen gigabytes aan tussenresultaten, dumps of afgeleide
assets. Geen GitHub-afhankelijkheid. Geen herhaalde toestemming voor het afgesproken
werk. Controleer concrete gewijzigde risico's; herhaal geen volledige schone
installatie of oude volledige testmatrix als standaard opleverpoort.

De ZIP wordt gemaakt met `tools/package_source.py`. Deze leest uitsluitend de
selectie van bronnen en essentiële inputs en stopt boven **64.000.000 bytes vóór
compressie** of **15.000.000 ZIP-bytes**. Gebruik niet de oude full-workspace- of
solid-transfer-packagers. Er kunnen in een bestaande werkruimte nog grote oude
bestanden staan; hun aanwezigheid is geen afhankelijkheid van dit pakket.

## 2. Vanuit een nieuwe conversatie beginnen

Pak de ZIP uit en werk vanuit `powergoal-pilot`. Als Python ontbreekt:

```bash
bash scripts/install_requirements.sh --bootstrap-only
```

Daarna:

```bash
python3 scripts/check_source_bundle.py
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target all
python3 scripts/play_pilot.py --mode team
```

De eerste controle verifieert alleen het uitgepakte pakket en zijn manifest.
Hij vereist `SOURCE_BUNDLE.json`, dat de packager in de ZIP genereert; dat bestand
staat niet in de normale ontwikkelboom. `--plan` op de rebuild-runner toont alle
stappen zonder te schrijven of processen te starten. `--target preview` bouwt de
speeldata; `--target analysis` de ROM-regio's en codeanalyse. In een bestaande
omgeving kan `--install` weg. De vastgezette installatie richt zich op Debian 13
x86_64/WSL en vereist geen GitHub-CLI of account. De ROM wordt niet gedownload.

De runner schrijft zijn stappen en resultaat naar `build/rebuild-from-rom.json`.
Geselecteerde originele rapporten blijven bytegelijk bewaard: nieuw gegenereerde
rapporten krijgen een afzonderlijk pad onder `build/rebuilt-evidence/`. Ze worden
niet stilzwijgend als nieuw bewijs geïmporteerd. De grote assets, audio-uitvoer en
Ghidra-projecten staan buiten de ZIP en zijn lokaal opnieuw op te bouwen.

Lees eerst `AGENTS.md`, `docs/rebuild-from-rom.md`, `docs/resume-evidence.md` en
`docs/next-m19-boundaries.md`. `HANDOFF.json` en `evidence/summary.json` zijn de
machineleesbare stand. De assemblyviewer is
`build/pwrgoal/rebuilt-assembly/index.html`.

## 3. Wat M19 daadwerkelijk toevoegt

De overtredingscontroller `cdf0` is vertaald als eigen coroutine in
`logic/recovered_foul.c/.h`: actor-ready- en announcement-waits, echte
callback-/taakargumenten, actorlijst/LIFO, geluiden en callerreturns blijven
behouden. De afzonderlijke D458-presentatie en penaltybranch10e50 zijn
expliciete externe grenzen. Zie `docs/foul-controller.md`.

De keeper-ready-jump `1c7e6` staat in de bestaande keepercore. Het prefix
leest de ROM-hoogte, tekent een afzonderlijke grondschaduw en vervolgt direct
via de gedeelde body/overlay/contact-/bewegingstaart. Counter24 leest werkelijk
headerwoord14. Oorspronkelijke gecachete bodyprojectie en native wereldhoogte-
metadata blijven onderscheiden. Zie `docs/keeper-ready-jump.md`.

Alle 217 benodigde keeper-renderrecords bestonden al. `m19-assets` koppelt en
controleert die beelden en acht bestaande WAVs zonder atlasmutatie. De
assetstap volgt na `audio` en vóór `native`. FOUL/CARD-fontdata is aanwezig;
de preview heeft nog geen oorspronkelijke announcement-tilemaprenderer.
Sequentiecommando'sB4/BB zijn geen één-WAV-audition. Zie `docs/m19-assets.md`.

## 4. De actuele native grenzen

Beide M18-prefixen zijn exact behouden. De huidige C-runtime bereikt:

| Invoer vanaf reset | Laatste complete update | Eerste gestopte poging | Externe entry | Context |
|---|---:|---:|---|---|
| Masker0 | **6836** | **6837** | **`16cfe`** | Slachtoffer `412cc8`, component2 |
| Masker8 aangehouden | **13131** | **13132** | **`14c26`** | Menselijke speler `4125c8`, component1 |

CDF0 voert op 6836 zijn eerste interval uit, vraagt03/87 aan en wacht echt in
de actor-ready-helper. In de volgende poging stopt het slachtoffer-slot
vóór de globale matchtaak hervat. **De native proef heeft dus geen complete
CDF0-keten.** De geïsoleerde coroutine en de natuurlijke oorspronkelijke
MAME-opname zijn wel volledig vergeleken binnen hun expliciete grenzen.
Een gestopte poging bewaart eerdere writes/events maar verhoogt de complete-
updateteller niet. Haar begin- en eindbytes blijven afzonderlijke inputs.

Dispatch557c bewijst alleen D0.low=3. Allocator D4 en inkomende match D7 blijven
in de native adapter onbekend. D7=0 is gemeten in de afzonderlijke natuurlijke
CDF0-opname; dat geeft geen bekende waarde aan een andere taskcontext.

Vier actuele grensparen zijn geselecteerd. De lokale recorder maakt11
checkpoints/562 compacte complete intervallen, ongeveer2,774MB. Alleen de
noodzakelijke grensbytes worden verpakt; de rest volgt uit het recept.

## 5. Wat als volgende moet gebeuren

Begin met `docs/next-m19-boundaries.md` en de vier exacte M19-inputparen.
Reconstrueer de volgende samenhangende ingang met haar echte caller,
registerbreedtes, oorspronkelijke stack/yields/returns en ROM-tabellen.

- **Slachtofferbody16cfe:** behandel deze in het eigen actor-slot. Behoud de
  callback-/actorvolgorde waardoor de globale CDF0-taak werkelijk wacht;
  forceer geen actorreset of announcementcompletion om verder te komen.
- **Menselijke selector14c26 → actie15dc4:** selector 2 leest14c40 met
  D0.w×2; MAME en opcodebits bevestigen die schaalfactor. Bewaar het menselijke callerpad,
  live registerstatus en echte retourroute. Neem geen AI- of inactieve
  goalcontext als fysiek registerbewijs over.

De oude `docs/next-m18-boundaries.md` bewaart de eerdere CDF0-/keepersprong-
werkbrief als historie. Die twee ingangen zijn nu al vertaald; begin ze niet
opnieuw op grond van de oude toekomsttekst. Onbekende externe vervolgen
blijven zichtbaar en worden niet aan een benaderende hosttimer gekoppeld.

## 6. Bewijs en grenzen van de resultaten

Het register selecteert **48 suites/648.485 vastgelegde gevallen**; de
exacte rapportkeuze staat in `evidence/summary.json`. De nieuwe M19-scopes zijn:

| Controle | Omvang | Betekenis |
|---|---:|---|
| CDF0 | 2873 cases | 2560 gerichte originele-instructiegevallen +313 gecorrigeerde natuurlijke MAME-intervallen;16 onafhankelijke injected MAME-intervallen bevestigen dit en tellen niet dubbel |
| Keeper ready-jump | 2350 cases | Gerichte oorspronkelijke-instructievergelijking van prefix, callers, gedeelde staarten en contactbranches |
| Native host | 3251 checks | 649 API-calls,72107 complete updates over scenarioherhalingen,562 compacte intervallen; geen extra CPU-cases |
| Client/canvas | 127 checks | Zes frames/tien PNG-pagina's, echte render-/WAVselectie; geen originele F3- of hoorbare mixtest |
| Assets | 217 renderrecords | Exacte bestaande ROM-crops/ankers;24 galleryselecties/1440 laagtekeningen; nul canonieke atlasmutaties |

`captures/m19-cdf0-compact/` bewaart de complete natuurlijke taak in negen
bestanden/430.150 bytes:313 intervallen,626 samples en 53 eventstacks. De
gehashte gzip is exact de oorspronkelijke `run.json`. De eerste recorder had
een gedocumenteerd callback-/taskargumentgat; alleen de gecorrigeerde opname
telt als vergelijkingsbewijs. De historische FE08-opname van 508 intervallen
blijft afzonderlijk behouden.

De actuele export telt **37 C-modules, 180 publieke functies, 315 records,
16.759 unieke instructies, 60.908 opcodebytes, 350 tabelverwijzingen en 199
ASM/C-bloklinks**. Alle publieke functies zijn gekoppeld; de exportreceipt en
`evidence/functions.json` binden deze tellingen aan hun concrete bronstand. Listing, opcodes, tabellen en C-bloklinks blijven
rechtstreeks gekoppeld. De ledger bewaart exacte rapporthashes en bronbindings;
gewijzigde historische bronnen worden geen nieuwe pass door opnieuw hashen.
De exact geleverde M18-bronstand staat onder `reference/native-m18-boundaries/`
met hergebruik van identieke oudere bytes. Geen oude pakketdownload nodig.

## 7. Gerichte verdere uitvoering en oplevering

Gebruik in een bestaande omgeving eerst haar `env.sh`. Bijvoorbeeld na de
standaardinstallatie vanuit de projectmap:

```bash
. ../powergoal-tools/env.sh
make preview
python3 scripts/capture_native_m19_boundaries.py --out captures/native-m19-new
python3 scripts/validate_m19_host.py --capture captures/native-m19-new --out build/pwrgoal/m19-host/new-validation.json
```

Bij een wijziging aan de twee nieuwe modules, met nieuwe uitvoerpaden:

```bash
python3 scripts/validate_foul.py --natural captures/m19-cdf0-compact --out build/pwrgoal/foul/new-validation.json
python3 scripts/validate_keeper_ready_jump.py --out build/pwrgoal/keeper-ready-jump/new-validation.json
```

De CDF0-validator gebruikt met de expliciete `--natural`-optie de meegeleverde
compacte originele opname; zonder die optie draait alleen het gerichte deel.
Recepten voor een nieuwe originele opname en voor alle assets staan in
de rebuild-runner en de subsystemdocumenten. De validators maken ook hun
routinekaart opnieuw; actualiseer de geselecteerde map-identiteit expliciet als
je die gewijzigd hebt. Bewaar nieuwe capturedata in een nieuwe map.

Importeer alleen daadwerkelijk uitgevoerde, geslaagde nieuwe rapporten met
`tools/build_resume_evidence.py --update` en expliciete `--suite`/`--report`/
`--input`-argumenten. Gebruik geen `--bootstrap-legacy` bij hervatten. Werk de
assemblykaart bij met de afzonderlijke exporter:

```bash
python3 tools/export_assembly.py --program build/pwrgoal/regions/maincpu.bin --out build/pwrgoal/rebuilt-assembly --mame scripts/mame_headless.sh --evidence-index evidence/index.json
python3 tools/build_resume_evidence.py --verify
python3 tools/package_source.py --out ../powergoal-pilot.zip --receipt ../powergoal-pakketcontrole.json
```

Als functies of kaarttellingen zijn gewijzigd: importeer de actuele kaart en
validatiereceipt via `--assembly-map` en `--assembly-validation`, en exporteer
daarna de viewer nogmaals tegen de bijgewerkte ledgerhash. De packager controleert
alle geselecteerde bytes, het manifest, de integriteit en het bestandsgroottebudget;
hij start geen emulator, schone installatie of volledige herbouw.

## Historische M18-uitbreiding: behouden achtergrond

### Nabijheidsactie `0x16142`

`logic/recovered_near_action.c/.h` vertaalt de actie, haar contact- en
foulbeslissingen en beeldkeuze. De hoofdanimatie telt 21 tekenintervallen,
gevolgd door zeven directe idle-tekeningen en een afsluitende interval zonder
yield. De eerste contacttest is interval 9. `51ce` heeft niet de hoogte- en
ownerbit-voorwaarden van `51b6`; de doelactorbit en de oorspronkelijke signed
WORD-bewerkingen blijven bepalend. Callbacks, eventuele teamtimer, overtreding,
matchtaak-wake, geluid `6c` en tekenen behouden hun volgorde.

De AI-caller keert echt terug via `1619c → 3035e` (`MOVEQ #0,D0`) en de juiste
buitenste return `313c8`, `31496` of `31644`. Dit is geen resetpad. De menselijke
`14db8`-route heeft een andere return, **`14c4c`**, en is nog niet aangesloten op
de native host. Bij een reset blijft de oorspronkelijke grens `14ba8` expliciet.

D6 wordt daadwerkelijk gedefinieerd; D7.high blijft in de native adapter onbekend
(`d7_known_mask=0x0000ffff`). Een achtergebleven inactieve goalcontext bewijst geen
live CPU-registers. De host exposeert de actieve near-context via de alleen-lezen
functie `powergoal_demo_near_context(actor,out[16])`.

`17188` tekent één body op de grondpositie, ook als actorhoogte 1 is. De drie
beeldfamilies zijn `09d6`, `1271` en `18ea`; de laatste hangt aan de schaaltest.
De oorspronkelijke cachevelden en afkapregels zijn afzonderlijk vergeleken.
De preview gebruikt vaste LOD2 en een vereenvoudigde veldprojectie; het fysieke
inkomende D4 en de echte F3-beeldcompositie worden daarmee niet bewezen.

Zie `docs/near-action.md` en de 21 expliciete ASM/C-bloklinks in haar routinekaart.

### Scorer `0xfe08`

De bestaande `logic/recovered_goal_actor.c` voert nu de werkelijke benadering,
afremming, vier ROM-programma's, callbacks, terugvalanimatie en gedeelde
formatieafhandeling uit. De bestaande publieke ABI is behouden.

| ROM-programma | Hoofdbeelden | Terugvalbeelden | Samen |
|---|---:|---:|---:|
| `fd80` | 168 | 79 | 247 |
| `fd9c` | 193 | 79 | 272 |
| `fdba` | 168 | 79 | 247 |
| `fdd6` | 191 | 79 | 270 |

Na `fe3e` is D6 een volledige 32-bits programmacursor, geen animatiefase.
`EXG D6,A0` leest zelfrelatieve WORD-adressen en herstelt A0. De `sequence`-adapter
volgt A3; `table` volgt callbackregister A4. De beeldbasetabel staat in RAM op
`410782`. `feb6` verwijdert precies vier stackbytes: één openstaande callbackreturn.
Daarna gaat dezelfde interval door naar `fcd4`. Geluiden `86` en `89` en de
werkelijke hervat-PC's `fe94`/`fd10` zijn behouden. Het WORD `8000` op `fd7e`
vereist de oorspronkelijke `SUBQ/BGT`-vlaggen en overlappende tabellezing; het is
geen simpele eindmarkering.

Er is nu ook een **natuurlijke originele MAME-opname**: 508 vergelijkbare
intervallen met 1.016 vóór-/na-samples, 507 yieldgrenzen en de laatste grens `f5f0`.
De opname gebruikt alleen de vastgelegde inputreeks, zonder ROM-, RAM- of
CPU-registerinjecties. Het compacte pakket bewaart de trace verliesloos met
begin-/eind-RAM, recorderbron, inputrecept en herkomst: negen bestanden, samen
467.562 bytes. Gemeten D6=`50` en A4=`15b10` gelden voor deze opname; ze veranderen
de onbekende historische M16/M17-inputregisters niet achteraf in bekende waarden.

Zie `docs/scorer-fe08.md`, `captures/m18-fe08-compact/` en de 21 nieuwe bloklinks.


## Hervatbericht om te kopiëren

> Ga verder met de Power Goal-reconstructie uit dit M19-bronpakket. Ik lever de
> bijbehorende `pwrgoal.zip` aan. Lees eerst `CONTINUE-HERE.md`, `AGENTS.md`,
> `HANDOFF.json`, `docs/resume-evidence.md` en `docs/next-m19-boundaries.md`.
> Bouw benodigde assets en analyse automatisch met de meegeleverde runner.
> Reconstrueer de volgende echte native grens: slachtofferbody `0x16cfe`
> na 6836 complete neutrale updates en/of menselijke spelerbody `0x14c26`
> na 13131 complete updates met masker8. Koppel de relevante originele assembly, opcodebytes, tabellen,
> registercontext en returns rechtstreeks aan de C-logica. Behoud onbekende
> registers als onbekend en historische bewijsidentiteiten als historisch.
> Lever na een samenhangende uitbreiding opnieuw één klein compleet reproduceerbaar
> ZIP-pakket op. Geen gigabytes aan afgeleide data, geen volledige clean-install
> als routinecontrole; de ROM lever ik zelf aan.
