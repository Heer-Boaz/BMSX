# R2 Buffer — U32 metadata and typed observation owners

Basis: `1f42a98aadfe356584a73286bf2356e0d919ad14`, na de opdracht R2 inclusief
de ingebouwde Buffer en de noodzakelijke echte u32-voorwaarden af te maken.
Componentbranch: `redesign/r2-u32-images`.

## Metadata en debugwire

De TS- en C++-contract-/physical-metadatavalidators accepteren TypeRef3 als een
vier-byte unsigned scalar met alignment4 en zonder GC-edge. Primitive detail
blijft nul en nullable u32 blijft ongeldig. `array<u32>` heeft de concrete
canonieke naam, stride4 en geen elementedges. De bestaande closure-, import-,
relocatie- en retentionowners blijven eigenaar van het exacte contract.

`buffer<T>` gebruikt het bestaande nominale recordformaat: descriptor1, body24,
`data:array<T>` op payloadoffset0, `length:u32` op payloadoffset4, uitsluitend
Array14-edge op offset0. Er komt geen nieuw managed objectkind of Value-tag.
De fixtures controleren dat een via System geïmporteerde Buffer zijn exacte
array-/recordidentiteiten in beide cartridgesockets behoudt.

Voor onboxed locals zijn het enige actuele TS-/C++-debugformaat en de
symbolencodering uitgebreid met kind4 `Unsigned {registerIndex}` en kind5
`UnsignedConstant {word}`. Deze locaties zijn observatiemetadata, geen boxed
guestvalues. De compilercomponent levert hun semantische producent; de
observatiecomponent verwerkt ze zonder signed bitreinterpretatie.

## Uitgevoerd bewijs

Alle runs gebruiken de bestaande npm-runner met de echte 8-GiB-cgroupcap en de
bestaande namespacewrapper. De geïsoleerde CMake/Ninja-installatie is hergebruikt
met een nieuwe buildtree uit deze bron; de metadata-/symboltargets gebruiken
geen GLES2-renderer.

```sh
npm test -- tests/rompacker/managed_record_metadata.test.ts \
  tests/rompacker/managed_array_metadata.test.ts \
  tests/rompacker/managed_record_native_images.test.ts \
  tests/rompacker/managed_array_native_images.test.ts
```

**13/13 geslaagd, exitcode0.** [Log](R2/validation/buffer-images.log).
De nieuwe Buffer/U32-fixtures vergelijken exacte TS-/C++-contractbeschrijvingen
en bytes na socketrelocatie. Verkeerde signedness, nullable u32, primitive
detailadressen en false edges worden afgewezen.

```sh
TSX_TSCONFIG_PATH=tsconfig.base.json npm run test:exec -- \
  node --import tsx tests/conformance/symbols/run.ts
```

**5 volledige symbolgraphs TS→C++→TS geslaagd, exitcode0**, inclusief beide
unsigned locaties en `0xffffffff`. [Log](R2/validation/buffer-symbols.log).
De eerste start via de bestaande `test:symbols-parity` CLI liep vast op de
tsx-IPC-socket (`EPERM`). De goedgekeurde `test:exec`-route voert hetzelfde
testscrip uit met de Node-importloader en dezelfde memorycap.

## Typed captures en observatie

`Blua32LocalSlotDebug` en `Blua32LexicalDeclarationDebug` bewaren de optionele
`scalarType: U32` uit de compiler. Het enige actuele TS-/C++-symboolformaat
schrijft nul voor een gewone declaratie en TypeRef3 voor unsigned; andere
scalarmarkers worden afgewezen. Hot Resume moet het bewaarde lexicale type
behouden. De volledige symbolgraph-roundtrip met typed local/capture-declaraties
is **5/5 geslaagd**, met exact gelijke TS-/C++-bytes.
[Log](R2/validation/buffer-capture-symbols.log).

De nieuwe `ObservedValue`-grens houdt echte guest `Value`s ongewijzigd en voegt
uitsluitend voor bewezen TypeRef3/debuglocatie4/5 een detached
`{kind:'u32',word}`-observatie toe. Een unsigned observatie heeft geen guesttag,
heapidentiteit of GC-root en kan niet door de dynamische Value-/Tablecodec.
De reader leest 0 tot en met 4294967295 zonder signed bitreinterpretatie.

De descriptorreader leest U32 in records, arrays en inline structbladeren.
Bufferinspectie volgt de gewone recordvelden: `data` verwijst naar de huidige
array en `length` is unsigned. Debuggerlocals, constanten, sourcehover,
frame-scopes, event-/foutsnapshots, propertytrees en hun directe consumenten
gebruiken dezelfde observatie. FunctionProbe bindt de lexicale scalarType eenmaal
bij het kiezen van een fysieke locatie. Bij gesloten captures leest de
observatieowner de ruwe payload met het declaratiebewijs; de interne bestaande
niet-GC-carrier wordt niet als signed guestValue aan de inspectie aangeboden.

