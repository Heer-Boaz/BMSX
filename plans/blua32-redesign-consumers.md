# blua32 — historische consumerinventaris van R1/R2 en de vervallen migratie

**Status op 1 december 2026:** de migratie weg van de Lua-bewuste CPU/host-runtime
is vervallen; het [herstelplan](blua32-recovery-selection.md) is de actieve
opdracht. Deze inventaris bewaart de onderzochte R1/R2-bronstanden en toenmalige
faseverdeling. Zij is geen portlijst en activeert geen A1/A2/L1- of latere
migratieopdracht. De productiecode is door dit besluit nog niet teruggezet;
zie de [actuele voortgang](blua32-redesign-status.md).

## Gepubliceerde R2-overgang

R1 is gepubliceerd. De R2-uitvoeringsbron bevat de geselecteerde echte `runtime_bench`-consumers, de ingebouwde `buffer<T>`-constructie/resize en de daarvoor benodigde concrete typed u32-semantiek, met hun compiler-, BIOS-, image-, inspectie- en save/replayketen. Deze ownerreconciliatie gebruikt bronstand `714effe7b7ae7368d113bd1f26a499b836b6215b`. Gezamenlijke acceptatie, metingen en publicatie staan afzonderlijk in [R2.md](blua32-redesign-reports/R2.md) en de [voortgang](blua32-redesign-status.md). L1 is vervolgens gestart, gepauzeerd en nu met de migratie vervallen; haar wijzigingen zijn niet geïntegreerd. De D1-herziening hieronder bewaart de toenmalige toekomstige consumergrenzen zonder actuele opdrachtstatus. De overige productmigraties zijn niet gestart en zijn eveneens vervallen.

| Consumergrens | R2-representatie en eigenaar |
| --- | --- |
| `carts/runtime_bench/model.lua`: `row.history` | Vaste `array<i32>` met acht elementen; `model.new` construeert, `model.step` schrijft, readers gebruiken gecontroleerde indexering |
| `simulation.state.rows` | Geboxte `array<model.row?>` in de bestaande state-Table; lengte `state.count` in plain mode, anders nul; iedere reset publiceert een nieuwe vaste extent |
| `simulation.state.actor_ids` | Geboxte `array<string?>`; lengte nul in plain mode, anders `state.count`; lifecycle replacements veranderen een element, niet de arraylengte |
| World actors | De echte `simulation.actor_view` wordt door `system.new()` uit `world:active_definition_view('bench.actor')` gepubliceerd; consumers lezen `simulation.actor_view.objects` rechtstreeks. De dynamische world-view behoudt haar lifecyclecontract |
| Presentatie, determinisme-oracle en worldproef | Plain readers unboxen de concrete rows-array; world readers gebruiken de bestaande view. Er is geen getterwrapper die beide opslagvormen verbergt |
| Ingebouwde `buffer<T>` | Gewoon managed Record met readonly `data:array<T>` en `length:u32`; constructor en resize gebruiken de bestaande managed-objectowner. Resize publiceert steeds een nieuwe backing en bewaart oude aliases |
| Concrete typed unsigned waarden | De bronchecker/lowering bewaart u32-typefacts; BIOS-helpers leveren unsigned quotient/remainder en conversies. U32-velden/elementen hebben TypeRef-kind3 zonder edge; inspectie gebruikt een typed unsigned observatie, zonder nieuwe Value-tag |

De opnieuw uitgevoerde [volledige R2-census](blua32-redesign-reports/R2/inventory.json) omvat 65 carts (2 data-only), 764 Lua-bronnen, 360 BIOS/cartlib API-modules, 909 embedded owners (888 testowners), 1744 JS/TS-testowners en 2811 reverse-importconsumers. Daarnaast blijven 643 native consumers en 44 generatorowners zichtbaar. De telling gebruikt de geïntegreerde Buffer/u32-bronstand `16cc3fa1e`; de bestaande cpu_values_manual-afwijking is de enige parsefailure, zodat 763/764 Lua-bronnen parsen. Embedded owners zijn mogelijke bronlocaties, geen claim dat ieder fragment zelfstandig compileert. De oudere arraycensus is bewaard op checkpoint `1f42a98aadfe356584a73286bf2356e0d919ad14`. De cijfers hieronder blijven de exact geregistreerde **R1-referentie**.

## Historische ontwerpwijziging D1: ingetrokken consumeropdrachten

De R2-census en onderstaande representatiebeschrijving zijn historie van de
geïntegreerde productbasis. [D1](blua32-redesign-design-review.md) verving destijds
de vroege L1-freeze; inmiddels zijn beide ingetrokken.
[Voortgang](blua32-redesign-status.md) bewaart de vier onvoltooide checkpoints.
Geen migratiecensus daarvan is productacceptatie of een herstelopdracht.

