# Compact bewijsoverzicht en hervatbare invoer

De kleine bronbundel bewaart de code, de koppeling met oorspronkelijke
assembly, de noodzakelijke begininvoer en een expliciet historisch
bewijsoverzicht. De ROM wordt afzonderlijk aangeleverd. De extractie- en
herbouwscripts maken ROM-regio's, sprites, atlassen en WAV-bestanden opnieuw.
De grote volledige capturehistorie is geen onderdeel van deze bundel.

De **kleine actuele M19-rapporten** bewaren de ready-jump- en CDF0-
vergelijkingen, native hostcontrole, clientcontrole en gerichte assetreviews
als onverkorte oorspronkelijke bestanden. M18-rapporten en de volledige
kleine natuurlijke FE08-opname behouden hun historische identiteit. De
nieuwe natuurlijke CDF0-opname bewaart eveneens haar volledige kleine
payload met verliesloze regiodiffs; de eerste recorderbeperking blijft
expliciet onderscheiden van de gecorrigeerde eindopname. Exacte selectie,
paden en hashes staan in `inputs.json`. Geen verkorte vervanger krijgt de
oude naam van een weggelaten historisch uitvoeringsrapport.

Het onderscheid tussen **een eerder uitgevoerd onderzoek**, **controle van
zijn identiteit** en **een nieuwe uitvoering** blijft in alle bestanden
zichtbaar. Een SHA-256-hash kan een oud rapport identificeren; hij vervangt
niet de weggelaten uitvoeringsdata waarmee dat rapport is verkregen.

## De vijf bewijsbestanden

| Bestand | Inhoud en betekenis |
|---|---|
| `evidence/index.json` | Historische attestaties plus expliciet geïmporteerde actuele rapporten: exacte rapportidentiteit, scope, status, tellers en bronhashbindingen. `active_instruction_suites` selecteert één versie per suite; vervangen versies blijven historisch zichtbaar. Actieve/vervangen aantallen volgen uit de actuele ledger, niet uit een vast docgetal. |
| `evidence/summary.json` | De actuele geselecteerde suite- en casetotalen. M18 bevatte46 suites/643.262 cases; M19 voegt alleen werkelijk geslaagde nieuwe vergelijkingen toe. Natuurlijke CDF0-intervallen worden eenmaal binnen hun suite opgenomen, niet daarnaast opnieuw opgeteld. De ledgergenerator voert geen suite of capture uit. |
| `evidence/functions.json` | Actuele ROM↔C-records, opcodebereiken, tabellen, bloklinks, C-bronhashes en expliciete externe grenzen. Module-, functie-, instructie- en byteaantallen komen uit de actuele structurele export. Elk record verwijst naar de geselecteerde echte bewijsrapporthash. |
| `evidence/contexts.json` | Identiteit en bronbindingen van het native M19-manifest, contexten en selectie van vier actuele RAM/snapshotparen. De M16-/M17-/M18-paren blijven ongewijzigde historische invoer; native context wordt geen oorspronkelijke MAME-registerdump genoemd. |
| `evidence/inputs.json` | Exacte kleine niet-ROM-invoer: projectrelatief pad, SHA-256, bytes, doel en categorie. Ontbrekende historische afhankelijkheden blijven apart. |

`index.json` bindt de andere vier bestanden met hun eigen hashes. De originele
grote rapporten krijgen **geen ingekorte vervangers op hun oude paden**.
`status_recorded` beschrijft de eerder vastgelegde uitkomst;
`current_source_binding_status` beschrijft uitsluitend de bronhashcontrole bij
het maken van dit overzicht. Een latere assemblyherbouw controleert de dan
aanwezige bronnen opnieuw.

Een oude rapporthash blijft gekoppeld aan zijn oorspronkelijke bronversies,
ook wanneer de huidige C-code is uitgebreid. Zulke bindings krijgen zichtbaar
`changed`; hun oude pass wordt geen nieuwe pass. De integriteitscontrole mag
wel slagen wanneer deze gewijzigde status correct is vastgelegd. Een verdere,
nog niet vastgelegde bronwijziging laat de controle opnieuw falen. Meerdere
historische hashes voor hetzelfde bronpad zijn normale versiegeschiedenis.

