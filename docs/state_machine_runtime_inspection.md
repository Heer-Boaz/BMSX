# FSM: gerichte inspectie van de geladen state

Datum: 2026-09-13. D2-vervolg op `ddf3fe2f5`.

Vervolg: de [geladen catalogus](behavior_definition_catalog.md) leest inmiddels
ook gepubliceerde FSM-definities zonder machines/actors. Dezelfde property-
en hiërarchieowners bedienen beide doelen; instancestate blijft afzonderlijk.

## Vooraf getoetste productievoorbeelden

- [Godot AnimationNodeStateMachinePlayback][playback] bezit `current`, `playing`
  en instancevoortgang afzonderlijk van de AnimationNodeStateMachine-resource.
  De [editor][editor] leest de gekozen playback, niet een veronderstelde
  uitvoer uit de getekende bron. BMSX heeft geen gelijkwaardige `playing`-flag
  op iedere state: `current_id` is ook in inactieve takken bewaard.
- [VS Code VariablesView][variables] vraagt scopes op voor het gekozen
  stackframe en behoudt de projectie. BMSX kiest eerst een FSM-instance en
  leest alleen daarna zijn hiërarchie en de gekozen state's properties.
- [LimboAI LimboDebugger][limbo] onderscheidt de instancekeuze van de
  getrackte instance en laat de vorige tracking los. BMSX hergebruikt de
  bestaande suspended-guest-lifetime; geen nieuw debugregister of updatehook.
- [VS Code List.reveal][reveal] gebruikt de hele rijhoogte en behandelt een
  te grote rij afzonderlijk. De screenshotproef vond dat de BMSX-inspector
  alleen de labelhoogte revealde en daardoor een gekozen waarde buiten beeld
  kon laten. Hij geeft nu de volledige rij aan de **bestaande** scrollbar;
  die bezit al minimal-scroll en lead-alignment voor oversized items.
- [VS Code ScrollbarState][scrollbar] scheidt de scrollrange/ratio van
  afgeronde thumbgeometrie. De gepaarde screenshots vonden één logische
  thumb-randpixel verschil door fractionele BMSX-schermcoördinaten. De
  gedeelde scrollbar produceert nu integer thumbbounds. Capture bewaart de
  begin-pointer en scrollpositie en past de pointerdelta toe, zoals
  [VS Code AbstractScrollbar][scrollbar-drag]. De continue scrollpositie wordt
  niet terugberekend uit een afgeronde thumb. Daardoor verandert een
  muisklik zonder beweging de positie exact niet, ook bij negatieve ranges.
  Geen renderer-specifieke correctie of afronding van guestwoorden.

Dit zijn afgeleide ownershipkeuzes, geen nieuw cartlib-protocol. De code is
daadwerkelijk gelezen; Godot is hier een animatie-FSM-referentie, niet een
algemene Lua-FSM-interpreter.

## Live owners en afbakening

- `runtime_components.ts` leest de `_components`-lijst van elk toegelaten
  World-object en selecteert `fsm_component`-instances via de metatable-keten;
  ActionEffects gebruikt dezelfde reader.
- `fsm_component._machines` bevat werkelijk gebonden machines, ook meerdere
  per actor; `machine.definition.id` is hun naam. De eerste kiezer leest
  uitsluitend deze roots.
- `state.states` en `state.state_ids` bevatten de bestaande runtimehiërarchie.
  De tweede kiezer loopt alleen de gekozen machine. Zijn labels gebruiken de
  echte `state.id`; de identiteit blijft de geleende tabel, niet die tekst.
- De inspector leest **`selected_state.definition`**. Tijdens rebind kan de
  root al de nieuwe definitie hebben terwijl een kind nog naar de oude wijst.
  `root.definition.states` is dan niet de definitie van dat runtimekind.
- `state.data` is mutable instancestate; `definition.data` zijn geladen defaults.
  Rebind laat bestaande data staan. Beide krijgen een eigen inspectierij.
- `state.current_id` is een bewaarde kindselectie, geen bewijs dat deze tak of
  actor draait. Component-start/enabled en current worden afzonderlijk getoond;
  de host voert `is_active`, guards, updates of andere getters niet uit.
- `compile_definition_transitions` wist `handler.source` en
  `input_event_handlers`. Het overblijvende plan is geen oorspronkelijke
  Lua-expressie. Event-/inputtargets worden expliciet als gecompileerde waarden
  getoond, zonder path-decompiler, auteurspijl of gesuggereerde bestemming.
- Behouden callbacks gebruiken de bestaande instruction-bus-/debugsymbolreader
  en exacte geïnstalleerde bronbytes. Scalars en plan-tabellen krijgen geen
  verzonnen source-/write-target. De huidige bronlens blijft apart bewerkbaar.

## UI, lifetime en kosten

De bestaande FSM-lens krijgt **Live**, ook bereikbaar via het nodecontextmenu
en `State Machine: Inspect Runtime Instance`. De gedeelde QuickInput verzorgt
instance- en statekeuze; de bestaande property inspector verzorgt lezen,
scrollen, callback-Source en sluiten. Geen nieuw persistent editorinput,
extra tab, graphdatabase of tweede working copy.
Wanneer inspector of sourcereview de graph vervangt, tekent de pane ook niet
diens oude bronselectie in de footer. Een geladen default krijgt dus niet
alsnog de regel van de onderliggende, nooit uitgevoerde registratie als status.

Beide kiezers lenen alleen zolang hun suspended read geldig is. Continue,
Hot Resume, editor-deactivation en restore sluiten de read via de bestaande
`SuspendedGuestSession`. De inspector bewaart daarna alleen tekst en exacte
callback-navigatiemetadata; een bronedit verandert niet de runtimewaarden.

Er wordt geen machine-, compiler-, C++- of cartlib-code gewijzigd. Alle
registratie-, rebind-, transition-, frame-evaluator- en GC-paden blijven gelijk.
Hostwerk: eenmaal de roots in de bestaande componentindex; daarna eenmaal de
geselecteerde machinehiërarchie; daarna alleen de gekozen state's velden.
Paint/scroll consumeren behouden rijen, niet guesttabellen. Geen hele heapscan,
per-actor definitiekopie, nieuwe gastallocatie, per-frame query of callbackcall.

Dit sluit niet de volledige definitiecatalogus (ook zonder instances),
allocation-/registratieherkomst, live mutatie of BT-topologieopname. Het legt
evenmin een runtimehighlight over een authored graph zonder correspondentie.
