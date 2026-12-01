# R2 consumerreview en watchcorrectie

Reviewbasis: geïntegreerde kandidaat `95c482d30`, vergeleken met R1 `a764ad10daa1904660784e01639d1b2cbd35d811`. Correctie: `8af867462494e268f6096bd325e4ad091eb309ea`.

## Gesloten concrete bevindingen

1. `ActorWatches.refresh` sloot alleen Tables uit van het hergebruiken van de geselecteerde Details-samenvatting. Een geselecteerde Array- of Record-property leverde daardoor de identitysamenvatting aan een pin, terwijl de aparte watchprojectie payloadwaarden en een observatierevisie levert. De guard omvat nu Table, Record en Array. Selectie en kruisselectie gebruiken zo dezelfde watchsemantiek.
2. `SuspendedValuePresentation` begrensde bij Arrays zowel de entrypresentatie als de expliciete watchobservatie tot acht directe velden. Daardoor bleef een wijziging verderop onzichtbaar, ook met de juiste watchprojectie. Alleen de entrypresentatie gebruikt nu deze limiet. Expliciete watches observeren alle directe flattened velden; de tekstpreview blijft begrensd.

De bestaande Table-watchsemantiek is hiermee ook voor managed arrays expliciet: een afgeronde observatie bezoekt alle directe velden en bewaart de vergelijkingstoestand. Het werk is O(N) in het aantal geobserveerde velden. De gewone lazy inspectorexpansie heeft een afzonderlijk contract: maximaal 128 kinderen per paginaniveau en alleen payloadreads in geopende onderste pagina's. Geen borrowed guest Values worden in nieuwe UI-state bewaard.

## Owning regressies

Twee nieuwe cases in `actor_details.test.ts` gebruiken de bestaande volledige `linkManagedTestSystem`-fixture:

- Een geselecteerde actor met `array<i32>` en een geselecteerde actor met een managed record leveren hun payloadpreview aan de pin.
- Een wijziging van het twaalfde veld geeft `valueChanged`, terwijl de zichtbare tekstpreview gelijk blijft.
- Selectie van een andere actor behoudt de observatie; een volgende ongewijzigde observatie stelt de nieuwe baseline vast.
- Een wijziging binnen de preview en terugselectie van de oorspronkelijke actor behouden de juiste payloadpresentatie.

De gerichte selectie slaagt **2/2**, exitcode 0, totale duur 9,698 seconden. Command, bronhashes en ruwe loghash staan in [watch-validation.json](R2/validation/watch-validation.json).

## Overig gecontroleerd bereik

De read-only review doorliep de R2-bestandsdiff en zocht in de productiebronnen naar bestaande Record-/Table-/Thread-/Closure-dispatches en referencepredicates. De volgende paden zijn inhoudelijk gecontroleerd:

- **Gemeenschappelijke objectopslag:** reserve en publicatie, preflight vóór multiplication, header/TypeId/lengte, fysieke bodycharge en sweep. Bij stride 0 blijft de body 16 bytes; bij niet-nulstride begrenst de RAM-check zowel bodybytes als het mogelijke edgeaantal.
- **GC:** gewone frame-/tuple-/operandroots lopen via de uitgebreide marker. Array14 heeft expliciete admitted- en resumed-dispatch, behoudt de flattened frontiercursor en gebruikt het bestaande black-before-scan-/Changed-/MarkAgain-beleid. Nul edges vermijden de deling; zelfedges zijn gewone managed edges en veroorzaken geen descriptorrecursie in de tracer.
- **Hash en weak retirement:** guest payloadhashing en exacte tag/wordvergelijking, host `stock_table_key`, host dead-keylookup, guest dead-keylookup, weak liveness en retired-keyopslag omvatten Array14. De generieke Table-tracer routeert reference-tags via de gemeenschappelijke marker.
- **Zelfrefererende en zero-stride schemas:** de descriptorgraph volgt alleen inline Struct-edges; managed Array-references onderbreken de inline graph. `ManagedRecords.leafCount` volgt eveneens alleen inline Structs. Array-element-TypeRefs zijn opgenomen in importclosure en descriptorretention.
- **Debug en geschiedenis:** arraykind/-lengte in suspended inspection, snapshots, faultpaden, eventpresentatie en completion; begrensde snapshot-/entrypreviews; echte veldpaden; stop-scoped inspectionhandles. Paginagroepen hebben geen managed identiteit en ancestorcycli blijven gekoppeld aan echte waarderijen.
- **Geheugenwaarneming:** de meetobserver berekent Array-bodies uit lengte en descriptorstride en registreert scalar-arrayobjectbezoeken afzonderlijk van descriptor-edgewerk.

Binnen dit bereik bleef na de watchcorrectie geen aanvullende concrete blocker over. Dit is een gerichte bronreview en twee owning regressies; compilerbrede, native/browser-, product- en prestatieacceptatie behoren tot de afzonderlijke R2-validatieregistraties.
