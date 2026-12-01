# blua32 volledige consumerinventaris — opdracht 00

Basis: `5ed9e1ea7d500da3aae8c7608a0f0cbef946f2af`. Broninspectie en AST-census; uitvoeringsgates en meetresultaten staan in [00.md](blua32-redesign-reports/00.md).

## Reproductie

`tests/benchmarks/blua32_redesign/inventory.mjs` gebruikt uitsluitend tracked bestanden (`git ls-files -z`), de huidige Lua-parser, TypeScript AST's voor string-/templatebronnen, de echte BIOS-exportregisters en een conservatieve reverse importclosure.

Na integratie vanuit de repo via de begrensde route:

```sh
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/inventory.mjs . /tmp/consumer_inventory.json
```

Het script accepteert repo-pad en output-pad. Geen profiel of eerder scratchpad is nodig. De rollentabel is een expliciet auditbesluit op grond van manifest, entry en gebruik; de buildmanifesten zelf hebben geen product/conformance-category. Onbekende carts falen discovery tot ze expliciet zijn geclassificeerd.

## Definitieve census van de opgeleverde boom

De volledige [machineleesbare inventaris](blua32-redesign-inventory.json) is opnieuw gegenereerd met alle 00-probebronnen in de index. Onderstaande waarden zijn de definitieve telling; de aansluitende detailtoelichting en carttabel beschrijven de ongewijzigde productiebasis.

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

De twee nieuwe Lua-bronnen zijn de kernel- en worldproef. In de volledige boom parsen 748 van 749 Lua-bestanden; de ene bestaande cpu_values_manual-afwijking staat met bronhash en foutmelding in JSON.

## Omvang en betekenis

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

## Alle geregistreerde carts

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

## Eigenaars en fasen

| Contract | Huidige eigenaars/readers | Fase die complete overgang bezit |
| --- | --- | --- |
| Geautoriseerde taal-/waardeclassificatie | `machine/ts/spec/blua32/value_tag.ts`, `machine/ts/machine/cpu/value*.ts`, C++ counterparts, `machine/bios/kernel/value_type.lua` | R1/R2 voor nieuwe kinds; L1 voor taalenforcement; I1 voor representatielowering |
| Stock objectlayout en inspectie | `toolchain/ts/firmware/stock_object_layout.ts`, `stock_heap_layout.ts`, `stock_tables.ts`, `stock_table_key.ts`, `stock_closure.ts`, `stock_thread.ts`, `stock_upvalue.ts` | R1/R2 nieuwe kinds direct; R3/R4 Table |
| BIOS public ABI | `machine/ts/spec/bmsx/bios.ts`, C++ `bios.h`, `toolchain/ts/rompack/system.ts`, `blua32_bios_imports.ts`, compiler `program.ts`, `call_abi.ts` | R1/R2/R3 bij gewijzigde entries; I1 late ABI |
| Machine image en link | `machine/ts/spec/blua32/image_format.ts`, C++ counterpart; `toolchain/ts/rompack/blua32_image*.ts`, `blua32_linker.ts`, `blua32_tail.ts`, `blua32_stack_maps.ts`, `blua32_revision.ts`, `blua32_symbols*.ts`; `machine/*/machine/cpu/execution_image.*`; C++ `rompack/tooling` | R1/R2 format/readers; C1 entry reachability; I1/C8 volledige compiler metadata |
| Guest compiler en generated syntax | Alle 15 `machine/bios/compiler/*.lua`; `machine/bios/main.lua`, `shell/repl.lua`; alle geregistreerde cartlib syntax/programowners | L1 expliciete signatures/dynamic loadgrens; I1/M1 ABI en systeemlaag; M2 generators voor typed cartlibdata |
| Node builddiscovery | `scripts/rompacker/build_inputs.ts`, `cart_source_files.ts`, `scenario_test_sources.ts`, `rombuilder.ts`, `compile.ts`; `toolchain/ts/lua/source_paths.ts` | L1, relevante featuregrens, Z1 |
| Browser compile/source install | `ide/runtime/lua_pipeline.ts`, `source_media.ts`, `source_registry.ts`, `sources.ts`; `ide/workbench/services/execution/source_media.ts`, `hot_resume.ts` | R1/R2 capabilities; L1 authoring; I1/C8/Z1 browsergates |
| Inspector/guestclassification | `ide/runtime/record_lifetimes.ts`, `stock_heap_inspection.ts`, `suspended_guest.ts`, `lua_inspection.ts`, `inspection_values.ts`, `value_snapshot.ts`, `value_presentation.ts`; actor/behavior/source inspector consumers via closure | R1/R2 direct nieuwe tags/descriptors; M2 publieke cartlib layouts |
| Stack/debugger/suspend | `ide/runtime/stack_trace.ts`, `source_debugger.ts`; `ide/testing/stack.ts`, `fixture_machine.ts`, `guest_fixture.ts`, `observations/*`; compiler source/stack maps and native code | R1/R2 roots; I1/C8 late homes and metadata |
| Save/replay | `machine/ts/machine/runtime/history`, `machine/ts/machine/runtime/save_state*`; C++ counterparts plus `machine/cpp/machine/save_state.*`; `tests/conformance/runtime_replay` | R1/R2 initial format fences; I1/C8 layouts; Z1 parity |
| Shared cartlib API | Alle 168 modules; public components, world/scene, event, input, FSM, timeline, behaviour tree, progression, gfx/audio, physics/collision | L1 signatures; M2 volledige publieke producer/consumer transitie |
| Remaining product content | Pietious 72 Lua, Nemesis_s 69 Lua; 2024/2025/bricklane/starcatch and benchmarks/examples remain registered | M3a/M3b/M3c, nooit API-breaks uitstellen tot M3 |