| Opdracht | Gezamenlijk te controleren consumers |
| --- | --- |
| A1 | ISA/spec, TS/C++ CPU, native JIT, encoding/decoding/assembler, host/resident compiler, scalarhelpers, tooling en code-/cyclusfixtures |
| A2 | ROMpack/linker, beide hosts/sockets, media/bus, CPU-constants, BIOS imagebinding/admission, resident arena/metadataowners, GC roots, decoded/native caches, debugger, save/replay/hot-resume |
| L1 | Type-/pack-/effectproducers, gewone assignments/calls/selectors, nullable/u32/Fn-Value-codecs, closure/cell/roots, raw systeemgrenzen, alle bestaande publieke library-exports en overloads, carts/cartlib/generators/tests/IDE |
| R3 | Gevonden Tableslot en borrowed-slotinvalidatie, barrier, compilerfastpath, gedeelde miss/insert/growthowners |

De libraryfreeze vereist per bestaande export/overload een expliciet contract
voor presence/defaults, waarden/conversies, resultaatomvang, fouten, metamethods
en mutatievolgorde. D1 bevat gevonden voorbeelden, geen claim van een volledige
exportaudit. Brongenerators en embedded tests gebruiken dezelfde taalregels;
geen afzonderlijke permissieve route.

## Gepubliceerde censusreferentie R1

De [machineleesbare R1-inventaris](blua32-redesign-reports/R1/inventory.json) bevat alle toenmalige tracked bronowners, bronhashes, API-surfaces, embedded bronkandidaten en conservatieve consumerrelaties. De uitvoering en beperkingen staan in [R1.md](blua32-redesign-reports/R1.md) en de [validatieregistratie](blua32-redesign-reports/R1-validation.json).

| Klasse | R1 |
| --- | ---: |
| Carts / data-only | 65 / 2 |
| Authored Lua | 761 |
| Geparseerde Lua-bronnen | 760 |
| BIOS/cartlib API-modules | 359 |
| Embedded string/templateowners | 888 |
| Daarvan testowners | 869 |
| Alle JS/TS-testowners | 1.714 |
| Reverse importconsumers | 2.784 |
| Native bronnen | 643 |
| Lua compiler/generatorowners | 44 |
| Structured assets | 152 |

De enige parseafwijking is het bestaande binary64-randvoorbeeld in `carts/cpu_values_manual/cart.lua`: `Numeric literal is not finite`. De 761 Lua-bronnen zijn verdeeld over cartlib 168, carts 294, machine 191, testlib 5 en tests 103. Embedded owners en reverse imports zijn bewust conservatieve inventarissen; deze telling claimt niet dat ieder fragment een zelfstandig compileerbaar programma is.

R1 migreerde de echte `runtime_bench`-producer en al zijn directe consumers naar managed `row`/`velocity`/`stats`. In die referentie waren `history`, rows en actor_ids nog Tables. De bovenstaande R2-overgang vervangt de geselecteerde vaste lanes door arrays; overige dynamische verzamelingen behouden hun bestaande owners.

De bestaande [inventaris op het planrootpad](blua32-redesign-inventory.json) blijft de bevroren **opdracht-00-snapshot**. De historische secties hieronder bewaren die grondslag; zij vervangen de geregistreerde R1- of R2-census niet. De gecontroleerde historische productiegrondslag is `5ed9e1ea7d500da3aae8c7608a0f0cbef946f2af`; de opdracht-00-overdracht staat in [00.md](blua32-redesign-reports/00.md).

## Reproductie

`tests/benchmarks/blua32_redesign/inventory.mjs` gebruikt uitsluitend tracked bestanden (`git ls-files -z`), de huidige Lua-parser, TypeScript AST's voor string-/templatebronnen, de echte BIOS-exportregisters en een conservatieve reverse importclosure.

Na integratie vanuit de repo via de begrensde route:

```sh
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/inventory.mjs . /tmp/consumer_inventory.json
```

Het script accepteert repo-pad en output-pad. Geen profiel of eerder scratchpad is nodig. De rollentabel is een expliciet auditbesluit op grond van manifest, entry en gebruik; de buildmanifesten zelf hebben geen product/conformance-category. Onbekende carts falen discovery tot ze expliciet zijn geclassificeerd.

## Historische census van opdracht 00

De bevroren [opdracht-00-inventaris](blua32-redesign-inventory.json) is destijds gegenereerd met alle 00-probebronnen in de index. Onderstaande waarden beschrijven uitsluitend die oplevering; de aansluitende detailtoelichting en carttabel beschrijven haar historische productiegrondslag.

