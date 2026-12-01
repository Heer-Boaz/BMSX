# R2 lazy array-expansie

Basis: `4fe20e1e9`. Broncommit: `a68647e3bcb54756339e5e881a56bf74ce55560b`. Branch: `redesign/r2-array-inspection`.

## Gedrag en eigenaarschap

De debugger-variabelenboom en de runtime-eigenschappen van Behavior Lens gebruiken geneste bereikgroepen met maximaal 128 kinderen per niveau. Een geopende array toont eerst alleen de benodigde bereikgroepen. Een geopende onderste pagina leest rechtstreeks maximaal 128 flattened velden via de bestaande descriptorreader. Inline structs behouden hun echte veldpaden; de groepen tellen velden, zodat ook een inline element met meerdere leaves binnen de paginagrens valt.

`ManagedRecords.fieldCount` berekent het aantal velden uit immutable descriptors en de arrayheader zonder payloadwaarden te lezen. De gedeelde `value_pages`-helper bepaalt alleen de bereikgrootte en de UI-labels. Een paginarij bewaart zijn numerieke bereik en expansiestaat. Alleen echte waarderijen hebben een guesttag en referentie-identiteit. De semantische veldpaden slaan de visuele paginagroepen over, zodat afzonderlijke aliassen eigen rijen houden en ancestorcycli de oorspronkelijke managed identiteit herkennen.

Bij iedere refresh worden de velden van geopende onderste pagina's opnieuw gelezen. Gesloten pagina's veroorzaken geen payloadreads. De debugger behoudt zijn bestaande begrensde rootpreview. Reeds gemaakte bereiklabels en rijen worden bij ongewijzigde ranges hergebruikt. UI-state bewaart geen borrowed guest Values.

## Direct gemeten leeswerk

Elke proef gebruikt een echte managed descriptor, een echte RAM-array met 65.536 elementen en de concrete UI-eigenaar. De lezer registreert de werkelijke `readRamRecordWord`-adressen in de arraypayload. De laatste pagina springt voorbij alle weggelaten middenelementen.

| Array | Flattened velden | Zichtbare velden laatste pagina | Debugger payloadwoorden | Behavior Lens payloadwoorden |
| --- | ---: | ---: | ---: | ---: |
| `array<i32>` | 65.536 | 128 | 131, waarvan 3 preview | 128 |
| `array<schema.chunk>` met i32, nullable record en Value | 196.608 | 128 | 175, waarvan 4 preview | 171 |

Het maken van groepen en het openen van een tussenpagina leest in Behavior Lens nul payloadwoorden. De debugger leest dan alleen zijn bestaande preview. Empty arrays en een zero-stride array met lengte `0x7fffffff` hebben nul veldkinderen en nul payloadreads.

## Validatie

- `managed_array_expansion.test.ts`: **7/7** geslaagd. Beide UI-eigenaars zijn gecontroleerd op maximale fanout, directe late pagina's, hergebruik van zichtbare rijen, mutaties tijdens geopende en gesloten pagina's, onafhankelijke aliassen, ancestorcycli, semantische veldpaden, lege arrays en zero-stride arrays.
- `managed_array_inspection.test.ts`: **6/6** geslaagd; de bestaande inspectie-, snapshot- en presentatieregistratie blijft geldig.
- `managed_array_typecheck.mjs`: **0 ownerdiagnostics in 19 files**. De drie geïmporteerde unused-symbol-diagnostics blijven afzonderlijk zichtbaar in `ide/testing/execution.ts`, `ide/testing/play_fixture.ts` en `ide/workbench/contrib/aem/editor_pane.ts`; de gate claimt geen schone volledige IDE-typecheck.
- `runtime_properties.test.ts`: **3/9**, zowel op de schone basis `4fe20e1e9` als op de kandidaat. Dezelfde zes cases stoppen al bij hun compilerfixture, omdat die global/table-operaties zonder gekoppelde BIOS-entry compileert. Deze zes worden als falend geregistreerd en leveren geen geslaagd UI-regressiebewijs.

De bronhashes, commands, exitcodes en hashes van de ruwe logs staan in [array-inspection-validation.json](R2/validation/array-inspection-validation.json). Alle testcommands gebruiken de bestaande npm-runner met de werkelijke 8-GiB-cgroupcap. De namespace-wrapper maakt deze bestaande cap zichtbaar.

Deze component is klaar voor integratie; de gezamenlijke R2-productacceptatie en publicatie worden in het hoofdrapport geregistreerd.
