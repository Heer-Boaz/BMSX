# Pietious: tel het interpreterwerk, niet de geweigerde opcodes

5 december 2026. Zie ook de [eerdere stringmeting](pietious-trace-continuation-20261205.md).
De vraag is hoeveel gastwerk de interpreter echt heeft uitgevoerd, na welke overgang en
waarom dat vervolg niet native draaide. Een exit met een lange staart is geen voorspelling
van de winst van een patch.

## Dezelfde ROM, van BIOS-boot tot de eerste kamer klaar is

C++ zonder compilerworker, softwarevideo, dezelfde invoer (bit 27 op ticks 60–62).
BIOS SHA-256 `66b19eff214e1b02414b6788cc041093ad642bd039ddf10e897f88c3cb05a8aa`,
Pietious `d500a564331eb00407a48d95e7679674b2849dfdc95f18e7b741c1a36a9fe045`.
Einde op de uitgifte van `pietious.room.populate.end`, niet een hostframe later.
Alle varianten hieronder: **12.883.778 gastcycli**. De vergelijkingen van deze reeks
hebben dezelfde 15 uitvoerregels, inclusief tick en inhoud, met de acht kamermarkers op tick 68.

| Productiecode, normale selectie van trace-ingangen | Interpreter | Aandeel |
|---|---:|---:|
| Voor de stringwijziging (oorspronkelijke meting) | 7.738.330 | 60,06% |
| Mét stringmethode en bytevergelijking, `a961558be` | 6.705.832 | 52,05% |
| Ook tabelconstructie met native vervolg, `c62dc98db` | 6.653.369 | 51,64% |
| Alle gedecodeerde opcodes toegelaten | **6.195.691** | **48,09%** |

De laatste stap verschuift **457.678** cycli van interpreter naar native; er is
geen gastwerk verdwenen. Onder meer `compiler.compile_function` −105.594 en
`linker.link` −68.208 exclusieve interpretercycli. De laatste volledige diagnosticacapture
is op x86-64 en op ARMhf onder QEMU/Cortex-A7 regel voor regel gelijk, niet alleen het totaal.
Dit zijn geen CPU-instructietellingen, Mini-frametijden of een schatting van geheugengebruik.

## Waar blijft het werk?

- **6.117.427** interpretercycli zijn al uitgegeven bij `pietious.room.load.begin`.
  Alleen naar de tegel- of vijandlus kijken mist het grootste deel van deze boot.
- De grootste functies op *eigen* interpreterwerk zijn `string.format` (303.448),
  `emit_path` (215.763) en `state_definition.new` (206.452). De modules onder
  `compiler/` samen kosten 1.820.118.
- **5.751.399 (92,83%)** volgen op een native stop met positief budget en een
  ontbrekende pagina of ingang, waarbij de daadwerkelijk eerste scalaire PC precies
  de gevraagde doel-PC was. Daarvan volgen 1.975.419 op een return, 896.985 op een call
  en 832.303 op een veldschrijfoperatie. Dit is een *andere verdeling van dezelfde cycli*.
- Bij `prepare_path_operands` volgen alleen al 113.937 van de 151.421 eigen cycli op
  `ReadField` op `compiler/compiler:96 @ 0001efa8` zonder ingang op `0001efb0`.
  Bij `emit_path` volgen 100.037 eigen cycli op zo'n overgang op regel 424.
  De recorder meldt apart zijn echte beslissingen: de opname vanaf regel 142 stopt bij
  binnenkomst op regel 95 op **padded-parameters**; die vanaf regel 896 op regel 423
  op **open-results**. Dit is niet een ongecompileerde EQ of een tabel-lookup die faalde.
  Het rapport verwart die opnamebeslissingen ook niet met genomen exits.
- Een oorzakelijke controle: bij de RET van BIOS-`pairs` zijn er 38 gefinancierde
  ontvangende PCs. Deze nu afzonderlijk toelaten tot de bestaande blokopwarming
  bespaart **1.212** cycli (van 507.176 toegeschreven cycli), geen half miljoen.
  Vóór de opcode-wijziging leverde deze proef nul op: 1.101 van 1.102 hervattingen
  begonnen met het toen uitgesloten `TBC`, met daadwerkelijk een nil. Toen alle
  452 gefinancierde RET-doelen van die versie werden toegelaten steeg het
  interpreterwerk zelfs met 80.753 cycli.
