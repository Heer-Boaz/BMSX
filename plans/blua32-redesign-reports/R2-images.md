# R2 component — images, metadata and native readers

**Status: klaar voor gezamenlijke R2-integratie; geen zelfstandige masterfase.**

Basis: `c1ee58626` (gedeelde R2-freeze), voortbouwend op R1 `a764ad10daa1904660784e01639d1b2cbd35d811`.
Werkbranch: `redesign/r2-images`. Integratie-eigenaar: `/root`.

## Contract en eigenaars

De bestaande typecontract-/metadataproducenten en -readers begrijpen nu managed
Array14, descriptor kind2 en TypeRef kind12. De arraydescriptor behoudt de
16-byte headercharge, bezit vaste stride/alignment, een concrete element-TypeRef
op +36 en uitsluitend edges van één element. Inline structs flattenen hun
reference-/Value-edges; empty structs behouden stride0. Referencearrays,
nullable/nested arrays en expliciete Value-arrays hebben hun eigen concrete
tracebeschrijving; u32 en typed signatures blijven inactief tot L1.

De canonieke naam is `array<elementtypename>`, inclusief qualified nominale naam
en nullable. Iedere arraymetadata-owner controleert naam, elementtype, stride,
alignment, body, velden, exacte edgevolgorde en reserved woorden. Per-type
contractbytes bevatten direct na de bestaande 24-byte header de element-TypeRef
voor arrays, gevolgd door edges. Alle huidige producenten/readers wijzigen
gezamenlijk; geen versienummer, oude decoder of alternatieve compilerroute.

Importclosure volgt arrayelementen transitief. Private nominale typen worden
uitsluitend via de exacte public-rootclosure mee geïmporteerd. De physical
TypeRef blijft gebonden aan de werkelijke System-/cartridge-owner. Socketmounting
relokeert descriptor en element-TypeRef inclusief hun lokale detailadres;
System-identiteiten blijven exact behouden. Hot Resume bewaart ook alle concrete
element-TypeRefbytes op hun bestaande adressen.

TS en C++ gebruiken dezelfde concrete velden en controles. C++ valueclassificatie,
stringification en equality/storage helpers herkennen Array14. De BIOS-modulelijst
verwijst naar de nieuwe gezamenlijke `managed_object`/`gc_managed_trace`-owners en
`STOCK_MANAGED_*`-compilersymbolen; die implementaties behoren aan de andere twee
componenten. Er is geen tijdelijke oude-symbolshim.

## Gerichte validatie

Alle commands liepen via de bestaande npm-runner met de echte 8-GiB-cgroupcap.
Deze omgeving heeft de bestaande cgroup via de gedocumenteerde namespacewrapper
zichtbaar gemaakt:

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
  npm test -- \
  tests/rompacker/managed_record_metadata.test.ts \
  tests/rompacker/managed_array_metadata.test.ts \
  tests/rompacker/managed_record_native_images.test.ts \
  tests/rompacker/managed_array_native_images.test.ts
