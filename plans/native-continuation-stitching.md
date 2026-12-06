# Pietious: interpreterwerk, ARM-kosten en de traagste Mini-frames

5 december 2026. Runtimekandidaat `ef5623a61` op master, uitgangsversie `e095198f3`.
Dezelfde Pietious-ROM (`d500a564331eb00407a48d95e7679674b2849dfdc95f18e7b741c1a36a9fe045`)
en BIOS (`66b19eff214e1b02414b6788cc041093ad642bd039ddf10e897f88c3cb05a8aa`).
**Het interpreterwerk daalt fors. De hoogste gemeten release-frametijd op de Mini niet.**

## Fysieke SNES Mini

Twee onafhankelijke runs per cel, tijden in ms. Gemeten is de duur van één hostaanroep
van vóór `retro_run` tot na de presentatie-afhandeling, zonder de wachttijd tot de volgende
aanroep. **Max** is het maximum van de ruwe nanoseconden, hier op drie decimalen.
**p99** komt uit de afzonderlijke histogramteller in millisecondebakken. Het aantal
aanroepen dat langer duurde dan de periode (20,096 ms) is evenmin het aantal gemiste deadlines.

| Venster (cartridgeticks) | Versie | Max | p99 | Langer dan periode | Deadline gemist |
|---|---|---:|---:|---:|---:|
| Spel 200–2400 | Uitgangsversie | 17,246 / 17,481 | 8 / 8 | 0 / 0 | 0 / 0 |
| | Opnemen bij eerste exit (verworpen) | 18,632 / 19,071 | 8 / 8 | 0 / 0 | 0 / 0 |
| | Kandidaat | 18,348 / 17,446 | 8 / 8 | 0 / 0 | 0 / 0 |
| | Controle: geen publieke vervolgopnames | 17,925 / 16,754 | 8 / 8 | 0 / 0 | 0 / 0 |
| Eerste gebruik 1–160 | Uitgangsversie | 75,915 / 70,338 | 47 / 44 | 20 / 20 | 24 / 28 |
| | Opnemen bij eerste exit | 83,602 / 79,599 | 50 / 51 | 21 / 21 | 27 / 29 |
| | Kandidaat | 78,992 / 72,299 | 54 / 48 | 21 / 21 | 27 / 24 |

Release, ARMhf/GLES2, LTO en compilerworker aan; exitobserver, perf-map,
IR-dump en CPU-sliceprofilering uit. Dezelfde host, SHA-256 `72bf09b1…`;
release-cores `1f7c49ef…` (basis), `49fecaf4…` (eerste exit), `074c985c…` (kandidaat)
en `4b933270…` (geen publieke vervolgopnames). De 52 toetsenwijzigingen uit
[`pietious_demo.json`](../tests/carts/pietious/pietious_demo.json) zijn vooraf vastgelegd;
screenshotverzoeken maken geen deel uit van de timing. De runs tot 2400 doorliepen
zes bezoeken (1→2→1→2→1→2) en dezelfde 65 spelmeldingen met dezelfde argumenten,
afgezien van de gasttijdstempel. Na warm-up: 2205 hostaanroepen, 2200 voltooide ticks,
geen gedropte presentaties. De kandidaat nam gemiddeld 5,361 / 5,315 ms, de basis
5,755 / 5,864 ms. Dat is geen bewijs voor een betere maximumtijd.

De ergste warme release-aanroepen lagen bij de kamerwissels op absolute gastticks
825, 1469 of 2175. De ergste aanroep in **alle zes** korte release-runs was tick
**54→55**, nog vóór de eerste bevestiging en vóór de eerste kameropbouw. Cartinvoer
begint op absolute tick 53. Dit is dus niet de tijd voor BIOS-voorbereiding vóór
tick 0 en ook niet uitsluitend de tijd voor `room.populate`.

## Wat liep er in die frames?

De [generieke census](../tests/benchmarks/native_trace/README.md) accepteert rechtstreeks
`--peak-from release.log --input-timeline timeline.json`. Hij selecteert de gemeten
maximumaanroep, rapporteert ook hostframe, machineklokken en invoerhash, en voert de
bijbehorende gastticks met een synchrone compiler uit. Hij schrijft per exit het
feitelijke hervatadres, de opnamebeslissing en het daaropvolgende interpreterwerk uit.