Oudere assetreviewers registreren ook gegenereerde `gallery.html`- en
`animations.json`-bestanden en de AI-atlasmanifest onder `source_sha256`.
Die afgeleide uitvoer wordt bewust opnieuw opgebouwd. Daarom bewaart de ledger
voor precies deze zeven outputpaden een expliciete afleverstatus
`intentionally_not_selected_in_source_bundle`, naast de oorspronkelijke hash
en de werkelijk geobserveerde status bij de update. In een kleine bundel meldt
de verifier hun afwezigheid afzonderlijk met `current_hash_checked: false` en
`current_hash_match: null`; dit is geen actuele hashmatch of nieuwe assetpass.
Deze uitzondering geldt uitsluitend voor de expliciet benoemde, niet
geselecteerde uitvoer. Gewijzigde aanwezige outputs, ontbrekende broncode en
ontbrekende of gewijzigde geselecteerde inputs worden niet als een hashmatch
behandeld. Een niet-vastgelegde wijziging blijft een integriteitsfout. Nieuwe
M18-/M19-assetrapporten scheiden code in `source_sha256` van gegenereerde invoer
in `input_sha256`. Actuele aantallen `matched`/`changed` worden bij controle
berekend; dit document bevriest die veranderlijke bronstatus niet.

De exact geleverde M16-bronversies en de vijf toenmalige bewijsbestanden staan
onder `reference/native-m16-boundaries/`, met een eigen inventaris en de hash
van de oorspronkelijke ZIP. Dit is ruim vier megabyte aan bronnen en compacte
bewijsdata vóór compressie. De ZIP zelf en grote rapport-/capturetrees worden
niet dubbel bewaard.

De M17-snapshot onder `reference/native-m17-boundaries/` bewaart daarnaast
158 exacte bronidentiteiten. Daarvan verwijzen 138 naar reeds aanwezige
onveranderde M16-archiefbytes; de nieuwe broninhoud is 439.214 bytes. De vijf
historische M17-bewijsbestanden tellen samen 2.566.206 bytes. De inventaris
vermeldt de werkelijke opslaglocatie en hash; er wordt geen tweede volledige
ZIP of gedupliceerde bronboom toegevoegd.

De geleverde M18-ZIP is vóór nieuwe M19-bronwijzigingen exact gearchiveerd
onder `reference/native-m18-boundaries/`:168 bronidentiteiten,146 verwijzingen
naar identieke al bewaarde bronnen,538.296 nieuwe bronbytes en2.698.017 bytes
aan oorspronkelijke bewijsbestanden. De inventaris bewaart de ZIP-identiteit;
de oude grote ZIP zelf wordt niet opnieuw in het pakket opgenomen.

De bewaarde `assembly/catalog-audit.json` is een oudere M15-preflight met
289 records en 166 publieke functies. Die receipt bevat geen front-ball- of
official-contact-kaart en geldt niet als onafhankelijke M16-controle van
302 records. De M16-tellingen komen uit de feitelijke M16-kaart en haar
`assembly/validation.json`; de oorspronkelijke byte-/viewerreceipts hebben
ieder hun eigen hash en scope. De oudere receipt wordt niet stilzwijgend
bijgewerkt of als nieuwe test gepresenteerd.

## Vaste begininvoer en historische M16-grenzen

De vier vaste runtimebestanden zijn samen **425.984 bytes (416 KiB)**:

| Invoer | Bytes | Gebruik |
|---|---:|---|
| `captures/scenario-player-right-early-001/frame-002580-workram.bin` | 131.072 | Begin-RAM voor de gewone speler-/teamproef. |
| `captures/keeper-native-setup-001/before-workram.bin` | 131.072 | Begin-RAM voor de keeperproef. |
| `captures/keeper-kick-001/before-workram.bin` | 131.072 | Begin-RAM voor de keeper-vrijgaveproef. |
| `captures/walk-controlled-001/frame-002580-palette.bin` | 32.768 | Het precieze vaste palet voor de bestaande assetexport. |

Deze RAM-begintoestanden en het palet worden niet door alleen de ROM-bestanden
te combineren opnieuw verkregen. Daarom staan hun echte bytes in het kleine
pakket. De native preview heeft geen aanvullende beginfixture voor de camera,
goal-, front-ball-, official-, nabijheids- of nieuwe scorermodule nodig.