| Klasse | Basis | Inclusief opdracht 00 |
| --- | ---: | ---: |
| Authored Lua | 747 | 749 |
| Embedded string/templateowners | 869 | 870 |
| Daarvan testowners | 850 | 851 |
| Alle JS/TS-testowners | 1.679 | 1.689 |
| Reverse importconsumers | 2.740 | 2.747 |
| Carts / data-only | 65 / 2 | 65 / 2 |
| BIOS/cartlib API-modules | 348 | 348 |
| Lua compiler/generatorowners | 44 | 44 |
| Native bronnen | 637 | 637 |
| Structured assets | 152 | 152 |

De twee in opdracht 00 toegevoegde Lua-bronnen waren de kernel- en worldproef. In die opgeleverde boom parseerden 748 van 749 Lua-bestanden; de bestaande cpu_values_manual-afwijking blijft met bronhash en foutmelding in de historische JSON staan.

## Historische omvang en betekenis — productiegrondslag van opdracht 00

- `carts`: 65
- `dataOnlyCarts`: 2
- `lua`: 747
- `byRoot`: {'cartlib': 168, 'carts': 294, 'machine': 180, 'testlib': 5, 'tests': 100}
- `apiModules`: 348
- `embeddedOwners`: 869
- `embeddedTestOwners`: 850
- `transitiveConsumers`: 2740
- `nativeConsumers`: 637
- `luaGeneratorOwners`: 44
- `allTestSourceOwners`: 1679
- `structuredAssets`: 152

`luaSources` registreert elke authored `.lua` met hash, fase, requires, function count en entry/module-attribuut. `apiModules` geeft alle 348 BIOS/cartlib-modules met top-level functies, assignments en recursieve return-surfaces. Dit is bewust een superset van publieke API's: ook private receiverfuncties/aliases blijven zichtbaar, zodat bereikbaarheid niet wordt gebruikt om migraties over te slaan. De 1002 named top-level functies hebben concrete parameterlijsten; bij `receiver:method` is `self` impliciet. Er zijn tevens 356 top-level assignments. Inline returnfuncties en nested returned fields staan in `returnedSurfaces`.

`bios` komt rechtstreeks uit `toolchain/ts/rompack/system.ts`: 35 exportslots, 8 managed entries, 3 static entries en 102 kernelroots. `builtinAuthoringDescriptors` bevat 141 descriptors uit `toolchain/ts/lua/builtin_descriptors.ts`; dat is IDE-metadata, geen onbewezen runtime-semantiek. `luaGeneratorOwners` bevat 44 runtime compiler/generatorbronnen.

`embeddedSourceOwners` bevat 869 AST-herkende string/templateowners, waarvan 850 tests; locaties zijn kandidaten, geen count van complete compilabele chunks. Sommige diagnostics bevatten Lua-voorbeeldtekst. Alle 1679 JS/TS-testowners zijn daarnaast expliciet geïnventariseerd, zodat losse expressies, samengestelde snippets en helper-generatie niet uit de inventaris vallen. De reverse importclosure telt 2740 mogelijke TS/JS-consumers.

`nativeConsumers` bevat bewust alle 637 native sources onder `machine/cpp` (439), `hosts` (93), `tests` (101) en `scripts` (4). Dit is een conservatieve superset, met render/audio inbegrepen; er is daardoor geen stilzwijgende uitsluiting van geheugen-, debug-, image- of save/replayreaders. `structuredAssets` bevat de 152 tracked JSON/YAML/ROMmanifestbestanden binnen cart-, BIOS- en testroots.

## Cartregister uit opdracht 00 — registratie behouden in R1

