# R1 — images, native readers en inspectie

Dit deelrapport beschrijft de image- en toolingcomponent van R1. Het algemene
R1-rapport bezit de productoracles, GC-metingen, prestatiegrenzen en
publicatiestatus. De productiecompiler en BIOS zijn door hun eigen owners
geïntegreerd; de proeven hieronder gebruiken die echte producenten en runtime.

## Actueel contract en eigenaarschap

De publieke guestwaarde `Record` heeft tag 13. De imageconstant
`TypeDescriptor` heeft in de afzonderlijke constantnamespace eveneens code 13;
zij materialiseert het adres van een immutable descriptor, geen guestrecord.
Een record bevat zijn werkelijke TypeId in het woord op offset 8. De host
construeert daarvoor geen vervangende identiteit en leidt het type niet af uit
de vorm van een heapobject.

Het actuele image heeft een header van 116 bytes. De bestaande magic blijft
gelijk. De typedirectory, lege signaturedirectory en het contractmanifest
hebben hun vastgelegde headerplaatsen. Descriptors, velden, TypeRefs en edges
gebruiken respectievelijk 48, 16, 8 en 8 bytes. `Value` heeft alignment 8;
recordbodies worden afgerond op 8, terwijl de payloadalignment de echte
fieldalignment blijft. Lege inline structs hebben grootte 0 en alignment 1.
Arraytag 14 en signatures worden in R1 niet geactiveerd.

`machine/{ts,cpp}/spec/blua32/type_format.*` bezit de wirecodes. ROMpack schrijft
de concrete descriptorbytes en canonieke contracten. TS en C++ lezen en
controleren dezelfde bytes, inclusief reserved woorden, veldvolgorde,
alignment, flattening van inline edges, nominale references en verboden
inlinecycli. BIOS admission heeft daarnaast een onafhankelijk geïmplementeerde
guestvalidator; die is in het BIOS-deelrapport getest.

Het manifest bevat publieke eigen exports en de exact benodigde System-imports.
Een publieke record kan private inline of managed veldtypen nodig hebben.
Daarom worden de transitieve private descriptors beschikbaar gemaakt als
metadata met `exported=false`. Zij mogen geen rechtstreekse `import type`-root
worden. De cartridge neemt uitsluitend de closure van daadwerkelijk gebruikte
publieke roots op; ongerelateerde System-exports komen niet in haar manifest.
Alle blua-bronnen en emitted nominale identifiers volgen het lowercasecontract.

Er is één actueel formaat. De component introduceert geen ABI-versie,
magicbump, schemahash, capabilityonderhandeling, historische decoder of
compatibiliteitsroute. Bestaande afgeleide images en caches worden opnieuw
gebouwd.

## Mounting, save/replay en live hercompilatie

Cartridge-TypeIds en metadatawoorden dragen het echte socketadres. De pure
mountrelocatie wordt eenmaal door de bestaande hostloaders uitgevoerd. Zij
behoudt System-adressen, kwalificeert alle eigen metadata en
TypeDescriptorconstants voor socket 0 of 1, en is idempotent. Een image die
al voor het juiste socket is gekwalificeerd behoudt zijn originele immutable
buffer; een noodzakelijke relocatie maakt één kopie. Ook rechtstreekse
source-, test- en native loaderowners volgen deze route.

De geïnstalleerde imagebytes zijn vervolgens de gemeenschappelijke bron voor
runtime, source/debugreaders en save/replay. Metadata-Stringadressen worden
expliciet naar het bestaande StringId-adresdomein geconverteerd: de busqualifier
gaat weg en het socketbit blijft behouden. Deze conversie verandert geen
TypeId en kiest geen actieve socket als vervangende owner.

Native checkpoints binden het exacte System-ROM en beide cartridge-ROMs na
relocatie, inclusief de afwezigheid van een ROM. Een externe save schrijft die
bytes volledig in de bestaande codec, vóór de RAM/machine/CPU-payload.
De bestaande save-signature blijft gelijk. Restore en history-seek vergelijken
de echte bytes vóór RAM- of historymutaties; een hash is geen bewijs voor een
match. In-process checkpoints bewaren de eigenaar van gekopieerde immutable
cartridgebuffers. De TS save/replay-owner en de native uitvoeringsproeven staan
in de respectieve BIOS- en algemene R1-rapporten.