Als historische invoer voor M17 blijven onder `captures/native-m16-boundaries/` vier exacte paren
van `*-workram.bin` en `*-snapshot.json` behouden:

| Naam | Betekenis |
|---|---|
| `neutral-before-next-attempt` | Hele native state na 5.526 complete updates, vóór de volgende poging. |
| `neutral-at-boundary` | State nadat die poging de onbekende `0x10296` bij actor `0x412ec8` bereikt; score 0–2. |
| `held8-before-next-attempt` | Hele native state na 8.741 complete updates met inputmasker 8, vóór de volgende poging. |
| `held8-at-boundary` | State nadat die poging de onbekende `0x10118` bij dezelfde actor bereikt; score 0–1. |

De acht bestanden zijn samen **674.315 bytes**. De geselecteerde runtime-
en grensinvoer is dus samen **1.100.299 bytes**. Eerdere taakslots mogen tijdens
de eerste onvoltooide poging al RAM wijzigen. Het aantal complete updates
verhoogt dan niet. Voor en na die poging zijn verschillende onderzoeksinputs;
gebruik niet ongemerkt één van beide als de andere.

De volledige snapshots bewaren de publieke native context ongewijzigd.
Voor de scorer staat D6 opgeslagen als `0x50`, maar `live_d6_known` is bij
beide grenzen **false**. Dit blijft onbekende inkomende context. `sequence`
is `0xf474` of `0xf470`; dit is het opgeslagen adres van het selectorwoord.
De oorspronkelijke `ADDA.W` op `f5c8` brengt A3 vóór de indirecte sprong naar
`0x10296` respectievelijk `0x10118`. Die bewezen adresomzetting is geen
onbewerkte fysieke registerdump. Er wordt geen oorspronkelijke SP of volledige
68020-taakstack geclaimd. Zie [next-scorer-context.md](next-scorer-context.md).

Naast deze inputs blijven kleine recipes en templates behouden: ROM-indeling,
de handmatige routinekaarten, HTML-templates, MAME-/scenariohelpers, de
128-byte EEPROM en `player-control-001/scenario-resolved.lua` voor de
bestaande `--human`-opnamen. De twee audiorecepten onder `data/rebuild/`
bevatten de 166 oorspronkelijke samplevensters en representatieve onsets;
WAV/PCM komt daarna uit de afzonderlijk aangeleverde sample-ROM. De exact
bewaarde pre-compacte assemblygenerator staat onder
`reference/m16-assembly-export/` met zijn eigen inventaris.

Alle geselecteerde inputs, inclusief deze recepten, kaarten en oorspronkelijke
M17-/M18-assemblycontext, staan in `inputs.json`. De definitieve selectie
en omvang volgen uit dit bestand en de pakketreceipt, niet uit een geschatte
ZIP-grootte. De generator selecteert geen
willekeurige historische RAM-dumps om de lijst vollediger te laten lijken.

## Historische M17-hervatgrenzen

De scorers `10296` en `10118` zijn inmiddels met oorspronkelijke instructies
vergeleken en geïntegreerd. De identiteit van het toenmalige native manifest
is in de ledger opgenomen. Het pakket bewaart daaruit uitsluitend dezelfde
vier betekenisvolle checkpointnamen onder `captures/native-m17-boundaries/`:

| Paar | Complete updates vóór de onbekende poging | Werkelijk bereikte volgende ingang |
|---|---:|---|
| `neutral-before-next-attempt` / `neutral-at-boundary` | 6.827 | `0x16142`, actor `0x412ec8` |
| `held8-before-next-attempt` / `held8-at-boundary` | 11.107 | `0xfe08`, actor `0x412ec8` |

Deze acht bestanden zijn samen 665.533 bytes. De vorige acht M16-bestanden
blijven behouden omdat zij de precieze invoer van de nieuwe scorervergelijking
vormen. De overige M17-RAM-dumps en volledige tussentijdse traces worden
niet meegenomen. Een exacte historische herhaling gebruikt de bewaarde
M17-bronversies en hun recorder; de huidige recorder maakt de M19-tijdlijn.
De nieuwe contexten bewaren uitsluitend hun werkelijk geregistreerde waarden;
de onbekende inkomende D6 uit M16 wordt niet achteraf ingevuld. Zie
[next-m17-boundaries.md](next-m17-boundaries.md) voor de toen vastgelegde
assemblies. M18 gebruikt deze exacte invoer; de twee ingangen zijn inmiddels
aangesloten.

