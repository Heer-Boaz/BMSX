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
Dit is geen volledige compiler- of IDEtypecheck.

De eerste native start vond `cmake` niet op PATH. De al bestaande geïsoleerde
CMake4.5.1/Ninja1.13.2-installatie uit `/tmp/bmsx-r1-build-tools` is hergebruikt met
bijbehorende PATH/PYTHONPATH, zonder repo/dependencywijziging. De machine heeft
geen GLESv2-library; de aparte metadata-buildtree is daarom geconfigureerd met
`npm run test:exec -- cmake -S machine/cpp -B build-cpp-tests -G Ninja
-DBMSX_BUILD_TESTS=ON -DBMSX_ENABLE_GLES2=OFF`. Deze target test metadata en linkt
geen renderer. GNU C++14.2.0 compileerde de nieuwe metadata zonder eigen warnings;
bestaande disassembler/symbolcodecwarnings bij de eerste build staan los van de
gewijzigde owners. Er wordt geen GPU- of volledige native productgate geclaimd.

## Resterende gezamenlijke gates

Werkelijke compiler/lowering, guestadmission, allocator/GC, productconsumers,
browser, inspector en uitvoerings-/save-/replaypariteit moeten op de volledige
R2-kandidaat worden uitgevoerd. De metadatafixturehelper ondersteunt daarvoor
ook guestconsumers. Deze component is geen bewijs dat R2 als geheel gereed is.