| Cart | Expliciete rol | Lua-bestanden | Entry |
| --- | --- | ---: | --- |
| `2024` | game-product | 5 | `carts/2024/cart.lua` |
| `2025` | game-product | 21 | `carts/2025/cart.lua` |
| `apu_download_manual` | manual-conformance-example | 2 | `carts/apu_download_manual/cart.lua` |
| `apu_manual` | manual-conformance-example | 2 | `carts/apu_manual/cart.lua` |
| `bare_metal_cart` | hardware-demo-product | 1 | `carts/bare_metal_cart/cart.lua` |
| `bios_base_manual` | manual-conformance-example | 2 | `carts/bios_base_manual/cart.lua` |
| `bios_format_manual` | manual-conformance-example | 2 | `carts/bios_format_manual/cart.lua` |
| `bios_loader_manual` | manual-conformance-example | 2 | `carts/bios_loader_manual/entry.lua` |
| `bios_math_manual` | manual-conformance-example | 2 | `carts/bios_math_manual/entry.lua` |
| `bios_os_manual` | manual-conformance-example | 2 | `carts/bios_os_manual/entry.lua` |
| `bios_pack_manual` | manual-conformance-example | 2 | `carts/bios_pack_manual/cart.lua` |
| `bios_pattern_manual` | manual-conformance-example | 2 | `carts/bios_pattern_manual/cart.lua` |
| `bios_string_manual` | manual-conformance-example | 2 | `carts/bios_string_manual/cart.lua` |
| `bios_table_manual` | manual-conformance-example | 2 | `carts/bios_table_manual/cart.lua` |
| `bricklane` | game-product | 2 | `carts/bricklane/entry.lua` |
| `cartlib_test` | conformance-fixture | 2 | `carts/cartlib_test/entry.lua` |
| `cartridge_conformance` | conformance-fixture | 1 | `carts/cartridge_conformance/entry.lua` |
| `cartridge_data_conformance` | data-only-conformance | 0 | geen: data-only |
| `cartridge_manual` | manual-conformance-example | 2 | `carts/cartridge_manual/cart.lua` |
| `cartridge_manual_data` | data-only-conformance | 0 | geen: data-only |
| `coroutines_manual` | manual-conformance-example | 2 | `carts/coroutines_manual/cart.lua` |
| `cpu_irq_manual` | manual-conformance-example | 2 | `carts/cpu_irq_manual/cart.lua` |
| `cpu_manual` | manual-conformance-example | 2 | `carts/cpu_manual/cart.lua` |
| `cpu_soak` | benchmark-product | 1 | `carts/cpu_soak/entry.lua` |
| `cpu_values_manual` | manual-conformance-example | 2 | entry onbepaald door bestaande parserfout; zie bevinding 4 |
| `display_manual` | manual-conformance-example | 2 | `carts/display_manual/cart.lua` |
| `dma_manual` | manual-conformance-example | 2 | `carts/dma_manual/cart.lua` |
| `emptycart` | starter-product | 1 | `carts/emptycart/entry.lua` |
| `fade_probe` | conformance-fixture | 1 | `carts/fade_probe/entry.lua` |
| `geo_manual` | manual-conformance-example | 2 | `carts/geo_manual/cart.lua` |
| `geo_scene_manual` | manual-conformance-example | 3 | `carts/geo_scene_manual/cart.lua` |
| `gpu_coverage_manual` | manual-conformance-example | 1 | `carts/gpu_coverage_manual/cart.lua` |
| `gpu_dither_manual` | manual-conformance-example | 1 | `carts/gpu_dither_manual/cart.lua` |
| `gpu_dma_manual` | manual-conformance-example | 2 | `carts/gpu_dma_manual/cart.lua` |
| `gpu_manual` | manual-conformance-example | 1 | `carts/gpu_manual/cart.lua` |
| `gte_clip_manual` | manual-conformance-example | 2 | `carts/gte_clip_manual/cart.lua` |
| `gte_cue_manual` | manual-conformance-example | 2 | `carts/gte_cue_manual/cart.lua` |
| `gte_manual` | manual-conformance-example | 1 | `carts/gte_manual/cart.lua` |
| `hot_resume_test` | conformance-fixture | 2 | `carts/hot_resume_test/entry.lua` |
| `imgdec_manual` | manual-conformance-example | 2 | `carts/imgdec_manual/cart.lua` |
| `input_manual` | manual-conformance-example | 2 | `carts/input_manual/cart.lua` |
| `irq_manual` | manual-conformance-example | 2 | `carts/irq_manual/cart.lua` |
| `iterators_manual` | manual-conformance-example | 2 | `carts/iterators_manual/entry.lua` |
| `language_manual` | manual-conformance-example | 2 | `carts/language_manual/cart.lua` |
| `loops_manual` | manual-conformance-example | 2 | `carts/loops_manual/entry.lua` |
| `lua_rebuild_bench` | benchmark-product | 1 | `carts/lua_rebuild_bench/entry.lua` |
| `memory_fault_manual` | manual-conformance-example | 1 | `carts/memory_fault_manual/entry.lua` |
| `memory_manual` | manual-conformance-example | 2 | `carts/memory_manual/cart.lua` |
| `memory_recovery_manual` | manual-conformance-example | 1 | `carts/memory_recovery_manual/cart.lua` |
| `model_pass_test` | conformance-fixture | 2 | `carts/model_pass_test/entry.lua` |
| `modules_manual` | manual-conformance-example | 6 | `carts/modules_manual/entry.lua` |
| `monitor_fault_probe` | conformance-fixture | 1 | `carts/monitor_fault_probe/entry.lua` |
| `nemesis_s` | game-product | 69 | `carts/nemesis_s/cart.lua` |
| `pcrtc_mix_manual` | manual-conformance-example | 2 | `carts/pcrtc_mix_manual/cart.lua` |
| `pcrtc_sampling_manual` | manual-conformance-example | 2 | `carts/pcrtc_sampling_manual/cart.lua` |
| `pcrtc_window_manual` | manual-conformance-example | 2 | `carts/pcrtc_window_manual/cart.lua` |
| `pietious` | game-product | 72 | `carts/pietious/cart.lua` |
| `renderhwtest` | conformance-fixture | 1 | `carts/renderhwtest/entry.lua` |
| `repeat_scope_probe` | conformance-fixture | 1 | `carts/repeat_scope_probe/entry.lua` |
| `runtime_bench` | benchmark-product | 5 | `carts/runtime_bench/entry.lua` |
| `starcatch` | game-product | 10 | `carts/starcatch/entry.lua` |
| `studio_test` | conformance-fixture | 12 | `carts/studio_test/cart.lua` |
| `system_manual` | manual-conformance-example | 2 | `carts/system_manual/cart.lua` |
| `system_print_test` | conformance-fixture | 1 | `carts/system_print_test/entry.lua` |
| `vblanktest` | conformance-fixture | 1 | `carts/vblanktest/entry.lua` |