## Actuele M19-grenzen en natuurlijke CDF0-invoer

`scripts/capture_native_m19_boundaries.py` maakt11 benoemde checkpoints en562
compacte complete intervallen. De lokale uitvoer is ongeveer2,774MB; alleen
vier benoemde grensparen worden als noodzakelijke input geselecteerd.

| Scenario | Laatste complete update | Eerste onvoltooide poging | Werkelijke stop |
|---|---:|---:|---|
| Masker0 | 6.836 | 6.837 | `16cfe`, slachtoffer `412cc8`, component2 |
| Masker8 | 13.131 | 13.132 | `14c26`, actor `4125c8`, component1 |

CDF0 voert op6836 zijn eerste bodyinterval uit, vraagt03/87 aan en wacht één
update in de actor-ready-helper. De volgende slachtofferbody stopt vóór de
globale matchtaak verdergaat. Dit is **geen volledige native CDF0-keten**.
De keeper-ready-jump loopt wel door zijn hoogte-/contact-/afsluitroute heen.
De oorspronkelijke D0.low=3 van matchdispatch557c is bewezen; overige
onbekende native matchregisters krijgen geen fictieve bekende waarde.

De native hostcontrole bevat3251 checks,649 API-calls,72107 complete updates
over haar scenarioherhalingen en562 compacte intervallen. De clientcontrole
bevat127 checks,zes frames en tien PNG-pagina's. Deze integratie-/render-
aantallen worden geen extra oorspronkelijke-instructiecases.

`captures/m19-cdf0-compact/` bevat negen bestanden/430.150 bytes voor een
**volledige oorspronkelijke natuurlijke CDF0-taak**, los van de native stop.
Framewoorden1531→16e9, slot40e378,313 intervallen/626 samples en53 eventstacks
zijn gemeten met gewone input, zonder RAM/registerinjectie. D7=0 is hier
werkelijk waargenomen, maar verandert de onbekende native context niet.
De gzip behoudt exact `run.json`;6260 regioreconstructies zijn gehasht.
De eerste recorder had een expliciet gedocumenteerd callback-/taskargumentgat;
alleen de gerichte gecorrigeerde eindopname mag na echte vergelijking als313
cases tellen. Scope en recepten staan in [m19-assets.md](m19-assets.md).

## Historische M18-grenzen en natuurlijke FE08-invoer

De native recorder van deze historische M18-stand is `scripts/capture_native_m18_boundaries.py`.
De vier geselecteerde paren staan onder `captures/native-m18-boundaries/`:

| Scenario | Laatste complete update | Eerste onvoltooide poging | Werkelijke stop |
|---|---:|---:|---|
| Masker 0 | 6.835 | 6.836 | Matchtaak `cdf0`, component 4; actorveld 0 voor deze globale taak |
| Masker 8 | 12.570 | 12.571 | Keeper `1c7e6`, actor `412dc8`, component 3 |

De neutrale route voert acht tekenintervallen van `16142` uit. Tijdens de
volgende poging worden contact, de slachtofferpointer, matchstate 3, task-21-wake
en geluid `6c` al verwerkt voordat de latere `cdf0`-dispatch stopt. De actie
blijft actief; een volledige native `16142`-return wordt niet geclaimd.
De eerdere slotwrites worden niet teruggedraaid en de teller blijft 6.835.

Met masker 8 wordt FE08 wel volledig doorlopen: de werkelijk gekozen `fdba`
tekent 168 keer in de eerste familie en 79 keer in de afsluiting, gevolgd
door formatie, echte AI-terugkeer en de volgende aftrap. De verdere keeperstop
is een afzonderlijke nog onbekende route. Zie [team-host.md](team-host.md),
[near-action.md](near-action.md), [scorer-fe08.md](scorer-fe08.md) en
[next-m18-foul.md](next-m18-foul.md).

De gerichte native hostcontrole bevat 7.189 checks, 683 compacte intervallen
en 68.775 uitgevoerde updates over haar scenarioherhalingen, batches en resets.
De clientcontrole bevat 82 checks, zes frames en tien gedecodeerde PNG-pagina's.
Dit is integratiebewijs, geen extra oorspronkelijke-instructietelling.

