# Pietious: van een stringmethode naar de volgende native instructie

**Uitkomst.** Op dezelfde BIOS en cartridge verplaatst de wijziging 1.032.498 van de
12.883.778 gastcycli van interpreter naar native code, van boot tot en met de
eerste `pietious.room.populate.end`. Dat is 8,01 procentpunt; niet 8% kortere
frames. De algemene JIT-drempel, de BIOS-voorbereiding, de gasttarieven, de ROM
en de keuze om op geverifieerde ROM traces op te nemen zijn niet veranderd.

## Welke implementatie is de referentie?

Gelezen in de [gepinde LuaJIT](../third_party/luajit.upstream):

- [`lj_meta_tget`](../third_party/luajit/src/lj_meta.c) en [`lj_tab_getstr`](../third_party/luajit/src/lj_tab.c):
  de interpreter leest de actuele tabel. Een ontbrekende sleutel vervolgt de
  `__index`-keten; een functie op die plek is een echte Lua-aanroep.
  [`lj_record_mm_lookup`, `lj_record_idx` en `rec_idx_key`](../third_party/luajit/src/lj_record.c)
  nemen het gevolgde pad op. Een vaste sleutel kan een bewaakte hashpositie
  krijgen; een slotnummer bewijst op zichzelf noch de sleutel noch de inhoud.
  `rec_call_specialize` bewaakt de *gevonden functie*, niet de naam `sub`.
  `lj_record_call` en `lj_record_ret` verplaatsen de opnamebasis voor Lua-frames;
  een datapad wordt niet ongeschikt voor compilatie omdat zijn register in een callee zit.
- [`recff_string_range`](../third_party/luajit/src/lj_ffrecord.c) bouwt voor dezelfde
  indexdefinitie op het positieve, niet-lege pad een bewaakte `STRREF(s,i-1)`
  en voor `sub` een `SNEW(...,1)`. [`merge_eqne_snew_kgc`](../third_party/luajit/src/lj_opt_fold.c)
  herleidt de vergelijking met een korte constante tot een read-only load.
  Dit bewijst de lengte, niet de waarde van de byte. Voor ongelijkheid moet de
  lengte al constant zijn. [`asm_hrefk`, `asm_strref`, `asm_xload`](../third_party/luajit/src/lj_asm_arm.h)
  zijn de ARM-consumenten van die bewijzen; de emitter ontdekt de optimalisatie niet.
- [`lj_trace_exit` en `trace_hotside`](../third_party/luajit/src/lj_trace.c):
  bij een falende aanname is de hervatbare toestand die van de guard. Een vaak
  genomen alternatief kan vanaf de bijbehorende snapshot zelf worden opgenomen.

## Wat de BMSX-code doet

1. **Opnemen en doorgaan.** De [C++-recorder](../machine/cpp/machine/cpu/jit/trace_recording.cpp)
   begint een stringlookup bij de actuele index-tabel van de GC-heap. `SELF`
   houdt de oorspronkelijke string als eerste argument. De trace bewaart
   typen, hashcapaciteiten en slotnummers, geen bibliotheektabel- of nodepointer.
   De gegenereerde code bewaakt de root, relevante sleutels, waardetags en
   metatabelroute. Een echt ontbrekend veld (ook een tombstone) plus geen
   metatabel mag direct nil geven. Een misser bij een opgenomen veld hervat
   **vóór** het nog onbetaalde opcode: geen voortijdig geschreven self-slot of
   veronderstelde uitkomst. Herhaalde missers mogen een eigen trace krijgen.
2. **De byte lezen, niet de substring maken.** De [IR-fold](../machine/cpp/machine/cpu/jit/ir/string_range.cpp)
   volgt het CALL-resultaat door kopieën en constante-loads tot de vergelijking.
   De opname bewaart alleen de fysieke backing van de bron; de compiler krijgt
   van de CPU de byte van de **constante** vergelijkingsoperand, ook bij
   achtergrondcompilatie. [Het datapad](../machine/cpp/machine/cpu/jit/sljit/string_range.cpp)
   controleert werkelijke builtin-identiteit, string, gehele posities, backing
   en `unsigned(i-1) < lengte`. Alleen bij verschillende indexdefinities is een
   extra gelijkheidstest nodig. De hit doet één payload-byteload en vergelijkt
   direct; er is geen interning, C++-aanroep of tijdelijk Lua-stringrecord.
   Dezelfde code werkt onder elke methodenaam en met beide operandvolgordes.