## Generated sources die gemakkelijk worden vergeten

- ROM producers: `toolchain/ts/rompack/asset_symbols.ts`, `blua32_firmware_module.ts`, `blua32_image_builder.ts` (startup text), `gx_display_preset_module.ts`, `gx_register_module.ts`, `integration_test_driver.ts`, `unit_test_entry.ts`; module IDs staan in `generated_modules.ts`.
- Productgenerator: `scripts/pietious/terrain.ts` schrijft `module<const>` met body-wordcapaciteit.
- IDE sourceauthoring: `ide/workbench/contrib/resources/create/source_templates.ts`, `animation/track_templates.ts`, `behavior_lens/action_effect_authoring.ts`, `scenario_lab/actionstring.ts`, plus `ide/common/constants.ts` voor lege bronsjabloon.
- Guest AST producers: event matcher, input action/state/effect en timeline apply/track/scalar/time-transform/sequence generators. Het gaat om echte gastcompilatie via `lua_compiler.compile_syntax`; zij zijn niet slechts editorvoorbeelden. `machine/bios/compiler/{parser,semantic,compiler,bytecode,call,linker,stack_maps,syntax_factory}.lua` gebruiken dezelfde uiteindelijke guest ABI. Het volledige pakket staat in JSON.

## Geverifieerde correcties op oudere context

1. `toolchain/ts/rompack/blua32_heap_service.ts` bestaat niet in deze master. De bestaande firmware module wordt gegenereerd door `blua32_firmware_module.ts`; exports/imports bezitten `system.ts` en `blua32_bios_imports.ts`. Oude eigenaar niet opnieuw invoeren.
2. Er zijn 65 carts, niet alleen Pietious/Nemesis_s/2025. `2024`, `bricklane`, `starcatch` en alle manuals/fixtures zijn nog aanwezig met manifests. Twee manifests zijn bewust data-only, dus geen ontbrekende entry die opgelost moet worden.
3. Source-only scénariotests horen bij de resourceclosure: `collectScenarioTestSourceFiles` verzamelt uit het project én `tests/<project>`; `buildScenarioTestSourceAssets` markeert ze `program_module: false`. Bij L1 mag alleen productie-entry-liveness ze niet uit de taal-/generatorinventaris verwijderen.
4. Op exact de basis-SHA verwerpt de huidige Lua-parser `carts/cpu_values_manual/cart.lua` met `Numeric literal is not finite`. De bron bevat nog binary64 voorbeelden `5e-324` en `1.7976931348623157e308` (laatste overflowt de binary32-parser). Dit is een broninventarisbevinding, geen uitgevoerde productiebuild en geen groen verklaarde gate. Alle andere 746 `.lua` konden door de huidige parser worden gelezen.

## Definitieve kleine verticale consumer voor R1/R2

Gekozen `runtime_bench`. Deze cart heeft een eigen manifest en entry, werkelijk spel-/event-/world-/rendergedrag en een bestaande onafhankelijk vastgepinde oracle. Geen handmatig geroote conformance-only gebruiker.

R1 verandert `carts/runtime_bench/model.lua`: `model.new` (regel 4) produceert een row met velocity en stats, `model.pulse` (15) en `model.step` (21) muteren concrete velden. Alle producers: `actor.lua:8`, `simulation.lua:52` en `simulation.lua:92`. Directe readers: `actor.lua:20`, `presentation.lua:12–20`; `simulation.rows` (106–108) exposeert afhankelijk van mode plain rows of world actors; `entry.lua` exposeert de state. Named fields en identity moeten blijven werken, ook wanneer Row door een dynamische actor.state-grens gaat. Geen Table-facade achter recordsyntax.

R2 gebruikt `row.history` (vaste acht scalars), de per-reset vaste `simulation.state.rows` reference-lane en waar meegenomen `actor_ids` (strings). De bestaande world view heeft een eigen dynamic-lifetimecontract: een fixed array mag niet stilzwijgend dezelfde groeisemantiek claimen. `#rows` in presentatie en de twee mode-specifieke returnvormen moeten bewust worden gemigreerd. In R1 moet de huidige presentatiebenaming `LUA TABLES` inhoudelijk aangepast worden wanneer de benchmark managed records uitvoert.

Owning productgate: `tests/carts/runtime_bench/determinism_assert.lua` met drie cases. Negen inputtimelines liggen naast die test: `plain|world|draw` maal `16|128|512`. Vastgelegde checksums: 16 rows → 1726556469; 128 rows → 1659401335; 512 rows → 831473187. Iedere case controleert 256 updates, `count*32` events, 16 lifecycle replacements, alle vijftien raw rowvelden (zeven waarden + acht historyslots), registryidentity en charged-tag. Daarna vergelijkt hij draw/world/plain en herstart. Deze oracle moet blijven; nieuwe tests bezitten managed root/barrier/tracing/arraybounds, niet opnieuw dezelfde gameplayberekening.

Base_component migratie blijft M2: `base_component.new` levert een open table die vrijwel alle concrete componentconstructors uitbreiden en van metatable laten wisselen. Alleen de basis naar een fixed record omzetten zou een verkeerde halfmigratie zijn. FSM runtime state plus vaste historyring (cap=10) blijven sterke M2-inventaristargets, met frame_program/fsm_component/library en IDE hot-resume als consumers.
