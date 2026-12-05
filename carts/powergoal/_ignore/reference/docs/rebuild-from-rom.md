# Vanuit de kleine M19-bronbundel verder werken

De kleine bundel bevat de C-code, extractie- en analysetools, oorspronkelijke
assemblykoppelingen, hervatcontext en enkele noodzakelijke beginbestanden.
De ROM, grote tegel-/beeldexports, WAV-bestanden, volledige historische traces
en Ghidra-database hoeven niet mee te reizen. De onderstaande runner bouwt de
benodigde werkbestanden opnieuw op uit de afzonderlijk aangeleverde ROM.

## 1. Eén opdracht om de speelproef op te bouwen

Voer vanuit de uitgepakte projectmap uit:

```bash
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target preview
```

Vervang alleen het ROM-pad door het werkelijk aangeleverde bestand.
De runner controleert de 20 chips tegen `data/romsets.json`; de ondersteunde
reconstructie is **Power Goal 2.5O**. Hij downloadt geen ROM. Een chipdirectory
kan ook als `--rom` worden opgegeven; aanvullende archives kunnen met
`--parent` worden toegevoegd. Een geverifieerde `roms/pwrgoal.zip` wordt zo
nodig lokaal gemaakt, zodat ook de bestaande MAME-scripts hun vaste invoer
vinden. De oorspronkelijke aangeleverde bestanden worden niet overschreven.

Vóór `--install` reconstrueert de runner de ROM-regio's met uitsluitend de
reeds beschikbare Python-standaardbibliotheek. De bestaande pinned installer
vereist die `maincpu.bin` voor zijn eigen componentcontrole; deze bootstrap
maakt de opdracht dus ook vanuit een kleine bundel zonder `build/regions`
uitvoerbaar. Daarna gebruikt hij profiel `native`: Python, een C11-compiler
en `make`. De assetexporteurs gebruiken de Python-standaardbibliotheek.
De installer behoudt zijn eigen beperkte compile-/ABI-proef met 40 native
updates. Dat is geen herhaling van de speltests of een volledige clean-install-
opleverproef. Voor deze previewtarget zijn MAME, Node en Ghidra niet nodig.
Als de omgeving al werkt, laat `--install` weg. De standaard toolmap is
`../powergoal-tools`; `--tools-prefix` kiest een andere locatie.

Start daarna de speelproef:

```bash
. ../powergoal-tools/env.sh
python3 scripts/play_pilot.py --mode team
```

Open `http://127.0.0.1:8765/`. Pijltjes/WASD bewegen; spatie laadt een trap;
R herstart. De bestaande vijf modi blijven `team`, `practice`, `keeper`,
`keeper_kick` en `open_goal`. Dit is de gedeeltelijk gereconstrueerde C-runtime.

Ontbreekt Python zelf, gebruik eerst de bestaande bootstrap:

```bash
bash scripts/install_requirements.sh --bootstrap-only
```

## 2. Eerst het plan bekijken, of gericht hervatten

```bash
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target preview --plan
```

`--plan` schrijft niets en downloadt niets. Het toont de echte commando's in
volgorde, benodigde meegeleverde invoer, verwachte uitvoer en afzonderlijke
capture-recepten. Een ontbrekende ROM verhindert het lezen van het plan niet.
De installer heeft daarnaast zijn eigen inspectie zonder wijzigingen:

```bash
bash scripts/install_requirements.sh --prefix ../powergoal-tools --profile native --plan
```

De previewvolgorde is:

| Stapnaam | Werkelijke bestaande uitvoerder | Afhankelijkheid |
|---|---|---|
| `prepare-rom` | `powergoal.roms.audit_roms` en een geverifieerd lokaal ROM-archief | Aangeleverde ROM, `data/romsets.json` |
| `bootstrap-regions`, alleen bij `--install` | `python3 -m powergoal extract roms/pwrgoal.zip --out build/pwrgoal --regions-only` | Standaardbibliotheek; maakt de invoer voor de bestaande installer |
| `install-tools`, alleen bij `--install` | `bash scripts/install_requirements.sh --prefix ../powergoal-tools --profile native` | ROM-regio's en de kleine beginfixtures; daarna worden de geïnstalleerde launchers gebruikt |
| `extract` | `python3 -m powergoal extract roms/pwrgoal.zip --out build/pwrgoal` | ROM-regio's, volledige originele tegelindices en tegelatlassen |
| `walk` | `python3 -m powergoal.walk_animations` met ROM-, indices-, palet-, output- en galleryargumenten | Gewone beweging en bal |
| `keeper` | `python3 -m powergoal.keeper_animations` met dezelfde expliciete invoer | Keeper-/ontvangstbeelden |
| `match` | `python3 -m powergoal.match_animations` | Walk- en keepermanifesten |
| `ai` | `python3 -m powergoal.ai_animations` | Walk, keeper, aftrap, oorspronkelijke tabellen en bestaande C-helpers |
| `field-action` | `python3 -m powergoal.field_action_animations` | Aanvullende M15-poses op de bestaande AI-atlas |
| `m16-reactions` | `python3 -m powergoal.m16_reaction_animations` | M16-frontbal- en officialposes |
| `scorer-variants` | `python3 -m powergoal.scorer_variant_animations` | De oorspronkelijke 10118-/10296-programma's en terugkeerposes, toegevoegd aan de bestaande AI-atlas |
| `m18-assets` | `python3 -m powergoal.m18_animations` | `16142` en alle vier FE08-programma's; 32 ID's/192 records bovenop de bestaande M17-atlas |
| `audio` | De runner roept de bestaande `source_pcm`- en `preview_voice`-decoders aan | Sample-ROM en klein bewaard audiorecept |
| `m19-assets` | `python3 -m powergoal.m19_animations` | Na `audio`:217 bestaande keeperrecords, oorspronkelijke tabel-/ankerinventaris en soundlinks; geen nieuwe canonieke atlasbeelden |
| `native` | `make preview` | Bestaande C-kernen en previewhost |

De volledige argumenten staan in `--plan`; er zijn geen verborgen shellstappen.
Na een onderbreking kun je een suffix of één stap herhalen:

```bash
python3 scripts/rebuild_from_rom.py --target preview --from-step ai
python3 scripts/rebuild_from_rom.py --target preview --only m19-assets
python3 scripts/rebuild_from_rom.py --target preview --only audio
```

Eerdere invoer moet dan al bestaan. De runner slaat geen stap stilzwijgend over
omdat een bestand toevallig bestaat. De bestaande exporteurs vervangen hun
afgeleide uitvoer; gebruik de broncode en ROM als oorsprong. De status en hashes
van daadwerkelijk geproduceerde hoofdbestanden komen in
`build/rebuild-from-rom.json`. Een mislukte stap blijft daarin zichtbaar.
`--install`, `--only` en `--from-step` zijn afzonderlijke werkwijzen; combineer
een gerichte hervatting niet met een nieuwe installatieaanvraag.
Een eigen `--receipt`-pad moet een JSON-bestand onder
`build/rebuild-receipts/` zijn. De runner weigert bron-/invoerbestanden als
receiptbestemming en voorkomt overlap met de aangeleverde ROM.

### Oorspronkelijke bewijsrapporten behouden

Sommige oudere exporteurs schrijven ook een `validation.json` als bijeffect.
De runner leest vóór de herbouw alleen de `current_original_report`-bestanden
die expliciet in `evidence/inputs.json` zijn geselecteerd. Hij controleert
hun grootte en SHA-256 en weigert reeds afwijkende originele bytes. Er wordt
geen complete build- of rapportboom als backup ingelezen; de kleine selectie
heeft bovendien een aparte bovengrens van 8.000.000 bytes.

Na iedere stap worden werkelijk gewijzigde nieuwe rapportbytes afzonderlijk
bewaard onder `build/rebuilt-evidence/<stap>/`, met hun hash in de bestandsnaam.
Daarna worden de geselecteerde oorspronkelijke bytes op hun oude pad hersteld.
De rebuildreceipt bevat voor zulke resultaten het nieuwe pad, de nieuwe hash
en een expliciete melding dat zij niet in de bewijsledger zijn geïmporteerd.
Een door de exporter verwijderd rapport wordt teruggezet en als ontbrekende
nieuwe uitvoer geregistreerd.

