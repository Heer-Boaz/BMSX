# BT-opname: programma-identiteit en voltooide bindingen

Datum: 2026-09-13. Vervolg op de [loweringproef](behavior_tree_compilation_observation.md)
en [selectieve tracecodegeneratie](lua_trace_selection.md).

## Ownerbesluit vóór de wijziging

LLVMs [JITEventListener][llvm] meldt concrete geproduceerde objecten en heeft
een aparte vrijgavelifetime. Lua 5.4.8 implementeert [zwakke sleutelassociaties
als ephemerons][lua]: een waarde houdt haar eigen zwakke sleutel niet alsnog
in leven. Beide mechanismen zijn daadwerkelijk gelezen. BMSX heeft deze
GC-semantiek al in beide CPUs; geen nieuwe debug-rootregistratie is nodig.

De bestaande expliciete `cartlib/testing`-opname krijgt:

- `programs[compiled_program]`: één opname per werkelijk voltooid programma,
  met zwakke sleutels. Geen catalogus op id-string, callbacktuple of bronpad.
- `completed_bindings[component]`: het programma van de **laatst volledig
  uitgevoerde** `rebind_program`, eveneens met zwakke sleutels. Per component
  één programmareferentie, geen nodekopie en geen tickobservatie.
- Geen sterke `latest`-latch meer. Een geregistreerd programma of geobserveerde
  component houdt de betreffende opname bereikbaar; vervangen, ongebruikte
  programma's en verdwenen components mogen door de gewone GC verdwijnen.

De producer meldt `bt.bind.complete` pas na de laatste bestaande rebind-write,
in `bt_component:rebind_program`. Compileren, registrypublicatie en het binden
van iedere actor blijven afzonderlijke feiten. De guest-VM bewaart alle
associaties als gewone tabellen; haar normale save-state herstelt de sleutels,
waarden en gedeelde referenties samen.

## Geen verzonnen atomair rebindcontract

Een completion-event zegt **niet** dat een latere rebind nog niet begonnen is.
Tijdens abort, halverwege nieuwe veldwrites of na een afgebroken rebind blijft
dit de laatst voltooide binding, niet een gegarandeerd coherent huidig
execution-memorymodel. De bestaande instance-inspector leest die werkelijke
velden al afzonderlijk. Deze opname mag dat niet vervangen door een oud
programma of door het nieuwst geregistreerde programma met dezelfde id.

Er komt daarom geen `pending`-map met handmatige begin/end-tellers: geneste
callbacks en een afgebroken Lua-call maken dat niet automatisch een betrouwbare
call-lifetime. Geen `pcall`/rollback rond rebind en geen nieuwe guesttransactie
voor observatie. De uiteindelijke live graph moet haar coherente stop-/
execution-grens nog bewijzen; deze slice presenteert alleen completionfeiten.

## Callsite- en representatiegrens

| Grens | Representatie / kosten |
| --- | --- |
| `program.compile` / `compile_node` | Bestaande drie koude compiletraces en nodefeiten. |
| `bt_component:rebind_program` | Eén nieuwe statement-only trace na de bestaande writes. Bij erasure geen code, constants of captures. |
| BT evaluate, service requests, FSM/AE ticks | Ongewijzigd; geen lookup of allocatie toegevoegd. |
| Sleutels en waarden | Gewone Lua-tabellen / programmaobjecten; TS `Value`/`Table` en C++ `Value`/`Table` blijven hun bestaande representatie houden. |
| GC / CPU-restore | Bestaande zwakke-tabellen- en snapshotowners, geen gewijzigde runtimecode. |

Dit blijft een expliciet toegelaten testlib-waarnemer, niet automatisch
opgeslagen Studio-data. Opname vóór de eerste compilatie, late attach,
compacte productopslag, allocation-/bronmapping en live graphcoherentie
blijven afzonderlijke productgates. Detach stopt toekomstige waarneming; de
afgekoppelde recorder bevat historische completionfeiten, geen live bindingen.
