# R2 — Buffer en de concrete unsigned voorwaarde

**Status: volledige Buffer/u32-voorziening geïmplementeerd en geaccepteerd als onderdeel van R2. Owning gates, verse productieacceptatie en de aanvullende 75/75-Buffercontrole zijn geslaagd.**

De voortzetting bouwt op arraycheckpoint `1f42a98aadfe356584a73286bf2356e0d919ad14`. Na de gemelde activeringsgrens heeft de gebruiker opnieuw opdracht gegeven de oorspronkelijke complete R2 uit te voeren. Op integratiestand `534af7902` bevat `redesign/r2-work` de ingebouwde Buffer plus de benodigde concrete u32-semantiek. Er is geen tijdelijke i32-lengte of uitgestelde Buffer-API. De definitieve integratie en remote commit/tree worden bij de gezamenlijke R2-oplevering vastgelegd.

## Actieve unsigned grens

`u32` is actief voor typed expressies, locals, parameters/resultaten, captures, managed velden en elementen. Het contract omvat unsigned ordening, quotient/remainder, modulo-32-bit rekenwerk, expliciete checked conversies en bitinterpretaties, exacte decimale/hexadecimale literals in bekende typecontexten en afwijzing van impliciete signed/unsigned-vermenging. `/` en `^` leveren f32 na unsigned nearest-even conversie. De shiftcount is i32; negatieve counts draaien de richting om en absolute counts vanaf 32 geven nul.

`i32(x)` en `u32(x)` controleren het bereik; een f32-input moet eindig en integraal zijn. `f32(x)` rondt naar binary32. `i32.bits(x)` en `u32.bits(x)` herinterpreteren concrete integerwoorden; `f32.bits` en `f32.from_bits` behouden alle bits, inclusief signed zero en NaN-payload. Bekende literalcontexten bewaren de oorspronkelijke spelling vóór eventuele legacy floatafronding.

De bestaande raw `*u32`-opslagcodec en de defaultcodec van ongetypeerde literals blijven ongewijzigd. Een raw loaded woord krijgt unsigned taalgedrag alleen via expliciete conversie of bitinterpretatie. Er is geen U32-ValueTag, impliciete boxing/unboxing of dynamische signednessfallback. Een functie met unsigned parameters/resultaten mag niet door een Value/Table/global/unknown-callgrens worden gewist. Gewone captures blijven geldig binnen de bestaande closure/upvalue-ABI, met unsigned source-/SSA-feiten en typed observatiemetadata.

Numeric `for` houdt zijn bestaande signed controls; unsigned loops gebruiken expliciete vergelijkingen. De overige L1-verplichtingen — algemene signature/effect-enforcement, typed callable/cell-layouts, managed `word`/`addr`, systeemtaalmigratie en algemene literaldefaultmigratie — zijn niet gestart. De [compilercomponent](R2-u32-compiler.md) beschrijft de precieze positieve en negatieve brongevallen.

## Definitief Buffercontract