3. **Waar BLua32 werk toevoegt.** Credits, interrupt- en stoplatches mogen de
   echte toestand direct na CALL zichtbaar maken. De fold vereist dekking tot
   EQ én bewijs van de compiler dat het resultaat en de overgeslagen registerwaarden
   op **beide** uitgangen dood zijn (inclusief open captures). Anders wordt de
   echte CALL uitgevoerd, met normale uitkomst, bijwerkingen en tarief.
   Negatieve, buitenbereik- en meervoudige substrings zijn geen speciaal nieuw
   taalgeval. Bij een ander type, functie of backing kan een side trace het overnemen;
   een interrupt of korte grant is juist geen te compileren type-alternatief.
   Het string-ID kiest RAM, systeem-ROM of de oorspronkelijke cartsokkel, niet
   de actuele busselectie. De decodepagina bezit de bronafhankelijkheid, niet
   het einde van een Lua-expressie: een WIDE-prefix mag op de vorige pagina liggen.
4. **Virtuele callees en TS.** In C++ gebruiken gemapte reads/writes, lengtes
   en pool-/globaltoegang dezelfde operaties met relatief hernoemde slots.
   Een werkelijke busuitgang materialiseert het bijbehorende gastframe; een
   korte meervoudige store behoudt zijn bussemantiek. TS heeft een statische
   JS-regiocompiler, niet de C++-traceworker. Hij gebruikt de actuele stringroot
   en voert [dezelfde bewaakte bytevergelijking](../machine/ts/machine/cpu/compiled_string_range.ts)
   uit over opvolgende blokken/pagina’s, zonder de originele CALL- of
   opvolgeringang weg te nemen. De scalar-interpreters houden de gewone
   lookup-, aanroep- en stringsemantiek.

Het werkgeheugen groeit niet met de string of de ROM: het bronrecord blijft
bij de pool of de ROM; een hit leest zijn lengte en de geselecteerde byte.
De opname van een metatabelketen is begrensd door de trace en 100 links; dat
verkort de Lua-ketenlimiet van de interpreter niet. De TS-directory bewaart
drie extra 32-bits velden per functie (locatie/aantal gecomprimeerde
livenessregels en de behouden captureprefix); de regels zelf worden direct
uit de bestaande ROM gelezen. De JS-zoektocht naar de consument gebeurt
tijdens compilatie en is begrensd door de bestaande bloklimiet.

## Meting op de werkelijke ROM

Baseline: `b729143f1`. SHA-256 cartridge
`d500a564331eb00407a48d95e7679674b2849dfdc95f18e7b741c1a36a9fe045`;
BIOS `66b19eff214e1b02414b6788cc041093ad642bd039ddf10e897f88c3cb05a8aa`.
Dezelfde invoer, scheduler en software-renderbackend; C++ zonder worker om
het moment van publiceren reproduceerbaar te maken. Scalar-debit is per
uitgevoerde PC geteld, native debit per native activatie; niets bleef
ongeclassificeerd. Voor tick 0 telkens 59 BIOS-regio’s en 1.328 ingangen.

| Cumulatieve wijziging | Interpretercycli | Aandeel |
|---|---:|---:|
| Master vóór deze wijziging | 7.738.330 | 60,06% |
| Stringlookup en bewaakte één-bytevergelijking | 7.520.986 | 58,38% |
| Ook datapaden in virtuele callees | 7.067.708 | 54,86% |
| Ook bewaakte alternatieven en ontbrekende velden | 6.794.111 | 52,73% |
| Ook voortzetting over decodepagina’s | **6.705.832** | **52,05%** |

De laatste rij is gelijk op x86-64 en op ARM32 onder QEMU/Cortex-A7:
**6.177.946 native + 6.705.832 scalar**. Alle acht kamermarkers zijn gelijk:
tick 68, gastklok van 1,395 tot 1,401; 640 tiles, 0 enemies. De TS-interpreter
en gegenereerd JS geven op de ongewijzigde ROM dezelfde acht markers op
dezelfde tick. Een aparte x86-workercontrole bereikt eveneens die markers;
asynchrone publicatie maakt het geen deterministische A/B.

- In `castle/map.load_room_templates` daalt het scalardebit van **287.506 naar
  62.516**. De eerste opvolger van SELF, PC `0x1159f3c4`, en CALL
  `0x1159f3cc` gaan elk van 1.639 naar 57 scalar-uitvoeringen. Bij de tweede
  CALL ligt de WIDE-kop van `LOADK '#'` op `0x1159f3fc`, de body op
  `0x1159f400`. Die LOADK gaat van 679 naar 26 scalar-uitvoeringen.