Daarnaast staat in `captures/m18-fe08-compact/` een **volledige onafhankelijke
natuurlijke FE08-opname** van negen bestanden, samen 467.562 bytes. Gewone
spelinput bereikt actor `412fc8` bij framewoord `117e` en eindigt op `f5f0`
bij `1379`. De 508 MAME-intervallen bestaan uit 507 yieldintervallen en één
eindinterval; de 1.016 BEFORE/AFTER-samples bewaren zes expliciete regio's.
Alle 6.096 regiohashes zijn na verliesloze reconstructie gecontroleerd.
Volledig begin-/eind-RAM en gedeeld RAM zijn apart bewaard. `trace.json.gz`
decomprimeert exact naar het oorspronkelijke captureverslag; ruwe debuglogs
of RAM per frame zijn niet nodig voor deze overdracht.

De FE08-suite vergelijkt deze 508 intervallen afzonderlijk met C en neemt ze
precies eenmaal in haar 8.295 cases op. De echte gemeten inkomende D6=`50`
van deze opname verandert de onbekende status van oudere native fixtures niet.
De native intervallen 683 en natuurlijke MAME-intervallen 508 zijn verschillende
opnamen met verschillende beginsituaties en tellers.

## Herbouwen en hervatten

Lees eerst de actuele `CONTINUE-HERE.md` en de herbouwinstructies. Met een
afzonderlijk aangeleverde ROM laat het nieuwe startscript zijn werk vooraf zien:

```bash
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --plan
```

De herbouw gebruikt de bestaande pinned installer als gereedschappen ontbreken.
Een assetexport of C-build is op zichzelf geen nieuwe test van alle oude
spelcontracten. De expliciete assemblyoptie met `--evidence-index` mag actuele
ROM-bytes, opcodebereiken en bronhashes controleren, terwijl oude
uitvoeringsresultaten herkenbaar historische attestaties blijven. Zij verwacht
geen fictieve volledige rapporten op de weggelaten paden.

De geselecteerde bestanden en bronbindingen kunnen zonder ROM of emulator
worden gecontroleerd:

```bash
python3 tools/build_resume_evidence.py --verify
```

Dit controleert de vier gekoppelde bewijsbestanden, de per rapport vastgelegde
huidige bronhashsnapshot, de geselecteerde inputs, de huidige structurele
assemblykaart en de onveranderde historische contexten. Als `maincpu.bin`
aanwezig is, controleert het ook diens hash. De uitvoer heet expliciet
`read_only_compact_ledger_integrity` en zet
`original_execution_suites_rerun` en `historical_proof_revalidated` op false.
Gewijzigde bronnen geven gewijzigde bindingen; verander de oude attestatie
niet om een nieuwe bronversie zonder nieuwe uitvoering een oude pass te geven.

Nieuwe native checkpoints kunnen na de assetherbouw met de huidige
M19-core worden gegenereerd, in een **nieuwe lege map**:

```bash
python3 scripts/capture_native_m19_boundaries.py \
  --out build/rebuilt-captures/native-m19
```

Dat is een nieuwe native uitvoering vanaf de kleine begininputs. Het maakt
geen oorspronkelijke MAME-capture en herstelt geen ontbrekende historische
M14..M18-testomgeving. De historische recorders blijven beschikbaar voor hun
exacte bronversies; de huidige core passeert hun voormalige stopgrenzen.

Geselecteerde oorspronkelijke rapportbytes worden tijdens de herbouw apart
beschermd. `retained_report_bytes` leest uitsluitend de expliciet geselecteerde
`current_original_report`-inputs en weigert een reeds afwijkende lengte of hash.
Na iedere exporter bewaart `restore_recorded_reports` gewijzigde nieuwe bytes
onder `build/rebuilt-evidence/<stap>/...-<hash>.json` en herstelt het origineel.
Ook een mislukte exporter doorloopt dit herstel. Archiveer-/leesfouten stoppen
het onafhankelijke herstel van de overige rapporten niet; fouten bij het
herstellen worden eveneens verzameld en na alle pogingen gemeld. De
rebuildreceipt koppelt de nieuwe resultaten afzonderlijk. Dit is geen import
van nieuwe bewijsstatus en geen verkorte vervanging op een oud rapportpad.