Dit herstel loopt ook wanneer de exporter halverwege faalt. Het gebeurt per
rapport onafhankelijk: een fout bij lezen of archiveren slaat andere
originelen niet over. Alle herstelpogingen worden uitgevoerd voordat de runner
lees-, archiveer- of herstelfouten met hun betrokken paden meldt. Een echt
herstelprobleem wordt dus geen geslaagde herbouw. Het oorspronkelijke bewijs
wordt nooit stilzwijgend vervangen door nieuw gegenereerde validatiebytes.

Een herbouw is geen nieuwe uitvoeringstest van de oude bewijsclaims. Gebruik
voor nieuwe validatie een apart rapportpad en importeer dat rapport pas expliciet
na een werkelijk uitgevoerde vergelijking, zoals beschreven in
[resume-evidence.md](resume-evidence.md).

## 3. Assembly en automatische analyse opnieuw maken

Voor verdere reverse engineering:

```bash
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target analysis
```

Dit gebruikt het pinned profiel `analysis`, met onder andere Capstone 5.0.6,
Unicorn 2.1.4 en MAME 0.276. Het profiel bevat ook Node/canvas voor de bestaande
gerichte client- en beeldtools. De standaard installatieomgeving is Debian 13
x86_64, ook onder WSL; er is geen GitHub-CLI of GitHub-account nodig.

Deze target reconstrueert de ROM-regio's, schrijft automatische Capstone-analyse
naar `build/pwrgoal/logic-rebuilt/` en maakt een aparte gekoppelde assemblyviewer
in `build/pwrgoal/rebuilt-assembly/`. Hij hoeft daarvoor geen volledige grafische
atlas of WAV-export te bouwen. Met `--target all` worden preview en analyse in
één geordende run opgebouwd.

De gekoppelde exportopdracht is concreet:

```bash
python3 tools/export_assembly.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --out build/pwrgoal/rebuilt-assembly \
  --mame mame \
  --evidence-index evidence/index.json
```

Deze modus controleert opnieuw de oorspronkelijke opcodebytes, instructiegrenzen,
huidige C-definities, ASM/C-ankers en ROM-tabellen. De handmatig vastgelegde
subsystemkaarten in `build/pwrgoal/*/routine-map.json` zijn daarom bronmateriaal
dat in de kleine bundel blijft staan.

**Uitvoeringsbewijs blijft historisch.** `evidence/index.json` bevat compacte
attestaties met de hash en identiteit van het oorspronkelijke rapport, gemeten
aantallen en vergelijking-/uitsluitingsscopes. De exporter berekent de huidige
bronbindingen opnieuw en toont `matched`, `changed` en `missing`. Een vroegere
passingstatus wordt geen nieuwe passingstatus voor gewijzigde code. Ontbrekende
rawtraces worden niet gefingeerd. De nieuwe exportreceipt betreft de huidige
assembly-/bron-/bytecontroles, geen herhaalde oorspronkelijke uitvoeringstests.

De kleine oorspronkelijke M16-listings, kaart en receipts onder
`build/pwrgoal/assembly/` blijven historische referenties. De oude HTML met alle
volledige tracearrays wordt niet meegeleverd. De actuele zelfstandige compacte
viewer staat onder `build/pwrgoal/rebuilt-assembly/`; zijn M19-kaart voegt
CDF0 en de keeper-ready-jump toe aan de eerdere actie-/scorerkaarten. De
actuele module-/functie-/record-/instructie-/bytetellingen staan in de
exportreceipt en `evidence/functions.json`. De afzonderlijke
uitvoeringsrapporten behouden hun eigen vergelijking- en uitsluitingsscope.
De exacte oude generator-/viewerbronnen staan in
`reference/m16-assembly-export/`. De nieuwe compacte-evidencemodus weigert die
oude uitvoermap te overschrijven. De oude strikte `audit_assembly.py` en
`validate_assembly_viewer.cjs` verwachten de volledige oorspronkelijke
rapporten/invoer; behandel ontbrekende historische data niet als geslaagd.

