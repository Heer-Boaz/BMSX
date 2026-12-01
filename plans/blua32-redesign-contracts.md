# blua32 contractregister — opdracht 00, R1 en R2

**Status:** eindcontract uit opdracht 00, met de hieronder vastgelegde activeringen en concrete R2-formaatprecisering. R1 is geïntegreerd en gepubliceerd. De R2-uitvoeringsbron bevat vaste typed arrays, de volledige ingebouwde `buffer<T>`-collectie en de daarvoor benodigde typed `u32`-semantiek. Het oorspronkelijke Buffer/u32-activeringsconflict is opgelost door beide voorwaarden in R2 te implementeren. Deze bronreconciliatie loopt tot `714effe7b7ae7368d113bd1f26a499b836b6215b`; zij doet geen uitspraak over definitieve prestatieacceptatie of publicatie. Die staan in de [voortgang](blua32-redesign-status.md) en het [R2-rapport](blua32-redesign-reports/R2.md); de componentcontracten staan in [R2-buffer.md](blua32-redesign-reports/R2-buffer.md) en [R2-u32-compiler.md](blua32-redesign-reports/R2-u32-compiler.md). L1 is gestart maar nog niet geïntegreerd; de onderstaande algemene ontwerpregels en L1-correcties sturen de lopende implementatie.
**Gecontroleerde historische opdracht-00-basis:** `5ed9e1ea7d500da3aae8c7608a0f0cbef946f2af`.
**Scope:** dit register sluit het eindcontract. De implementatie activeert het alleen op de hieronder aangegeven complete fasegrenzen. Opdracht 00 verandert geen productiecompiler of runtime-ABI.

**Activering in R1:** nominale records, type-export/import, vaste fields, expliciete `box`/`unbox`, aanwezige parameter-/resultaatannotaties, gewone roots, barriers, begrensde GC en de gezamenlijke image-/inspectie-/save-/replayreaders zijn geïmplementeerd. De validator controleert alle consumers in de semantic sourceclosure zodra deze typevoorzieningen actief zijn, ook zonder eigen annotaties in een consumer. Het actuele imageheader is 116 bytes; Function-records blijven 32 bytes. R1 activeert geen arrays, verplichte signatures/effecten, typed callable/cell-layouts of nieuwe unsigned arithmetic. De latere fasegrenzen hieronder blijven bindend.

**Activering in R2:** `array<T>` met literal/default/fill, vaste i32-lengte, gecontroleerde indexering, nested arrays en arrays van inline structs is geïmplementeerd. De gezamenlijke owner is `kernel/managed_object`; records en arrays delen reserve/publicatie/barriers en `kernel/gc_managed_trace`. Arraytag/objectkind 14, descriptor kind 2 en de element-TypeRef lopen door roots, GC, import/admission, TS/C++, browser, inspectie en save/replay. De echte `runtime_bench`-consumers zijn `row.history:array<i32>`, de per-reset vaste `simulation.state.rows:array<row?>` en `actor_ids:array<string?>`. De ingebouwde `buffer<T>` gebruikt een gewoon managed Record met `data:array<T>` en `length:u32`; constructie en `buffer.resize` gebruiken dezelfde definitieve allocatie- en publicatie-eigenaars. Concrete u32-locals, parameters/resultaten, managed velden/elementen, arithmetic, conversies en unsigned inspectie zijn actief. Er is geen boxed U32-tag en geen stilzwijgende wijziging van raw `*u32`-opslag. Verplichte signatures/effecten, typed callables/cells, managed `word`/`addr` en een algemene nieuwe literaldefault zijn niet geactiveerd.

**Bronnamen:** blua-identifiers en nominale/builtin typenamen zijn lowercase: `row`, `velocity`, `stats`, `string`, `table`, `thread`, `value`. De lexer en linter houden het bestaande uppercaseverbod. Hoofdletters in metadata-enumnamen zoals `ValueTag.Record` zijn host-/formaatnamen, geen blua-bronsyntax; `T` en `R` in schematische typeformules zijn metanotatie, geen toegestane uppercase bronidentifiers.

## Algemene bindende ontwerpeisen