- Buiten de kaart: `bin.read_value` van 271.842 naar 91.086 interpretercycli;
  `read_varuint` van 63.717 naar 741; `bind_value` van 237.677 naar 107.409.
- **Resterend:** `string.format` is de grootste scalar-functie (303.501).
  De grootste gemeten scalar-strook **na** een native uitgang loopt na de
  tabelconstructie in `syntax_factory.reference` (292.369 cycli); na de CALL
  in `bin.read_string` zijn het er 237.809. Dat zijn geen hosttijden of kosten
  van NEWT/CALL zelf. Voor tabelconstructie is de volgende relevante vergelijking
  LuaJITs `rec_tnew` en [`asm_tnew`](../third_party/luajit/src/lj_asm.c):
  snapshot voorbereiden, getypeerde allocator aanroepen en op de trace doorgaan.
  De eerdere **28,93%** met brede bloktoelating is een controle, niet het
  resultaat van deze implementatie.

## Dezelfde Lua-invoer en uitvoercode op ARM32

De [vergelijkingsharness](../tests/benchmarks/luajit_compare/README.md) kreeg
[Pietious’ eigen `can_spawn_at`](../carts/pietious/castle/map.lua) en de rijen
van [alle 24 kaarten](../carts/pietious/res/data/castle_map.yaml), zonder
BLua32-`<const>` voor stock LuaJIT. Dezelfde no-argument driver doorloopt alle
kandidaatposities. Bron-SHA `f4296d7449103b839cdff3f8ffeb9284a5eef456bb69fd06ec7b542e2204d11d`,
checksum **1590**, twee warmups en één gemeten aanroep. De BMSX-run op deze fixture
(betaald zoals de ongewijzigde bytecode) verbruikt **4.739.361 gastcycli**
per aanroep in C++, gegenereerd JS en de TS-interpreter.

| Binnen dezelfde QEMU-meetenvelop, inclusief dispatch en callees | LuaJIT | BMSX |
|---|---:|---:|
| Uitgevoerde ARM-instructies | 2.227.526 | 6.135.488 |
| Leestransacties | 665.734 | 1.441.717 |
| Schrijftransacties | 85.036 | 143.578 |

In de uiteindelijke capture: bij LuaJIT `ldrb r7,[r7,#20]; cmp r7,#35`;
bij BMSX (Thumb-2, regio 15) `ldrb r0,[r1,#16]; cmp r0,#35`. Het offsetverschil
is de stringheader. Dat het laatste instructiepaar hetzelfde doet, maakt de
lus niet even goedkoop: BMSX heeft onder meer afzonderlijke slot/tag-,
backing-, budget- en interruptbewaking en er blijft meer dispatch over. De
envelop omvat ook de compilaties die tijdens de meetaanroep plaatsvonden.
Geen van deze aantallen is een hardwarecyclus of een frametijd op de Mini.

In het gegenereerde JS zijn alle zes bytevergelijkingen zichtbaar. De echte
`StringPool.internSlice` krijgt 7 aanroepen tijdens de koude aanroep en
**0** tijdens elk van de twee volgende; de TS-interpreter doet er telkens
**53.530**. Dit zijn aanroepen, geen schatting van het aantal allocaties.

## Controle en ruwe gegevens

- 32 C++-eigenaartests op x86-64 (o.a. opname, snapshots, inline frames,
  allocatie, tabel, MMIO en strings), en de stringrangetest op Cortex-A7 onder
  QEMU. In de workerbuild ook workerpublicatie, compiled calls en stringranges.
- 211 geselecteerde TS-tests met de C++-runner beschikbaar, inclusief de
  end-to-end methodevervanging en de korte grant aan een paginagrens;
  typecheck van `machine/ts`. Geen volledige suites of fysieke Mini-run.
- Lokaal bewijs: `~/.cache/bmsx/pietious-string-trace-20261205.Sqnxbx/`.
  `rom.sha256`, `baseline.log`, `release-{host,a7,worker}.log`, `probe/` en
  `verify-core.sh` horen bij de volledige ROM. `can_spawn_at.lua`,
  `fixture/`, `luajit/`, `release-focus/` (machinecode en QEMU-counters),
  `js-focus.log`, `tsi-focus.log` en `ts-pietious-*.log` horen bij de
  afzonderlijke controles. De probes zitten niet in de productiecore.