## Welke oude validators meer geschiedenis verlangen

De broncode van de validators blijft beschikbaar, maar een deel verwacht
bewust een volledige oude capture-inventaris. Het kleine pakket voldoet niet
automatisch aan die oudere uitvoeringsvoorwaarden.

| Validator/onderdeel | Ontbrekende volledige afhankelijkheid |
|---|---|
| `validate_front_ball.py` | M15 held8-grens-RAM, het oorspronkelijke M15-manifest en alle 36 gehashte leaves; natuurlijke opnamen bij de betreffende capture-optie. |
| `validate_official_contact.py` | M15 neutrale grens-RAM en manifest met alle leaves; standaard ook de volledige natuurlijke `official-contact-005`. |
| `validate_field_action.py` | M14-manifest en alle 10 leaves; standaard de volledige `field-action-001`. |
| `validate_keeper_route.py` | De twee M14-neutrale grensinputs en de volledige `keeper-route-002`. |
| `validate_team_host.py` | De twee oorspronkelijke M15-inputs van vóór de onbekende poging voor de oude prefixvergelijking. |
| `validate_m16_host.py` | Alle 52 M16-leaves, 36 M15-leaves, de M15-source-inventaris met de exact geteste 83 bronnen/13 inputs/5 rapporten en de oorspronkelijke front-ballreceipt. |
| Oudere actie-/keeper-/camera-/goalvalidators | Hun specifieke natuurlijke begin-RAM, eventuele gedeelde audio- of videobytes en registers, plus volledige gehashte histories voor native M8..M12-grenzen. De niet-geselecteerde seedpaden staan in `inputs.json`. |

`build/pwrgoal/keeper/ground-shot-workram.bin` is bijvoorbeeld een door
`validate_keeper.py` gegenereerde onderzoekstoestand die de releasevalidator
gebruikt; het is geen direct uit de ROM te extraheren bestand. Een nieuw
capturebegin of een ander native checkpoint mag zo'n oude input niet
stilzwijgend vervangen. Ook `--quick` is geen algemene modus zonder
captureafhankelijkheden: sommige validators lezen dan nog steeds natuurlijke
opnamen; andere hebben een afzonderlijke `--skip-capture` met beperkte scope.

De oude `capture_native_m14_boundaries.py` en
`capture_native_m15_boundaries.py` verwachten de toen nog onbekende grenzen.
De huidige core passeert die grenzen. Exacte historische herhaling vraagt
de oude geteste bronnen en inputs; die volledige geschiedenis zit niet in dit
kleine pakket. De ledger bewaart de oude bewijsidentiteit en doet geen belofte
dat een huidige run dezelfde oude gedeeltelijke poging terugmaakt.

## Nieuwe oorspronkelijke opnamen

De `--plan`-uitvoer van `rebuild_from_rom.py` bevat begrensde concrete recepten
voor FE08, de historische scorerzoektochten, front-ball en de official. De bestaande `capture_*.py`-scripts zijn
behouden, waaronder AI, aerial, ground action, player/contact reaction,
keeper reaction/jump/approach/deflect/release/state6/state10, high ball,
restart/order, goal actor/order/result en camera. De noodzakelijke MAMEhelpers
en `--human`-begininputs zijn klein en wel geselecteerd.

Een nieuwe natuurlijke opname levert nieuw bewijs met eigen runmanifest,
geregistreerde bronversies, beginregisters en exact beschreven intervaldata.
De compacte FE08-recorder bewaart gehashte verliesloze verschillen voor zes
regio's, geen volledige RAM-dump per interval. Gebruik
een eigen outputmap en verklaar alleen wat daadwerkelijk is bereikt en
vergeleken. Geen actiehit binnen een tijd-/framegrens is een begrensde zoekrun,
geen bewijs dat de route onmogelijk is. De eerdere official-pogingen
`001..004` zijn in `summary.json` met hun exacte runmanifesthash en onvolledige
status opgenomen. Het succesvolle `005` bewijst zelfstandig `71ea`, met
266 intervallen; er is daardoor nog geen onafhankelijke natuurlijke
`738a`-opname bewezen. Voor `738a` bestaan wel de apart vastgelegde
oorspronkelijke-instructiegevallen en het daadwerkelijk doorlopen native pad.