## Eigenaars en fasen uit de opdracht-00-inventaris

Deze tabel bewaart de eigenaarstoedeling van opdracht 00. De volledige R1-overgang is afgerond; de gezamenlijke R2-acceptatie wordt afzonderlijk geregistreerd. De volgende sectie benoemt de concrete R2-owners, inclusief Buffer en zijn unsigned voorwaarde. Deze historische faseverdeling is door D1 herzien. L1 is inmiddels gepauzeerd; I1/M1/M2/M3 zijn niet gestart. De benodigde concrete u32-semantiek behoort nu expliciet aan R2, zonder de algemene L1-taalverplichtingen alvast te activeren.

| Contract | Huidige eigenaars/readers | Fase die complete overgang bezit |
| --- | --- | --- |
| Geautoriseerde taal-/waardeclassificatie | `machine/ts/spec/blua32/value_tag.ts`, `machine/ts/machine/cpu/value*.ts`, C++ counterparts, `machine/bios/kernel/value_type.lua` | R1/R2 voor nieuwe kinds; L1 voor taalenforcement; I1 voor representatielowering |
| Stock objectlayout en inspectie | `toolchain/ts/firmware/stock_object_layout.ts`, `stock_heap_layout.ts`, `stock_tables.ts`, `stock_table_key.ts`, `stock_closure.ts`, `stock_thread.ts`, `stock_upvalue.ts` | R1/R2 nieuwe kinds direct; R3/R4 Table |
| BIOS public ABI | `machine/ts/spec/bmsx/bios.ts`, C++ `bios.h`, `toolchain/ts/rompack/system.ts`, `blua32_bios_imports.ts`, compiler `program.ts`, `call_abi.ts` | R1/R2/R3 bij gewijzigde entries; I1 late ABI |
| Machine image en link | `machine/ts/spec/blua32/image_format.ts`, C++ counterpart; `toolchain/ts/rompack/blua32_image*.ts`, `blua32_linker.ts`, `blua32_tail.ts`, `blua32_stack_maps.ts`, `blua32_revision.ts`, `blua32_symbols*.ts`; `machine/*/machine/cpu/execution_image.*`; C++ `rompack/tooling` | R1/R2 format/readers; C1 entry reachability; I1/C8 volledige compiler metadata |
| Guest compiler en generated syntax | Alle 15 `machine/bios/compiler/*.lua`; `machine/bios/main.lua`, `shell/repl.lua`; alle geregistreerde cartlib syntax/programowners | L1 bekende signatures/packs/loadgrens en noodzakelijke systeem-ABI; I1 late plaatsing; M1 resterende systeemdata; M2 typed cartlibgenerators |
| Node builddiscovery | `scripts/rompacker/build_inputs.ts`, `cart_source_files.ts`, `scenario_test_sources.ts`, `rombuilder.ts`, `compile.ts`; `toolchain/ts/lua/source_paths.ts` | L1, relevante featuregrens, Z1 |
| Browser compile/source install | `ide/runtime/lua_pipeline.ts`, `source_media.ts`, `source_registry.ts`, `sources.ts`; `ide/workbench/services/execution/source_media.ts`, `hot_resume.ts` | R1/R2 capabilities; L1 authoring; I1/C8/Z1 browsergates |
| Inspector/guestclassification | `ide/runtime/record_lifetimes.ts`, `stock_heap_inspection.ts`, `suspended_guest.ts`, `lua_inspection.ts`, `inspection_values.ts`, `value_snapshot.ts`, `value_presentation.ts`; actor/behavior/source inspector consumers via closure | R1/R2 direct nieuwe tags/descriptors; M2 publieke cartlib layouts |
| Stack/debugger/suspend | `ide/runtime/stack_trace.ts`, `source_debugger.ts`; `ide/testing/stack.ts`, `fixture_machine.ts`, `guest_fixture.ts`, `observations/*`; compiler source/stack maps and native code | R1/R2 roots; I1/C8 late homes and metadata |
| Save/replay | `machine/ts/machine/runtime/history`, `machine/ts/machine/runtime/save_state*`; C++ counterparts plus `machine/cpp/machine/save_state.*`; `tests/conformance/runtime_replay` | R1/R2 initial format fences; I1/C8 layouts; Z1 parity |
| Shared cartlib API | Alle 168 modules; public components, world/scene, event, input, FSM, timeline, behaviour tree, progression, gfx/audio, physics/collision | L1 signatures; M2 volledige publieke producer/consumer transitie |
| Remaining product content | Pietious 72 Lua, Nemesis_s 69 Lua; 2024/2025/bricklane/starcatch and benchmarks/examples remain registered | M3a/M3b/M3c, nooit API-breaks uitstellen tot M3 |