- Controle op *de breedte van de selectie*, nu met alle opcodes: dezelfde
  blokopwarming beschikbaar maken in de volledige BIOS én cartridge brengt de
  interpreter op **3.306.482 (25,66%)**, 2.889.209 minder dan de gewone selectie.
  Gemeten eigen verschillen: `string.format` −268.392, `emit_path` −187.634,
  `prepare_path_operands` −127.669. In het experiment verandert alleen welke PCs
  de bestaande warmdispatch kunnen krijgen; geen lagere opwarmdrempel en geen
  geforceerde compilatie van de doel-PC. **Geen productiebeleid.** De uitkomst
  toont de ruimte voor betere opname en continuaties, niet dat alle koude PCs
  permanent publieke ingangen moeten worden.

## Uitvoeringsmechanisme en referenties

De decoder bepaalt de ISA; C++ bronontdekking, warmdispatch en recorder hebben
geen tweede lijst toegestane opcodes meer. Een exhaustieve IR-test loopt elk van
de 64 coderingen af en verbiedt scalar replay als hun implementatie. WIDE is
normaal een prefix; breedte, fysieke body-PC en tarief blijven behouden, ook
over een paginagrens. Een WIDE als body van WIDE doet de bestaande hard halt
(niet HALT-tot-IRQ). Een gereserveerde MOV- of geheugenselector of ongeldige
beeldoperand krijgt de juiste exception op de uitgevende PC, zonder registerwrite.
Dit is **bronadmissie**, niet de bewering dat alle doelen warm zijn of elke
aanroep kan worden geïnlined. Een verkeerde dynamische aanname, nog niet gematerialiseerd
aanroepframe of machine-effect kan nog steeds een snapshot of de runtime nodig hebben.

- In de [gepinde LuaJIT](../third_party/luajit.upstream) laten
  [`asm_tnew` en `asm_tdup`](../third_party/luajit/src/lj_asm.c) hun
  snapshot voorbereiden en een allocator aanroepen die een tabel teruggeeft aan
  de gegenereerde code. Ze eindigen niet de hele trace voor iedere tabel.
  BMSX laat de gewone NEWT en verse records op dezelfde manier verdergaan en
  behoudt alleen de benodigde registerwaarden over de call. Als de echte
  heap-eigenaar assistentie of parkeren nodig heeft, publiceert de koude weg
  wél de juiste activatie, GC-roots en werkrekening. BLua32 heeft een eindige
  machineheap en gastbudget; LuaJITs GC-boekhouding is geen gastklok.
- [`rec_for`, `rec_for_loop`, `rec_for_check`](../third_party/luajit/src/lj_record.c)
  specialiseren op subtype, richting en bereik; de gelogde lus heeft zo geen
  generieke stap-helper nodig. Een *publieke* BMSX-ingang hoeft die observatie
  niet te hebben. FORPREP/FORLOOP hebben daarom ook de twee native uitvoerpaden
  (signed int32 en F32), met dezelfde overflow-, afrondings- en NaN-beslissingen
  als hun interpreter. Alleen echte initialisatieconversie en de fout bij nulstap
  gaan naar de bestaande semantische eigenaar. In de release-ARM32-code van
  `collect_event_list` bevat de integerinitialisatie directe compares en branches;
  er staan ook nog richting-/nulcontroles voor een constante stap. Dat is geen
  claim dat de code dezelfde kosten heeft als LuaJIT.