```

**11/11 tests geslaagd, exitcode0.** [Log](R2/validation/images.log).
De selectie bevat vijf bestaande recordmetadatatests, vier nieuwe arraytests,
een native recordtest en een native arraytest. Native fixtures vergelijken
volledige contract-/descriptorbeschrijvingen en gemounte bytes voor beide sockets.
Dertien gemuteerde arrayimages worden door TS en C++ beide afgewezen, waaronder
foute body/stride/alignment, ontbrekende/unaligned elementmetadata, verkeerde
nominale owner of descriptorsoort, fields/reserved woorden en false edges.

```sh
npm run test:exec -- node tests/rompacker/managed_array_typecheck.mjs
```

**0 diagnostics** in de zes betrokken TS image-/testowners en **0 diagnostics**
in hun volledige importgraph. [Log](R2/validation/image-typecheck.log).
Deze oorspronkelijke selectie hoort bij componentcheckpoint `bb62860de`;
de huidige runner is later uitgebreid naar tien owners, zoals hieronder
geregistreerd. Dit is geen volledige compiler- of IDEtypecheck.

De eerste native start vond `cmake` niet op PATH. De al bestaande geïsoleerde
CMake4.5.1/Ninja1.13.2-installatie uit `/tmp/bmsx-r1-build-tools` is hergebruikt met
bijbehorende PATH/PYTHONPATH, zonder repo/dependencywijziging. De machine heeft
geen GLESv2-library; de aparte metadata-buildtree is daarom geconfigureerd met
`npm run test:exec -- cmake -S machine/cpp -B build-cpp-tests -G Ninja
-DBMSX_BUILD_TESTS=ON -DBMSX_ENABLE_GLES2=OFF`. Deze target test metadata en linkt
geen renderer. GNU C++14.2.0 compileerde de nieuwe metadata zonder eigen warnings;
bestaande disassembler/symbolcodecwarnings bij de eerste build staan los van de
gewijzigde owners. Er wordt geen GPU- of volledige native productgate geclaimd.

## Werkelijke source-executie, browser en portable state

De component is vervolgens gecombineerd met compiler `dc8f50088` + `44b78859d`
en BIOS `85339b24f` + `b9a425757` + `854dff4f6` + `36218de2a`. De volgende
fixtures bouwen uitsluitend echte broncode met de huidige productcompiler en
booten de gewone fysieke firmware. Arrayobjecten, roots en TypeIds worden door
de guest gemaakt.

```sh
npm test -- tests/conformance/heap_allocator/managed_array_native.test.ts
```

**2/2 tests geslaagd, exitcode0**, met zestien native vergelijkingen:
O0/O3 × grants 1/1.000.000 × cold/resumed × C++scalar/native.
[Log](R2/validation/array-native.log). De bron bevat i32/f32/bool-arrays,
nullable recordarrays, inline structs met reference-/Valuevelden, Valuearrays en
nested nullable arrays. Het werk wijzigt elementen en inline velden en voert
daarna de gewone guestcollectie uit. Alle verwachte bronresultaten zijn
gecontroleerd; TS en beide C++-backends zijn exact gelijk in guestcycli,
volledige fysieke RAM en volledige current savebytes. De nativevariant heeft
daadwerkelijk native loopcycli uitgevoerd. De checkpoint bevat levende arrays
voor de mutatieloop; restore hervat die echte roots. Native savebytes worden
ook opnieuw in TS geladen en behouden alle RAM-/TypeIdbytes.

De C++-executiontarget is opgebouwd met dezelfde bestaande geïsoleerde tools,
Release, native blocks en diagnostische CPU-slices. De eigen buildtree gebruikt
twee parallelle compilatietaken, GLES2/ZLIB/libretro uit; de gewone software-CPU,
machine, images en savecodec blijven de productie-eigenaars.

```sh
BMSX_CHROMIUM_EXECUTABLE=/tmp/chromium npm test -- \
  tests/conformance/managed_records/browser.test.ts
```

**3/3 tests geslaagd, exitcode0** (bovenliggende test en O0/O3subtests),
Chromium158.0.8127.0. [Log](R2/validation/array-browser.log). De bestaande
recordfixture is uitgebreid met arrays en behoudt haar oude recordcontroles.
Chromium en Node compileren de volledige System-/cartridgebronnen onafhankelijk
tot byte-identieke ROMs, inclusief descriptors/importcontracten/debugmetadata,
en executeren beide fysieke cartsockets met exacte gelijkheid van resultaten,
concrete TypeIds en guestcycli. De bron test scalar-, nullable reference-, Value-
en inline-structarrays, writes/copies/swaps en collectie. Canonieke arraytypen
die via een System-publicroot bereikbaar zijn gebruiken ook bij directe
cartridgeconstructie dezelfde System-TypeId; private elementtypen volgen de
exacte transitive importclosure.

Voor deze gates waren twee integratiefouten zichtbaar en bij hun eigenaars
hersteld: bestaande `array < last`-vergelijkingen mochten geen generic
constructor worden, en de guest arraynaamvalidator mocht in een statische
export geen dynamische call of LuaStringconstructie uitvoeren. De bovengenoemde
compiler-/BIOScommits bevatten die oplossingen; de geslaagde logs gebruiken ze.

## Echte save/replay en historyretentie

```sh
npm test -- \
  tests/conformance/heap_allocator/managed_array_replay.test.ts \
  tests/machine/runtime_media_binding.test.ts
