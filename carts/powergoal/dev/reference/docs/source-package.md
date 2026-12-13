# Klein, reproduceerbaar totaalpakket — M19

Dit pakket is de volledige werkbasis om Power Goal verder te reconstrueren.
De gebruiker levert de game-ROM aan. De vroegere multi-gigabyte werkboom
bestond grotendeels uit afgeleide exports, complete framereeksen en herhaalde
bewijsarrays. Voor hervatten zijn de code, precieze begininvoer, oorspronkelijke
assemblykoppelingen en geautomatiseerde recepten nodig.

## Direct aanwezig

- De huidige C-kernmodules en publieke functies, previewcode,
  Python-extractors, scripts en templates.
- De gekoppelde oorspronkelijke assembly en interactieve M19-viewer,
  inclusief CDF0 en de ready-jump. Routinemappen bewaren code/data-grenzen,
  opcodebytes, tabellen en directe C-koppelingen. De huidige exportreceipt
  en `evidence/functions.json` zijn leidend voor de actuele tellingen.
- Het reconstructieplan, actuele `16cfe`-/`14c26`-grenzen, registercontracten
  en concrete volgende stappen.
- Een compact bewijsregister met oorspronkelijke rapporthashes, scope,
  bronbindingen, aantallen en expliciete beperkingen. De actuele geselecteerde totalen staan
  in `evidence/summary.json`; native-, client- en assetchecks worden daar
  niet als extra CPU-cases bij opgeteld. De historische M18-basis van46
  suites/643.262 cases blijft herkenbaar als de toenmalige stand.
- Drie oorspronkelijke 128 KiB begin-RAM-bestanden en één 32 KiB palet:
  samen 425.984 bytes, oftewel 416 KiB.
- De vier M16-grenscheckpointparen, samen 674.315 bytes, en de vier M17-paren,
  samen 665.533 bytes. Deze historische invoer blijft exact behouden.
- Vier actuele M19-grensparen met volledig RAM en publieke/native context,
  naast de ongewijzigde historische M18-paren. De overige benoemde
  checkpoints en562 compacte native intervallen worden met de huidige
  recorder opnieuw gemaakt; alle11 checkpoints samen zijn lokaal2,774MB,
  maar worden niet allemaal als vereiste invoer geselecteerd.
- De volledige kleine natuurlijke FE08-opname: **negen bestanden,
  467.562 bytes**, met begin-/eind-RAM, exacte registers en 1.016 samples
  over 508 MAME-intervallen als verliesloze gehashte regiodiffs.
- De nieuwe volledige natuurlijke CDF0-opname: **negen bestanden,430.150
  bytes**, met313 oorspronkelijke intervallen,626 samples en53 werkelijk
  gemeten eventstacks. Alleen de gecorrigeerde definitieve opname telt in
  een daadwerkelijk geslaagde vergelijking. De beperkte eerste recorder
  blijft met zijn kleine scopeverklaring en exacte bron herkenbaar.
- De exact geleverde M16-bronversies en hun vijf bewijsbestanden. De nieuwe
  M17-inventaris onder `reference/native-m17-boundaries/` bewaart 158
  bronidentiteiten: 138 verwijzen naar al aanwezige identieke archiefbronnen;
  alleen 439.214 bytes aan nieuwe broninhoud zijn toegevoegd. De vijf exacte
  historische M17-bewijsbestanden tellen samen 2.566.206 bytes.
- De exacte M18-bronstand uit de geleverde ZIP onder
  `reference/native-m18-boundaries/`:168 bronidentiteiten,146 verwijzingen
  naar reeds bewaarde identieke bytes,538.296 nieuwe bronbytes en2.698.017
  bytes aan oorspronkelijke bewijsbestanden. Geen tweede grote ZIP.
- Kleine ROM-layouts, audio-extractierecepten, NVRAM/scenario-inputs en
  vastgelegde toolbronnen/vereisten.

De **exacte selectie** staat in `evidence/inputs.json`; de definitieve
pakketreceipt is leidend voor aantallen, omvang en hashes van de aflevering.
Een volledig native runmanifest wordt niet ongewijzigd naast slechts een
deel van zijn payload aangeboden. De selectie uit M16 tot en met M19 staat
expliciet in `evidence/contexts.json`. De natuurlijke FE08- en CDF0-opnamen hebben juist
wel hun volledige kleine payload en een afzonderlijk provenancebestand.

## Automatisch opnieuw opbouwen

Vanuit de uitgepakte projectmap:

```bash
python3 scripts/rebuild_from_rom.py --rom /pad/naar/pwrgoal.zip --install --target all
```

Zie [rebuild-from-rom.md](rebuild-from-rom.md) voor de echte stapvolgorde,
profielen en hervatten na een onderbroken stap. De runner controleert de ROM,
reconstrueert de regio's en benodigde graphics/animatie/audio, compileert de
native kern en kan de codeanalyse en assemblyviewer opnieuw genereren.
De analyse-installatie vereist geen GitHub-CLI of gebundelde Ghidra-database.

De historische stap `m18-assets` volgt op `scorer-variants`. Hij voegt 32 originele
beeld-ID's en 192 renderrecords toe; de bestaande 23.816 records en 25 PNG's
zijn bij M18 exact behouden. Grote gegenereerde atlassen, WAV's en
contactbladen worden vanuit de ROM en recepten opgebouwd. De nieuwe stap
`m19-assets` volgt na `audio` en vóór `native`: zij inventariseert en
controleert217 al aanwezige keeperrecords en bestaande soundlinks, zonder
canonieke atlasmutaties. Zie [m19-assets.md](m19-assets.md).

De vier beginfixtures bevatten gemeten initialisatiestate/paletten. Zij zijn
kleine expliciete inputs; het pakket doet niet alsof zij uit louter ROM-bytes
kunnen worden afgeleid. De grote verdere native tijdlijn volgt uit de kern.

## Historisch bewijs blijft historisch

De compacte ledger bewaart wat is uitgevoerd en aan welke bronversies het
bewijs gekoppeld was. Het is geen volledige vervanging van weggelaten ruwe
traces en geen nieuwe testuitvoering. Oude bestanden zijn niet als verkorte
JSON-stubs op hun oude namen gezet. Actieve en vervangen rapportidentiteiten
blijven afzonderlijk zichtbaar; gewijzigde bronbindingen maken geen nieuwe pass.

Sommige oudere assetexporters schrijven een validatierapport als bijeffect.
De runner leest daarom vóór de herbouw uitsluitend de geselecteerde
`current_original_report`-bestanden en controleert hun lengte en SHA-256.
Na iedere stap bewaart hij werkelijk gewijzigde nieuwe bytes apart onder
`build/rebuilt-evidence/<stap>/...-<hash>.json` en zet hij de geselecteerde
originele rapportbytes terug. Dit gebeurt ook na een mislukte exporter.
Een archieffout verhindert het herstellen van andere originelen niet;
archiveer-, lees- en herstelfouten worden na alle herstelpogingen expliciet
gemeld. Nieuwe resultaten worden niet automatisch in de bewijsledger
geïmporteerd. De rebuildreceipt bewaart hun aparte identiteit.

De opgenomen viewer in `build/pwrgoal/rebuilt-assembly/` gebruikt expliciet
het compacte bewijsregister. Hij bewaart de volledige ASM/C-koppeling en
onderscheidt actuele ROM/C/opcodecontrole van eerder geregistreerde uitvoering.
De oude zware HTML met ingebedde volledige uitvoeringsrapporten is weggelaten;
de oorspronkelijke losse assembly, kaarten en kleine receipts blijven aanwezig.
Lees [resume-evidence.md](resume-evidence.md) voor ontbrekende historische
inputvereisten en de recepten voor nieuwe captures.

## Kleine verpakking afdwingen

```bash
python3 tools/package_source.py --out ../powergoal-pilot.zip --receipt ../powergoal-pakketcontrole.json
```

De packager selecteert bronmappen, kleine metadata, assembly en uitsluitend de
opgegeven inputs. Hij doorloopt niet de hele capture-/buildboom, leest de oude
grote ZIP niet en comprimeert die ook niet opnieuw. Hij weigert standaard
meer dan **64.000.000 geselecteerde bytes vóór compressie** of een ZIP groter
dan **15.000.000 bytes**. Verhoog die grenzen niet om een onbedoelde bulkexport
toch mee te nemen; corrigeer de selectie of voeg een extractierecept toe.

De ZIP bevat een eigen `FILES.sha256`, `SOURCE_BUNDLE.json` en kleine
`HANDOFF.json`. `scripts/check_source_bundle.py` controleert die bronbestanden
en geselecteerde inputbytes zonder emulator, ROM-extractie of schone installatie.
De aparte pakketreceipt geeft de werkelijke omvang, ZIP-hash en uitgevoerde
controles. De standaardbronbundle bevat geen ROM, uitgepakte assets, volledige
historische dumps, geïnstalleerde tools of Ghidra-projectdatabase.