## Concrete R2-owners en directe gates

| Grens | Actuele eigenaar / directe owning gate |
| --- | --- |
| Arraybronvormen, nominale elementtypes, layouts, constructor/index lowering en Array14-roots | `toolchain/ts/lua/{syntax,semantic,static,compiler}` en `compiler.ts`; `tests/machine/managed_array_{sources,values,faults,assignment}.test.ts`, gedeelde recordregressies en `managed_record_preflight.test.ts` |
| Bufferbronvormen, readonly fields, argumentvolgorde, prefixcopy/tail en ownerpublicatie | `toolchain/ts/lua/static/record_types.ts` en `compiler.ts`; `tests/machine/managed_buffer_{sources,values,faults}.test.ts` en de Buffer-cases in `managed_record_preflight.test.ts`. De ingebouwde Buffer is een canoniek gewoon Record; de geselecteerde productlanes blijven vaste arrays |
| Concrete u32-types, exacte contextliterals, arithmetic/conversies en dynamische grenzen | `toolchain/ts/lua/static/record_types.ts`, `scalar_intrinsics.ts` en `compiler.ts`; `tests/machine/typed_unsigned_{sources,values,faults}.test.ts`. Geen boxed U32, signature-erasure of stil gewijzigde raw `*u32`-codec |
| Unsigned firmware-arithmetic en geregistreerde ABI | Deling bindt rechtstreeks aan `machine/bios/kernel/word_arithmetic.lua:internal.divide_word`; `kernel/word_unsigned.lua` bezit remainder en checked/nearest-even f32-conversies. `toolchain/ts/lua/compiler/program.ts` en `toolchain/ts/rompack/system.ts` registreren de fysieke entries; `tests/machine/bios_word_unsigned.test.ts` |
| Reserve, initialisatiepublicatie en strong-ownerbarrier | `machine/bios/kernel/managed_object.lua`, met de bestaande allocator/inventory/rootowners; Buffer-record en backingarray gebruiken hetzelfde pad. Het oude `managed_record`-entrypad is verwijderd |
| Begrensde tracing, sweep, weak references en suspension | `machine/bios/kernel/gc_managed_trace.lua` en de bestaande GC-dispatchers; `tests/conformance/heap_allocator/managed_array_{admission,import_admission,gc,root_lifetimes}.test.ts`, `managed_buffer_gc.test.ts` en de gedeelde recordregressies. Buffer wordt via zijn gewone Record-edge getraceerd; unsigned woorden zijn geen edges |
| Exacte descriptor/TypeRef-closure, manifest en import/admission | `toolchain/ts/rompack/blua32_type_contracts.ts`, `blua32_type_metadata.ts`, `system.ts`, guest `image_type_descriptor.lua` en de TS/C++-imagereaders; `tests/rompacker/managed_array_{metadata,native_images}.test.ts` omvatten U32-TypeRef-kind3 en Buffer-record/backingclosure, naast guest-importadmissiontests |
| Native uitvoering en current saves | `tests/conformance/heap_allocator/managed_array_native.test.ts`; brongecompileerde arrays en unsigned Buffer lopen door TS en C++ scalar/native en de gewone current savebytes |
| Browsercompilatie en replay | De bestaande browsercompileketen en `managed_array_replay.test.ts`, met unsigned Buffer-resize naast arrays; exacte loaded-media- en historyregels blijven eigendom van de bestaande runtime |
| Centrale descriptorinspectie en unsigned scalars | `toolchain/ts/firmware/stock_managed.ts` vervangt `stock_records.ts`; `ide/runtime/{suspended_guest,inspection_values,value_snapshot,value_presentation}.ts` lezen echte Record/Array-waarden, lengte en inline velden. TypeRef-kind3 en lexical `scalarType: U32` leveren afzonderlijke unsigned observaties; `tests/studio/managed_unsigned_inspection.test.ts` |
| Debugger en Behavior Lens | `ide/workbench/contrib/debugger/runtime_value_tree.ts` en `behavior_lens/runtime_properties.ts`; lazy paginagroepen van maximaal 128 kinderen per niveau, met reads van geopende veldpagina's; `tests/studio/managed_array_{inspection,expansion}.test.ts` |
| Watch-/payloadobservatie | `ide/runtime/value_presentation.ts` en de bestaande actor/watchconsumers; een expliciete watch observeert alle directe Record/Array-fields, met begrensde tekstpreview. Dit is dezelfde observatiesemantiek als voor Tables en staat los van lazy UI-expansie; `tests/studio/actor_details.test.ts` |
| Product en meetobserver | Alle vijf `carts/runtime_bench`-bronnen, `tests/carts/runtime_bench/determinism_assert.lua` en `tests/benchmarks/blua32_redesign/{world.lua,kernels.lua,kernels.ts,buffers.lua,buffers.ts,observe.ts}`; meetuitkomsten worden in het R2-rapport gekoppeld aan hun exacte bronstand |