- [`BC_UCLO` bij LuaJIT](../third_party/luajit/src/lj_record.c) zelf gooit
  `LJ_TRERR_NYIBC` bij het opnemen; de gepinde versie voert Lua 5.5-TBC niet uit.
  Hier zijn een volledig native toelaatbare BLua32-ISA en de echte sluitwaarde
  van een Lua-iterator de reden om verder te gaan. [PUC Lua:
  `luaF_newtbcupval` en `luaF_close`](https://github.com/lua/lua/blob/v5.5.0/lfunc.c)
  slaat false/nil over en verwerkt echte sluitingen. Op ARM32 staat voor TBC
  `ldrb; cmp #1; bhi cold`; geen call op het nil/false-pad. Een sluitende JMP
  leest de al bestaande threadvelden (open captures, protected depth), maskert
  de teller en test het gecombineerde resultaat. De lege weg springt door; de
  mogelijk niet-lege weg publiceert de eigenlijke activatie en draait de echte
  upvalue-/close-logica, ook bij `__close` of een fout. Geen extra threadvlag.
- TS genereert JavaScript, geen SLJIT-machinecode. Dezelfde gewijzigde
  opcodevormen, tags, takken, fouten, sluitsemantiek en gasttarieven
  zijn geïmplementeerd; BMSX-gegenereerde JavaScript en de TS-interpreter zijn op dezelfde
  `scope_and_for.lua` gecontroleerd. Dezelfde fixture met de productie-BIOS
  geeft 2.304 en 60.643 gastcycli op C++/A7 én op de TS-interpreter. De
  TS-Pietious-run bereikt dezelfde acht kamermarkers. Dat is geen claim van
  dezelfde gegenereerde regio’s, tierverdeling of hosttijd in beide backends.

## Het voortaan terugvinden

`npm run trace:jit-exits -- <cart>` maakt in één opdracht de [exitcensus](../tests/benchmarks/native_trace/README.md).
De gewone core heeft geen per-instructieprobe of stdout-logging. De diagnosecore
telt in RAM per tick; de grootte volgt het aantal verschillende (exit, eerste PC,
belaste PC)-combinaties, niet het aantal uitgevoerde instructies. De reporter
reconcilieert de twee onafhankelijke tellingen ook *per overgang*; geen restbak
voor niet-gemeten scalar werk. De volledige gelinkte BIOS-/cartcode wordt
gecontroleerd vóór offline symbolisatie van een gestripte ROM.

```sh
D=${XDG_CACHE_HOME:-$HOME/.cache}/bmsx/native-trace/captures/pietious
npm run trace:jit-exits -- pietious --ticks 73 --press 60 --release 63 --mask 0x8000000 --until pietious.room.populate.end
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py report "$D" --site emit_path
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py compare "$D" /pad/naar/kandidaat
```

De [vergelijkingsfixture](../tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua)
gebruikt de recursieve FSM-functie en Pietious' breakablewall-datastructuur.
De referentie voor `pairs` en deze lus is [`recff_xpairs`](../third_party/luajit/src/lj_ffrecord.c)
plus [`rec_isnext` en `rec_itern`](../third_party/luajit/src/lj_record.c).
De eerste legt de juiste iterator vast; de laatste twee bewijzen de gespecialiseerde
triple en houden de iteratie in de trace. De referentie voor het vervolgen van
calls/returns is `rec_func_setup`/`lj_record_ret` in datzelfde bestand: formele
parameters en resultaten worden op de traceslots gezet, met nil-padding of het
werkelijke aantal resultaten bij een open call. Het zijn geen opcode-weigeringscriteria.
Op dezelfde Lua-bron, Cortex-A7, acht warmups en checksum 256, doet BMSX
87.068 van 155.548 gastcycli in de interpreter. Pinned LuaJIT neemt één
trace-exit in de gemeten aanroep: snapshot 13 van trace 2, de vergelijkingsguard
op de **buitenste** lusgrens 128. Geen genomen snapshotexit per `pairs`.
De koppeling komt van de echte [`lj_trace_exit`](../third_party/luajit/src/lj_trace.c)
en de snapshots uit *dezelfde* LuaJIT-run; als meerdere guards een snapshot delen
toont het rapport ze allemaal. Het is geen volledige BLua32-ROM onder LuaJIT.

Lokale bewijsstukken: [productierapport en TSV’s](file:///home/boaz/.cache/bmsx/pietious-tnew-20261205.RTynYo/opcodes/report.md),
[gemeten A/B van brede selectie](file:///home/boaz/.cache/bmsx/pietious-tnew-20261205.RTynYo/op-policy/test-bothwide/comparison.md),
[beide ARM32-uitvoeringen van de FSM-fixture](file:///home/boaz/.cache/bmsx/pietious-tnew-20261205.RTynYo/op-focus/focus.md).
De release-machinecode en disassemblies staan in `op-focus-release-a7/` en
`scope-release-a7/` naast die captures; de ruwe volledige A7-census is `op-arm-census.tsv`.

Validatie van deze wijziging: 32 CTest-eigenaartests in Release met native blokken
aan en de recorderdiagnostiek uit, plus de aparte compilerworkertest. Op A7 onder
QEMU zijn ook de control-, IR-, block-, image-code- en trace-stacktests uitgevoerd.
305 TS-/pariteitstests met de C++-runner ingeschakeld, typecheck van de machine en
vier tests van de rapportage slaagden. De negatieve tests onderscheiden de harde
WIDE-stop van het onderbreekbare HALT en testen het volledige MOV-selectieveld:
256 is gereserveerd, niet Copy (0). Het oorspronkelijke gasttarief, de prefix-PC
en het uitblijven van een destination-write worden ook op foutpaden gecontroleerd.