- `buffer<T>` is een ingebouwde nominale managed Record, met canonieke naam `buffer<` plus de concrete elementtypenaam plus `>`. Hij gebruikt de bestaande Record-tag 13 en descriptor kind 1; er ontstaat geen nieuwe objectsoort, allocator of GC-route.
- De body is 24 bytes: common header 16, `data:array<T>` op +16 en `length:u32` op +20. De enige edge is de Array14-reference op payloadoffset 0. Beide properties zijn voor gewone bronwrites readonly; de resize-intrinsic bewaart hun samenhang.
- `buffer<T>{...}` construeert een positional literal. `buffer<T>(length[,fill])` gebruikt een u32-lengte en dezelfde elementinitialisatie als arrays. Lengtes boven INT_MAX passen niet in de vaste-arrayextent en geven OOM vóór allocatie; een onhaalbare totale bodycharge faalt eveneens vóór private reserve.
- `buffer.resize(owner,new_length[,fill])` retourneert geen waarden en vervangt altijd de data-array, ook bij gelijke lengte of krimp. Owner, lengte en eventuele fill worden eenmaal van links naar rechts geëvalueerd en blijven waar nodig gewone roots.
- Na de argumentevaluatie leest resize de actuele backing en lengte. Een argument mag dezelfde Buffer via een nested resize hebben gewijzigd. De nieuwe array krijgt de eerste `min(old_length,new_length)` elementen van die actuele array. Value-pairs en inline structs behouden hun volledige payload- en referencebetekenis.
- De tail krijgt de expliciete fill of de bestaande type-default. Zonder default of fill is groei INVALID_ARGUMENT; krimp blijft toegestaan. Alle private initialisatie is voltooid vóór publicatie, zonder callbacks, faults, poll of GC in private opslag.
- Na veilige arraypublicatie vervangt een gewone gebarrieerde ownerwrite de data-reference en schrijft de nieuwe lengte. Oude aliases behouden hun oude array, vaste extent en inhoud. Een fout vóór de ownerwrite laat de gepubliceerde Buffer door deze resize ongemoeid; reeds geëvalueerde argumentbijwerkingen blijven zichtbaar.
- Elementtoegang gebruikt de bestaande vaste-arrayroute via `owner.data[index]`; de unsigned logische lengte staat in `owner.length`. Er zijn geen verborgen groei, Table-backings of methodedispatch.

Voorbeeld van het actuele broncontract:

```lua
local samples = buffer<u32>{0, 4294967295}
local old_data = samples.data
buffer.resize(samples, 3, u32(7))
-- samples.length is u32(3); samples.data[3] is u32(7).
-- old_data blijft dezelfde array met lengte 2 en de oorspronkelijke inhoud.
```

De aangewezen echte `runtime_bench`-consumers blijven vaste arrays: `row.history`, `simulation.state.rows` en `actor_ids`. Hun per-reset extent verlangt geen impliciete containergroei. De afzonderlijke ingebouwde Buffervoorziening is volledig onderdeel van R2 en is door echte compiler/runtime-/GC-/image-/observerproeven gedekt.

## Eén keten voor constructie, GC en inspectie

`kernel/managed_object` blijft de gezamenlijke reserve/publicatie-eigenaar voor Record en Array. Bufferconstructie en resize hergebruiken de private array-initialisatie, transitive registerpreflight en gewone strong-ownerbarrier. De collector traceert de Buffer als een Record met één arrayedge; de backingarray gebruikt dezelfde begrensde elementtracing als alle andere arrays. Er is geen rootbijzonderheid voor Buffer of unsigned woorden.

Unsigned deling bindt rechtstreeks aan `kernel/word_arithmetic:internal.divide_word`. `kernel/word_unsigned` bezit remainder en checked/nearest-even floatconversies. Alle helpers hebben één raw-wordresultaat en alloceren geen objects. De gast-, TS- en C++-metadatavalidators accepteren TypeRef3 als niet-nullable vier-byte scalar zonder edges en controleren dezelfde canonieke `array<u32>`- en Bufferbeschrijving.

Inspectie gebruikt voor bewezen unsigned opslag een typed unsigned observatie, geen guest Value. De gewone Recordreader leest `data` en `length`, waarna lazy arraypagina's dezelfde identiteits-/aliasregels volgen. Debuglocals, parameters, gesloten captures, sourcehover, event-/foutsnapshots, native saves en replay behouden de volle unsigned bits. Herstelde machine-state beëindigt bestaande borrowed observatietokens volgens de bestaande lifetime-owner; nieuwe inspectie leest het herstelde geheugen opnieuw.

## Afgeronde owning gates

Alle onderstaande runs gebruiken de bestaande npm-runner met de echte 8-GiB-cgroupcap. De selecties overlappen en hun aantallen zijn geen optelbare totaalacceptatie.

