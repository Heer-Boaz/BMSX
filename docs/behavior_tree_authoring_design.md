# BT-authoring: bronbehoudende Lua-bewerkingen

`STUDIO-BT-CHILD-MOVE-01` bouwt broncommands voor bestaande ordered `children`
en weighted `choices`. De afgewezen **Earlier/Later-knoppen zijn uit de
graph-header verwijderd**; de expliciete commands blijven in de Command
Palette, niet als vervanging voor slepen. `STUDIO-BT-DRAG-REORDER-01` voegt
de fysieke reorder-interactie op dezelfde bronowner toe.
`STUDIO-BT-VISUAL-EDITOR-01` blijft het grotere, nog onvoltooide
authoringcontract. Geen Add/Remove/Connect, property-editor of runtime-observer
in deze twee slices.

`STUDIO-BT-CHILD-REMOVE-01` voegt hieronder de afzonderlijke source-removalgrens
toe. Dit maakt reparent/reconnect nog niet beschikbaar.

`STUDIO-BT-CHILD-DUPLICATE-01` gebruikt vervolgens dezelfde bewezen membership
en de bestaande Lua-insertionowner, zonder een nieuwe graphidentiteit.

[`IDE-LUA-TABLE-FIELD-TRANSFER-01`](lua_table_transfer_design.md) levert daarna
de taalprimitive voor verplaatsing tussen constructors, **zonder** graphcommand
of reconnect-interactie. De huidige source-correspondence vereist dezelfde
parent; verplaatste expressions kunnen andere locals capturen. Beide owners
moeten vóór een parentwissel correct werken, niet door een edge-update worden
omzeild. De syntax-/Undo-/CPU-proeven en resterende gates staan in dat ontwerp.

[`IDE-LUA-RELOCATION-BINDINGS-01`](lua_relocation_bindings_design.md) levert nu
de lexicale analyse op echte bindings, inclusief impliciete `self` en `...`.
Gelijke namen/waarden zijn geen bewijs; een andere scope op zichzelf evenmin
een afwijzingsgrond. Dit activeert nog geen graphcommand: target-ownership,
parentwissel-selectie en de live-Hot-Resume-proef blijven afzonderlijke gates.

[`IDE-EDIT-SELECTION-BOOKMARKS-01`](editor_edit_bookmarks_design.md) levert die
expliciete parentwissel-selectie nu via de bestaande documentgeschiedenis.
Voor/na-bookmarks bevatten echte bronvoorkomenpaden, ook bij gedeelde
initializers, en worden in een verborgen Lens pas bij bronprojectie opgelost.
Geen tweede history of losser overeenkomstenalgoritme. Reconnect-admission,
subtree-foldbeleid en live Hot Resume zijn hiermee niet als gebouwd afgevinkt.

[`STUDIO-BT-TRANSFER-ADMISSION-01`](behavior_tree_transfer_admission_design.md)
levert nu de query op daadwerkelijke bronlijsten: compatibele gedeelde consumers,
children/choices/attachment-rollen, constructorafhankelijkheden en bestaande
lexicale bindings. Zij gebruikt lokale constructorissues, niet inherited
displaywarnings of zichtbare ancestry. Geen nieuw graphcommand; foldbeleid en
de daadwerkelijke callback-installatie blijven vereist vóór reconnect-UI.

## Getoetste productievoorbeelden