Een snelle inspectie van de nieuwe catalogus zonder MAME-run of viewerexport:

```bash
python3 tools/export_assembly.py --evidence-index evidence/index.json --catalog-only
```

De ledger kan daarna vanuit alleen de kleine bronbundel worden bijgewerkt.
Hij leest uitsluitend expliciet aangeleverde nieuwe rapporten; de 45 volledige
M16-rapporten zijn geen afhankelijkheid. Een nieuwe rapportversie vervangt de
geselecteerde versie van dezelfde suite, zodat eerdere cases niet nogmaals
worden opgeteld. Zie [resume-evidence.md](resume-evidence.md) voor de concrete
importopdracht en de volgorde waarmee ledger en assembly zonder cyclische
hashes worden vernieuwd. Gewijzigde historische bronbindingen blijven zichtbaar.

## 4. Wat de bundel klein moet meenemen

Deze kleine oorspronkelijke invoer is geen willekeurig uit de ROM afleidbaar
beginpunt. Zij bepaalt de bewezen startstate en kleuren van de huidige proef:

| Bestand | Grootte | Gebruik |
|---|---:|---|
| `captures/scenario-player-right-early-001/frame-002580-workram.bin` | 128 KiB | Speler-, team- en camerabeginstate |
| `captures/keeper-native-setup-001/before-workram.bin` | 128 KiB | Keeper-/open-goaloefeningen |
| `captures/keeper-kick-001/before-workram.bin` | 128 KiB | Keeperuittrap |
| `captures/walk-controlled-001/frame-002580-palette.bin` | 32 KiB | Originele kleuren en paletinitialisatie |

Samen **416 KiB**. De runner controleert hun vastgelegde SHA-256-hashes vóór
gebruik. Ook `data/romsets.json`, `powergoal/*.html`, alle relevante C/Python-
bronnen, de routinekaarten en pinned toolmanifesten blijven opgenomen.

De twee audioreceptbestanden onder `data/rebuild/` zijn samen **689.552 bytes**
vóór ZIP-compressie. Het catalogusbestand bewaart de eerdere 166 bronvensters,
sound-ID-koppelingen en WAV-hashes. `audio-preview-onsets.json` bewaart precies
één oorspronkelijk gekozen registerparameterrecord per venster. De runner
decodeert de sample-ROM opnieuw en vergelijkt alle 332 PCM-/audition-WAV-hashes.
De grote registertraces en bestaande WAV-bestanden zijn daarvoor niet nodig.
De muzieksequencer, envelopes, filters en oorspronkelijke volledige mix zijn
hiermee nog niet gereconstrueerd.

Voor natuurlijke MAME-opnamen blijven daarnaast de kleine scripts onder
`mame/` en `scenarios/`, `captures/nvram-seed-001/pwrgoal/eeprom` en
`captures/player-control-001/scenario-resolved.lua` beschikbaar. De twee laatste
bestanden worden door `--human` gebruikt; ze zijn geen geheime RAM-injectie.

De actuele kleine overdracht bewaart daarnaast vier M19-grensparen en de
ongewijzigde M16-/M17-/M18-grensinputs. De exacte selectie staat in
`evidence/inputs.json`; omvang en aflevering volgen uit de pakketreceipt.
De volledige natuurlijke FE08-invoer is compact genoeg om wel mee te nemen:
negen bestanden, 467.562 bytes, inclusief begin-/eind-RAM en een verliesloos
gzip van de 1.016 samples over 508 MAME-intervallen. De oude debuglogs en
volledige RAM per frame zijn geen herbouwvereiste. Ook de nieuwe natuurlijke
CDF0-opname is volledig compact behouden: negen bestanden/430.150 bytes,
313 intervallen/626 samples en53 echte eventstacks. De eerste recorder heeft
een afzonderlijke kleine scopeverklaring en frozen bron; alleen de
gecorrigeerde definitieve opname telt in het nieuwe vergelijkingsbewijs.