| Selectie | Resultaat | Bewijs |
| --- | ---: | --- |
| Buffer source/values/faults en record-/array-/Buffer-preflight, O0/O3 | 27/27, exit 0 | [Finale integratielog](R2/validation/final-integration/buffers-final.log) |
| Unsigned compiler/source/execution plus record-/arrayregressies | 190/190, exit 0 | [Compilerregistratie](R2/validation/u32-compiler/validation.json) |
| Geïntegreerde BIOS admission/import/GC/roots/unsigned helpers | 258/258, exit 0 | [BIOS-regressielog](R2/validation/bios-regression/bios-regression.log) |
| U32-/Buffermetadata, TS/C++ imagereaders en relocatie | 13/13, exit 0 | [Metadata-eigenaar](R2-buffer-images.md) |
| Actuele typed local/capture-symbolgraphs, TS→C++→TS | 5/5, exit 0 | [Symbolenlog](R2/validation/buffer-capture-symbols.log) |
| Typed observatie, native uitvoering, Chromium en save/replay | 24/24, exit 0 | [Finale paritylog](R2/validation/buffer-integrated-observation-parity.log) |

De 27-case Bufferselectie draait daadwerkelijk:

```sh
npm test -- tests/machine/managed_buffer_sources.test.ts \
  tests/machine/managed_buffer_values.test.ts \
  tests/machine/managed_buffer_faults.test.ts \
  tests/machine/managed_record_preflight.test.ts
```

De repositorywrapper en namespace-aanroep horen bij dezelfde geregistreerde memorycap. De bronproeven controleren schema, readonly properties, concrete u32-lengtes, typed initializers en shadowing. De uitvoerproeven bewaren oude aliases door groei, krimp en GC; initializer-/argumentbijwerkingen en nested resize bepalen de gekopieerde prefix in de afgesproken volgorde. Fouten laten de gepubliceerde owner intact volgens diezelfde argumentsemantiek. Het preflightbewijs weigert een te klein registervenster vóór RAM-/heapmutatie op O0 en O3.

De BIOS-gate gebruikt echte collectorvoortgang via `collectgarbage('step')`, zonder synthetische kleur-/queuewijzigingen. Een zwarte Buffer met openstaand Mark-werk gaat via de bestaande Array14-barrier naar Changed nadat de nieuwe array volledig is gepubliceerd. Weak-lifetimeproeven bewijzen dat een bewaarde oude backing leeft, na verlies van de alias verdwijnt, getrunceerde children worden vrijgegeven en pointerachtige u32-bits geen managed references worden. Een gecapturede Buffer blijft een gewone root door herhaalde resize.

De unsigned compilerselectie bevat 48 brongevallen, O0/O3 met ieder 56 exacte resultaatwoorden, de range-/conversiefouten en de precieze integer-divide-by-zero-cause. Captures, coroutine-suspensie, protected unwind en geïmporteerde U32-fields zijn inbegrepen. De 24-case parityselectie gebruikt Buffer-resize en unsigned highbits in native/browser/replaybron, met 16 native matrixcombinaties, onafhankelijke browsercompilatie en exacte RAM/CPU/save-/snapshotvergelijkingen. Componentdetails staan in [R2-u32-compiler.md](R2-u32-compiler.md), [R2-buffer-bios.md](R2-buffer-bios.md) en [R2-buffer-images.md](R2-buffer-images.md).

## Gezamenlijke acceptatie

De productieoracles zijn opnieuw 3/3 geslaagd; de nieuwe 16-tickmeting levert vier updates en 2048 extra work. De ruwe wereldmeting levert 272.663.371 guestcycli, 1.429.208 B fysieke piek, 687.384 B na levende collectie en 145.064 B eindheap. De brede compiler/debugselectie blijft 87/95, met dezelfde acht geregistreerde failurenamen; deze zijn geen groene tests.

De exclusieve koude meetserie is volledig uitgevoerd met drie nieuwe trials per target en zijde. Alle zes medianen blijven binnen 110% van de verse R1; de ongewijzigde vergelijkingsdriver slaagt 153/153. De aanvullende Buffercontrole slaagt 75/75, met twee allocaties per constructor, één per resize en nul per elementaccess. De centrale [R2-rapportage](R2.md) bevat de actuele medianen, budgetcontrole, bron-/artifactregistratie en publicatieprocedure. Oude arraymetingen blijven als historie in git bewaard. Er zijn geen uitgestelde Buffer- of unsigned owning-gates.