Live hercompilatie bewaart descriptoradressen en alle transitieve immutable
metadata byte voor byte. De linker neemt de socketkwalificatie uit de werkelijk
geïnstalleerde image over. Een wijziging die die identiteit of layout verandert
vereist een restart. De sourcegate controleert dezelfde compilerobjecten in
beide sockets en controleert ook afwijzing van een veranderde recordlayout.

## Debug- en inspectierepresentatie

Gelokaliseerde debugslots bevatten verplichte `valueLocations`, met precieze
halfoffen PC-intervallen. Een locatie is één van:

- een constant tag/woord-paar;
- een scalarregister met bewezen tag en, waar van toepassing, nullable-zero;
- één booleanwoord met de 0/1-representatie;
- afzonderlijke payload- en tagregisters voor een dynamische `Value`.

Er is geen fallback van ontbrekende metadata naar een oude tagplane. Werkelijke
gaten in liveness blijven expliciet onbeschikbaar. TS en C++ serialiseren
dezelfde compacte symbolengraaf, inclusief de concrete locaties. De bestaande
symbolmagic en formatconstante zijn ongewijzigd.

`RecordRecords` leest immutable descriptors rechtstreeks uit de juiste ROM-owner
en leest de fixed payload uit RAM. Inline structs verschijnen als veldpaden;
zij worden niet tot Tables of losse managed objecten gemaakt. Dezelfde owner
wordt gebruikt door suspended values, gepagineerde inspectie, previews,
runtime properties, source hover, eventhistorie en foutsnapshots. De readers
ondersteunen scalarvelden, nullable references, dynamische Values, cycles,
nominale namen en objectidentiteit.

Event- en foutsnapshots bewaren detached data. Recordvelden behouden hun
nominale eigenaar; binary32-waarden bewaren hun woordpatroon, waaronder NaN en
negatieve nul. De bestaande gedeelde budgets begrenzen depth, entries,
strings en bezochte slots. Snapshots voeren geen guestcode uit en houden geen
levend guestobject vast. Instruction-faultweergave bewaart ruwe registerwoorden
apart van bronwaarden met bewezen representatie.

## Uitgevoerde gerichte controles

Alle uitvoeringen gebruikten de bestaande `npm test` of `npm run test:exec`
infrastructuur met `memory.max = 8589934592`. Er is geen geheugenlimiet verhoogd
en er zijn geen ongecontroleerde compiler- of native testprocessen gebruikt.

| Owner/proef | Uitkomst | Waarneembaar bewijs |
| --- | --- | --- |
| `tests/rompacker/managed_record_metadata.test.ts` | 5/5 PASS | Exacte contracten, natuurlijke alignment, private closure, lege inline structs, malformed layouts, behoud van immutable metadata en eenmalige socketrelocatie. |
| `tests/rompacker/blua32_symbols.test.ts` | 5/5 PASS | Actuele compacte symbolencoding, gepoolde metadata en concrete debuglocaties. |
| `tests/studio/managed_record_inspection.test.ts` | 6/6 PASS | System/socket 0/socket 1, Unicode nominale namen, verkeerde actieve socket als decoy, scalar/nullable/Valuevelden, inline paden, paging, cycles, mutable preview, JSON en entrybudget. |
| `tests/rompacker/managed_record_native_images.test.ts` | 1/1 PASS | Eén owningtest vergelijkt TS/C++ contractgraphs en alle gemounte bytes voor beide sockets; daarin worden ook zes afzonderlijke malformed mutaties door beide readers afgewezen. |
| `tests/rompacker/managed_record_sources.test.ts` | 2/2 PASS | O0/O3, echte compiler/linker/BIOS, System-export met private inline en managed veldtypen, constructorcopy, GC, beide sockets, directe private-importrejects en live descriptorretentie. |
| `tests/studio/managed_record_fault.test.ts` | 2/2 PASS | O0/O3, daadwerkelijk guest-foutpad, concrete recordlocals, onveranderde RAM/CPU door inspectie en detached snapshot na latere heapwijziging. |
| Gerichte BIOS/linkerfixtureselectie | 5/5 PASS | Actuele fysieke importslots, lege recordmetadata, complete image, behoud van Stringrecords en text-only revisies. |
| `tests/conformance/symbols/run.ts` | 5 volledige grafen PASS | Echte Systemcompilaties O0/O1/O2/O3 plus een graaf met alle locatievormen; byte-exact TS→C++→TS. |
| `bmsx_blua32_media_tests` | PASS | Native complete-image en symbolreaders voor System en cartridge, directory-inputs en data-only media. |
| `bmsx_rompack_format_tests` | PASS | Actuele native symbolcodec, concrete debuglocaties, immutable imagegrenzen en bestaande packagechecks. |
| ROMpack-productietypecheck | 0 diagnostics, exit 0 | `tsc --project toolchain/ts/rompack --noEmit`. |
| Gerichte typecheck van zes nieuwe proefowners | 0 diagnostics in die owners; 27 in geïmporteerde bestaande helpers, exit 2 | Zie de afzonderlijke [diagnosticregistratie](R1-images-typecheck.md). |