```

**6/6 tests geslaagd, exitcode0.** [Log](R2/validation/array-replay.log).
De nieuwe sourcefixture gebruikt de gewone firmware-IRQ, fysieke inputregisters
en PCRTC-/framescheduler. Levende scalar-, recordreference-, inline-struct-,
Value- en nested arrays worden over vblank-suspension en herhaalde volledige
guestcollectie gemuteerd. Hun roots blijven gewone levende bronlocals; het
testharnas maakt geen guestobjecten of aanvullende roots.

In-memory en serialized restores reproduceren zes volgende fysieke frames
exact. Vervolgens registreert de test 22 inputgrenzen met twaalf inputslots en
drie checkpoints: beide rings lopen rond. Seek naar een checkpoint én naar
tussenliggende grenzen en playback naar het behouden einde reproduceren alle
fysieke RAM, volledige CPU- en devicestate en de exacte cyclus-/tickgrens.
Tijdens replay zijn live input-/requestline-/outputcallbacks verboden door
assertions. Arrayheaders behouden kind14 en hun vaste lengtes. De vijf bestaande
media-bindingtests bevestigen bovendien dat System-/slot0-/slot1-/socketwissel
afwijzing plaatsvindt vóór RAM-, CPU- of historymutatie.

## Uitgebreide typecheck en bestaande importdiagnostics

De huidige `managed_array_typecheck.mjs` bevat de zes oorspronkelijke owners
plus de nieuwe native-/replaytest en de twee browserowners.

```sh
npm run test:exec -- node tests/rompacker/managed_array_typecheck.mjs
```

Deze run heeft **0 eigen diagnostics en 24 imported diagnostics, exitcode1**:
[R2-log](R2/validation/image-runtime-typecheck.log). Hij wordt niet als geslaagd
geteld. De diagnostics zitten uitsluitend in bestaande
`tests/helpers/captured_closure_reference.ts`, `cpu_execution.ts` en
`native_heap/*`, die nog vervallen hostthread-/heap-API's noemen.

Dezelfde importgraph is onafhankelijk op de ongewijzigde R1-reference
`a764ad10daa1904660784e01639d1b2cbd35d811` gecontroleerd met de bestaande
record/native/browser/media-entrypoints. De runner ondersteunt hiervoor
`--r1-runtime-graph` en lost alle entrypointpaden ten opzichte van de R1-cwd op.
Ook die run heeft **0 eigen en exact dezelfde 24 imported diagnostics,
exitcode1**: [R1-log](R2/validation/image-runtime-r1-typecheck.log).
De volledige diagnostictekst vanaf het eerste bericht is byte-identiek tussen
beide logs. Er zijn geen diagnostics onderdrukt en geen oude helpers aangepast.

## Herhaling op de gezamenlijke kandidaat

De owning execution/browser/replay-selectie is opnieuw uitgevoerd vanuit een
verse worktree van de geïntegreerde kandidaat
`95c482d301cfc4305a366563fc32d5b6d61edf97`, tree
`e6c717a9510e0133cbab23f0dfddc5aa22acc27c`. Deze basis bevat ook de laatste
lazy recursive-layoutcompilerfix; `record_types.ts` is exact gelijk aan
compilercheckpoint `7743f2370`. Geen afzonderlijke componentdependencies zijn
opnieuw op de kandidaat gestapeld.

De enige bronwijziging voor deze run breidt de bestaande nativefixture uit met
`struct branch children: array<branch> count: i32 end`. Een `array<branch>`
bevat een inline element dat terug naar dezelfde array verwijst. Deze geldige
recursie gaat via een managed referentie en veroorzaakt geen oneindige inline
body. De fixture construeert de cyclus, muteert het inline scalairveld, voert
GC uit en controleert na de C++→TS save-roundtrip de concrete TypeId,
fixed length, Array14-header en zelfverwijzing. Alle oorspronkelijke resultaten
en volledige RAM-/cycle-/savebytevergelijkingen blijven behouden.

```sh
BMSX_CHROMIUM_EXECUTABLE=/tmp/chromium \
BMSX_TEST_NATIVE_BUILD_DIR=/workspace/scratch/0211f28d0ddb/BMSX-r2-images/build-cpp-r2-tests \
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
  npm test -- \
  tests/conformance/heap_allocator/managed_array_native.test.ts \
  tests/conformance/managed_records/browser.test.ts \
  tests/conformance/heap_allocator/managed_array_replay.test.ts \
  tests/machine/runtime_media_binding.test.ts
```

**11/11 geslaagd, exitcode0, 45,3 seconden**: native2, browser3 en replay/media6.
[Gezamenlijk log](R2/validation/integrated-native-browser-replay.log).
De native2 bevatten opnieuw alle zestien O0/O3 × grant × cold/resumed ×
scalar/native-vergelijkingen, nu inclusief de recursieve TypeId-roundtrip.
Chromium/Node en de complete inputhistory-/mediabindingselecties blijven groen.

De toegestane bestaande nativebuild is hergebruikt. Een vergelijking van
`machine/cpp`, `tests/cpp` en `third_party` tussen zijn bronbasis `a2be8f032` en
de gezamenlijke kandidaat heeft geen enkel verschil. De runner-SHA256 is
`2410e2a24d77dfa8b2d8ab66d487af5953abd53c360a57cd7692f90827c3fe89`.
De huidige fixture compileert de nieuwe bron en de volledige huidige firmware
opnieuw; alleen de ongewijzigde C++-machinerunner komt uit de bestaande build.
Alle processen waren beëindigd voordat de integratie-eigenaar de exclusieve
koude bouwmetingen kon starten. Er zijn geen aanvullende brede tests gedraaid.

## Resterende gezamenlijke gates

De gespecialiseerde compiler/lowering-, guestadmission-, allocator/GC-,
productconsumer-, inspector- en performancegates behoren bij de andere
componenten. De metadatafixturehelper ondersteunt ook guestconsumers.
Deze component is geen bewijs dat R2 als geheel gereed is.
