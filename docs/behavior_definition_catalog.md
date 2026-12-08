# Geladen behavior-definities zonder actor

Datum: 2026-09-13. Baseline: `e533150e6`. D2-vervolg.

## Vooraf gelezen referenties

- [Lua 5.4.8 `aux_upvalue` / `lua_getupvalue`][lua] leest de daadwerkelijke
  capturecel van een closure. De closure hoeft niet op de actieve stack te
  staan; de debugger voert haar niet uit. BMSX leest zijn eigen open/gesloten
  upvalue-representatie en bestaande geïnstalleerde capturesymbolen.
- [LLDB's libstdc++ synthetic provider][lldb] projecteert de bestaande
  library-opslag, bijvoorbeeld `_M_impl`; geen extra library-register alleen
  voor de debugger. BMSX' cartlib-kennis blijft in de Behavior Lens-bijdrage.
  Wij kopiëren geen exception-fallbacks of ondersteuning voor oude layouts.
- [VS Code VariablesView][vscode] scheidt scopes, geselecteerde waarden en
  projectielifetime. De bestaande QuickInput/property inspector en suspended
  guest-lifetime blijven onze UI-owners; geen nieuwe graphdatabase.

Dit is een BMSX-afleiding, niet een gekopieerd protocol of een tweede Lua-VM.

## Live owners en read-contract

`actioneffect_component.lua` en `fsm_component.lua` bezitten elk al
`definitions_by_id`, vastgehouden door hun geëxporteerde `set_definition`.
Registratie publiceert daarin **vóór** de bestaande instances rebind uitvoeren.
Een catalogus kan dus al een nieuwe definitie tonen terwijl een geselecteerde
instance nog de oude bezit. De bestaande instance-inspectie blijft apart.

De generieke toolingreader koppelt een echte closure aan zijn actuele
instruction-busmapping en geïnstalleerde capturesymbolen. De gevraagde local
wordt gekwalificeerd door haar defining modulefunctie, niet door een globale
zoekactie op alleen de naam. Geen vaste upvalue-index, hardcoded compiler-id,
heapscan, closure-decompiler of evaluatie van `set_definition`.
Hot Resume kan oude captureslots behouden; een ambigue naam kiest daarom
niet zomaar de eerste binding. Ontbrekende/verwijderde bindings worden evenmin
met een gelijknamige factorylocal of een vroeger bronbereik ingevuld.
Niet geladen/geïnitialiseerde exports en ontbrekende debuglocaties blijven
onderscheiden van een geldige lege registry. Onopgeslagen bron verandert de
gelezen heap niet; callback-Source vereist zoals eerder exacte bronbytes.

De bijdrage leest uitsluitend de twee bestaande registries. Zij selecteert
een concrete gepubliceerde definitie, ook zonder component/actor; bij FSM's
volgt een keuze uit die geladen definitiehiërarchie. De propertypresentatie
wordt gedeeld met instance-inspectie, maar verzint geen actor/current/data.
Een registratie-id is een lookupkey, geen identiteit van een bronoccurrence.
Een callbackbron bewijst niet waar de omvattende definitie is aangemaakt.

Bediening vanuit een FSM-/ActionEffect-bronlens: **Behavior Lens: Inspect
Registered Definitions** in de command palette of **Registered Definitions**
in het node-/propertycontextmenu. De bestaande **Live**-actie blijft direct
instance-inspectie. Er komen geen extra toolbarbuttons of mode-switches bij.
Dit is nog geen globale actorbrowser of BT-definitiecatalogus.

Zoals een library-formatter kent deze bijdrage de concrete cartlib-opslag:
`set_definition` houdt `definitions_by_id` vast. Een wijziging van die owner
vereist een wijziging van deze bijdrage, niet van CPU, parser, graphcontrol of
working-copy. Dit pretendeert geen automatische ontdekking van willekeurige
vervangende cartlib-implementaties. Een werkende module-export zonder de
bijbehorende capturelocatie wordt niet als een geldige lege catalogus getoond.

Geen cartlib-/compilerwijzigingen, nieuwe catalogustabel, serialisatieveld,
registratieteller, guest-debughook of extra instructies per gameplaytick.
De enige native uitbreiding is de generieke, read-only CPU-debuggerread.

## TS/C++-representatie vóór de diff

| Gegeven | TS | C++ | Owner |
| --- | --- | --- | --- |
| Closure | `Closure` | `const Closure*` | CPU; geen geboortesocket. |
| Capture-index | `number` (bestaande integer index) | `int` | Geïnstalleerde upvaluebindings; geen cartlib-slotnummer. |
| Open cel | `frame.registers.get(index)` | `frame->registers[index]` | Huidige frame, niet de gesloten backupwaarde. |
| Gesloten cel | `materializeValue(tag, scalar, reference)` | `Value` | Bestaande value-representatie, geen JS-shapeclassificatie. |
| Debugread | `readClosureUpvalue` | `readClosureUpvalue` | Zelfde contract; `readFrameUpvalue` gebruikt deze read ook. |

Concrete callsites: de bestaande `readFrameUpvalue`-consumenten zijn
`ide/runtime/fault_state.ts` en `ide/runtime/lua_inspection.ts`; de nieuwe
closure-read loopt via `SuspendedGuestSession` naar de catalogusreader.
De C++ `readUpvalue`-datapath wordt ook door `GETUPVAL` in `cpu_dispatch.inl`
gebruikt; alleen zijn const-kwalificatie verandert, niet de instructieoperatie.
TS' `GETUPVAL`, capture-open/close/write, GC, snapshot/restore, FSM-register/
rebind/frame-evaluators en ActionEffect-trigger/periodic blijven ongewijzigd.
Geen continue CPU execution hook. Hostselectie bouwt retained rijen; paint
en scroll lezen geen captures of registries opnieuw.