## 5. Nieuwe meetgegevens gericht opnemen

Nieuwe opnamen krijgen **nieuwe mappen**. De meegeleverde M16-, M17-, M18- en
M19-grensfixtures blijven onaangeraakt. Deze capture-opdrachten draaien niet automatisch tijdens
een assetrebuild.

De huidige native grenzen opnieuw bereiken vanuit de echte publieke C-API:

```bash
python3 scripts/capture_native_m19_boundaries.py --out build/rebuilt-captures/native-m19
```

Dit vereist de opgebouwde previewassets en produceert native fixtures. Het is
geen oorspronkelijke MAME-uitvoering. Bij de huidige M19-code bereikt masker0
na6.836 complete updates tijdens poging6.837 slachtofferbody `16cfe` bij
actor `412cc8`. Masker8 bereikt na13.131 complete updates tijdens poging13.132
`14c26` bij actor `4125c8`. De recorder maakt11 benoemde checkpoints en562
compacte complete intervallen; lokale uitvoer is ongeveer2,774MB. Het pakket
selecteert vier grensparen, niet alle checkpoints. Een gestopte poging blijft
apart: eerdere writes blijven staan en de complete-updateteller stijgt niet.

De native CDF0-route voltooit op6836 zijn eerste interval en wacht daarna in
de echte actor-ready-helper. Een volgende slachtofferbody is nog onbekend;
dit is geen complete native CDF0-taak. De afzonderlijke oorspronkelijke
natuurlijke CDF0-opname omvat wel de hele taak tot `b18`.

Onbekende inkomende registerstatus wordt niet ingevuld met context uit een
andere opname. De oude native recorders horen bij hun exacte historische
bronversies; de M19-core passeert hun voormalige grenzen `10296`, `10118`,
`16142`, `fe08`, `cdf0` en `1c7e6` voor zover de nieuwe gemeten intervallen
werkelijk aantonen. Historische checkpointbytes blijven daarvoor de invoer.

Voor een nieuwe natuurlijke CDF0-opname met de gecorrigeerde recorder:

```bash
python3 scripts/capture_m19_foul.py --mame mame \
  --out build/rebuilt-captures/foul-cdf0 \
  --max-frame 16000 --updates 900 --timeout 240 --input-offset 0
python3 scripts/compact_m19_capture.py \
  --capture build/rebuilt-captures/foul-cdf0 \
  --out build/rebuilt-captures/foul-cdf0-compact
```

Alleen gewone geregistreerde coin/start/selectie-input wordt gebruikt; geen
CPU-register- of RAM-injectie. De recorder gebruikt gemeten taakslotidentiteit,
onafhankelijk van wisselendA2, en bewaart de echte callback-/taskargumenten
plus16 stackbytes per event. De compacte stap vereist een complete opname,
controleert alle6260 regiosamples van de huidige313-intervallenopname en
bewaart de gehele originele `run.json` byte-exact in gzip. Een nieuwe opname
krijgt een eigen identiteit; alleen echt vergeleken intervallen tellen als
C-bewijs. Geen automatische capture bij een assetrebuild.

Voor een nieuwe natuurlijke FE08-opname en haar compacte overdracht:

```bash
python3 scripts/capture_m18_scorer.py --mame mame \
  --entry 0xfe08 --out build/rebuilt-captures/scorer-fe08 \
  --max-frame 16000 --updates 900 --timeout 240 --input-offset 0
python3 scripts/compact_m18_capture.py \
  --capture build/rebuilt-captures/scorer-fe08 \
  --out build/rebuilt-captures/scorer-fe08-compact
```