| Absolute tick vóór→na | Gastcycli | In interpreter zonder worker | Daarvan na exit mét krediet, zonder ingang op het werkelijke hervatadres |
|---|---:|---:|---:|
| 54→55 | 1.223.142 | 541.114 | 533.281 (98,55%) |
| 825→826 | 356.609 | 105.065 | 76.998 (73,29%) |
| 1469→1470 | 379.905 | 118.400 | 92.627 (78,23%) |
| 2175→2176 | 351.475 | 68.273 | 45.287 (66,33%) |

Bij 1469→1470: van die 92.627 volgden er **63.278** op een publieke ingang onder
de opnamedrempel, **23.177** op een nog koude private snapshot en **6.172** op een
daadwerkelijk begonnen opname. `RET` is de grootste exitcategorie (51.916).
Vier returns van `cartlib/fsm/fsm:747` naar `:1734` waren nog koud: samen
7.417 interpreter-gastcycli erna, waarvan 5.737 ín `event_emitter.remove_subscriber`.
Deze uitsplitsingen beschrijven hetzelfde werk; ze mogen niet bij elkaar opgeteld
of als gegarandeerde winst behandeld worden. Op tick 54 kostten onder meer
`string.format` (44.188) en `state_definition.new` (42.576) veel interpreterwerk.
Alle uitgevoerde scalaire instructies in deze vier vensters waren native uit te geven.

Met afzonderlijke profilering **op de Mini, met worker**: tick 1469→1470 duurde
20,858 ms, van dezelfde 379.905 gastcycli waren er 140.529 interpreter/runtime
en 239.376 native. Voorbereiding op de hoofdthread: 0,562 ms; GC: 0,820 ms;
voltooide achtergrondopdrachten rapporteerden 6,211 ms. Bij tick 54→55:
74,387 ms, 705.898 / 1.223.142 gastcycli interpreter/runtime, 79 voorbereidingen,
2,363 ms voorbereiding op de hoofdthread, 45,566 ms gerapporteerde achtergrondopdrachten;
71,957 ms hoofdthread-CPU en 118,217 ms proces-CPU. Werk op andere threads kan
overlappen of in een eerder frame begonnen zijn. Deze tijden zijn niet optelbaar;
een aandeel **gastcycli** is geen aandeel **milliseconden**. Het geprofileerde
maximum vervangt het release-maximum niet.

## Waarom de stijging van meer dan twee keer echt was

Gecontroleerd van boot tot `pietious.room.populate.end`, toetsenpuls op absolute
ticks 60–62: exact 15 uitvoermarkers en 12.883.778 gastcycli in alle varianten.
Dit is hetzelfde venster als het oorspronkelijke ROM-experiment, **niet** de
volledige Mini-route hierboven.

| Selectie | Interpreter | Recorderstarts | Beëindigde opnames / opgenomen instructierijen |
|---|---:|---:|---:|
| Oorspronkelijk `b729143f1` | 7.738.330 (60,06%) | — | — |
| Basis voor deze ingreep `e095198f3` | 6.195.691 (48,09%) | 487 | 300 / 5.381 |
| Virtuele aanroepen + GC-wijziging, zonder publieke vervolgopnames | 5.796.236 (44,99%) | 493 | 319 / 6.653 |
| Publiek vervolg direct opnemen | 2.358.392 (18,30%) | 2.444 | 2.361 / 41.962 |
| Alleen herhaald genomen vervolg opnemen | 3.667.681 (28,47%) | 1.108 | 1.003 / 17.574 |

Bij direct beginnen kwamen 1.956 starts van de nieuwe opnameregel; met opwarming
601. Niet elke start levert uitvoerbare code op. Bij de geselecteerde versie waren
de volledige exit- en debitgegevens tot de eerste kamer op x86-64 en op Cortex-A7
onder QEMU byte-identiek. De grootste exclusieve afnames tegenover `e095198f3`
zaten in `string.format` (203.545), `emit_path` (191.577) en
`prepare_path_operands` (137.521).