De componentrapporten [R2-compiler](blua32-redesign-reports/R2-compiler.md), [R2-bios](blua32-redesign-reports/R2-bios.md), [R2-images](blua32-redesign-reports/R2-images.md) en [R2-array-inspection](blua32-redesign-reports/R2-array-inspection.md) bewaren de arrayselectie, bronhashes en bekende baselineafwijkingen. De vervolgeigenaars staan in [R2-buffer](blua32-redesign-reports/R2-buffer.md), [R2-u32-compiler](blua32-redesign-reports/R2-u32-compiler.md), [R2-buffer-bios](blua32-redesign-reports/R2-buffer-bios.md), [R2-buffer-images](blua32-redesign-reports/R2-buffer-images.md) en [R2-bios-regression](blua32-redesign-reports/R2-bios-regression.md). Bevindingen en uitgevoerde selecties blijven aan hun eigen bronstand gebonden; bekende afwijkingen tellen niet als geslaagde gates. Alleen de gezamenlijke R2-acceptatie bepaalt de opleverstatus.

## Generated sources die gemakkelijk worden vergeten

- ROM producers: `toolchain/ts/rompack/asset_symbols.ts`, `blua32_firmware_module.ts`, `blua32_image_builder.ts` (startup text), `gx_display_preset_module.ts`, `gx_register_module.ts`, `integration_test_driver.ts`, `unit_test_entry.ts`; module IDs staan in `generated_modules.ts`.
- Productgenerator: `scripts/pietious/terrain.ts` schrijft `module<const>` met body-wordcapaciteit.
- IDE sourceauthoring: `ide/workbench/contrib/resources/create/source_templates.ts`, `animation/track_templates.ts`, `behavior_lens/action_effect_authoring.ts`, `scenario_lab/actionstring.ts`, plus `ide/common/constants.ts` voor lege bronsjabloon.
- Guest AST producers: event matcher, input action/state/effect en timeline apply/track/scalar/time-transform/sequence generators. Het gaat om echte gastcompilatie via `lua_compiler.compile_syntax`; zij zijn niet slechts editorvoorbeelden. `machine/bios/compiler/{parser,semantic,compiler,bytecode,call,linker,stack_maps,syntax_factory}.lua` gebruiken dezelfde uiteindelijke guest ABI. Het volledige pakket staat in JSON.

## Historische opdracht-00-bevindingen en contextcorrecties