Aliassen en cycli blijven gebaseerd op echte guestadressen. Detached snapshots
houden die fysieke ids en hun unsigned waarden na JSON en restore. Een restore
beëindigt, overeenkomstig de bestaande lifetime-owner, eerdere borrowed
observatietokens. Nieuwe inspectie leest het herstelde geheugen opnieuw.

## Uitvoeringsbewijs observatie

De dependencyset bevat de geïntegreerde Buffer- en unsigned compiler, BIOS-
helpers en de laatste Buffer-boundaryvalidator (`b80c69b00`). Alle onderstaande
commando's lopen via dezelfde 8-GiB-wrapper als de metadata-runs.

- `npm test -- tests/studio/managed_array_inspection.test.ts tests/studio/managed_array_expansion.test.ts`:
  **13/13 geslaagd**, inclusief begrensde late pagina's, inline bladeren,
  aliassen, cycli en nul-stride arrays.
  [Log](R2/validation/buffer-observation-regression.log).
- `npm test -- tests/studio/managed_unsigned_inspection.test.ts tests/conformance/heap_allocator/managed_array_replay.test.ts`:
  **6/6 geslaagd**. De vijf nieuwe bronproeven controleren O0/O3-registers en
  constanten, alle vier unsigned grenswaarden, echte Buffer-resize,
  inline structvelden, gesloten captures, foutsnapshots, sourceargumentprobes,
  ongewijzigde RAM/CPU door observatie en restore-lifetimes. De zesde proef
  speelt echte deviceinput opnieuw af na ringwrap: 22 inputgrenzen en drie
  checkpoints, met volledige RAM/CPU/devicevergelijking én typed
  Buffer-snapshotvergelijking.
  [Log](R2/validation/buffer-observation-replay.log).
- `npm test -- tests/studio/function_probe.test.ts`: **1 geslaagd, 0 mislukt,
  3 bestaande TODO's**. De echte registratieproef gebruikt nu de huidige
  firmware en softwarestack. De drie bestaande inline/entry-TODO's blijven
  buiten de geslaagde telling.
  [Log](R2/validation/buffer-function-probe.log).
- `npm run test:exec -- node tests/studio/managed_array_typecheck.mjs`:
  **56 owners, 0 eigen diagnostics**, exitcode0. De volledige importgrafiek
  meldt daarnaast 38 bestaande diagnostics in de legacy testhelpers en de
  AEM-editor; dat is geen volledige project-typecheck.
  [Log](R2/validation/buffer-observation-typecheck.log).

De native/browserbronfixtures zijn uitgebreid met herhaalde Buffer-resize,
unsigned highbits, bewaarde oude arrays, exacte System-/socket-TypeIds en typed
snapshots. De native matrix behoudt de vergelijking van volledige RAM,
guestcycles en het volledige actuele savepayload in scalar/native mode en
met twee grantgroottes, zowel cold als hervat. Chromium compileert System en
cartridge onafhankelijk en vergelijkt alle ROMbytes in beide sockets.
De gezamenlijke definitieve run is **24/24 geslaagd, exitcode0** op broncheckpoint
`633cbfd13`, met de geïntegreerde Buffer-boundaryvalidator `b80c69b00`:

```sh
npm test -- tests/studio/managed_unsigned_inspection.test.ts \
  tests/studio/debug_word_values.test.ts \
  tests/studio/managed_record_fault.test.ts \
  tests/studio/managed_record_inspection.test.ts \
  tests/conformance/heap_allocator/managed_array_native.test.ts \
  tests/conformance/heap_allocator/managed_array_replay.test.ts \
  tests/conformance/managed_records/browser.test.ts
```

[Volledig log](R2/validation/buffer-integrated-observation-parity.log).
De telling is 18 bron-/recordinspectieproeven, twee nativeproeven,
drie Chromiumproeven inclusief parenttest en één replayproef. De twee
nativeproeven bevatten zestien concrete combinaties O0/O3 × scalar/native ×
grant1/1000000 × cold/hervat. Iedere combinatie controleert de volledige RAM,
precies gelijke guestcycli en byte-identieke savepayloads; native mode heeft
werkelijk native loopcycli uitgevoerd. De Chromiumruns vergelijken onafhankelijk
gecompileerde System-/cartridge-ROMs en alle typed snapshots voor beide sockets.

De nieuwe tests corrigeerden tijdens ontwikkeling twee onjuiste testverwachtingen:
record-samenvattingstekst bevat alleen type/id, en een restore beëindigt bestaande
borrowed lifetime-tokens. De productie-identiteits- en presentatieowners zijn
daarvoor niet veranderd. De replaybron gebruikt expliciet `u32(i32expressie)` bij
een dynamische Bufferlengte, overeenkomstig de concrete numerieke grens.
De bovenvermelde 24/24 is de herhaalde, gecorrigeerde definitieve selectie.

Dit componentrapport claimt geen complete R2-productacceptatie; die hoort bij
de geïntegreerde productieconsumers, root-/GC-gates en prestatieacceptatie.
