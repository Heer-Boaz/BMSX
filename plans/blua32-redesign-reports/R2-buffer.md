# R2 — afronding Buffer en unsigned voorwaarde

**Status: in uitvoering, niet geïntegreerd.** Basis is de gepubliceerde arraycheckpoint `1f42a98aadfe356584a73286bf2356e0d919ad14`. De gebruiker heeft na de gemelde fasegrens opnieuw opdracht gegeven door te gaan. De oorspronkelijke complete R2-scope blijft leidend: Buffer wordt afgemaakt met zijn noodzakelijke unsigned voorwaarde. Er wordt geen tijdelijke i32-lengte gebruikt en Buffer wordt niet uit R2 verwijderd.

## Activeringsgrens

De gewone scalar `u32` wordt volledig geactiveerd voor typed expressies, locals, parameters/resultaten, managed velden en elementen. Het contract omvat unsigned ordening, quotient/remainder, modulo-32-bit rekenwerk, expliciete checked conversies en bitinterpretaties, exacte literalcontext en afwijzing van impliciete signed/unsigned-vermenging of Value-boxing. De bestaande raw-memory storagecodec wordt niet door alleen een typenaam te veranderen unsigned taalgedrag. De overige L1-verplichtingen — algemene signature/effect-enforcement, typed closures/cells en systeemtaalmigratie — zijn geen onderdeel van deze voortzetting.

## Buffercontract

- `buffer<T>` is een ingebouwde nominale managed record, met canonieke naam `buffer<` + concrete elementtypenaam + `>`. Hij gebruikt de bestaande Record-tag 13 en descriptor kind 1; er ontstaat geen nieuwe objectsoort, allocator of GC-route.
- De body is 24 bytes: common header 16, `data:array<T>` op +16 en `length:u32` op +20. De enige edge is de arrayreference op payloadoffset 0. Beide properties zijn voor gewone bronwrites readonly; de resize-intrinsic bewaart hun samenhang.
- `buffer<T>{...}` construeert een positional literal. `buffer<T>(length[,fill])` gebruikt een u32-lengte en dezelfde elementinitialisatie als arrays. Lengtes boven INT_MAX passen niet in de vaste-arrayextent en geven OOM vóór allocatie.
- `buffer.resize(owner,new_length[,fill])` retourneert geen waarden en vervangt altijd de data-array. Owner, lengte en eventuele fill worden eenmaal van links naar rechts geëvalueerd en blijven waar nodig gewone roots.
- De nieuwe array krijgt de eerste `min(old_length,new_length)` elementen uit de oude array. De overige elementen krijgen de expliciete fill of de bestaande type-default. Zonder default of fill is groei INVALID_ARGUMENT; krimp blijft toegestaan. Alle initialisatie gebeurt vóór publicatie, zonder callbacks of GC in private opslag.
- Na veilige arraypublicatie vervangt een gewone gebarrieerde ownerwrite de data-reference en schrijft de nieuwe lengte. Oude aliases behouden hun oude array, vaste extent en inhoud. Een fout vóór de ownerwrite laat de oude buffer intact.
- Elementtoegang gebruikt de bestaande vaste-arrayroute via `owner.data[index]`; de unsigned logische lengte staat in `owner.length`. Er zijn geen verborgen groei, Table-backings of methodedispatch.

## Eigenaars en gates

De integratie-eigenaar `/root` werkt op `redesign/r2-work` aan Buffer, gedeelde constructielowering, productie-integratie en eindacceptatie. `/root/r2_review` beheert unsigned compilersemantiek en lowering; `/root/r2_bios` beheert unsigned firmwarehelpers en guest-admission; `/root/r2_images` beheert de TS/C++-formaten en echte typed unsigned inspectie. Ieder werkt vanaf dezelfde checkpoint in een eigen werkboom. De gedeelde compilerbestanden worden door de integratie-eigenaar samengevoegd.

Nog uit te voeren: unsigned grenswaarden en negatieve brongevallen, Buffer constructor/resize/foutatomiciteit/GC/aliasproeven op O0/O3, metadata/importclosure, native/browser/save/replay en typed inspectie. Daarna volgen de door de gewijzigde productiebron geraakte R2-gates en de vaste performancevergelijking. De eerdere arraymetingen blijven als bewijs van hun precieze bronstand bewaard en gelden niet automatisch voor deze nieuwe kandidaat.