De bewaarde M18-opname werd in één begrensde poging via gewone spelinput
bereikt: actor `412fc8`, framewoord `117e → 1379`, werkelijk programma `fdba`,
eindpunt `f5f0`. Zij bevat 168 lichaamsbeelden uit de eerste reeks en
79 uit de afsluiting,
tien `86`- en één `89`-geluidsaanvraag. De compacte stap vereist een complete
opname, controleert alle gereconstrueerde regiohashes en bewaart het
captureverslag verliesloos. Hij vervangt of verkort het oorspronkelijke
`run.json` niet. Een nieuwe opname houdt haar eigen identiteit en levert
alleen nieuw vergelijkingsbewijs als zij daadwerkelijk opnieuw wordt getoetst.

De oudere M17-scorerrecorder zoekt de twee inmiddels vertaalde ingangen via gewone
spelinput. Deze begrensde zoekpogingen zijn nog geen bewezen onafhankelijke
natuurlijke M17-uitvoeringen:

```bash
python3 scripts/capture_scorer_variants.py --mame mame \
  --entry 0x10296 --out build/rebuilt-captures/scorer-10296 \
  --max-frame 36000 --updates 900 --timeout 600
python3 scripts/capture_scorer_variants.py --mame mame \
  --entry 0x10118 --out build/rebuilt-captures/scorer-10118 \
  --max-frame 36000 --updates 900 --timeout 600
```

De recorder zet de benodigde headless-provideropties zelf. De echte `mame`
komt uit de geactiveerde toolomgeving; `--mame` accepteert ook een expliciet
executablepad. Oorspronkelijke registers en callback-/beeld-/geluidsverzoeken
blijven behouden. Volledige begin-/eind-RAM staat apart; tussenliggende samples
bewaren gehashte verliesloze verschillen voor zes expliciet genoemde regio's.
Dat is geen volledige RAM-intervalvergelijking. Een timeout of niet bereikte
ingang blijft een onvolledige opname en voegt nul uitvoeringscases toe.

Voor nieuwe natuurlijke opnamen, met de analyseomgeving geactiveerd:

```bash
python3 scripts/capture_front_ball.py --mame mame --family 31810 \
  --out build/rebuilt-captures/front-standing \
  --frame 1000 --max-frame 36000 --updates 200 --timeout 600

python3 scripts/capture_front_ball.py --mame mame --family 319ce --gameplay-only --human \
  --out build/rebuilt-captures/front-jumping \
  --frame 1000 --max-frame 36000 --updates 200 --timeout 600

python3 scripts/capture_official_contact.py --mame mame --entry 0x71ea \
  --out build/rebuilt-captures/official-71ea \
  --frame 1000 --max-frame 36000 --updates 500 --timeout 600
```

De scripts begrenzen zowel wandtijd als geëmuleerde frames en bewaren ook een
onvolledige poging. Een `complete: true` met de echte eindgrens is vereist om
de nieuwe opname als volledige keten te gebruiken. Hetzelfde commando op een
andere host garandeert geen identieke historische trace. Voor `738a` kan de
bestaande official-recorder `--entry 0x738a` gebruiken; een complete natuurlijke
738a-opname is geen reeds bewezen resultaat van M16.

De invoersuite is een voorbeeld van een concrete instructiecontrole die alleen
de gereconstrueerde ROM en huidige broncode nodig heeft:

```bash
python3 scripts/validate_input.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/rebuilt-validation/input.json
```

Andere historische validators lezen soms veel oude capturebestanden. Zo
controleert `validate_front_ball.py` de hele oude native-M15-inventaris en leest
`validate_official_contact.py` een oude M15-RAM-beginfixture. Nieuwe natuurlijke
opnamen vervangen die andere invoer niet automatisch. Behoud hun oude resultaten
als attestatie en maak voor gewijzigd werk een expliciete nieuwe, passende
vergelijking. De oude `capture_native_m14_boundaries.py` en
`capture_native_m15_boundaries.py` horen bij hun oorspronkelijke hostversies;
zij kunnen de opgeheven stopgrenzen niet simpelweg met de huidige core herstellen.

## 6. Ghidra opnieuw opbouwen wanneer nodig

Een complete database is afgeleide uitvoer. De behouden importscripten en ROM
zijn de reproduceerbare basis. Als nieuwe decompilatie daadwerkelijk nodig is:

```bash
bash scripts/install_requirements.sh --prefix ../powergoal-tools --profile full
. ../powergoal-tools/env.sh
mkdir -p build/ghidra-project-rebuilt build/pwrgoal/logic-rebuilt/ghidra
ghidra-headless build/ghidra-project-rebuilt PowerGoal \
  -import build/pwrgoal/regions/maincpu.bin \
  -processor 68000:BE:32:MC68020 -cspec default \
  -loader BinaryLoader -loader-baseAddr 0 -noanalysis \
  -scriptPath ghidra \
  -postScript PowerGoalImport.java build/pwrgoal/logic-rebuilt/ghidra build/pwrgoal/logic-rebuilt
```

Gebruik een nieuwe projectnaam/-map. De eerder opgebouwde Capstonebestanden
leveren de bootstrapkandidaten. Automatische pseudocode blijft ongeverifieerd;
de handmatige C-contracten en oorspronkelijke uitvoeringsvergelijkingen bepalen
wat al is aangetoond. Deze dure stap is geen onderdeel van de standaardrebuild.

## 7. Gerichte runnercontrole en historische basis

Voor de M18-uitbreiding zijn acht kleine tijdelijke-bestandtests uitgevoerd
met `tests/test_rebuild_recorded_reports.py`. Zij controleren ongewijzigde,
gewijzigde en verwijderde rapporten, exacte afzonderlijke archiefbytes,
exporteruitval, een geblokkeerd archiefpad met meerdere originelen en een
herstelwritefout die de overige herstelpogingen niet mag overslaan. Alle acht
zijn geslaagd. Er is daarbij geen echte exporter of installatie uitgevoerd.

Ook het M18-plan `--target all --install --plan` is toen read-only gecontroleerd:
M17-poses gaan vooraf aan `m18-assets`, daarna volgt de native build; de nieuwe
native-M18- en natuurlijke-FE08-recepten werden alleen getoond. De geselecteerde
rapporten en bestaande receipt behielden hun grootte, hash en wijzigingstijd.
Dit is een gerichte controle van de runner, geen nieuwe volledige assetherbouw.

### Bewaarde oorspronkelijke basiscontrole bij M16

Bij de eerdere introductie van de kleine bundel zijn de CLI-volgorde, invoerafhankelijkheden,
Python-/viewer-JavaScript-syntax en de read-only installer-/rebuildplannen
gericht gecontroleerd. Het installatieplan bootstrapt aantoonbaar de ROM vóór
de bestaande installer; ongeldige receiptpaden naar ROM/bron/beginfixture
werden vóór writes geweigerd. Die toenmalige catalogus en afzonderlijke compacte
viewer behielden alle 302 koppelingen, 171 publieke C-functies en 16.056
instructies zonder ontbrekende subsystemkaarten. Alle C-definities/ASM-links
en historische bewijsweergaven zijn gecontroleerd. Een gesimuleerde gewijzigde
en ontbrekende bron wordt zichtbaar gemeld, zonder een nieuwe execution-pass.
De export is ook uitgevoerd met toegang tot alle 45 volledige historische
rapporten geblokkeerd; hij had ze niet nodig. De bestaande M16-viewer bleef
bytegelijk. Dit is een gerichte tool-/JavaScriptcontrole, geen browserengineproef.
Het audiorecept bevat
alle 166 identities; drie representatieve afspeelpaden (zonder loop, voorwaartse
loop en bidirectionele loop) leveren hun zes exact verwachte WAV-hashes.

De brongebonden historische receipt staat in `data/rebuild/tool-check.json`.
Haar aantallen zijn de toen gecontroleerde M16-aantallen; de actuele
M19-assemblyomvang staat in de huidige exportreceipt.

Er is geen nieuwe schone installatie, volledige gigabyte-export, complete
suiteherhaling of historische capture-replay uitgevoerd voor deze
runneraanpassing. Dat volgt de afgesproken gerichte werkwijze. De oorspronkelijke
M16-rapporten en de nieuwe rebuildchecks blijven verschillende bewijsstukken.