- [LimboAI, Move Up/Down](https://github.com/limbonaut/limboai/blob/3f14ea4c26911e8b8e30c6bcdb575fc589a59deb/editor/limbo_ai_editor_plugin.cpp#L660-L719):
  werk op echte siblings en hun parent-owned index; weiger endpoints en maak
  één normale Undo-actie. BMSX bewerkt geen LimboAI/Godot-resources: zijn owner
  is het gedeelde Lua-textmodel. De globale-history-workaround uit die plugin
  wordt niet overgenomen.
- [VS Code, MoveLinesCommand](https://github.com/microsoft/vscode/blob/30e67b4c96266198aed7e9b77c6687ff753106a2/src/vs/editor/contrib/linesOperations/browser/moveLinesCommand.ts#L99-L232):
  verplaats omliggende tekst zodat de geselecteerde tekst zelf behouden blijft.
  Dat principe vervangt onze oude volledige swap-replacement. BMSX gebruikt
  syntaxvelden met lexer-owned trivia, geen regelgebaseerde formatter of
  indentationheuristiek.
- De bestaande [Lua-syntaxowner](lua_source_syntax_design.md) volgt Full Moon
  voor field/separator/trivia. Er komt geen BT-scanner of tweede printer.

## Eigenaars en representaties

| Grens | Contract |
| --- | --- |
| Canonieke bron | Het bestaande resource-owned `EditorTextModel`; Lua blijft compileerbare auteurstekst. |
| Recognizer | Bewaart parsecompleetheid los van descendantresolutie en list-local issues. Geen Lua-executie. |
| Koude graphprojectie | Een zichtbare bewezen listmember verwijst naar de originele constructor, entries en zero-based entryindex. Geen kopie van siblings of runtime-instance-id. |
| Command-admission | Writable, actuele sourcegeneration, complete syntax en een echte eerdere/latere arrayentry. Root, parallelrollen en onbekende membership hebben geen move-target. |
| Expliciete edit | Vertaal de twee echte arrayentries naar hun lexical fieldindices; laat de gedeelde Lua-owner de minimale editbatch maken. |
| Text/history | Twee of drie edits, één Undo-element/content-event. Geselecteerde syntax wordt niet vervangen; bestaande source-correspondence volgt haar. |
| Focus/UI | Source/Details/Children in de action-bar; herordenen via expliciete Command Palette-commands. Graph-control en overige Lens-control binden elk expliciet document-Undo/Redo. Geen parent-commandfallback of globale gameplaytoets. |
| Compiler/cartlib/machine | Ongewijzigd. Cartlib compileert de gewijzigde Lua-order; normal Save/Hot Resume blijft de bestaande install/rebind-route. Geen nieuwe gueststate of C++-representatie. |

Een opaque builder **binnen** een bewezen lijst verhindert de bronbewerking
niet: de actie verplaatst zijn complete callsyntax, zonder het resultaat te
raden. Een onbekende, numeric-keyed, computed-keyed of known-mutated **lijst**
blijft source-only. Recovery-AST is geen complete editsyntax.

Een weighted kaart of verbinding verplaatst de volledige `choice`-entry,
inclusief weight, child en comments. Hun Source-selecties blijven verschillend:
de verbinding wijst op de wrapper-use; de kaart op de child-use. Een gedeelde
const-initializer wordt eenmaal in Lua aangepast en verandert dus al zijn
bronprojecties. Er ontstaat geen privé-subtree per gekozen registratie.

Named metadata telt niet als arraychild. Verplaatsen betekent gewone
source-list insertion: alle andere fields behouden hun onderlinge volgorde,
niet noodzakelijk hun oude absolute index. Daarom levert de bijdrage echte
syntaxfields, niet `entry.index - 1` als gegokte lexical index.

## Selectie en geschiedenis

De geselecteerde fieldbytes blijven staan terwijl het tussenliggende block
naar de andere kant gaat. Source-ranges volgen dezelfde gewone insert/delete-
events als de code-editor, ook wanneer de Lens verborgen is. Dit behoudt de
geselecteerde subtree, haar expanded/collapsed state en de gekozen registratie
door Move, Undo en Redo; er is geen bestemming-index-override of tweede history.
Ook de bestaande Scene Editor gebruikt nu deze eigenaar.

Dit introduceert **geen** universele identiteit voor willekeurig vervangen
bron. Ranges in het verplaatste omringende block worden gewoon ongeldig; oude
folds daarvan worden niet op naam teruggevonden. Na een latere selectie van
zulke ingevoegde tekst mag Undo die selectie verwijderen. Dat is dezelfde
bestaande broncorrespondentieregel, niet een verborgen graph-recoverypad.

## Referentiecontract: slepen en verbindingen

De op Git gecontroleerde aigen-versie is
[`5248d9c`](https://github.com/Heer-Boaz/aigen/tree/5248d9c9a0b3bb1cde45a9088c9427d20d8f1b91).
[`WorkflowCanvas`](https://github.com/Heer-Boaz/aigen/blob/5248d9c9a0b3bb1cde45a9088c9427d20d8f1b91/aigen/workflow_canvas.py#L261-L439)
onderscheidt node-/port-hit, capture, tijdelijke preview en één commit na
een geldige release. Een klik of geannuleerde gesture muteert het document
niet. [`WorkflowEditBuffer`](https://github.com/Heer-Boaz/aigen/blob/5248d9c9a0b3bb1cde45a9088c9427d20d8f1b91/aigen/workflow_edit_buffer.py#L319-L383)
bezit reconnect en zijn Undo-wijziging, niet de renderer.

Dit is het referentiecontract. De reorder-interactie wordt hieronder apart
gebouwd; reconnect/reparent blijft **nog niet gebouwd**:

1. De gedeelde graph-control bezit press/drag/release/cancel en pointercapture.
   De bijdrage levert bewezen source-members en dropdoelen. Geen BT-parser of
   world-mutatie in generieke input/rendercode.
2. Preview en insertion-/poortmarkering zijn viewstate. Tijdens bewegen geen
   Lua-edit, herparse, history-element of autosave. Escape, blur, sluiten en
   een nieuwe sourcegeneration annuleren de gesture.
3. Een expliciete reorder-drop binnen de bewezen lijst doet één gewone
   source-editbatch via de bestaande taalowner. Geen reeks Earlier/Later-
   commands per hover of een delete-plus-recreate van het geselecteerde kind.
4. Nodepositie is niet automatisch uitvoervolgorde. Aigen bewaart layout in
   zijn eigen workflowdocument; dat rechtvaardigt geen editor-coördinaten in
   cartlib/Lua of wijziging van een BT doordat iemand alleen het diagram ordent.
5. Reconnect vereist een eigen bewezen Lua-bronbewerking: nieuwe parent/list,
   gewicht/rol, scope en gedeelde const-initializers moeten hun bestaande
   betekenis behouden. Een zichtbare lijn alleen is geen schrijfbevoegdheid.
   Geen runtimegraph, tweede authored graph of gegokte callbackrelatie.

Bewijs vóór afronding: dezelfde fysieke drop over alle drie backends, geen
dirty state bij klik/cancel/ongeldige drop, één Undo per geldige drop, hidden
source edits en generation-cancel, plus dezelfde source-/scope-oracles als de
keyboardcommands. De autosavefix wordt niet afhankelijk gemaakt van deze
grotere interactieslice.

## Kosten

Warm command-enablement leest uitsluitend behouden pointers, documentversie,
readonly/syntax-capability en twee indexgrenzen: **O(1), geen allocatie**.
Graphprovenance wordt alleen bij bron-/collapse-/fontprojectie opgebouwd;
entries/table zijn bestaande syntaxobjecten. Alleen het expliciete command
zoekt de twee lexical indices en maakt één lossless lexerscan en editbatch.
Er is geen nieuwe cartlib-, CPU-, IRQ-, renderer-device- of worldtick-callsite.

Metingen en reproductie: `tests/conformance/behavior_graph/profile.ts`,
`tests/conformance/lua_source/moves.ts`,
`tests/conformance/runtime_replay/browser.mjs`; artifacts onder
`/tmp/bmsx-bt-move/`. Zie de validatieresultaten hieronder voor de afgebakende
hostkosten, niet een totale Studio-frame- of doelhardwaregarantie.

## `STUDIO-BT-DRAG-REORDER-01`: interactiecontract

De volgende afgebakende stap is dezelfde bronlijst herordenen met slepen,
**niet** het vrij positioneren van nodes of het impliciet wijzigen van hun
parent. Een kaart of verbinding begint een kandidaatgesture; pas na de
gedeelde pointerdrempel ontstaat een drag. De linker-/rechterhelft van een
siblingkaart betekent vóór/na die entry. Een verticale insertionmarkering
maakt de geaccepteerde bestemming zichtbaar. Een drop zonder effectieve
orderwijziging doet niets. Weighted wrappers bewegen als één sourceentry.

De referenties zijn opnieuw op Git gecontroleerd:

- [aigen WorkflowCanvas](https://github.com/Heer-Boaz/aigen/blob/5248d9c9a0b3bb1cde45a9088c9427d20d8f1b91/aigen/workflow_canvas.py#L261-L439):
  gesture en preview zijn tijdelijk; geldige release vraagt één documentedit.
  Zijn opgeslagen nodeposities worden niet als BT-executievolgorde gekopieerd.
- [LimboAI TaskTree](https://github.com/limbonaut/limboai/blob/3f14ea4c26911e8b8e30c6bcdb575fc589a59deb/editor/task_tree.cpp#L358-L515):
  expliciete insertionsector, normaliseren naar de echte parent/index, daarna
  een editverzoek. BMSX ondersteunt in deze stap uitsluitend dezelfde bewezen
  bronlijst; LimboAI's resourcevalidatie en reparenting worden niet overgenomen.
- [VS Code ListView](https://github.com/microsoft/vscode/blob/5644d4912d4671e81dc6894d3b13dc1603e9d9d1/src/vs/base/browser/ui/list/listView.ts#L1330-L1455):
  contribution-owned dropadmission, retained insertionfeedback en het beëindigen
  van de gesture vóór de docconsumer. Randscrollen hoort bij het control.
- [Godot GraphEdit](https://github.com/godotengine/godot/blob/9552dfb6859a1aaba1e570b8e0ef5c599b830f19/scene/gui/graph_edit.cpp#L2002-L2168):
  bewegingsfeedback staat los van het beëindigde moveverzoek.

| Owner | Verantwoordelijkheid |
| --- | --- |
| `input/pointer/buttons` | De bestaande fysieke, niet-geconsumeerde release-edge; `!primaryPressed` is niet voldoende. |
| `PointerCaptureService` | Capture loskoppelen vóór release/cancel-callbacks. Modal, ongeldige pointer, schermverlaten en verloren/geconsumeerde input annuleren, nooit droppen. |
| `WorkbenchGraphControl` | Pressdrempel, vastgehouden press-selectie, capture, pan versus drag, Escape/blur/detach, modelgeneration, hosttijd-gebaseerd randscrollen, wielscrollen met behoud van capture, releasepositie en warme hitcache. |
| Graph drag session | Eén transient bijdrage met bronpayload, retained feedback, actuele admission en een dropconsumer; geen generieke AST- of documentkennis in de control. |
| `behavior_tree_drag` | Concrete sourcegeneration en writable status; dezelfde constructor én dezelfde zichtbare parent-occurrence. Links/rechts normaliseren naar de uiteindelijke arrayrank. Geen drop op geraden verbindingen of dynamische lijstleden. |
| `behavior_tree_edit` | Zet arrayranks om in echte lexical fields en gebruikt de bestaande Lua-table-move-owner. Commands en drag delen deze grens. |
| Graph renderer | Alleen clipped preview en insertionmarkering uit retained geometry; geen bronquery of persistente nodebeweging. |

Tijdens bewegen geen Lua-edits, herparses, history-elementen of autosave.
De drag maakt eenmaal een kleine sessie; stationair buiten de scrollmarges
worden hits en dropadmission niet opnieuw berekend. Sourcewijziging, readonly
worden, graphvervanging, blur, menu en Escape beëindigen de gesture. De
releasepositie wordt nog beoordeeld; een eerder geldig hoverdoel geeft geen
recht om elders te droppen. Een geldige drop is één bestaande texteditbatch,
één content-event en één Undo-element. Er is geen rollback of preview-edit.

Reconnect/reparent, scopeverplaatsing en een eigen canvas-layoutdocument
vallen buiten deze stap. De melding van spontaan dirty worden bij Source
blijft afzonderlijk open zolang die niet gereproduceerd is.

## `STUDIO-BT-CHILD-REMOVE-01`: een authored occurrence verwijderen

De [LimboAI remove-actie](https://github.com/limbonaut/limboai/blob/3f14ea4c26911e8b8e30c6bcdb575fc589a59deb/editor/limbo_ai_editor_plugin.cpp#L822-L855)
bewerkt de echte parent-childrelatie via één documentactie, inclusief de
oorspronkelijke positie voor Undo. Zijn resourceclones en globale-history-hack
horen niet bij onze Lua-owner. [Aigen delete](https://github.com/Heer-Boaz/aigen/blob/5248d9c9a0b3bb1cde45a9088c9427d20d8f1b91/aigen/workflow_edit_buffer.py#L182-L241)
bevestigt dezelfde grens: het document bezit node/verbinding/order en commit;
de canvasrenderer niet. In BMSX is dat document de bestaande Lua-working-copy.

| Owner | Removalcontract |
| --- | --- |
| Graphprojectie | Dezelfde bewezen `BehaviorTreeSourceMember` als reorder. Een kaart en zijn inkomende edge wijzen voor verwijderen op hetzelfde arrayfield; weighted payload is de hele choice-wrapper. |
| Command/focus | `Remove BT Child` in de bestaande palette en `Remove` in de graph-action-bar; Delete uitsluitend bij concrete graphfocus, zonder key-repeat. Writable, actuele generation, complete syntax en proven membership zijn vereist. Root, parallelrollen, attachments en onbekende membership hebben geen target. |
| Lua-source-editowner | `createLuaTableFieldRemovalEdits` verwijdert exact fieldsyntax en eigen separator. Alle exterior comments/whitespace, andere fields en referenced initializers blijven bytegelijk. Geen formatter, lokale scanner of nieuwe deleteprimitive. De expliciete command leest de actuele tokens via de gedeelde parsecache. |
| Text/history | Eén `pushEditOperations`, één content-event en één Undo-element. Geen graphhistory, delete-loop per node of autosave tijdens pointer-hover. |
| Source correspondence | De verwijderde use verliest selectie; een namesake of opvolger erft die niet. De gekozen registratie blijft behouden. Undo herstelt exacte bron, niet de reeds verwijderde selectie/folds. Geen tweede identiteit bovenop source-ranges. |

Een alias verwijderen wist zijn **use**, niet de gedeelde initializer.
Een field verwijderen uit een gedeelde constructor verandert daarentegen
iedere bronprojectie van die constructor; de gekozen registratie krijgt geen
privékopie. Ook een opaque expression kan als compleet sourcefield verwijderd
worden. De host evalueert die expression niet en telt geen runtimeobjecten.

De laatste entry mag worden verwijderd: de constructor blijft bestaan, met
zijn metadata en exterior trivia. Dit is een syntaxedit, geen belofte dat een
willekeurige BT daarna uitvoerbaar is. De live cartlib-owner definieert een lege
sequence als success en een lege selector als failure; randomized composites
vereisen een uitvoerbare keuzelijst. De editor verzint daarvoor geen default
child, guestvalidator of ander runtimegedrag.

Warm enablement leest uitsluitend retained membership, versie, readonly en
focus. Tokens/source worden alleen bij de expliciete verwijderactie opgevraagd.
Machine, compiler, cartlib, wereldtick en C++ blijven ongewijzigd.

## `STUDIO-BT-CHILD-DUPLICATE-01`: een authored occurrence dupliceren

[LimboAI Duplicate](https://github.com/limbonaut/limboai/blob/3f14ea4c26911e8b8e30c6bcdb575fc589a59deb/editor/limbo_ai_editor_plugin.cpp#L773-L799)
plaatst een sibling naast de selectie, commit één documentactie en selecteert
de tweede occurrence. Zijn resourceclone is niet de representatie van onze
Lua-bron. [VS Code CopyLinesCommand](https://github.com/microsoft/vscode/blob/2adb41dd5fd68625317fb612e2d892c60b3a26aa/src/vs/editor/contrib/linesOperations/browser/copyLinesCommand.ts#L59-L71)
levert het passende textmodelpatroon: kopieer vóór de geselecteerde tekst,
behoud die tekst zelf en volg de gewone tracked selection naar de tweede
occurrence. Geen nieuwe insertion-result-id, graphhistory of indexoverride.

| Owner | Duplicatecontract |
| --- | --- |
| Admission | Dezelfde writable/current-generation/complete-syntax/listmembergrens als Remove. Geen root, parallelrol, attachment of gegokte dynamische membership. |
| Lua-source-editowner | Lees het complete field, zonder exterior trivia/separator; `createLuaTableFieldInsertionEdits` voegt het vóór datzelfde lexical field in. Arrayrank is geen lexical index. De bestaande taalowner kiest separator, indentation en newline; geen BT-printer. |
| Betekenis | Een alias-use blijft een alias-use; een inline constructor wordt als bron gekopieerd. Een weighted kaart of verbinding dupliceert de gehele choice-wrapper, inclusief weight en interne comments. Geen hostevaluatie of materialisatie van de initializer. |
| Text/history | Eén `pushEditOperations` en één Undo-element. De geselecteerde bytes blijven staan; normale source-correspondence behoudt de selectie op de tweede occurrence, ook bij hidden Undo/Redo. Haar uitgeklapte takken blijven behouden; de nieuwe eerdere occurrence krijgt gewone initiële viewstate. |
| Focus/UI | Duplicate in de gedeelde graph-action-bar en `Behavior Lens: Duplicate BT Child` in de palette. Ctrl/Cmd+D uitsluitend bij concrete graphfocus, zonder repeat; geen keyhandler in de bijdrage en geen binding in gameplay of tekstvelden. |

Exterior comments blijven bij de behouden fieldsyntax; zij worden niet
gedupliceerd of als nieuwe documentatie geïnterpreteerd. Interne bronbytes,
waaronder grouping, comments, strings en callbacks, blijven exact. Een gedeelde
constructor wordt eenmaal aangepast en verandert dus al zijn bronprojecties;
de gekozen registratie blijft gekozen. Dit garandeert geen tweede runtimeobject
of diepe clone van gedeelde Lua-tabellen.

Alle warme enablement blijft retained O(1), zonder lexing, textcopies of nieuwe
graphprojectie. Alleen de expliciete edit leest fieldsyntax en laat de bestaande
insertionowner eenmaal lexen. Compiler, cartlib, machine en C++ blijven
ongewijzigd. Reparent/reconnect vereist nog scope-/binding- en ownershipbewijs;
deze lokale kopie is daarvoor geen shortcut.