Onafhankelijke ARM-telling, **zonder observer, perf-map of worker**, vanaf reset
tot na 73 **hele** ticks: 634.638.419 instructies in de basis, **1.338.864.321**
bij meteen opnemen, **830.208.508** met opwarming. De afbakening is hier op hele
ticks/gelijke output, niet op het midden van een tick. De eindklokken zijn
50.364.199 en 50.364.217 (+18, reeds toegelaten instructiegroep). Alleen reset +
BIOS-voorbereiding, nul ticks: 119.446.142 tegen 119.538.167 (kandidaat).
BIOS-voorbereiding verklaart de verdubbeling dus niet. Bij de agressieve versie
deed alleen `sljit_generate_code` al 65,46 miljoen extra instructies,
`NativeRegisterCache::samePublication` 27,26 miljoen en
`NativeRegisterUses::beginBlock` 21,57 miljoen; de exclusieve kosten van
`CPU::runLoop<false>` **daalden** met 54,99 miljoen. De geselecteerde
versie is nog steeds circa 31% duurder dan de basis in dit koude ARM-venster.
Dit zijn uitgevoerde instructies, geen voorspelde Mini-milliseconden.

## LuaJIT-referentie en gegenereerde code

Gelezen in de [gepinde bron](../third_party/luajit.upstream):

- [`lj_trace.c:trace_hotside, lj_trace_stitch, lj_trace_exit`](../third_party/luajit/src/lj_trace.c)
  en [`lj_ffrecord.c:recff_stitch, recff_nyi`](../third_party/luajit/src/lj_ffrecord.c):
  de guard telt werkelijk genomen exits op zijn eigen snapshot. Onmiddellijk stitchen
  hoort bij bepaalde niet-opneembare fast functions en is geen algemene
  “compileer direct na iedere RET”-regel. BMSX behoudt private snapshotwarmte en
  telt een gematerialiseerd vervolg bij de ontvangende fysieke ROM-instructie:
  vooraf opgestelde BIOS-code en transfers over een cartbank hebben geen private
  registerkaart om te erven. Tien passages, maximaal vier begonnen pogingen;
  de algemene call-/lusdrempel is niet verlaagd. C++ registreert het pad; TS
  gebruikt dezelfde selectie, maar compileert zijn JS-regio uit de geverifieerde
  bytecode in plaats van C++-SSA en ARM-machineregisters te gebruiken.
- [`lj_record.c:rec_func_setup, lj_record_ret, rec_loop_interp`](../third_party/luajit/src/lj_record.c)
  houdt slotreferenties en virtuele framebases vast, past de resultaatlijst aan
  (inclusief nil) en kan de aanroeper binnen de opname voortzetten. Waar nodig
  controleert LuaJIT bij een return naar een lager frame prototype én terugkeer-PC
  (`IR_RETF`); een gewone loop-root verlaat niet zomaar zijn functie. BMSX
  reserveert bij opgenomen aanroepen de bewezen stackruimte bij toegang. Een
  waarnemer, mislukte guard of echt runtimewerk krijgt de juiste fysieke frames.
  Grenzen voor vastgehouden toestand: vier bronpagina's, vier niveaus, 256
  inlined instructierijen en 250 virtuele resultaatreferenties. BLua32-grants,
  bankselectie en observeerbare stopgrenzen blijven van kracht.
- [`lj_snap.c:lj_snap_restore`](../third_party/luajit/src/lj_snap.c) herstelt op een
  exit de levende slots, frames en juiste bytecode-PC. BMSX's guard-'replay'
  hervat een **nog niet uitgegeven** instructie vanuit die toestand. Het speelt
  geen gametijd terug en herhaalt geen afgeronde I/O. [`lj_gc.c:lj_gc_step_jit`](../third_party/luajit/src/lj_gc.c)
  en de ARM-emitter maken zichtbaar waar GC een trace naar de VM laat terugkeren.
  BMSX geeft een gepubliceerde mutator nu terug aan de scheduler vóór de volgende
  instructie bij final remark; collectorwerk verbruikt geen gastkrediet.

Zelfde [Pietious-functie en breakablewall-invoer](../tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua),
acht warmups, beide checksums 256. QEMU/Cortex-A7, één warme aanroep inclusief
helpers, allocatie, GC, VM, en meetmarkers; geen nieuwe of vervangen machineregio's
tijdens de telling:

| Engine | Gehele aanroep in ARM-instructies | Met JIT uit |
|---|---:|---:|
| BMSX basis | 4.081.531 | — |
| BMSX kandidaat | 2.526.166 | 4.482.219 |
| LuaJIT | 466.420 | 1.216.116 |

BMSX gebruikte nog maar 118 van 155.548 gastcycli in de interpreter, maar
had 13 regio's / 12.800 uitgegeven bytes (3.596 bezocht) plus 1.346 bytes
gedeelde gatecode (978 bezocht); LuaJIT vier traces / 3.832 bytes (3.300 bezocht).
De complete telling bevat ook de VM en niet-bezochte code kost niet per
definitie uitvoeringstijd. `dispatchNativeExit` alleen kostte BMSX 246.639
instructies. Met beide JIT's uit: 1.583.720 lees- en 764.998 schrijftransacties
voor BMSX; 376.584 en 234.572 voor LuaJIT. De exclusieve 1.679.220 instructies
in `CPU::runLoop<false>` omvatten ook geïnlinete opcodehandlers; dat is geen
meting van louter dispatch.

Concreet: LuaJIT bewaakt de functie-identiteit van `pairs`, maakt in
[`recff_xpairs`](../third_party/luajit/src/lj_ffrecord.c#L514-L525) de
iteratorreferenties en roept in de gemeten trace `lj_vm_next` aan. Vergelijk ook
[`vm_arm.dasc:BC_ITERN, BC_ISNEXT, ins_NEXT`](../third_party/luajit/src/vm_arm.dasc)
en [`lj_asm_arm.h:asm_hrefk, asm_stack_check`](../third_party/luajit/src/lj_asm_arm.h).
BMSX voert de [vararg-BIOS-closure](../machine/bios/base.lua#L104-L110) uit;
[`captureNativeFixedCall`](../machine/cpp/machine/cpu/jit/runtime/closure_call.cpp)
neemt die niet in een virtueel vast frame op. Alleen de twee bezochte regiolichamen
op 0x9310 en 0x9324 kostten al 8.448 + 10.752 ARM-instructies. De gedeelde return-gate
over de **hele functie** kostte 73.152. De vereisten voor `__pairs` en het vierde
sluitresultaat zijn echt; ze verplichten de normale, bewezen tabel niet bij elke
iteratie langs BIOS-frames te gaan. Omgekeerd zou alleen het herkennen van de
spelling “pairs” fout zijn. Dit bewijs geldt voor de fixture, niet als verklaring
voor alle tijd in de warme kamerwissels.

Onafhankelijke TS-interpretercontrole op de x86-64-host: gebundelde Node 22,
JIT van de gast uit, tegenover gepinde native LuaJIT `-joff`; 64 warmups, twee processen,
negen batches van 32 aanroepen. Medianen 1,268 / 1,196 ms versus 0,0517 / 0,0476 ms.
Dit is end-to-end gastuitvoering inclusief heap/runtime, geen per-opcodefactor, browser-
of Mini-meting. **Conclusie:** beide BMSX-interpreters zijn voor deze functie
aantoonbaar duurder. Voor de warme Mini-piek wijst de exit-census vooral naar
herhaald terugkeren uit FSM-/componentcode zonder native hervatting bij de aanroeper;
de JIT-aanroepgrens is net zo relevant als de uitvoering van één scalar opcode.

Ruwe data van deze sessie: [Mini-runs en exacte maxima](file:///home/boaz/.cache/bmsx/trace-algorithms-20261205.at9h2R/mini/summary.tsv),
[1469→1470 per exit en bronregel](file:///home/boaz/.cache/bmsx/trace-algorithms-20261205.at9h2R/peak-1469/report.md),
[ARM-attributie en LuaJIT-guard/IR-dump](file:///home/boaz/.cache/bmsx/trace-algorithms-20261205.at9h2R/validated-focus/focus.md),
[BMSX-disassembly](file:///home/boaz/.cache/bmsx/trace-algorithms-20261205.at9h2R/validated-focus/cost/bmsx/annotated.asm)
en [LuaJIT-disassembly](file:///home/boaz/.cache/bmsx/trace-algorithms-20261205.at9h2R/validated-focus/luajit/pietious_collect_events.final.asm).
De exacte commando's en benodigde bouwopties staan in de [benchmarkinstructies](../tests/benchmarks/native_trace/README.md).