1. `toolchain/ts/rompack/blua32_heap_service.ts` bestaat niet in deze master. De bestaande firmware module wordt gegenereerd door `blua32_firmware_module.ts`; exports/imports bezitten `system.ts` en `blua32_bios_imports.ts`. Oude eigenaar niet opnieuw invoeren.
2. Er zijn 65 carts, niet alleen Pietious/Nemesis_s/2025. `2024`, `bricklane`, `starcatch` en alle manuals/fixtures zijn nog aanwezig met manifests. Twee manifests zijn bewust data-only, dus geen ontbrekende entry die opgelost moet worden.
3. Source-only scénariotests horen bij de resourceclosure: `collectScenarioTestSourceFiles` verzamelt uit het project én `tests/<project>`; `buildScenarioTestSourceAssets` markeert ze `program_module: false`. Bij L1 mag alleen productie-entry-liveness ze niet uit de taal-/generatorinventaris verwijderen.
4. Op exact de basis-SHA verwerpt de huidige Lua-parser `carts/cpu_values_manual/cart.lua` met `Numeric literal is not finite`. De bron bevat nog binary64 voorbeelden `5e-324` en `1.7976931348623157e308` (laatste overflowt de binary32-parser). Dit is een broninventarisbevinding, geen uitgevoerde productiebuild en geen groen verklaarde gate. Alle andere 746 `.lua` konden door de huidige parser worden gelezen.

## runtime_bench: R1 gepubliceerd, R2 in acceptatie

Gekozen `runtime_bench`. Deze cart heeft een eigen manifest en entry, werkelijk spel-/event-/world-/rendergedrag en een bestaande onafhankelijk vastgepinde oracle. Geen handmatig geroote conformance-only gebruiker.

R1 heeft `carts/runtime_bench/model.lua` gemigreerd: `model.new` produceert een managed `row` met echte `velocity`- en `stats`-records, en `model.pulse`/`model.step` muteren vaste velden. De i32-productbodies blijven respectievelijk 40, 24 en 32 bytes. R2 verandert het type van de historyreference op row-offset36 naar `array<i32>` en zijn edge op payloadoffset20 naar kind14. De afzonderlijke historybody is 48 bytes: header16 plus acht i32-woorden; de aanvraag inclusief prefix is 56 bytes. De recordbody groeit hierdoor niet.

Alle producers/readers in `actor.lua`, `simulation.lua`, `presentation.lua` en `entry.lua`, de determinisme-oracle en de worldproef gebruiken de nieuwe typegrenzen. `entry.lua` exposeert nog steeds de bestaande state. Expliciete boxing/unboxing bewaart nominale identiteit aan `actor.state`, `state.rows` en `state.actor_ids`. De per-reset vaste arrays staan los van `simulation.actor_view.objects`, dat de wereld zelf dynamisch onderhoudt. Er is geen Table-facade voor arrayopslag en geen getterwrapper voor de world-view.

Een reset maakt twee nieuwe arrays met de voor de mode bepaalde lengtes. In een world/512-reset zijn dat één lege rows-array en één actor_ids-array van 512 elementen, naast 512 historyarrays. Samen zijn dat 514 arraybodies; scalarhistory heeft geen reference-edges, de actor_ids-lane heeft één stringedge per element. De arrays vervangen 514 Tables en hun 512 initiële backings volgens de owning acceptatiecontrole. Lifecycle replacements schrijven een bestaand element en laten de extent vast. Deze geselecteerde lanes verlangen geen groei en blijven vaste arrays. De afzonderlijke ingebouwde `buffer<T>`-API is wel onderdeel van R2: `buffer.resize` gebruikt u32-lengte, een nieuwe vaste backing, behouden prefix en volledige tailinitialisatie vóór de gebarrieerde ownerwrite. Oude arrayaliases blijven geldig; de productlanes worden hierdoor niet stilzwijgend naar een andere container gemigreerd.

Owning productgate: `tests/carts/runtime_bench/determinism_assert.lua` met drie cases. Negen inputtimelines liggen naast die test: `plain|world|draw` maal `16|128|512`. Vastgelegde checksums: 16 rows → 1726556469; 128 rows → 1659401335; 512 rows → 831473187. Iedere case controleert 256 updates, `count*32` events, 16 lifecycle replacements, alle vijftien gecontroleerde rowwaarden (zeven waarden + acht historyslots), registryidentity en charged-tag. Daarna vergelijkt hij draw/world/plain en herstart. Deze assertions, checksums en inputtimelines blijven behouden. De R1-uitvoering staat in het R1-rapport; actuele R2-resultaten en eventuele resterende gates worden uitsluitend in het R2-rapport geregistreerd. Afzonderlijke owningtests bewijzen arraybounds, roots, barriers en tracing.

Base_component migratie blijft M2: `base_component.new` levert een open table die vrijwel alle concrete componentconstructors uitbreiden en van metatable laten wisselen. Alleen de basis naar een fixed record omzetten zou een verkeerde halfmigratie zijn. FSM runtime state plus vaste historyring (cap=10) blijven sterke M2-inventaristargets, met frame_program/fsm_component/library en IDE hot-resume als consumers.