De aantallen van de Node-tests, de vijf symbolengrafen en de native binaries
zijn verschillende meeteenheden. De zes malformed mutaties in de native
imageproef worden niet als zes extra top-level tests geteld.

De gerichte typecheck is dus geen claim dat de volledige tests-tree groen is.
De eerdere IDE-typecheck op het inspectiecomponent had vier diagnostics in
bestaande geïmporteerde owners en geen diagnostic in de gewijzigde
productieowners. De 27 resterende diagnostics van de proefselectie staan in
zeven bestaande helperowners; zij bevatten onder meer verwijzingen naar eerder
verwijderde completion/frame-API's. Die oude APIs zijn niet teruggebracht om
een brede suite groen te maken.

De handgeschreven fixtures zijn wel naar het actuele contract gemigreerd:
verplichte `recordTypes`/`recordImports`, complete 116-byte images met manifest,
concrete debuglocaties en directe `frameValue`/`frameCallable`-lezers. De native
formatfixture bevatte op baseline `573e333` nog een generieke `decodeBinary`
op compacte BSYM-bytes. Die fixture leest nu met de actuele symbolcodec en
controleert een exacte encoder/decoder-rondgang.

## Reproductie

De volgende wrapper maakt in deze Linuxomgeving de bestaande cgroupzichtbaarheid
beschikbaar; de repositorytests bepalen en handhaven daarna zelf hun limiet:

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' \
  bmsx-tests npm test -- \
  tests/rompacker/managed_record_metadata.test.ts \
  tests/rompacker/blua32_symbols.test.ts \
  tests/studio/managed_record_inspection.test.ts \
  tests/rompacker/managed_record_sources.test.ts \
  tests/studio/managed_record_fault.test.ts
```

Voor native pariteit gebruikt `BMSX_TEST_NATIVE_BUILD_DIR` een vooraf gebouwde
tree met `bmsx_managed_record_image_conformance_runner` en
`bmsx_symbols_conformance_runner`; daarmee configureert of bouwt de proef niet
zelf opnieuw. De gemeten tree was `BMSX/build-cpp-r1-tests`, Release met native
blocks en diagnostic slices ingeschakeld.

```sh
export BMSX_TEST_NATIVE_BUILD_DIR=/absolute/path/to/build-cpp-r1-tests
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' \
  bmsx-tests npm test -- tests/rompacker/managed_record_native_images.test.ts
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' \
  bmsx-tests npm run test:exec -- node --import tsx tests/conformance/symbols/run.ts
```

Dit deelrapport claimt geen groene volledige native-, browser-, project- of
Studio-suite. Het registreert de concrete owningchecks van de image-, symbolen-
en inspectieovergang; bredere referentieafwijkingen blijven in de algemene
R1-overdracht zichtbaar.