De [repository-instructies](../AGENTS.md#general-design-requirements) gelden voor
alle onderdelen en gaan vóór een strijdige implementatiekeuze in dit plan.

**Doelmachine en gegevenscontract.** Elk ontwerp verantwoordt eigenaar,
levensduur, beschikbaarheid, toegangspatroon en kosten in geheugen, werk en
opslagtoegang voor de ondersteunde doelmachines en gegevensgroottes. Een consumer
mag een begrensde, onveranderlijke of streambare bron niet stilzwijgend vervangen
door een volledig resident, wijzigbaar of volledig doorlopen exemplaar. Kopiëren,
materialiseren en herhaald werk moeten noodzakelijk zijn voor de bewerking en
binnen het doelcontract passen. Ontwikkelhardware en kleine fixtures bewijzen dat
niet. Een strijdig ontwerp wordt bij de eigenaar vervangen.

**Taalontwerp en compilerverantwoordelijkheid.** Bronconstructies drukken betekenis,
types en relevante effecten uit, zijn voorspelbaar, samenhangend en compositioneel
en volgen de bestaande taalconventies. De compiler beheert representatie, opslag,
transport en ondubbelzinnig afleidbare overgangen. Verplichte syntax of handelingen
vereisen een echte semantische keuze; implementatiegemak, compilertekorten en
migratiestappen zijn geen rechtvaardiging. Contextinferentie vereist bewijs en
wordt nooit een onopgelost-naar-Value- of universele-effectfallback.

**Correctie tijdens L1 (2026-12-01).** De R1/R2-bronoperaties `box`, `unbox`,
`dynamic_call` en `value.truthy` vervallen. Gewone typed declaraties, assignments,
parameters, resultaten en fields leveren de conversiecontext. Gewone calls op een
bewuste Value-callee gebruiken dynamische dispatch; gewone Lua-condities en
`and/or` behouden truthiness, operandselectie en evaluatievolgorde. R1/R2-rapporten
blijven historische bewijsregistraties; hun oude bronsyntax is geen blijvend
acceptatiecriterium. Eveneens vervalt eager ROM-relocatie: imagebytes blijven
onveranderd, en binding leest alleen de benodigde metadata vanuit haar eigenaar.
Dit zijn concrete toepassingen van de algemene eisen, geen uitzonderingen daarop.

## 0. Broncontrole op de opdracht-00-basis en correcties op de overdracht

1. De productiecollector, allocator en Tables staan in `machine/bios/kernel/*.lua`. Historische `Source basis`-comments verwijzen naar verdwenen `gc_heap.ts`/`gc_heap.cpp`, `lua_heap.ts` en `table.ts`; dit zijn **geen actuele dubbele productie-eigenaars**. Huidige inspectie-/fixturehelpers staan onder `toolchain/ts/firmware/stock_*.ts`. De TS- en C++-machines lezen dezelfde guest-RAM en voeren de BIOS uit.
2. `table_assignment.lua:overwrite_table_value` doet al een barrier gevolgd door directe slotwrites. `compiler/table_store_barrier.ts:emitOverwriteBarrier` stuurt een zwart-referencegeval echter naar de algemene missroute. R3 integreert de bestaande juiste BIOS-owner rechtstreeks in de compiler; geen tweede assign/barrier-owner.
3. `table_insert_existing.lua:insert_hash_without_growth` bestaat al. De operatie kan nodes binnen dezelfde backing verplaatsen en roept daarvoor `gc_barrier.table_entries_moved`. Alleen een vrije live-count garandeert geen invoegpositie.
4. Table heeft een fysieke header van **36 bytes**, een logische headercharge van **32 bytes**, arraybacking van **5N bytes**, en hashbacking van **11N bytes bij N <= 128**, anders **14N**, met 4 censusbytes bij N > 64 en 128 aanvullende binbytes bij N >= 1024. De logische hashcharge is **10N**. Allocatorprefix/-alignment en chunkoverhead komen boven op de fysieke aanvraag. Meet beide ledgers.
5. De raw `u32`-opslagannotatie maakt een geladen woord nog geen unsigned taalgetal. `table_reinsert.lua:hash_next` en talrijke sentinel-/sign-bitvergelijkingen behandelen die lading als een signed Integer-bitpatroon. R2 activeert typed u32 afzonderlijk van die bestaande opslagcodec. De latere systeemtaalmigratie mag niet uitsluitend een typenaam veranderen; zij moet de betreffende consumers en hun bedoelde signedness gezamenlijk migreren, inclusief expliciete woord-/integerinterpretatie waar nodig.
6. Huidige Value-tags zijn Nil 0, False 1, True 2, Integer 3, Float 4, String 5, Table 6, Closure 7, Thread 9, DeadKey 10, CodeFunction 12. GC-objectkind Thread is **4**, Upvalue is **11**; kind en Value-tag zijn dus niet universeel gelijk.
7. Referencepredicates gebruiken nu onder andere `5 <= tag <= 9`. `gc_trace.lua` behandelt een resterende admitted/resumed kind als closure/capture; `gc_objects.lua` behandelt zijn resterende sweepkind als closure. R1/R2 moeten deze dispatches expliciet uitbreiden, naast roots, weak retirement, equality, stringification, compiler facts en debuggerreaders.
8. De bestaande imageheader is 92 bytes; de bestaande Function-record is 32 bytes, 16-byte aligned. Het herontwerp voegt de concrete type-/signaturemetadata toe aan het enige actuele formaat. Er komen geen runtime-ABI-versievelden, capabilityonderhandeling, historische decoders of backwardscompatibility.
9. `gc_full.lua:full_epochs` is resterende opdrachtarbeid (1 of 2), geen teller. Een epoch start alleen op de echte Pause -> Mark-overgang in `gc_epoch.begin_mark`; hij voltooit op StringSweep -> Pause in `gc_epoch.finish_strings`.
10. `gc_maintenance.lua` en `vblank_irq.lua` bevestigen: de fysieke IRQ post een event; collection vindt bij een callbackpoll/supervisor-safe point plaats. Een bewezen leaf zonder allocatie, callback, poll of suspension hoeft IRQ's niet uit te zetten.
11. `gc_capture_trace.pop_admitted` maakt een object zwart **vóór** het incrementeel scannen. Het hier vastgelegde record/array-barriercontract gebruikt dezelfde conventie. Een ontwerp dat het object tijdens een gedeeltelijke scan grijs houdt en alleen zwart-ownerwrites barrièrt, is onjuist.
12. Hot resume controleert nu statische opslagtokens en closurebindings (`blua32_revision.ts:buildBlua32ExecutionRevision`). Type-/descriptoridentiteit moet R1/R2 toevoegen. Een hashmatch alleen bewijst geen typegelijkheid.

## 1. Activering en eigenaarschap

| Contract | Bestaand op basis | Volledige activering |
| --- | --- | --- |
| Int32/Float32 Lua numeric semantics; String-interning; expliciete runtime-Values | Ja, bronnen hieronder | Behouden |
| Managed recordlayout, TypeId, roots, barriers, bounded tracing/sweep, image-/debugreaders | Nee | R1, inclusief echte `runtime_bench` row/velocity/stats-producer/consumer |
| Typed Array-layout, bounds, scalar/reference tracing, arrays van inline structs, ingebouwde Buffer-constructie/resize | Nee | R2, inclusief `runtime_bench` history8, rows en actor_ids als vaste arrays |
| Concrete typed u32-locals, parameters/resultaten, velden/elementen, arithmetic, conversies en inspectie | Nee; raw opslagcodec bestaat afzonderlijk | R2 als noodzakelijke voorwaarde van `buffer<T>.length:u32`, zonder boxed U32-tag |
| Algemene verplichte signatures, effecten, expliciete dynamiek, typed closure/cellcontract, concrete callbacks en systeemtaallaag | Nee, slechts gedeeltelijke inferentie en raw typed storage | L1 in alle getroffen bron-/test-/generator-/IDEconsumers |
| Rechtstreekse bestaande-slot/barrierentry; no-growth/growth-grens voor compiler | BIOS-leaves bestaan gedeeltelijk | R3 |
| Semantische calls/tuples, CFG, gescheiden facts | Niet in definitieve vorm | C2/C3/C4 |
| Permanente SSA -> machine-IR -> late plaatsing/rootmaps, vervanging oude eigenaren | Nee | I1 als één complete productieomschakeling |
| Hash-/constructorverbetering | Huidig hashcontract bestaat | R4; behoud gekozen identiteitshash |
| Alle bestaande BIOS-woorden volledig getypeerd/effectgecontroleerd | Nee | M1, met reeds verplichte signatures sinds L1 |

R1/R2 voegen echte types toe aan de **bestaande** productiecompiler. Algemene enforcement volgt L1; er komt geen v1/v2-switch en geen record-as-Table. Alleen volledig geactiveerde field-/elementtypes zijn toegestaan. R1 activeerde u32 niet; R2 activeert het volledige concrete unsigned contract dat Buffer nodig heeft. Toekomstige typed callable/celltypes en managed `word`/`addr` blijven afgewezen, zonder Value/Table-fallback. Het register is vanaf 00 bindend; de latere eindsyntax hieronder is geen claim dat de huidige bron of master haar al parseert.

## 2. Scalars, literals en conversies

De in R2 actieve gewone scalars zijn `i32`, `u32`, `f32`, `bool`. Concrete u32-waarden behouden hun unsigned typefact in locals, parameters/resultaten, captures en managed opslag; de bestaande fysieke Integer-woordlane is daarbij geen dynamische boxing. `u32` heeft TypeRef-kind 3, grootte/alignment 4 en geen GC-edge. Een nullable scalar is niet toegestaan.

De bredere packed-/systeemopslagmigratie blijft L1: `u8/i8/u16/i16` zijn opslagtypes, met als eindcontract signed loads naar i32, unsigned loads naar u32 en rangegecontroleerde narrowing behalve expliciete bitconversies. Het geplande `word` is een systeemtype voor 32 ongetypeerde bits en `addr` een busadres. Dit activeert geen managed `word`/`addr`-scalars. De bestaande raw storagecodec, inclusief `*u32`-loads en BIOS-sentinel-/signbitgebruik, blijft in R2 ongewijzigd.

- `i32` is signed two's-complement 32 bit. `+`, `-`, `*`, unary minus en bitoperaties behouden de laagste 32 bits. `INT_MIN // -1` wordt `INT_MIN`; `%` geeft 0. Delen door nul geeft de bestaande divide-by-zero-fault.
- `u32` is 0..4294967295. `+`, `-`, `*`, unary minus en bitoperaties behouden de laagste 32 bits; ordening, `//` en `%` zijn unsigned. Geen impliciete vermenging van reeds concrete `i32`- en `u32`-waarden.
- `>>` is logisch voor beide concrete integertypes; de shiftcount is i32. Een negatieve shiftcount keert de richting om; absolute shiftcount >= 32 geeft 0. Dit behoudt `numeric.ts:luaShiftLeft/Right` en is geen host-ISA-maskering van counts.
- Voor `i32`, `//` rondt naar min oneindig, `%` heeft het teken van de deler; `-7 // 3 == -3`, `-7 % 3 == 2`. Voor `u32` is gewone unsigned quotient/remainder exact.
- `/` en `^` tussen twee operands van hetzelfde concrete numerieke type leveren f32. U32-operands worden daarvoor met nearest-even naar f32 geconverteerd; `/` gebruikt vervolgens IEEE binary32. Gemengde typed arithmetic bestaat alleen na expliciete conversie. Floating `//` en `%` houden de huidige Float32-afrondingsstappen en Lua-modulosign uit `numeric.ts`.
- Elke f32-arithmeticuitkomst rondt naar binary32; geen stilzwijgende f64- of FMA-hergroepering. Arithmetic-NaNs canoniseren naar `0x7fc00000`. Raw `f32.from_bits`/`f32.bits` behouden alle bits, inclusief signed zero en NaN-payload; unary floatnegatie flipt het signbit zoals de huidige owner.
- NaN is aan niets gelijk, ook zichzelf; geordende vergelijkingen met NaN zijn false. `-0.0 == +0.0`. Integer/float-equality aan een expliciete dynamische Value-grens behoudt exacte bestaande vergelijkingssemantiek, zonder voorafgaande f32-rounding van het gehele integer.
- Een integerliteral in een bekende i32/u32-context wordt vanuit zijn oorspronkelijke spelling exact op bereik gecontroleerd; buiten bereik is een compileerfout. Dit geldt ook voor decimale en hexadecimale u32-literals, bijvoorbeeld `u32(4294967295)` en `u32(0xffffffff)`. R2 verandert de bestaande codec/default van ongetypeerde literals niet; de algemene literaldefaultmigratie blijft L1. Er is geen actieve managed `word(...)`-bronvorm.
- `i32(x)`/`u32(x)` zijn rangegecontroleerde numerieke conversies; f32-input moet eindig en integraal zijn en passen. De signed/unsigned-conversie accepteert alleen het gemeenschappelijke bereik. Mislukking geeft `INVALID_ARGUMENT`. `f32(x)` rondt naar nearest-even binary32. `i32.bits(x)`/`u32.bits(x)` accepteren een i32- of u32-woord en herinterpreteren de bits. `f32.from_bits(u32)` en `f32.bits(f32):u32` behouden alle bits.
- Bool is semantisch false/true en fysiek een canoniek 0/1-woord. Vanaf L1 gebruiken gewone condities en `not` de Lua-truthiness van hun bekende type: nil, false en een nul nullable-reference zijn false; alle andere waarden, inclusief integer 0 en u32 0, zijn true. `and/or` behouden het gekozen operand en de korte evaluatievolgorde; typecontext en bewezen nulverfijning bepalen het resultaattype, zonder onopgeloste fallback. R2 weigert impliciete u32-truthiness, unsigned `and/or`, numerieke `for`-controls van type u32 en dynamische unsigned escapes; bestaande gewone Lua-truthiness wordt niet globaal veranderd. Een unsigned lus gebruikt expliciete vergelijking en bijvoorbeeld `while`.

Eigenaars van de actieve scalars zijn `machine/ts/spec/blua32/numeric.ts` en de C++-equivalenten, `toolchain/ts/lua/static/record_types.ts`, `toolchain/ts/lua/scalar_intrinsics.ts` en de concrete compilerlowering. Unsigned deling bindt rechtstreeks aan `machine/bios/kernel/word_arithmetic.lua:internal.divide_word`; `kernel/word_unsigned` bezit remainder en checked/nearest-even f32-conversies. De software-entrycontracten worden geregistreerd in `toolchain/ts/lua/compiler/program.ts` en `toolchain/ts/rompack/system.ts`. Deze R2-activering verandert geen raw `*u32`-load, Value-tag of dynamische numeric-eigenaar.

`f64` blijft een expliciet binary64 **opslagcodec**, geen gewone f64-arithmeticsoort: laden decodeert naar f32 via `number/binary_decode.lua`; opslaan encodeert i32/f32 naar binary64 via `number/binary64_encode.lua`. Bestaande raw-memory- en conformanceconsumers blijven in de L1-migratie opgenomen.

## 3. Bronvormen: functies, tuples en effecten

Normatieve eindsyntax (effectsets en verplichte signatures activeren pas in L1):

```lua
record velocity
    x: f32
    y: f32
end

record row
    id: i32
    velocity: velocity
    next: row?
end

local step<const> = function(row: row, dt: f32): (f32, f32)
    effects(read_heap, write_heap)
    row.velocity.x = row.velocity.x + dt
    return row.velocity.x, row.velocity.y
end

local alloc_row<const> = function(id: i32, v: velocity): row
    effects(alloc, gc, suspend, trap)
    return row { id = id, velocity = v, next = nil }
end
```

Een enkele returntype mag zonder tuplehaakjes; nul resultaten zijn `()`. Parameters, resultaten en effectsets zijn verplicht voor module-export, afzonderlijk linkbare functie, recursieve/SCC-grens, opgeslagen callback, interrupt-/supervisorentry en escaping closure. Een lokale lambda mag zijn **volledige** signature en effecten uit een bekende context krijgen. Verzuimde kennis wordt geen `value`.

Vaste calls hebben bekende ariteit en exacte tupletypes. Trailing argumenten mogen ontbreken wanneer hun gedeclareerde type nil toelaat (`value`, `nil` of een nullable reference/callable); de compiler vult daarvoor bekende nil in. Andere ontbrekende en alle extra argumenten geven een diagnose. Geen resultaattruncatie of ongetypeerde nil-padding aan typed grenzen. Destructuring is expliciet. De bestaande dynamische Lua-variadische semantiek blijft op gewone calls met een bewuste Value-callee en op `value...`-grenzen bestaan, inclusief nil-padding wanneer een dynamische caller dat vereist. De compiler verzorgt de representatieovergangen bij de concrete consumer; er is geen aparte dynamic-call-bronconstructie.

Effectnamen zijn `read_heap`, `write_heap`, `alloc`, `gc`, `suspend`, `trap`, `callback`, `mmio`, `unsafe`. Effectsubsets mogen substitueren; een grotere set niet. `write_heap` impliceert `read_heap`; `alloc` impliceert `read_heap,write_heap,gc,suspend,trap` bij een algemene guestallocator. Heap-effecten omvatten alle gewone guest-RAM, globals en statische opslag; MMIO blijft een afzonderlijk geordend effect. `gc` betekent collectorvoortgang/safepoint, niet alleen enqueue/markwerk binnen een no-GC barrierleaf. `callback` impliceert de gedeclareerde callbackeffecten, niet automatisch universele effecten. Een no-effectfunctie is puur. Geen speciaal effect betekent nooit dat een verborgen poll toegestaan is.

```lua
-- Goed: context bepaalt types; lambda voegt geen effecten toe.
local f: fn(i32): i32 effects() = function(x) return x + 1 end
-- Fout: zelfstandige export zonder signature.
return { step = function(x) return x.next end }
-- Fout: een allocerende callback binden aan effects().
local bad: fn(): row effects() = function() return alloc_row(1, make_velocity()) end
```

### Type-imports en unsafe bronvormen

Types leven in een aparte nominale modulenamespace. `export record row ... end` en `export struct vec ... end` publiceren types; `import type { row, vec } from 'model'` bindt uitsluitend compile/linktijdnamen. De identiteit is de genormaliseerde module-ID plus exportnaam. Een type-export maakt geen runtime Table-slot of constructorclosure. Niet-geëxporteerde types zijn moduleprivé. `require('model')` blijft de afzonderlijke runtime-value-interface; type-importcycles zijn toegestaan voor managed references, niet voor oneindige inline layouts.

Een systeemmodule gebruikt `module<const, unsafe>` of `module<entry, unsafe>`. Een lokaal blok is `unsafe do ... end`; het geeft alleen toegang tot raw operaties, geen vrijstelling van signature-, effect-, root- of barrierplichten. Raw entries gebruiken een functieattribuut vóór de body:

```text
abi(domain=system, entry=irq, inputs=(lane0:word), outputs=(),
    clobbers=(lane0,lane1), continuation=rfe)
```

De grammatica accepteert expliciete laneN-lijsten, domain `system|cartridge`, entry `irq|supervisor|raw` en continuation `rfe|return|suspend`; ontbrekende clobbers/effectsets of een conflicterend type worden verworpen. De concrete externe entrylanes blijven de actuele ISA-/BIOS-specifieke verplichting; dit attribuut beschrijft ze en wijzigt ze niet. Ordinary functions mogen dit attribuut niet als effectvrije escape gebruiken. Type-export/import activeert in R1 met de recordconsumer; de unsafe bronvormen activeren in L1 met de volledige systeem-/generatorconsumers.

## 4. Managed records en exacte layout

Een `record` is nominaal, managed, niet-verplaatsbaar, met referentie-identiteit. Alleen gedeclareerde velden bestaan. Veldvolgorde is declaratierijvolgorde, veldalignment is de natuurlijke alignment tot maximaal 8; de bodygrootte wordt naar 8 afgerond. Scalar i32/u32/f32/bool en alle managed referencevelden zijn 4 bytes; `value` is 8 bytes/alignment 8. Inline structfields zijn vlak ingebed. Geen per-fieldtags behalve een **expliciet** Value-veld.

Elke nieuwe managed record/array heeft dezelfde 16-byte objectheader, relatief aan de publieke reference:

| Offset | Bytes | Inhoud |
| --- | ---: | --- |
| -8 | 8 | Bestaande allocator/GC-prefix; inventorylink blijft op -4 |
| 0 | 1 | Objectkind: Record=13, Array=14 |
| 1 | 1 | Bestaande kleurlaag (lage twee bits) |
| 2 | 2 | Flags; voor R1/R2 nul, geen constructorstatus in publieke objects |
| 4 | 4 | Gray/Changed-link; bestaande 19-bit indexrepresentatie |
| 8 | 4 | Onveranderlijke TypeId, een descriptorreference |
| 12 | 4 | Record: nul; Array: elementaantal |
| 16 | variabel | Vaste recordvelden of aaneengesloten arrayelementen |

TypeId is de **8-byte-aligned, busgekwalificeerde descriptoraddress**, geen inhoudshash en geen hostobject. System ROM-descriptors gebruiken het systemadres. Cartridge-descriptors gebruiken `CART_READ_QUALIFIER | (socket << 31) | mapped_address`; de live binding kwalificeert een owner-local adres vanuit zijn executiondomain. Runtime-adressen onderscheiden gelijktijdige domains. De loader koppelt imports via exacte nominale naam plus exacte schema-/layoutgegevens aan de descriptor van de eigenaar; hij dedupliceert geen alleen maar gelijkvormige nominale types.

Een descriptor bevat 48 bytes, is 8-byte aligned en immutable:

| Offset | Type | Betekenis |
| --- | --- | --- |
| 0 | u32 | kind: 1 record, 2 array, 3 typed closure/environment, 4 typed cell, 5 inline struct, 6 gereserveerd, 7 fixed inline array |
| 4 | u32 | bodybytes: record/closure/cell inclusief 16-byte header; array 16; inline struct/fixed array alleen inline extent |
| 8 | u32 | payloadalignment (1/2/4/8) |
| 12 | u32 | elementstride; 0 voor record |
| 16 | u32 | aantal edge-descriptors per record of per arrayelement |
| 20 | addr | owner-local edge-tabel, of 0 bij geen edges |
| 24 | addr | owner-local String-record met de nominale naam |
| 28 | u32 | aantal fields voor debugger en schema; 0 voor array |
| 32 | addr | field-tabel of 0 |
| 36 | addr | TypeRef van arrayelement; anders 0 |
| 40 | u32 | fixed inline array: vaste lengte; overige kinds: flags, gereserveerde bits nul |
| 44 | u32 | gereserveerd, nul |

De actieve R2-readers accepteren descriptor kinds 1, 2 en 5. Kinds 3/4 voor typed closures/cells en kind7 voor fixed inline arrays blijven latere doelvormen; de aanwezigheid van hun gereserveerde beschrijving activeert geen bron- of imageondersteuning.

Field-descriptor: `{name:addr, type_ref:addr, payload_offset:u32, flags:u32}` (16 bytes); flags zijn nul. Alle adressen zijn gekwalificeerde immutable references.

Edge-descriptor: `{offset:u32, kind:u8, reserved:u8[3]}` (8 bytes). Offset is relatief aan payload, niet header. Kinds 5/6/7/9/13/14 zijn de overeenkomstige statisch bekende Value-referencekinds; 16 is een typed callablehandle; 255 is een expliciet Value-pair met runtime-tag op offset+4. Null wordt overgeslagen. Ingebedde structs flattenen hun edge-offsets. Dit is een compacte vaste lijst van uitsluitend referencevelden; scalarvelden worden niet als kandidaat bezocht. Een type zonder edges heeft `edgeCount=0` en `edgeTable=0`.

**Voorbeeld:** `velocity{x:f32,y:f32}` heeft bodybytes 24, x op 16, y op 20, nul edges. `row{id:i32,velocity:velocity,next:row?}` heeft bodybytes 32, id op 16, velocity op 20, next op 24, padding op 28; edges op payloadoffsets 4 en 8, beide kind 13. Eén fysieke objectallocatie per instantie, geen backingallocatie of keys. `next=nil` wordt payload 0.

Verboden: `row.extra=1`, `pairs(row)`, `setmetatable(row,...)`, `row[dynamic_key]`, pointercasts van willekeurige words naar row. Equality tussen references van hetzelfde type is identiteit; structurele vergelijking is expliciete code.

## 5. Inline structs

**R1/R2-activering:** R1 ondersteunt managed inline structwaarden als payloads binnen een managed record; R2 voegt arrayelementen toe. Directe constructie, kopie tussen zulke payloads en chained fieldselectie gebruiken dezelfde vaste layout. Een geneste referencewrite barrièrt de werkelijke record- of arrayeigenaar. Zelf-copy en meerdere RHS-kopieën bewaren value-copysemantiek. De bestaande raw struct-/pointeropslag blijft een afzonderlijke voorziening. Zelfstandige locals, argumenten, resultaten, captures, globals en Tablewaarden worden afgewezen zolang daarvoor geen geactiveerde fysieke representatie bestaat. De verdere frame-/signature-/opslagvormen hieronder behoren aan de latere eigenaar.

Een managed arrayreference onderbreekt inline recursie: `struct node children:array<node> end` heeft een eindige body van vier bytes en is geldig. Een rechtstreekse inline cyclus zoals `struct node child:node end` blijft ongeldig. Een lege inline struct heeft stride nul; haar array heeft uitsluitend de 16-byte objectheader, ook bij een grote geldige i32-lengte.

`struct` blijft vaste inline opslag, met value-copysemantiek en zonder zelfstandige managed identiteit. Fields hebben natuurlijke alignment tot maximaal 8; `sizeof(struct)` rondt naar de hoogste fieldalignment af. Alleen de omringende managed objectextent rondt altijd naar 8 af. Er is geen objectheader. Een inline struct mag scalars, fixed arrays, andere niet-recursieve structs, managed references, typed callables en expliciete Value-velden bevatten.

Referencehoudende structs zijn alleen toegestaan in descriptorbeschreven managed payloads, typed framehomes/spills, of statische opslag met expliciete linkerrootdescriptor. Geen verbergen in ongeïnventariseerde `.bss`, raw allocatorbuffers of MMIO. Een pointer naar een veld is een kortlevende unsafe borrow van een levende eigenaar, nooit een zelfstandige root. Niet-referencehoudende structs mogen wel raw buffers/MMIO beschrijven.

Structs bij value als parameter/resultaat worden in declaratierijvolgorde in woorden geserialiseerd; partial final words/padding zijn nul. Een fieldwrite van een reference in een embedded struct barrièrt de omringende managed eigenaar. Een bulkcopy van een referencehoudende struct heeft dezelfde verplichting en mag geen tussen-safepoint binnen een gedeeltelijk gekopieerde Value-pair toelaten.

Bestaande bouwstenen: `toolchain/ts/lua/static/struct_types.ts`, `.data/.rodata/.bss` declarations en typed memory. De huidige storagevariant `string` verwijst naar de constantenpool; die is **niet** zonder migratie hetzelfde als een managed `string`-reference. L1 geeft die storagevariant expliciet de naam `const_string_index`; managed `string` is de interned runtimeidentity.

## 6. Homogene arrays

`array<T>` is een managed reference met vaste lengte en onveranderlijke elementdescriptor. **Indexbasis 1**. `#a` en de readonly property `a.length` geven dezelfde i32-lengte. Lengte is een i32 in `0..2147483647`; een negatieve lengte geeft `INVALID_ARGUMENT`. Een positieve extent die niet in de bestaande RAM-/allocatorlimiet past geeft OOM vóór de private allocatie. De i32-grens geldt ook voor zero-stride elementen, waarvoor de objectbody geen elementpayload bevat. Index moet in de actieve bron i32 zijn, en `1 <= index <= length`; anders de bestaande `INVALID_ARGUMENT`-fault, nooit wrap, stilzwijgend nil of hostexception. Een u32-index vereist expliciete checked conversie met `i32(index)`. Een fractionele of dynamische index zonder expliciete i32-unboxing wordt door de typechecker afgewezen. De compiler mag een guard alleen verwijderen met bereikbewijs.

Payload begint op +16; stride is `alignUp(sizeof(T),alignof(T))`. De actieve vormen `array<i32>`, `array<u32>`, `array<f32>`, `array<bool>` en arrays van managed references hebben stride 4. `array<value>` is expliciet dynamisch, heeft stride 8 en tagtracing; het telt niet als scalararray-optimalisatie. Voor inline structs is stride hun afgeronde vaste grootte en worden uitsluitend hun descriptor-edges getraceerd. De descriptor beschrijft één element, heeft bodybytes16 en geen fields; de daadwerkelijke objectbody is `alignUp(16 + length * stride, 8)`.

De canonieke naam is `array<` + de concrete elementtypenaam + `>`, met gekwalificeerde nominale namen en de exacte nullable-markering. Bijvoorbeeld `array<model.row?>` en `array<array<i32>?>`. Elementtypen behoren tot de transitieve importclosure. Een constructor hergebruikt de geïmporteerde canonieke System-descriptor als die bestaat, zodat hetzelfde concrete arraytype dezelfde TypeId houdt over de System/cartridgegrens.

Constructies:

```lua
local samples = array<f32> { 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0 }
local children = array<row?>(8) -- alle elementen nil
local same_child = array<row>(8, first) -- fill-expressie eenmaal geëvalueerd
samples[1] = 2.5
-- Fout: array<row>(8) zonder geldige non-null initialisatie.
-- Fout: samples[0], samples[9], samples[1.5], table.insert(samples, 4.0).
```

Defaultinitialisatie bestaat alleen voor scalars (0, +0.0, false), nullable references (nil), en structs waarvoor alle fields zo'n default hebben. Arrayliteral-RHS'en worden eenmaal links-naar-rechts geëvalueerd; alle tijdelijke references blijven roots tot publicatie. Voor de lengte/fillconstructie worden lengte en fill eenmaal geëvalueerd; de initializer zelf voert geen callbacks uit. Een genererende factory is geen verborgen constructorfeature: maak de benodigde references expliciet en gebruik een passende nullable array tijdens de opbouw.

R2 biedt vervanging als afzonderlijke expliciete handeling: alloceer een **nieuwe** array, kopieer de benodigde elementen en schrijf de nieuwe reference naar het bestaande ownerfield via zijn gewone barrier/publicatiepad. Tot die write blijft de oude reference gepubliceerd; andere aliases behouden daarna de oude array, haar lengte en haar inhoud. De nieuwe array is vóór die write volledig geïnitialiseerd. Arrayidentiteit, lengte en payload worden nooit in plaats vergroot of verplaatst.

```lua
record owner data:array<i32> end
local current = owner{data=array<i32>{3,5}}
local previous = current.data
local replacement = array<i32>(4)
for index=1,#previous do replacement[index] = previous[index] end
replacement[3],replacement[4] = 7,9
current.data = replacement
-- #previous == 2, previous[2] == 5; #current.data == 4.
```

### Ingebouwde Buffer in R2

`buffer<T>` is een ingebouwde nominale managed Record, met canonieke naam `buffer<` + concrete elementtypenaam + `>`. Hij gebruikt Record-tag 13 en descriptor kind 1, met bodybytes24 en payloadalignment4. `data:array<T>` staat op +16 en `length:u32` op +20. De enige edge ligt op payloadoffset0 en heeft kind14. Beide properties zijn readonly voor gewone bronwrites; `buffer.resize` is de eigenaar van hun gezamenlijke update. De backingarray en haar transitieve elementtypen behoren tot dezelfde importclosure als de Buffer. Dit voegt geen objectkind, allocator of tweede GC-route toe.

```lua
local samples = buffer<u32>{0,2147483648,4294967295}
local previous = samples.data
buffer.resize(samples,5,u32(7))
-- samples.length == u32(5); samples.data[4] == u32(7).
-- #previous == 3; previous[3] == u32(4294967295).
-- Fout: samples.length = u32(2); samples.data = array<u32>{}.
```

De positional literal `buffer<T>{...}` en `buffer<T>(length[,fill])` gebruiken dezelfde concrete elementinitialisatie als arrays. De tweede vorm verlangt u32 voor lengte; bekende literals krijgen die context. De vaste backingarray kan maximaal INT_MAX elementen bevatten. Een grotere u32-lengte geeft OOM vóór allocatie, ook bij zero-stride elementen. Andere onhaalbare extents worden door dezelfde overflow-/RAM-preflight afgewezen. Elementtoegang loopt via `owner.data[i32_index]`; `owner.length` is u32, terwijl `#owner.data` en `owner.data.length` i32 zijn.

`buffer.resize(owner,new_length[,fill]): ()` evalueert owner, lengte en eventuele fill eenmaal van links naar rechts. Daarna leest hij de **actuele** backing en oude lengte: een argument mag dezelfde Buffer via een nested resize hebben gewijzigd. De operatie reserveert altijd een nieuwe vaste array, ook bij gelijke lengte of krimp. Hij kopieert de eerste `min(old_length,new_length)` elementen en initialiseert de tail met expliciete fill of de geldige elementdefault. Zonder default of fill is groei `INVALID_ARGUMENT`; krimp blijft toegestaan. Value-pairs en inline structs behouden hun volledige kopie- en referencebetekenis. De private initialisatie bevat geen callbacks, poll of GC.

Na volledige arraypublicatie barrièrt de operatie de gewone Buffer-owner, vervangt `data` en schrijft de nieuwe u32-lengte. Oude aliases behouden hun eigen arrayidentiteit, extent en inhoud. Een fout vóór de ownerwrite laat de Buffer door deze resize zelf ongewijzigd; bijwerkingen van reeds geëvalueerde argumenten blijven zichtbaar. De constructor publiceert en root eerst de complete backing voordat hij de Buffer-record reserveert. Tussenresultaten gebruiken gewone roots; geen private record of halfgevulde array mag een safepoint overleven. De lagere handmatige ownervervanging hierboven blijft mogelijk, maar is niet de eigenaar van de ingebouwde API.

## 7. Expliciete dynamiek, nullable en unions

`table` en `value` blijven eigen definitieve taalvoorzieningen. `value`-memoryvorm is `{payload:u32, tag:u32}`; typed concrete values dragen geen runtime-tag alleen omdat een andere control-flowtak dynamisch is. Een bekende Value-consumer laat de compiler een boxbare concrete waarde representeren als Value. Een bekende concrete consumer laat de compiler een dynamische Value controleren en narrows deze; de controle vervalt alleen met geldig bewijs. Record/arraychecks vergelijken ook TypeId, niet alleen kind. Een mismatch geeft INVALID_ARGUMENT. Nil en een nul nullable-reference worden Value.Nil, nooit een reference-tag met payload 0. De omgekeerde nullable-overgang zet Nil naar 0. Bool 0/1 gebruikt False/True-tags 1/2. Dit zijn compileroperaties, geen `box`/`unbox`-bron-APIs. De intrinsieke expressietypefact blijft los van de conversie op een specifieke consumer-edge.

Nieuwe publieke Value-tags: **Record 13, Array 14**. **15 blijft gereserveerd**. Typed callable rootkind 16 is **geen** publieke Value-tag. `value` gebruikt voor functions bestaande tags Closure 7 / CodeFunction 12.

`u32`, raw word/address/pointer en inline structs zijn niet rechtstreeks boxbaar. Zij kunnen dus ook niet automatisch naar of vanuit Value overgaan. `i32(x)` vraagt een checked signed conversion; `i32.bits(unsigned)` kiest expliciet de signed bitinterpretatie. Een u32 > INT_MAX wordt niet stilzwijgend negatief of afgerond naar Float32. De checker weigert unsigned values en callable-signatures aan Table-/Value-/global-/onbekende-callgrenzen, inclusief `pcall` op een unsigned-resultfunctie. Een typed record met u32-veld, bijvoorbeeld `buffer<u32>`, kan dit schema aan een bewuste dynamische grens dragen; de compiler controleert bij de omgekeerde typed binding de exacte TypeId. Hostinspectie leest u32 via TypeRef-kind3 of lexical `scalarType: U32` en geeft een afzonderlijke unsigned observatie, geen synthetische guest Value of nieuwe identiteit.

Nullable `T?` is toegestaan voor managed references en typed callables; fysieke vorm is hetzelfde woord, nul betekent nil. `i32?`, algemene syntactische unions en impliciete `number = i32|f32` aan typed functiegrenzen worden afgewezen. Bewuste heterogeniteit gebruikt Value of een expliciet enumdiscriminator met vaste schemafields. Dit contract introduceert geen vrijstaande extensible sumtype-ABI.

Dynamische Table-methodes, nildeletion, canonical integer/floatkeys, `__index`/`__newindex`, weak keys/values en dynamische calls behouden hun huidige waarneembare Lua-semantiek. Record/arrayreferences kunnen als dynamische Table-keys dienen; identiteit blijft de key, ook na weak retirement. Zij moeten in dezelfde fase worden toegevoegd aan dead-key-/weak-tests en readers.

## 8. Polymorfie, callbacks en collecties

Het eindcontract biedt concrete functie-/callbacksignatures, gemeenschappelijke nominale records en de ingebouwde `array<T>`/`buffer<T>`-collecties. R2 activeert beide collecties en hun benodigde concrete u32-contract; de algemene typed callback/cellvoorwaarden blijven L1. Geen user-defined onbeperkt monomorfiserende generieke functies, overerving, interfaces of verborgen vtables. Actieve collectieconstructies worden op concrete records, stride en descriptors verlaagd en klonen geen module-/functiegraph per elementtype. `Cell<T>` blijft een interne compilerconstructie van L1. De huidige gewone closure/upvalue-ABI mag concrete unsigned toestand vasthouden met behouden bron-/SSA-/debugtype; dit activeert geen nieuwe typed closure/cell-layout.

Een gedeelde cartliboperatie accepteert het concrete gemeenschappelijke record of een concrete callback met gedeclareerde effecten. De callback kan een getypeerde environment capturen; hij krijgt geen universele Valueparameter om ontbrekende kennis te verbergen. Waar een API inhoudelijk een dynamische map of heterogene eventdata bezit, declareert zij bewust Table/Value. Zo blijft de mate van polymorfie begrensd en controleerbaar zonder een ongespecificeerd tweede dispatch-ABI.

```lua
local on_row: fn(row): () effects(read_heap) = function(row) inspect(row.id) end
-- Fout: interface tickable ... end; geen interfacefeature in dit contract.
-- Fout: een generieke functie instantiëren door impliciet Value in te vullen.
```

## 9. Closures en captures

Semantisch is een callable een typed function met een typed environment; gewone captures verwijzen nooit naar een toevallig fysiek register. Immutable captures worden bij closureconstructie eenmaal gekopieerd. Een mutable captured variable heeft één gedeelde managed `Cell<T>`; alle lezers/schrijvers gebruiken dezelfde cel. Er is geen hostobject als guestenvironment.

Fysieke eindvorm voor `fn(Signature)` is één **CallableHandle**-woord:

- bit 0 = 1: onveranderlijk Function-record in ROM; handle is de bestaande socketqualified functionaddress OR 1;
- bit 0 = 0 en handle != 0: aligned managed Closure-reference;
- 0: alleen toegelaten voor nullable fn.

Alle echte functionaddresses zijn 16-byte aligned; closureobjects zijn 8-byte aligned. ExecutionDomain blijft de bestaande system/-1, cartridge0, cartridge1-binding. De typed rootkind 16 traceert alleen een closurehandle; directe ROMfuncties worden niet gemarkeerd. Bij boxing verwijdert men bit 0 en kiest CodeFunction 12 of Closure 7. Unboxing valideert de gedeclareerde signature via het prototype; een runtime-cast verzint geen nieuwe signature.

Captured closure payload bezit een immutable prototype/signaturebinding en een concrete environmentdescriptor met alle capturetypes. Mutable cells gebruiken diezelfde typed descriptor-/barrier-/traceverplichtingen. Open-captureconstructie kan de huidige fysieke cells intern blijven gebruiken totdat L1 hun typed contract gezamenlijk vervangt; na activering zijn lexical capture identity en fysieke homeplaatsing strikt verschillend. Geen user-visible `capture physical register` buiten de expliciete systeemlaag.

Capturing construction houdt bronwaarden én reeds toegewezen cells vast over verdere allocaties, GC, nested calls en suspension. Scalarbits die op een RAMadres lijken zijn geen roots. Environment-/cellwrite barrièrt de echte managed eigenaar. Een ROMprototype dat live is blijft immutable; wijziging van signature/captures/layout vereist een nieuwe imagebinding of restart volgens §12.

## 10. Unsafe systeemlaag en echte externe grenzen

`unsafe` mag alleen binnen expliciet zo gemarkeerde systeemmodules/blocks voorkomen. Ptr<T>/addr/word, MMIO, fysieke registerlanes, raw branches, interrupt-entry en supervisoroverdracht zijn geen gewone refs of functieconversies. Elke entry declareert inputs, outputs, clobbers, effecten en executiondomain. Raw memory heeft geen impliciete aliasvrijheid.

- Een raw pointer is geen GC-root; afleiden van een managed object bewaart de **basereference** zolang de borrow leeft.
- Geen interior pointer over gc/suspend/callback/resize tenzij de basereference aantoonbaar als root leeft en de backing onveranderlijk is. Een Tableslotborrow eindigt vóór iedere operatie die contents/slots kan verplaatsen, ook bij insertie zonder backinggroei.
- Unsafe writes naar managed referencevelden moeten de owning barrier gebruiken; pointercast ontslaat niet van deze plicht.
- MMIO-loads/stores behouden hun breedte, volgorde en side effects; geen CSE/hoisting over effectgrenzen.
- Hardware IRQ/NMI behoudt de bestaande COP0/exceptionspelregels, registerwindowgrenzen en RFE-semantiek. Een IRQ-entry alloceert/collecteert niet; hij post events. Supervisorcalls die collecteren/suspenderen vereisen complete continuation-/rootmetadata.

Echte gedeelde ABI-eigenaars die een wijziging samen moeten volgen: `machine/ts/spec/blua32/{instruction_format,opcode,cop0,image_format,value_tag}.ts`; corresponderende C++ spec/decoder/executor/JIT; `kernel/exception_bridge.lua`, `heap_control_ids.lua`, coroutine/frame/window/root helpers; compiler `call_abi.ts`, `window_calls.ts`, `word_*` en rootemissie; linker/imagebuilder; host execution_image, debugger/inspectors, replay/save/hot resume. Bestaande ISA, 32-bit adresruimte en 4 MiB RAM worden hierdoor niet groter.

## 11. GC, constructie en concrete runtime-signatures

### Collectorcontract

Behoud de niet-verplaatsende, incrementele mark/sweepcollector en zijn huidige phase-/weak-/pacingbeleid. Records/arrays hebben strong edges; weak semantics bestaan alleen via expliciete dynamische weak Tables. Geen finalizers toevoegen. Interiorpointers worden niet zelfstandig getraceerd. Descriptorlocaties zijn immutable en gedurende het leven van hun objects resident.

Safepoints zijn bestaande compiler-gepubliceerde calls/allocaties/polls, resumable SVC, suspend/resume en expliciete GC. De uiteindelijke fysiek levende roots omvatten outgoing arguments, tussenresultaten, spilled values, capturecellen, suspended frames, globals/static managed storage en net gealloceerde resultaten vóór ontvangst in de caller. R1/R2 moeten de huidige rootmaps uitbreiden; wachten tot C7 is niet toegestaan.

Nieuwe objects beginnen met `currentWhite & 1`, graylink nul en volledig geïnitialiseerde payload. Publicatie gebruikt de bestaande inventory-owner. Het resultaat wordt vóór de eerstvolgende safepoint een echte typed root. Als admission een atomic finish achterlaat, roept de constructor na de no-GC initialisatie de bestaande `gc_step.finish_result`-semantiek aan met die resultaatroot; dat completionwerk mag GC/suspension doen en hoort bij de allocerende constructor, nooit verstopt in `init_object`. R1/R2 breiden die marker/operand-rootdispatch voor de nieuwe kinds uit. Initializer-edges mogen vóór publicatie geen barrier nodig hebben, omdat zij tijdens reserve gewone levende roots waren en de complete nieuwe eigenaar daarna via resultaatadmission tracebaar is.

Een admitted record/array wordt vóór de eerste veldscan zwart. De collector bewaart `(object, edgeCursor)` of `(array, elementIndex, edgeIndex)` in de bestaande RAM-frontier. Eén objectbezoek telt als werk; elke daadwerkelijk gelezen reference-slot telt als werk, inclusief nulslots; dynamic Value telt payload+tag. Scalar-only records/arrays kosten één objectbezoek, geen scalar-elementscan. Meer String-markwerk wordt apart meegeteld. Werkcredit is geen CPUcyclus.

De bestaande backward/forwardpolicy blijft eigenaar: bij zwart-owner referencewrite vóór MarkAgain wordt de eigenaar op Changed gegrijsd; in MarkAgain worden de nieuwe strong edges direct gemarkeerd in de juiste Trace-lane. Reeds ingequeue-de owners worden niet dubbel gelinkt. Een lopende frontier en een Changed-revisit mogen geen edge verliezen: trace gaat verder op de immutable layout en Changed wordt daarna opnieuw bezocht. Atomic/weak/sweep-grenzen behouden het huidige mutator-admissioncontract. Nieuwe kinds krijgen expliciete bounded trace- en sweepdispatches, nooit de oude closure-default.

### Constructievolgorde

1. Evalueer alle veld-/literal-RHS'en exact eenmaal in geschreven volgorde. Nested allocaties mogen collecteren; hun al geëvalueerde resultaten staan in gewone compilerroots.
2. Reserveer de totale vaste storage. Admission mag assist, GC en suspension uitvoeren. Alle initializerwaarden blijven roots; een mislukt verzoek retourneert de bestaande OOM-fault zonder object te publiceren.
3. Initialiseer de private header/payload met de bewezen `init_object`-leaf. Geen allocatie, GC, callback, poll of suspension; geen algemene tableassignment. Padding wordt deterministisch nul.
4. Publiceer het volledig geïnitialiseerde object in de bestaande inventory en als resultaatroot voordat een vervolgcall/GC kan plaatsvinden. Geen useralias ziet een halfobject. De logische charge is `bodyBytes` inclusief header en padding; de fysieke aanvraag is `bodyBytes + 8` voor de prefix, met allocatorchunkalignment/overhead apart gemeten. De charge wordt precies eenmaal geboekt; rollback bezit alle al gereserveerde bytes.

Normatieve interne signatures (systeemtypes zijn niet als gewone uservalues construeerbaar):

```text
reserve_object<T>(type: TypeId<T>, payload_bytes: u32) -> Uninit<T>
  effects(alloc, gc, suspend, trap)

init_object<T>(reservation: Uninit<T>, values: Fields<T>) -> T
  effects(write_heap)
  // Consumes unique reservation; Fields<T> is a fixed typed tuple.
  // no alloc/gc/suspend/callback/poll; installs exact header and all fields,
  // publishes inventory once; result root belongs to the calling convention.

store_record_ref<T,R>(owner: T, field: Field<T,R>, value: R) -> ()
  effects(write_heap)
  // Field is compiler-owned constant; barrier before store, no keyprobe.

store_existing_slot(owner: Table, slot: BorrowedSlot, value: Value) -> ()
  effects(write_heap)
  // slot has payload/tag addresses and owning backing epoch proof.
  // Only for proven own PRESENT key; bypasses __newindex; barrier then stores.
  // no alloc/gc/suspend/callback/poll; no second lookup; caller cannot keep slot.

barrier_store_edge(owner: ManagedRef, edge_kind: EdgeKind, value: word) -> ()
  effects(write_heap)
  // owning GC leaf; queues/marks only, no collection or allocation.
  // String internedidentity can add accounted mark work, not host GC.

insert_without_growth(owner: Table, key: CanonicalKey, value: NonNilValue)
  -> InsertResult  // enum Inserted | NoUsableSlot
  effects(write_heap)
  // key proven absent; no callbacks or allocation; backing/capacities unchanged.
  // performs relocation cursor invalidation, key AND value barriers, census,
  // __newindex cache invalidation and length maintenance exactly once.
  // NoUsableSlot leaves the table unchanged and owns no dangling slot borrow.

rehash_for_insert(owner: Table, key: CanonicalKey, value: NonNilValue,
                  extra_slots: u32) -> ()
  effects(read_heap, write_heap, alloc, gc, suspend, trap)
  // invoked only after missing own key and NoUsableSlot; may rehash at same
  // capacity when tombstones exhaust usable nodes, or genuinely grow.
  // roots owner/key/value across admission and retries; atomically publishes
  // complete new mapping/backings, invalidates cursors before relocation,
  // commits charge once and releases replaced backings once.
```

`init_object` is not a generic interpreter over source fields: after layoutselection the compiler emits fixed fieldstores and calls the existing publication owner. `BorrowedSlot`, `Uninit<T>`, `Field<T,R>` and `CanonicalKey` are proof-bearing compiler/system values, not host wrappers or runtime heapobjects.

De verifier verbiedt iedere safepoint, poll, callback, suspension of trap tussen het terugkeren van `reserve_object` en consumptie van zijn `Uninit<T>` door `init_object`. Alle potentieel falende checks vinden vóór reserve plaats. De initializerwaarden blijven gewone roots tijdens reserve; daarna kan private storage niet zonder trace-/rollback-eigenaar ontsnappen.

**Concrete R2-owner:** de bovenstaande conceptuele reserve/initgrens is geïmplementeerd door de enige `kernel/managed_object`-route. `reserve(type_id,length)` retourneert `(address,roots_published)`, met length nul voor records. `publish(address,type_id,length,roots_published)` publiceert de complete header/payload in de gewone inventory. Pas daarna mag eventueel `gc_step.finish_result` verder collecteren of suspenderen met de resultaatroot. De compiler evalueert alle initializers vóór reserve, initialiseert payload/padding zonder poll of callback en preflight de volledige transitieve registeromvang vóór de private allocatie. `barrier(owner,edge_kind,value_word,value_tag)` blijft de ene strong-ownerroute; er is geen afzonderlijke arrayallocator of tweede record-publicatiepad.

Existing-slot nilwrite is deletion and must maintain the existing live-count/tombstone/length contract; if that metadata requires a different leaf, use explicit `delete_existing_slot` with the same borrowed-slot/noGC contract. Do not silently use the plain overwrite leaf as a complete deletion API. A scalar referencefree store has no referencebarrier.

## 12. Call ABI, image/tooling en continuationcontract

### Final typed word convention

Each value flattens into words: scalar/reference/nullable reference/typed callable = 1; Value = 2; inline struct = its fixed word count; fixed tuple = ordered concatenation. Nil alone takes zero words. Word order is little-endian payload order; no call-site silently changes a value's semantic type. A function's logical argument/result types and word shapes are in its Signature descriptor; actual register/spill placements belong to the late call/frame metadata.

Keep the current physical call-control prefix positions as external obligations until the complete I1 replacement proves all consumers together: Link 0, Count 1, ExtraLane 2, Callable 3, CallableTag 4, FrameDelta 5, CallerFunction 6, ExtraCount 7. Typed entries use the same named control fields; Callable and CallableTag hold the decoded existing callable pair for stack/unwind readers. Concrete argument/result homes and temporaries are allocated late; no semantic callBase. Count is logical arity, not word count. Open dynamic tuples use contiguous payload/tag pairs, an explicit base/count and existing nilpadding/truncation rules.

Compiler-produced call/frame descriptors publish parameter/result **word** placements and signature; de logische Signature descriptor zelf bevat geen fysieke homes. Every caller, callee, indirect resolver, supervisorbridge, exception unwind and coroutinetransfer consumes one consistent descriptor, never re-infers it from current register values. External raw-system entries retain their separately declared fixed lanes/clobbers.

R1/R2 keep existing 32-byte Function records and current call-control ABI while adding real record/array roots. De concrete unsigned parameter-/resultaatchecks in R2 blijven compilerinformatie; zij activeren geen fysieke Signature-directory of nieuw Function-record. L1 adds static signature/environment fields in a 48-byte, 16-aligned Function record: old offsets 0..28 remain, +32 SignatureId, +36 environment TypeId or 0, +40 stable source FunctionId (image-local u32), +44 reserved 0. L1 vervangt ook de power-of-two-check in `kernel/function_binding.lua`: directory-entryoffsets delen exact door 48; alleen de afzonderlijke adresalignment is 16. Alle native/host/guest directoryreaders migreren mee. I1 vervangt de fysieke frame-/rootmetadata in het enige actuele formaat; alle readers en producenten veranderen samen en alle artifacts worden herbouwd. De taalcontracten blijven gelijk en hardware-/supervisorentries behouden hun expliciet gedeclareerde lanes.

Rootkind en ValueTag zijn verschillende namespaces: rootkind 16 wordt eerst als callable gedecodeerd, descriptor-edgekind 255 leest een expliciet Value-pair; geen van beide mag blind naar de bestaande `mark_value`-tagdispatch. Typed callable root entries need an explicit rootkind 16, with its lowbit test; they must never masquerade as an ordinary recordaddress. Existing rootlist static-kind bytes can carry this, while dynamic pair roots keep the pair bit. Static structroot edges are flattened into exact slots. No scan of every word looking for possible addresses.

### Image/descriptor boundary

Er bestaat één actueel imageformaat, zonder versioning of backwardscompatibility. R1 vervangt de header door de onderstaande **116-byte** vorm en verandert ROMpack, BIOSadmission, TS/C++ image readers, fixtures en tools tegelijk. R2/L1/I1 veranderen waar nodig dezelfde actuele structuren met hun volledige consumerketen. Alle afgeleide artifacts en caches worden bij zo'n contractwijziging ongeldig; systeem-ROM, cartridges en tools worden volledig herbouwd. Er is geen decoder, conversie, onderhandeling of fallback voor een eerdere vorm.

De vaste blua32-marker blijft `0x32334c42`; hij is geen versiecode. De bestaande velden op +0..+88 houden hun concrete betekenis. De aanvullende woorden zijn:

| Offset | u32-veld |
| --- | --- |
| +92 | gekwalificeerd adres van de TypeDescriptor-directory |
| +96 | aantal TypeDescriptors |
| +100 | gekwalificeerd adres van de Signature-directory |
| +104 | aantal Signatures |
| +108 | gekwalificeerd adres van het contractmanifest |
| +112 | manifestbytes |

Directories bevatten owner-local descriptor-/signatureadressen van vier bytes. ROMmetadata bevat onveranderlijke mapped adressen; live TypeId/SignatureId-waarden zijn busgekwalificeerd. CPU-constantmaterialisatie bindt die waarden eenmalig vanuit het executiondomain. Een metadatareader kwalificeert nested pointers vanuit de daadwerkelijke eigenaar van de descriptor/signature; System-adressen behouden System-eigenaarschap en resident RAM-adressen hun arena-eigenaarschap. Count nul vereist adres nul; anders moet het passende uitgelijnde bereik exact `count * 4` bytes bevatten. Adresplaatsing hoort bij de linker; ownerbinding schrijft of kopieert geen ROM en vereist geen toegang tot assetbytes. Geen tweede imagewalk, host load-dispatchlaag of overlay. Hostinspectie bindt tijdens haar bestaande metadataread; de gast gebruikt begrensde busloads. Geheugen en werk schalen met de benodigde metadata, niet met de totale ROMgrootte. Dit contract claimt op zichzelf geen streamingimplementatie voor bestaande host-APIs die nog complete Uint8Array/span-invoer vragen. Geen runtime-ABI-nummer, required-featuremasker, formaatfingerprint of schemahash als vervangend versiemechanisme.

Het contractmanifest is een canonieke lijst gesorteerd op UTF-8 qualified symbolnaam. Header `{entry_count:u32}`; elke uitgelijnde entry `{kind:u32, name_bytes:u32, contract_bytes:u32, owner_domain:u32}`, gevolgd door naam, zero-padding tot 4, exacte contractbytes, zero-padding tot 4. Kinds zijn export-function 1, import-function 2, export-type 3 en import-type 4. Ook het lege manifest bevat zijn vier-byte entry_count. De decoder controleert grenzen en exacte consumptie. Imports moeten exact passen bij de eigenaar: naam, concrete layout/edges, signature en effecten. Een lookuphash mag vergelijken versnellen, maar is geen identiteit of formaatversie. Node/browser/ROMpack delen de serializer; guestadmission vergelijkt de actuele inhoud.

Zonder discriminator wordt geen universele herkenning van iedere historische bytevorm beloofd. De verplichting is volledige invalidatie/herbouw en strikte validatie van het actuele formaat. Historische artifacts zijn geen ondersteunde invoer.

Type descriptors and manifests live in immutable image rodata; runtime/resident-code images retain descriptors until every object/continuation using them is dead. Reset/rebuild is required if the implementation cannot prove safe lifetime. Records cannot outlive unloading their descriptors.

Save/replay/snapshots bind to the exact loaded image bytes/domain assignments. Replaying into a different recordlayout is rejected. Hot resume preserves TypeIds for unchanged nominal types, pins the descriptor AND its transitively referenced metadata at their existing qualified addresses, and validates descriptor bytes and closure/signature layout; changing a live layout/signature, or inability to retain those addresses, requires restart, never reinterpretation. Reader ownerbinding may produce live qualified addresses without modifying image bytes; it may never mutate a live object TypeId into an incompatible type. Debuggers show nominal type, named fields and arraylength using descriptors; no pretending record fields are Table keys.

### Continuations

At each safepoint the map describes the **actual** register/RAM homes after parallel moves. Return links use the issuing call's continuation, preserving the existing predecessor/successor rule in `gc_stack_map.lua` and `blua32_revision.ts`. Unwinding and protected calls preserve the root-owner chain; suspension records code image/domain, signature, framebasis, exact live roots and tupleextent. A result awaiting caller placement is rooted before any poll. The correctness contract covers nested allocations, recursion, escaping captures, tail transfers that exist, faults and yield/resume; it is not satisfied by a raw pointer held in a test.

## 13. Compiler IDs, facts en effecten

Semantic values have immutable `ValueId`, blocks `BlockId`, nominal types `TypeId` and functions `FunctionId` within a compilation unit; source identity separately uses `SourceSpanId`, `StatementId`, `InlineChainId` and `ResumePointId`. IDs are dense u32 indexes scoped by their explicit owning unit/image, never machinePCs, physical registers, hostobjectidentity or hashes masquerading as unique identity.

A semantic call is `(callee, argument ValueIds, result tuple types, effects, normal successor, exceptional/suspension exits)`. Blocks have parameters/phis and one explicit terminator. Def/use includes real operands/results only. Semantic types (bool, u32, row, array<row?>) are separate from physical form (word, pair, flattened aggregate, location). A branch-only bool need not be materialized. An `and/or` Value operation preserves its chosen operand.

Machine-IR owns wordwidths, address modes, guards, concrete copies, calls with virtual lanes and safepoints. Final placement owns clobbers, moves/spills, stackhomes and rootmaps. Encoder owns actual words/PCs. A mutating pass declares which analyses become invalid; no reuse of stale dominance/liveness/typefacts. I1 removes the old mixed logical-register, window and repeated-SSA owners rather than translating through them twice.

Recordlayout facts are immutable; contents facts are invalidated by an aliasing write/callback. Table slot facts additionally die at possible insert/move/rehash; even no-growth insertion can relocate a collision node. Nonmoving GC does not make raw unrooted references safe. No implicit Any to reconcile mixed lane layouts.

## 14. Strings en Table-hash

Preserve current content-based interning/equality and ROM/RAM/domainbinding. A String value is an interned identity; contenthash is not equality, and a hash collision cannot merge strings. Existing `blua32_rom_strings.ts` writes contenthash in the immutable String record.

**Chosen Table-buckethash: preserve interned String identity hashing** (`payload >>> 3`), not contenthash. For other canonical keys preserve current word mixer: `b = imul(word XOR rotl(word,14),0x85ebca6b); hash = b XOR (b >>> 13)`; nil/false/true constants remain 0x27d4eb2d/0x85ebca6b/0x9e3779b9. Nil and NaN remain inadmissible keys after metamethod handling. Integral Float keys canonicalize exactly to i32 only when existing numeric semantics allow it; -0 canonicalizes to integer zero. Record/arraykeys use their referenceword with the same mixer and exact tag+payload equality.

The conceptual operation is `table_key_hash(canonical_key) -> u32`, owned by the guest Table runtime contract with shared static constants in compiler/reference helpers; frontends do not invent alternatives. R4 may reduce duplicated algorithm emission, but this register does not authorize changing String buckets. That change would require a separately amended contract and simultaneous update of lookup/insert/resize/compilerfastpaths/images/tooling.

## 15. Normatieve layoutfixtures

Zie [blua32-redesign-layout-fixtures.json](blua32-redesign-layout-fixtures.json). De fixtures onderscheiden actieve R1/R2-layouts van de nog niet geactiveerde L1-doelvormen. R2 bevat arrays, Buffer en concrete unsigned bronsemantiek; algemene typed callables/cells en verplichte signatures/effecten blijven inactief. De illustratieve `records`/`arrays` zijn afzonderlijke schemas naast de actuele `runtime_bench`-`productLayouts`. `runtime_bench.row` blijft body40; zijn `history`-reference staat op +36 en heeft edgekind14 op payloadoffset20. De aparte historyarray heeft acht i32-elementen, body48, request56 en geen elementedges. `buffer<u32>` heeft body24, request32, een arrayedge op payloadoffset0 en een niet-getraceerd unsigned lengtewoord op payloadoffset4. Fixturebytes omvatten de 16-byte objectheader maar geen allocatorchunkmetadata; de allocation request voegt de bestaande 8-byte prefix toe, met chunkalignment/overhead apart gemeten.

Required negative fixtures: recordunknownfield; recordmetatable; Table-as-recordcast; nullable scalar; wrong typed-callarity; implicit Value fallback; u32 overflow-conversion; zero/negative/out-of-bounds/fractional arrayindex; storing managed ref in unregistered raw buffer; mutable capture observing a raw register; missing RHS temporaryroot; mismatched descriptor/signature contents; extending a borrowed Tableslot across insert-no-growth.

## 16. Exacte metadata- en typed-closureaanvulling

Deze paragraaf sluit de fysieke metadata waar de vorige paragrafen conceptuele verwijzingen gebruikten.

### TypeRef en Signature

Een immutable `TypeRef` is 8 bytes `{kind:u32, detail:u32}`, 4-byte aligned. De kindcodes zijn Nil=0, Bool=1, I32=2, U32=3, F32=4, Word=5, Addr=6, String=7, Table=8, Thread=9, Fn=10, Record=11, Array=12, Struct=13, Reserved=14, Value=15, U8=16, I8=17, U16=18, I16=19, F64Storage=20, ConstStringIndex=21, FixedArray=22. Bit 31 is nullable; alleen String/Table/Thread/Fn/Record/Array mogen dat bit hebben. Detail is 0 voor primitives, de gekwalificeerde TypeDescriptor voor Record/Array/Struct/FixedArray, of SignatureId voor Fn. Het type- en objectkindnamespace zijn nadrukkelijk verschillend. FixedArray verwijst naar descriptor kind7: bodybytes=length*stride, alignment=elementalignment, stride=elementstride, elementTypeRef op +36 en flags (+40)=vaste lengte; fieldcount/fieldtable nul, edges beschrijven één element en de verifier/trace expandeert de vaste herhaling. F64Storage heeft 8-byte storage/alignment, ConstStringIndex 4, geen GC-edge. Recursive managed references zijn toegestaan; recursive inline layouts en oneindige recursive functiontype-aliases niet.

R2 activeert U32-kind3 als primitive met detail0, vier bytes, alignment4 en zonder nullable-bit of edge. Buffer gebruikt het bestaande Record-TypeRef-kind11; zijn `data` gebruikt Array-kind12 en zijn `length` U32-kind3. De overige genoemde toekomstige codes, waaronder Word/Addr en Fn, worden daardoor niet als managed bronvorm of descriptorinhoud geactiveerd.

Een Signature descriptor is 32 bytes, 8-byte aligned:

| Offset | u32-veld |
| --- | --- |
| 0 | aantal vaste logische parameters |
| 4 | aantal vaste logische resultaten |
| 8 | effectmasker |
| 12 | flags: bit0 expliciete Value-varargs, bit1 expliciete open Value-resulttuple |
| 16 | gekwalificeerd adres naar parameter-TypeRefs (8 bytes per parameter), of 0 |
| 20 | gekwalificeerd adres naar resultaat-TypeRefs, of 0 |
| 24 | gekwalificeerd adres naar de canonieke signaturecontractbytes in de manifest |
| 28 | aantal bytes van die canonieke contractbytes |

SignatureId is het gekwalificeerde descriptoradres. Effects bit 0..8 staan in vaste volgorde voor read_heap, write_heap, alloc, gc, suspend, trap, callback, mmio, unsafe. Alle overige bits zijn nul. Effectimplicaties uit §3 worden vóór serialisatie geëxpandeerd. TypeRef/Signature-adressen hebben eigen relocaties en worden niet als guest-GC-edges getraceerd.

Canonieke manifestcontractbytes hebben **geen fysieke adressen**. Een typereference daarin is `{kind:u32, name_bytes:u32}`, gevolgd door exact de UTF-8 qualified nominale naam (nul lengte voor primitives) en zero-padding tot 4. Fn gebruikt de naam van een afzonderlijk gedeclareerd signaturecontract; compiler-private signatures krijgen een deterministische module/function/position-qualified naam, geen hash-identiteit. De import sluit alle transitief gebruikte named contracts in.

Een actueel R1/R2-typecontract begint met zes u32-velden (24 bytes) `{descriptor_kind, body_bytes, alignment, stride, field_count, edge_count}`. Voor descriptor kind2 volgt **direct daarna** de canonieke element-TypeRef `{kind:u32,name_bytes:u32,naam,pad4}`; arrays hebben field_count nul. Voor record/struct volgen de fields in declaratierijvolgorde: `{name_bytes:u32, payload_offset:u32, flags:u32}`, naam met zero-padding tot 4, en de canonieke typereference. Daarna volgen in beide vormen de 8-byte edgedescriptors. Een managed array heeft **geen fixedLength-woord** in zijn contract: de individuele lengte staat uitsluitend in het objectheader. Dit is de gedeelde R2-freeze, uitgevoerd door `blua32_type_contracts.ts` en alle huidige readers; er is geen decoder voor een alternatieve volgorde.

Een Buffer serialiseert hetzelfde recordcontract, met de twee fields `data` en `length`; de bron-readonlyregel voegt geen fysieke fieldflag toe. Het U32-TypeRef draagt ook in canonieke contractbytes kind3 en een lege primitivenaam. Guest-admission en de TS/C++-readers valideren deze exacte inhoud, inclusief de transitieve canonieke backingarray; er is geen aparte Buffer-wirevorm of unsigned Value-tag.

Fixed inline arrays (descriptor kind7) en hun fixedLength behoren tot het latere doelcontract en zijn niet geactiveerd. De eerdere conceptuele combinatie van managed/fixed arrays bepaalde geen tweede actieve R2-wirevorm. Een signaturecontract vanaf L1 begint met vier u32-velden (16 bytes) `{effects, flags, parameter_count, result_count}`, gevolgd door alle parameter- en resultaattypereferences. Hiermee is bytevergelijking expliciet en onafhankelijk van ROMplaatsing. Nominale identity berust op exacte owner/naam; layouts en signatures worden exact gecontroleerd.

### Closures en cells vanaf L1

L1 vervangt de bestaande open-registernummeromgeving volledig; dit is geen uitgestelde cleanup voor I1. Een capturing Closure (ValueTag/objectkind 7) gebruikt het 16-byte common header met TypeId naar een descriptor van kind3. Word12 bevat capturecount. Op +16 staat het immutable prototypeadres (socketqualified payloadvorm), op +20 de gesamplede code-entry; captures beginnen op +24 en volgen hun declared storage/alignment. De totale body is naar 8 afgerond. De descriptor kent de volledige bodygrootte en traceert alleen de capture-edges op offsets relatief aan +16; prototype/code zijn immutable imagebindings, geen managed edges. Er is één closureallocatie inclusief inline environment, geen verplichte tweede env-allocatie.

Een mutable captured variable heeft een recordkind13 met TypeDescriptor kind4 (`Cell<T>`); de typed value begint op +16. Capturing functions delen dezelfde Cell-reference. De compiler alloceert de cel vóór het eerste moment waarop twee closures of de outer body dezelfde mutable identity kunnen observeren. Alle captures, typedescriptors, debuggerbindings en prototypes veranderen in dezelfde L1-integratie. R1/R2 moeten bestaande Closure/Upvalue-layouts nog correct traceren; zij activeren deze L1-layout niet alvast.

### Actuele inhoudsvalidatie en begrenzing

Formaatwijzigingen vervangen de enige actuele representatie volledig. TypeId, nominale naam, veld-/edge-inhoud en signatures zijn concrete semantische gegevens, geen versie-selectors. Save/replay gebruikt exact dezelfde geladen image-inhoud; andere inhoud vereist restart/herbouw volgens §12. Er wordt geen compatibiliteitscode behouden of nieuw versiemechanisme toegevoegd.

Arraybodybytes zijn `alignUp(16 + length * stride, 8)`. De multiplication/addition worden op overflow en de bestaande RAM-/allocatorlimiet gecontroleerd vóór reservering. Niet-passen geeft OOM, geen wrapped kleine buffer. Empty arrays zijn geldig, hebben bodybytes16 en geen elementbezoek. Ook incomplete initializeropslag is niet publiek; `init_object` zet deterministische padding en alle referencevelden vóór inventorypublicatie.

Physical framecontrols uit §12 zijn de bestaande externe verplichting vóór I1. Het definitieve **I1**-contract maakt controlhomes metadata-driven: de softwareframe-descriptor vermeldt linkhome, caller-basis/home, callablehome en tuplehomes per callsite. Er is geen verplichte acht-woordprefix in ieder geoptimaliseerd frame, geen extra source-level callBase en geen verplicht CallerFunction-woord als de continuation/functionindex het al exact bepaalt. Hardware-/supervisorentries blijven hun expliciet vaste lanes houden. De I1-integratie vervangt alle betreffende root/unwind/coroutine/debug readers tegelijk; tot dan is de actuele ABI de eigenaar. De final register-/spillplaatsen zijn compileroutput, geen opnieuw te kiezen taalcontract.