## Het overzicht incrementeel bijwerken

De gewone opdracht leest de bestaande vijf compacte bewijsbestanden en
actualiseert hun bronhashstatus. Daarvoor zijn de volledige historische
rapporten niet meer nodig:

```bash
python3 tools/build_resume_evidence.py --update --milestone M19
```

Alleen `--bootstrap-legacy` gebruikt nog de eenmalige M16-import uit de oude
volledige werkmap. Gebruik die optie niet als herbouwstap van de kleine bundel.
De bestaande ledger is juist de gehashte historische overdrachtsbron.

Na een daadwerkelijk uitgevoerde nieuwe validator importeer je het echte
rapport expliciet. De generator verlangt een passingstatus en actuele
geregistreerde bronhashes. Het volgende historische M18-voorbeeld importeerde de twee
nieuwe suites en een native hostrapport met nul extra CPU-cases:

```bash
python3 tools/build_resume_evidence.py --update --milestone M18 \
  --suite near_action_logic_validation=build/pwrgoal/near-action/validation.json:total_cases_passed \
  --suite scorer_fe08_logic_validation=build/pwrgoal/scorer-fe08/validation.json:cases \
  --report build/pwrgoal/m18-host/validation.json \
  --baseline reference/native-m17-boundaries/evidence
```

De twee nieuwe suites tellen 8.858 en 8.295 gevallen. Samen met de 626.109
gevallen tot en met M17 geeft dat 643.262. De 508 natuurlijke FE08-vergelijkingen
zijn al in de tweede suite opgenomen.

Een herhaling van dezelfde import telt niets extra. Een nieuwe rapportversie
vervangt uitsluitend de geselecteerde versie van dezelfde benoemde suite;
de vorige attestatie wordt historisch bewaard. Een native update, assetcrop,
clientcheck of assemblybytecontrole is geen oorspronkelijke-instructiecase.

Een klein werkelijk rapport kan daarnaast expliciet in de bronbundel worden
geselecteerd, bijvoorbeeld met
`--input current_original_report=build/pwrgoal/scorer-fe08/validation.json`.
De selectie bewaart de **volledige oorspronkelijke bytes** en maakt de
`included`-status van die exacte rapportversie waar. Een eerdere vervangen
rapportversie wordt daardoor niet eveneens als inbegrepen aangemerkt.

Een nieuwe native capture wordt afzonderlijk geselecteerd:

```bash
python3 tools/build_resume_evidence.py --update --milestone M19 \
  --native-run captures/native-m19-boundaries/run.json \
  --checkpoint neutral-before-next-attempt \
  --checkpoint neutral-at-boundary \
  --checkpoint held8-before-next-attempt \
  --checkpoint held8-at-boundary
```

De import controleert de manifesthash van elk checkpoint en neemt uitsluitend
deze gekozen RAM/snapshotparen op. De niet-geselecteerde RAM-leaves hoeven niet
in de overdracht. Een volgende run gebruikt een nieuwe map en een eigen
manifestidentiteit; hij overschrijft de geselecteerde M16-/M17-/M18-/M19-grensinputs niet.

De volgorde voor vernieuwde assembly is: importeer de nieuwe rapporten, maak
de compacte export, lees zijn structurele kaart terug in de ledger en exporteer
één laatste keer tegen de bijgewerkte ledger:

```bash
python3 tools/export_assembly.py --evidence-index evidence/index.json
python3 tools/build_resume_evidence.py --update --milestone M19 \
  --assembly-map build/pwrgoal/rebuilt-assembly/routine-map.json \
  --assembly-validation build/pwrgoal/rebuilt-assembly/validation.json
python3 tools/export_assembly.py --evidence-index evidence/index.json
python3 tools/build_resume_evidence.py --verify
```

De structurele hash omvat `program_sha256`, alle `records` en `loaded_maps`.
De exportreceipt bindt vervolgens de definitieve ledgerhash; de ledger bindt
niet opnieuw diezelfde receipt terug. Daardoor ontstaan geen cyclische hashes.
De huidige listings en bronhashes blijven wel volledig gecontroleerd.
Geen van deze vier opdrachten herhaalt historische uitvoeringstests.
