# BT-instance-inspectie zonder gereconstrueerde auteurstopologie

Datum: 2026-09-13. Owneraudit op `bc0fc8735`.

## Referentie en keuze

Daadwerkelijk gelezen productiebron, LimboAI op
`3f14ea4c26911e8b8e30c6bcdb575fc589a59deb`:

- [LimboDebugger::_track_tree / _untrack_tree][tracking] selecteert een concrete
  instance; `_on_bt_instance_updated` observeert uitsluitend die selectie.
- [Blackboard::_get / _get_property_list][blackboard] presenteert de opgeslagen
  variabelen van het gekozen blackboard, niet de defaults van een bronasset.
- [BehaviorTreeData::serialize][topology] leest behouden taskobjecten met hun
  eigen identiteit, kinderen en status. Dat is **niet** de BMSX-representatie.

Overgenomen: instancekeuze, eigen blackboardwaarden en een begrensde leesduur.
Niet overgenomen: taskboomklonen, runtime-signalen/serialisatie per update,
reflectie-getters, guards of een nieuwe debuggerregistry in cartlib. BMSX heeft
al een type-index, een stilgezette guest en een retained property inspector.

Voor het onderscheid tussen rij-identiteit en watch-target is ook
[VS Code `debugModel.ts`][watch-identity] gelezen: dubbele variabelen krijgen een
unieke display-identiteit, terwijl `evaluateName`/de watch-expressie de logische
locatie aanwijst. BMSX neemt geen expressie-evaluatie over; de cartlib-layout
levert de bestaande semantische sleutel zonder gastcode uit te voeren.

## Live owners en contract

- `cartlib/behaviour_tree/library.lua` compileert en publiceert programma's.
  `node_program.lua` laat lege/single-child composites verdwijnen; dezelfde
  authored tabel kan op twee plaatsen verschillende uitvoeringsslots krijgen.
- `bt_component.lua` kopieert evaluator/operand/reset uit het programma en
  bezit zelf execution memory, actieve services en het blackboard. Een gelijke
  `tree_id` bewijst niet dat een component al aan de nieuwste registratie hangt.
- `blackboard.lua` bewaart op de instance de eigen `_layout` en `_values`.
  `keys` geeft de namen, ook van slots met `nil`; herregistratie remapt waarden
  op naam. Pins volgen die semantische sleutel via de eigen `slots_by_key`,
  niet het vorige slotnummer. Bij dubbele namen wint daar de laatste declaratie;
  eerdere slots blijven afzonderlijke inspectierijen zonder pinactie. Niet
  indexeren via de nieuwste programmacatalogus of via de bron.
- Een debugger mag midden in rebind stoppen. Inspectie leest dan de werkelijk
  opgeslagen velden, niet een veronderstelde atomische toestand na de call.
  `nil` layout/storage tijdens eerste binding is zichtbaar als zodanig; geen
  vervanging door defaults, een lege tabel of een oude layout.
- `registry.lua` levert uitsluitend de bestaande BT-componentbucket. Geen
  heapscan, bronquery, callbackaanroep of andere interpretatie op de host.

De BT-graph krijgt dezelfde **Live**-route als de FSM. De gedeelde kiezer
onderscheidt component en owner bij gelijke boom-id. De bestaande inspector
toont eerst de eigen blackboardwaarden, daarna scheduling, ruwe execution
memory en daadwerkelijke calltargets. Een slot wordt niet als node aangeduid.
Alleen bestaande closure-symbolen leveren Source; scalarwaarden worden geen
schrijfplek en de gekozen authored registratie wordt geen runtimebewijs.

`SuspendedGuestSession` beëindigt de picker-/inspectorduur vóór uitvoering en
bij restore. Paint en scroll gebruiken uitsluitend vooraf gemaakte hostrows.
Geen gastgegevens worden in een editorinput opgeslagen. Inspectie voegt geen
cartlib-, CPU-, C++-, snapshot- of tick-pad toe. De echte rebindproef vond wel
de hieronder beschreven fout in de bestaande BT-compilatie.

## Gevonden compilerfout: absent reset is geen callback

De eerste echte Studio-run stopte tijdens Hot Resume met `CALL r2(false)` in
`bt_component.abort`. `compile_children` gebruikt `false` om ontbrekende
resetters in zijn dichte interne lijst te markeren. Single-child sequence en
selector retourneerden dat lijstitem rechtstreeks als de publieke, optionele
reset-callback. `abort` verwacht terecht een callback of `nil`.

De fold gebeurt nu vóór de child-list-builder: nul kinderen retourneert de
bestaande constante evaluator; één kind retourneert direct `compile_node`.
Geen omzetting/check in `abort`, geen runtime-wrapper. Dit vermijdt tevens de
vier tijdelijke childlijsten voor de gevallen die geen lijst nodig hebben.
Execution-indexadmission en de latere services/decorators blijven op hun eigen
compilegrens. De evaluatie-/abort-/rebindconsumers veranderen niet.

Referentie voor het simplificatieprincipe: LLVM's
[InstCombinerImpl::visitPHINode][fold] vervangt een gesimplificeerde instructie
door haar semantische waarde. Dat is geen BT-implementatie; de concrete
callback-/lijstrepresentatie wordt door de bovenstaande BMSX-owner bepaald.
O0/O3-proeven voeren lege/nested single-child sequences/selectors, stop/start,
herregistratie en een werkelijk actieve abort-callback uit met de echte cartlib.
