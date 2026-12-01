# blua32 — historisch contractregister van de vervallen migratie

**Actuele status op 1 december 2026:** de gebruiker heeft de migratie weg van de
Lua-bewuste CPU/host-runtime laten vervallen. Het [herstelplan](blua32-recovery-selection.md)
is de actieve architectuurkeuze. Alle toekomstige A1/A2/L1-, R/C/I/M/G/Z-,
freeze- en activeringsopdrachten in dit register zijn ingetrokken. De bewaarde
formuleringen hieronder beschrijven het historische ontwerp, ook waar zij
"normatief", "actief" of "moet" zeggen; zij sturen geen herstelwerk aan.

R1/R2 zijn destijds gepubliceerd en hun code staat nog op master totdat de
complete herstelversie landt. Dit register blijft bruikbaar als beschrijving
van die bronstand, niet als eis om haar nieuwe features op C opnieuw te bouwen.
De algemene harde ontwerpregels staan in `AGENTS.md`; de feitelijke voortgang
staat in het [statusbestand](blua32-redesign-status.md).

## Historische R1/R2-contracten en ingetrokken doelafspraken

**Gepubliceerd R1/R2-gedrag:** nominale records, vaste typed arrays, `buffer<T>`, concrete
u32-scalars, roots/barriers/tracing, image- en observatieconsumers. De bestaande
bron gebruikt nog expliciete `box`/`unbox`; unsigned Values en nullable scalars
zijn nog niet geactiveerd. Dit is een beschrijving van bestaand gedrag, geen
blijvende taalkeuze. R2 gebruikt een imageheader van 116 bytes en Function-records
van 32 bytes. [R2](blua32-redesign-reports/R2.md),
[Buffer](blua32-redesign-reports/R2-buffer.md) en
[u32](blua32-redesign-reports/R2-u32-compiler.md) bewaren de precieze implementatie
en validatie. Historische cijfers worden door D1 niet opnieuw als meting geclaimd.

**Ingetrokken D1-doel:** de resource-, RISC-, codekwaliteit- en taalregels in
[D1 §1–7](blua32-redesign-design-review.md) waren het toenmalige toekomstige contract.
Volledige compilerkennis is niet hetzelfde als verplichte handgeschreven headers.
Gewone native arithmetic krijgt machineprimitieven/korte sequences; Tables en
GC blijven runtime. Representatieovergangen zijn compilerverantwoordelijkheid.
Fysieke toekomstige ABI-details worden pas na hun bewijs gezamenlijk geactiveerd.

**Bronnamen:** blua-identifiers en nominale/builtin typenamen zijn lowercase: `row`, `velocity`, `stats`, `string`, `table`, `thread`, `value`. De lexer en linter houden het bestaande uppercaseverbod. Hoofdletters in metadata-enumnamen zoals `ValueTag.Record` zijn host-/formaatnamen, geen blua-bronsyntax; `T` en `R` in schematische typeformules zijn metanotatie, geen toegestane uppercase bronidentifiers.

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

| Contract | Activering / eigenaar |
| --- | --- |
| Records, vaste arrays, Buffer en concrete u32 in huidige ABI | R1/R2 geïntegreerd; historische rapporten blijven ongewijzigd |
| Native scalarprimitieven, directe lowering en codebudgetten | A1; unsigned deling niet langer via computational BIOS-helper |
| Immutable owner-relative images, raw constants, bounded media/cache en metadata-lifetime | A2; CPU geen taalafhankelijke poolowner |
| Inferentie, gewone typed/dynamische overgangen, packs, effecten, nullable scalars, verliesloos Value en ordinary callables/cells | Herziene L1, gepauzeerd tot A1/A2 en nieuwe freeze |
| Publieke Lua-librarysemantiek en noodzakelijke raw signedness-/systeemgrenzen | Dezelfde complete L1-overgang; niet uitgesteld tot M1 |
| Bestaande-slot/barrier/insertie zonder groei | R3, inclusief volledige compiler-/runtimeketen |
| Duurzame semantische IR, machine-IR, late plaatsing/rootmaps | C1–C4 en I1 als gezamenlijke C5/C6/C7-omschakeling |
| Resterende interne BIOS-data-/specialisatiemigratie | M1; geen uitgestelde noodzakelijke type-/ABI-correctheid |

Eén actueel formaat en één productiepad blijven verplicht. Geen v1/v2-switch,
compatibiliteitsdecoder, record-as-Table of onbekend-naar-Value-fallback. Een nog
niet geactiveerde capability wordt eerlijk afgewezen. Een checkpoint is geen
activering. De R2-productcontracten blijven geldig totdat de volledige vervanger
met alle producers/readers/consumers wordt geïntegreerd.

## 2. Scalars, literals en conversies

De in R2 actieve gewone scalars zijn `i32`, `u32`, `f32`, `bool`. Concrete u32-waarden behouden hun unsigned typefact in locals, parameters/resultaten, captures en managed opslag; de bestaande fysieke Integer-woordlane is daarbij geen dynamische boxing. `u32` heeft TypeRef-kind 3, grootte/alignment 4 en geen GC-edge. Een nullable scalar is in R2 niet geactiveerd; het herziene doelcontract in §7 laat ordinary scalars met nil toe en activeert hun volledige representatie in L1.

De bredere packed-/systeemopslagmigratie blijft L1: `u8/i8/u16/i16` zijn opslagtypes, met als eindcontract signed loads naar i32, unsigned loads naar u32 en rangegecontroleerde narrowing behalve expliciete bitconversies. Het geplande `word` is een systeemtype voor 32 ongetypeerde bits en `addr` een busadres. Dit activeert geen managed `word`/`addr`-scalars. De bestaande raw storagecodec, inclusief `*u32`-loads en BIOS-sentinel-/signbitgebruik, blijft in R2 ongewijzigd.

- `i32` is signed two's-complement 32 bit. `+`, `-`, `*`, unary minus en bitoperaties behouden de laagste 32 bits. `INT_MIN // -1` wordt `INT_MIN`; `%` geeft 0. Delen door nul geeft de bestaande divide-by-zero-fault.
- `u32` is 0..4294967295. `+`, `-`, `*`, unary minus en bitoperaties behouden de laagste 32 bits; ordening, `//` en `%` zijn unsigned. Geen impliciete signed/unsigned-vermenging in arithmetic. Het herziene doel voor equality/ordering vergelijkt concrete numerieke soorten exact; dat is geen numerieke conversie of arithmeticpromotie.
- `>>` is logisch voor beide concrete integertypes; de shiftcount is i32. Een negatieve shiftcount keert de richting om; absolute shiftcount >= 32 geeft 0. Dit behoudt `numeric.ts:luaShiftLeft/Right` en is geen host-ISA-maskering van counts.
- Voor `i32`, `//` rondt naar min oneindig, `%` heeft het teken van de deler; `-7 // 3 == -3`, `-7 % 3 == 2`. Voor `u32` is gewone unsigned quotient/remainder exact.
- `/` en `^` tussen twee operands van hetzelfde concrete numerieke type leveren f32. U32-operands worden daarvoor met nearest-even naar f32 geconverteerd; `/` gebruikt vervolgens IEEE binary32. Gemengde typed arithmetic bestaat alleen na expliciete conversie. Floating `//` en `%` houden de huidige Float32-afrondingsstappen en Lua-modulosign uit `numeric.ts`.
- Elke f32-arithmeticuitkomst rondt naar binary32; geen stilzwijgende f64- of FMA-hergroepering. Arithmetic-NaNs canoniseren naar `0x7fc00000`. Raw `f32.from_bits`/`f32.bits` behouden alle bits, inclusief signed zero en NaN-payload; unary floatnegatie flipt het signbit zoals de huidige owner.
- NaN is aan niets gelijk, ook zichzelf; geordende vergelijkingen met NaN zijn false. `-0.0 == +0.0`. R2 heeft al exacte Integer/Float-equality aan dynamische Value-grenzen. Het herziene doel geldt ook voor concrete gemengde i32/u32/f32-equality en ordering: vergelijk wiskundige waarden zonder voorafgaande f32-rounding van een integer.
- Een integerliteral in een bekende i32/u32-context wordt vanuit zijn oorspronkelijke spelling exact op bereik gecontroleerd; buiten bereik is een compileerfout. Dit geldt ook voor decimale en hexadecimale u32-literals, bijvoorbeeld `u32(4294967295)` en `u32(0xffffffff)`. R2 verandert de bestaande codec/default van ongetypeerde literals niet; de algemene literaldefaultmigratie blijft L1. Er is geen actieve managed `word(...)`-bronvorm.
- `i32(x)`/`u32(x)` zijn rangegecontroleerde numerieke conversies; f32-input moet eindig en integraal zijn en passen. De signed/unsigned-conversie accepteert alleen het gemeenschappelijke bereik. Mislukking geeft `INVALID_ARGUMENT`. `f32(x)` rondt naar nearest-even binary32. `i32.bits(x)`/`u32.bits(x)` accepteren een i32- of u32-woord en herinterpreteren de bits. `f32.from_bits(u32)` en `f32.bits(f32):u32` behouden alle bits.
- Bool is semantisch false/true en fysiek een canoniek 0/1-woord. Het herziene doel behoudt gewone Lua-truthiness: alleen nil en false zijn falsy, inclusief waarheid van u32 nul; `and/or` bewaren hun geselecteerde operand. Geen `value.truthy`-bronritueel. R2 heeft die u32-routes en algemene loop-/Value-semantiek nog niet geactiveerd. De gezamenlijke L1-overgang vervangt die beperkingen.

Eigenaars van de actieve scalars zijn `machine/ts/spec/blua32/numeric.ts` en de C++-equivalenten, `toolchain/ts/lua/static/record_types.ts`, `toolchain/ts/lua/scalar_intrinsics.ts` en de concrete compilerlowering. Op de R2-basis bindt unsigned deling rechtstreeks aan `machine/bios/kernel/word_arithmetic.lua:internal.divide_word`; `kernel/word_unsigned` bezit remainder en checked/nearest-even f32-conversies. Deze computational helperroute voor gewone native arithmetic is als doelmodel afgewezen: A1 vervangt haar door machineprimitieven/korte sequences met dezelfde fout- en numerieke semantiek. De software-entrycontracten worden geregistreerd in `toolchain/ts/lua/compiler/program.ts` en `toolchain/ts/rompack/system.ts`. Deze R2-activering verandert geen raw `*u32`-load, Value-tag of dynamische numeric-eigenaar.

`f64` blijft een expliciet binary64 **opslagcodec**, geen gewone f64-arithmeticsoort: laden decodeert naar f32 via `number/binary_decode.lua`; opslaan encodeert i32/f32 naar binary64 via `number/binary64_encode.lua`. Bestaande raw-memory- en conformanceconsumers blijven in de L1-migratie opgenomen.

## 3. Bronvormen: functies, packs en effecten

Dit is het herziene semantische doelcontract voor L1, nog niet de huidige parser-
of backendacceptatie. De complete toelichting en voorbeelden staan in
[D1 §5](blua32-redesign-design-review.md).

De compiler combineert geschreven typen, verwachte context, bodyconstraints en
recursieve SCC-inferentie. Iedere zelfstandig compileerbare interface publiceert
complete reproduceerbare typen, packvormen en relevante effecten. Die kennis
hoeft niet op iedere export, helper, callback of closure volledig uitgeschreven
te zijn. Echte ambiguïteit vereist een annotatie of diagnose; nooit een impliciete
Value. Production typing wordt niet afhankelijk van het opnieuw analyseren van
alle callers.

```lua
local increment: fn(i32): i32 = function(x) return x + 1 end
local count: i32 = state.count
local item: row = dynamic_rows[index]
object:update(dt)
```

### Argumenten en resultaten

Gewone Lua-expressielijsten blijven het bronmodel: de laatste multires-expressie
kan expanderen; een enkele-valuepositie kiest het eerste resultaat of nil;
haakjes selecteren één resultaat; receivers worden eenmaal geëvalueerd.
Ontvangers gebruiken de benodigde elementen en laten de rest vallen. Extra
argumentexpressies behouden hun bijwerkingen. Ontbrekende gebonden parameters
krijgen nil; de concrete consumer controleert daarna of dat type geldig is.

De werkelijk ontvangen argumentomvang blijft los van binding/nil-padding bewaard.
Een vereist builtinargument kan nil als waarde toelaten zonder weglaatbaar te
zijn. `rawset(t,k)` en `rawset(t,k,nil)` zijn verschillende calls. `...` kiest een
open pack; bekende forwarding bewaart positie- en cardinaliteitskennis.

Resultaten kunnen meerdere bekende returnvormen hebben. Eén nil is niet hetzelfde
als nul of twee resultaten. Een geschreven vaste tuple is een expliciete belofte,
geen universele verplichting. Een callableview verandert de waarneembare pack niet.
Geen blanket exact-arityregel, dummyargumenten of verplicht `return nil,nil` om
fysieke lanes te normaliseren. Een resultaatannotatie controleert de werkelijke
returnpack en voert zelf geen padding/truncatie uit.

### Effecten

Gewone functie-effecten worden transitief afgeleid, ook over SCC's. Een geschreven
set is een gecontroleerde bovengrens. Een weggelaten Fn-effectset is een
inferentievariabele, geen lege of maximale set; een onoplosbare onafhankelijke
callbackgrens vraagt een expliciete annotatie. Onderscheid semantisch state-read/write,
allocatie, fouten, suspension en I/O/MMIO; callbackcontracten bepalen hun echte
mogelijke effecten. Backendfacts over fysieke reads, roots, clobbers, safepoints
en collectorwerk blijven afzonderlijk. `unsafe` is lexicale toestemming, geen
bit dat iedere veilige caller opnieuw moet verkrijgen.

Immutable captures of spills maken een functie niet semantisch onzuiver. De
kosten van closureconstructie staan los van de effecten van aanroepen. Een
expliciet dynamische callee krijgt de vastgelegde bovengrens van dat domein;
onopgeloste monomorfe kennis krijgt geen universeel masker. Een onbeperkte
Value-callee kan alle gewone functies bevatten en heeft daarom state-read/write,
allocatie, fouten, suspension en I/O/MMIO als bovengrens; dat is niet de default
voor iedere Value-operator of Table-read. Een noalloc/IRQ/
nosuspend-garantie wordt tot in de gegenereerde code bewezen, zonder verborgen
poll. De eerdere negen effectbits/implicatieregels zijn geen fysieke freeze.

### Type-imports en systeemgrenzen

Types leven in een nominale modulenamespace. `export record row ... end` en
`import type { row } from 'model'` publiceren/binden compile-/linktijdtypen,
zonder runtime Table-slot of constructorclosure. De identiteit is owner plus
exportnaam. Runtime `require` blijft een afzonderlijke value-interface.

Raw systeemmodules/blocks en IRQ-/supervisorentries verklaren hun echte
inputs/outputs, clobbers, domain, continuation, lifetime en effectgaranties.
Gewone statisch linkbare functies houden gewone taalbetekenis en zijn first-class;
ze worden niet tot raw entries beperkt. De eerdere `unsafe`/`abi(...)`-spelling
is een kandidaat voor de L1-freeze, geen vrijstelling van roots, barriers of typing.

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

Een levende TypeId is een **8-byte-aligned, busgekwalificeerde descriptorreference**, geen inhoudshash of hostobject. System en cartridgecontexten vormen hun werkelijke busadres. De huidige R2-imagevelden hieronder bevatten gekwalificeerde adressen; A2 vervangt de op load toegepaste ROM-relocatie door immutable owner-lokale imagevelden en expliciete compiler/linker/runtimebinding. Geen hele-ROMkopie, geen taalbinding in de CPU en geen wijziging van een live TypeId. Runtime-adressen onderscheiden gelijktijdige domains. De loader koppelt imports via exacte nominale naam plus exacte schema-/layoutgegevens aan de descriptor van de eigenaar; hij dedupliceert geen alleen maar gelijkvormige nominale types.

De actieve R1/R2-descriptor bevat 48 bytes, is 8-byte aligned en immutable. De hieronder genoemde gekwalificeerde adresvelden beschrijven R2; A2 wijzigt hun imagecodering gezamenlijk volgens het owner-relative contract, zonder live identiteit te veranderen:

| Offset | Type | Betekenis |
| --- | --- | --- |
| 0 | u32 | kind: 1 record, 2 array, 3 typed closure/environment, 4 typed cell, 5 inline struct, 6 gereserveerd, 7 fixed inline array |
| 4 | u32 | bodybytes: record/closure/cell inclusief 16-byte header; array 16; inline struct/fixed array alleen inline extent |
| 8 | u32 | payloadalignment (1/2/4/8) |
| 12 | u32 | elementstride; 0 voor record |
| 16 | u32 | aantal edge-descriptors per record of per arrayelement |
| 20 | addr | busgekwalificeerde edge-tabel, of 0 bij geen edges |
| 24 | addr | busgekwalificeerde String-record met de nominale naam |
| 28 | u32 | aantal fields voor debugger en schema; 0 voor array |
| 32 | addr | field-tabel of 0 |
| 36 | addr | TypeRef van arrayelement; anders 0 |
| 40 | u32 | fixed inline array: vaste lengte; overige kinds: flags, gereserveerde bits nul |
| 44 | u32 | gereserveerd, nul |

De actieve R2-readers accepteren descriptor kinds 1, 2 en 5. Kinds 3/4 voor typed closures/cells en kind7 voor fixed inline arrays blijven historische nog niet aangenomen kandidaten; de aanwezigheid van hun gereserveerde beschrijving activeert geen bron- of imageondersteuning.

Field-descriptor: `{name:addr, type_ref:addr, payload_offset:u32, flags:u32}` (16 bytes); flags zijn nul. De actieve R2-adressen zijn gekwalificeerde immutable references; vanaf A2 resolveert een reader image-lokale references vanuit de expliciete eigenaar.

Edge-descriptor: `{offset:u32, kind:u8, reserved:u8[3]}` (8 bytes). Offset is relatief aan payload, niet header. Kinds 5/6/7/9/13/14 zijn de overeenkomstige statisch bekende Value-referencekinds; de oude L1-kandidaat 16 was gereserveerd voor een typed callablehandle en is niet opnieuw bevroren; 255 is een expliciet Value-pair met runtime-tag op offset+4. De kind16-callablebeschrijving is een oude L1-kandidaat en is niet actief of door D1 opnieuw aangenomen. Null wordt overgeslagen. Ingebedde structs flattenen hun edge-offsets. Dit is een compacte vaste lijst van uitsluitend referencevelden; scalarvelden worden niet als kandidaat bezocht. Een type zonder edges heeft `edgeCount=0` en `edgeTable=0`.

**Voorbeeld:** `velocity{x:f32,y:f32}` heeft bodybytes 24, x op 16, y op 20, nul edges. `row{id:i32,velocity:velocity,next:row?}` heeft bodybytes 32, id op 16, velocity op 20, next op 24, padding op 28; edges op payloadoffsets 4 en 8, beide kind 13. Eén fysieke objectallocatie per instantie, geen backingallocatie of keys. `next=nil` wordt payload 0.

Verboden: `row.extra=1`, `pairs(row)`, `setmetatable(row,...)`, `row[dynamic_key]`, pointercasts van willekeurige words naar row. Equality tussen references van hetzelfde type is identiteit; structurele vergelijking is expliciete code.

## 5. Inline structs

**R1/R2-activering:** R1 ondersteunt managed inline structwaarden als payloads binnen een managed record; R2 voegt arrayelementen toe. Directe constructie, kopie tussen zulke payloads en chained fieldselectie gebruiken dezelfde vaste layout. Een geneste referencewrite barrièrt de werkelijke record- of arrayeigenaar. Zelf-copy en meerdere RHS-kopieën bewaren value-copysemantiek. De bestaande raw struct-/pointeropslag blijft een afzonderlijke voorziening. Zelfstandige locals, argumenten, resultaten, captures, globals en Tablewaarden worden afgewezen zolang daarvoor geen geactiveerde fysieke representatie bestaat. De verdere frame-/signature-/opslagvormen hieronder behoren aan de latere eigenaar.

Een managed arrayreference onderbreekt inline recursie: `struct node children:array<node> end` heeft een eindige body van vier bytes en is geldig. Een rechtstreekse inline cyclus zoals `struct node child:node end` blijft ongeldig. Een lege inline struct heeft stride nul; haar array heeft uitsluitend de 16-byte objectheader, ook bij een grote geldige i32-lengte.

`struct` blijft vaste inline opslag, met value-copysemantiek en zonder zelfstandige managed identiteit. Fields hebben natuurlijke alignment tot maximaal 8; `sizeof(struct)` rondt naar de hoogste fieldalignment af. Alleen de omringende managed objectextent rondt altijd naar 8 af. Er is geen objectheader. Een inline struct mag scalars, fixed arrays, andere niet-recursieve structs, managed references, typed callables en expliciete Value-velden bevatten.

Referencehoudende structs zijn alleen toegestaan in descriptorbeschreven managed payloads, typed framehomes/spills, of statische opslag met expliciete linkerrootdescriptor. Geen verbergen in ongeïnventariseerde `.bss`, raw allocatorbuffers of MMIO. Een pointer naar een veld is een kortlevende unsafe borrow van een levende eigenaar, nooit een zelfstandige root. Niet-referencehoudende structs mogen wel raw buffers/MMIO beschrijven.

Structparameters/resultaten bewaren value-copysemantiek en de benodigde referencebetekenis. Flattening, woordvolgorde en paddingtransport worden bij hun eigen fysieke ABI-freeze gekozen; de vroegere woordserialisatie is geen aangenomen verplichting. Een fieldwrite van een reference in een embedded struct barrièrt de omringende managed eigenaar. Een bulkcopy van een referencehoudende struct heeft dezelfde verplichting en mag geen tussen-safepoint binnen een gedeeltelijk gekopieerde Value-pair toelaten.

Bestaande bouwstenen: `toolchain/ts/lua/static/struct_types.ts`, `.data/.rodata/.bss` declarations en typed memory. De huidige storagevariant `string` verwijst naar de constantenpool; die is **niet** zonder migratie hetzelfde als een managed `string`-reference. L1 geeft die storagevariant expliciet de naam `const_string_index`; managed `string` is de interned runtimeidentity.

## 6. Homogene arrays

`array<T>` is een managed reference met vaste lengte en onveranderlijke elementdescriptor. **Indexbasis 1**. `#a` en de readonly property `a.length` geven dezelfde i32-lengte. Lengte is een i32 in `0..2147483647`; een negatieve lengte geeft `INVALID_ARGUMENT`. Een positieve extent die niet in de bestaande RAM-/allocatorlimiet past geeft OOM vóór de private allocatie. De i32-grens geldt ook voor zero-stride elementen, waarvoor de objectbody geen elementpayload bevat. Index moet in de actieve bron i32 zijn, en `1 <= index <= length`; anders de bestaande `INVALID_ARGUMENT`-fault, nooit wrap, stilzwijgend nil of hostexception. Een u32-index vereist expliciete checked conversie met `i32(index)`. Een fractionele index is niet impliciet geldig. De huidige R2-bron vereist expliciete unboxing voor een Value-index; in L1 bezit de concrete i32-indexconsumer die controle, zonder bronritueel. De compiler mag een guard alleen verwijderen met bereikbewijs.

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

## 7. Dynamiek, nullable en representatieovergangen

`table` en `value` blijven bewuste definitieve taalvoorzieningen. Value ontstaat
uit echte dynamische broncontracten, geen mislukte inferentie. Bij gewone
assignment/call/return/fieldwrite beheert de compiler de representatieovergang.
Dynamisch→concreet wordt gecontroleerd waar dat nodig is; concrete records/arrays
vereisen ook TypeId-compatibiliteit. Een mismatch geeft de afgesproken typefault.
Een concrete waarde krijgt niet overal een tag omdat één andere control-flowtak
Value gebruikt. Intrinsiek expressietype en consumerconversie blijven gescheiden.

`box`, `unbox`, `dynamic_call` en `value.truthy` verdwijnen als verplichte
bronvoorzieningen. Gewone `if`, `not`, `and/or` behouden Lua-truthiness en
operandselectie. In `local n:i32 = v or 0` wordt eerst geselecteerd, daarna alleen
het gekozen resultaat naar het consumercontract gecontroleerd.

Het doel-Value-domein bevat alle geactiveerde gewone taalwaarden verliesloos,
inclusief u32 en typed functies. De huidige R2-pairvorm en tags zijn actieve
representaties, geen reden om u32 permanent uit Table/pcall te weren. Unsigned
waarden behouden hun numerieke soort; geen signed-bitcast of f32-afronding.
`type` noemt ze number; formattering/inspectie bewaren de exacte waarde.
Numerieke equality/order vergelijken waarden exact; numeriek gelijke keys
canoniseren gezamenlijk. Arithmetic krijgt door Value geen verborgen promotie.
Alle numeric-/hash-/GC-/debug-/saveconsumers veranderen samen in L1.

Raw word/addr/pointers/hardwareentries behoren niet tot dit gewone dynamische
domein. Standalone inline structs worden hierdoor niet vervroegd geactiveerd.
Het toekomstige transport moet hun value-copybetekenis bewaren.

`T?` betekent T of nil voor gewone typen, inclusief scalars. Nul is geen
nilsentinel voor een i32/u32/f32. References mogen hun nuloptimalisatie behouden;
optionele scalars krijgen een door de compiler gekozen aanwezigheidrepresentatie.
Die opslag en readers activeren samen in L1. Een optioneel type is geen bewijs
dat een argument mag ontbreken. Er wordt geen algemene union-/vtablesyntax of
onbegrensde monomorfisatie toegevoegd.

Huidige R2-tags: Record13 en Array14, 15 gereserveerd, Closure7/CodeFunction12.
De toekomstige unsigned/nullable/callable wirevorm wordt pas met de volledige
L1-consumerketen bevroren. De historische beperking blijft tot die activering
correct gehandhaafd; er komt geen tussentijdse permissieve fallback.

## 8. Polymorfie, callbacks en collecties

Het eindcontract biedt concrete functie-/callbacksignatures, gemeenschappelijke nominale records en de ingebouwde `array<T>`/`buffer<T>`-collecties. R2 activeert beide collecties en hun benodigde concrete u32-contract; de algemene typed callback/cellvoorwaarden blijven L1. Geen user-defined onbeperkt monomorfiserende generieke functies, overerving, interfaces of verborgen vtables. Actieve collectieconstructies worden op concrete records, stride en descriptors verlaagd en klonen geen module-/functiegraph per elementtype. `Cell<T>` blijft een interne compilerconstructie van L1. De huidige gewone closure/upvalue-ABI mag concrete unsigned toestand vasthouden met behouden bron-/SSA-/debugtype; dit activeert geen nieuwe typed closure/cell-layout.

Een gedeelde cartliboperatie accepteert het concrete gemeenschappelijke record of een concrete callback met bekende, waar nodig expliciet begrensde effecten. De callback kan een getypeerde environment capturen; hij krijgt geen universele Valueparameter om ontbrekende kennis te verbergen. Waar een API inhoudelijk een dynamische map of heterogene eventdata bezit, declareert zij bewust Table/Value. Zo blijft de mate van polymorfie begrensd en controleerbaar zonder een ongespecificeerd tweede dispatch-ABI.

```lua
local on_row: fn(row): () = function(item) inspect(item.id) end
-- Fout: interface tickable ... end; geen interfacefeature in dit contract.
-- Fout: een generieke functie instantiëren door impliciet Value in te vullen.
```

## 9. Closures, gewone functies en captures

Een gewone callable is een functie met een logisch getypeerde omgeving. Static
linkability verandert haar taalbetekenis niet. Functies behouden identiteit,
werkelijke packvorm, effecten en captures in Fn-, Value-, Table- en protected-call-
contexten. Raw hardwareentries zijn een afzonderlijke systeem-ABI.

Immutable captures worden eenmaal gekopieerd; een mutable captured variable
heeft één gedeelde managed cell. Bronidentiteit is geen fysiek registernummer.
Constructie bewaart bronwaarden en reeds gemaakte cells als gewone roots over
allocatie/GC/suspension. Een write barrièrt de echte managed eigenaar.

Statische callablecompatibiliteit wordt compile-time gecontroleerd. Werkelijk
onbekende dynamische overgangen krijgen de noodzakelijke runtimecheck. Semantische
compatibiliteit is structureel: iedere verwachte argumentpack moet door de
werkelijke functie volgens gewone Lua-binding geaccepteerd worden; werkelijke
resultaatpacks passen binnen de verwachte typen/cardinaliteiten; daadwerkelijke
effecten zijn een subset. Nominale data vergelijken op identiteit, geen verborgen
numerieke conversie. Dit is geen eis van identieke geschreven parameteraantallen:
gewone extra argumenten en actual count behouden hun betekenis. Een view wist geen
waarneembare resultaten/aanwezigheid en versterkt geen onbewezen resultaatbelofte.
De fysieke ABI moet iedere toegestane overgang correct en begroot uitvoeren.
De runtimecheck heeft een vooraf bewezen tijd-/opslag-/lifetimecontract; geen impliciete heapgraphallocatie bij elke binding.

De lowbit-handle, rootkind16, Function48, Signature32, capturestart+24 en Cell-
offsets uit de vroegere freeze zijn kandidaten in de historische fixtures.
Ze zijn niet opnieuw aangenomen. Het L1-formaat volgt het herziene pack-, Value-,
effect- en ownershipcontract en vervangt alle consumers tegelijk. R1/R2 behouden
hun actuele 32-byte Function en Closure/Upvalue-ABI tot die complete overgang.

## 10. Unsafe systeemlaag en echte externe grenzen

`unsafe` is een lexicale capabilitygrens van expliciete systeemmodules/blocks, geen transitief effectbit voor iedere veilige caller. Ptr<T>/addr/word, MMIO, fysieke registerlanes, raw branches, interrupt-entry en supervisoroverdracht zijn geen gewone refs of functieconversies. Elke entry declareert inputs, outputs, clobbers, effecten en executiondomain. Raw memory heeft geen impliciete aliasvrijheid.

- Een raw pointer is geen GC-root; afleiden van een managed object bewaart de **basereference** zolang de borrow leeft.
- Geen interior pointer over gc/suspend/callback/resize tenzij de basereference aantoonbaar als root leeft en de backing onveranderlijk is. Een Tableslotborrow eindigt vóór iedere operatie die contents/slots kan verplaatsen, ook bij insertie zonder backinggroei.
- Unsafe writes naar managed referencevelden moeten de owning barrier gebruiken; pointercast ontslaat niet van deze plicht.
- MMIO-loads/stores behouden hun breedte, volgorde en side effects; geen CSE/hoisting over effectgrenzen.
- Hardware IRQ/NMI behoudt de bestaande COP0/exceptionspelregels, registerwindowgrenzen en RFE-semantiek. Een IRQ-entry alloceert/collecteert niet; hij post events. Supervisorcalls die collecteren/suspenderen vereisen complete continuation-/rootmetadata.

Echte gedeelde ABI-eigenaars die een wijziging samen moeten volgen: `machine/ts/spec/blua32/{instruction_format,opcode,cop0,image_format,value_tag}.ts`; corresponderende C++ spec/decoder/executor/JIT; `kernel/exception_bridge.lua`, `heap_control_ids.lua`, coroutine/frame/window/root helpers; compiler `call_abi.ts`, `window_calls.ts`, `word_*` en rootemissie; linker/imagebuilder; host execution_image, debugger/inspectors, replay/save/hot resume. De 32-bit adresruimte en 4 MiB guest-RAM worden hierdoor niet vergroot. A1 mag de noodzakelijke algemene scalarprimitieven aan de ISA toevoegen, met volledige consumers en kostencontract; dit autoriseert geen Table-/GC-opcodes.

## 11. GC, constructie en concrete runtime-signatures

### Collectorcontract

De bestaande record-/arrayedgekwanta zijn geen bewijs van een begrensde totale GC-pauze. A2 sluit root-/stack-/open-packwerk, metadataowners en maximaal atomair werk of een correct onderbrekingsprotocol; G1 mag deze correctheid niet uitstellen.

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

Conceptuele interne signatures en backend/resourcegaranties (geen verplichte spelling van iedere bronheader en geen bevroren effectbitmasker; systeemtypes zijn geen gewone uservalues):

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

### Callbetekenis en fysieke conventie

Het semantische contract beschrijft argument-/resultaatpacks, aanwezigheid,
concrete typen en effecten. Fysieke woordplaatsen zijn compileroutput. Een
Value-pair, nullable scalar, nil-onlypositie of inline aggregate mag de zichtbare
cardinaliteit niet veranderen. De consumer houdt actual count los van gebonden
parameters. Die count hoeft geen runtimewoord te kosten waar hij bewezen
onwaarneembaar/constant is.

R1/R2 behouden Function32 en de huidige externe call-controls: Link0, Count1,
ExtraLane2, Callable3, CallableTag4, FrameDelta5, CallerFunction6, ExtraCount7.
L1 publiceert het nieuwe semantische callable-/pack-/environmentcontract met alle
root/unwind/coroutine/debugreaders samen. Function48, Signature32, lowbit-handles,
rootkind16 en de oude flatteningregels zijn niet opnieuw als ABI aangenomen.
Hun opvolger moet eerst de herziene Value-, nullable-, effect- en lifetimegates halen.

Call/frame-descriptors beschrijven de werkelijke homes en continuations. Geen
semantic callBase, geen registernummer als capture-identiteit, geen fysieke lane
als afleiding van een brontype. Rootkind, objectkind en ValueTag zijn verschillende
namespaces. Roots volgen semantische references en hun echte homes, geen scan van
ieder woord op mogelijke adressen.

I1 vervangt de fysieke frameplaatsing en alle consumers gezamenlijk. Een vaste
acht-woordprefix of ongelezen CallerFunction-woord is dan niet verplicht als de
metadata de informatie al levert. Echte hardware-/supervisorentries behouden
hun gedeclareerde externe lanes. Dit stelt noodzakelijke L1-correctheid niet uit.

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

De actieve R2-directories bevatten gekwalificeerde descriptor-/signatureadressen van vier bytes. Count nul vereist adres nul; anders moet het passende uitgelijnde bereik exact `count * 4` bytes bevatten. In A2 worden imageverwijzingen owner-lokaal opgeslagen en door de juiste compiler/linker/runtimeowner gebonden; die binding muteert of kopieert ROM niet. De CPU ontvangt alleen raw woorden en algemene fysieke accesscontracten. Volledige TEXT/pool-/assetbeschikbaarheid is geen impliciete attach-eis. Geen runtime-ABI-nummer, required-featuremasker, formaatfingerprint of schemahash als vervangend versiemechanisme.

Het contractmanifest is een canonieke lijst gesorteerd op UTF-8 qualified symbolnaam. Header `{entry_count:u32}`; elke uitgelijnde entry `{kind:u32, name_bytes:u32, contract_bytes:u32, owner_domain:u32}`, gevolgd door naam, zero-padding tot 4, exacte contractbytes, zero-padding tot 4. Kinds zijn export-function 1, import-function 2, export-type 3 en import-type 4. Ook het lege manifest bevat zijn vier-byte entry_count. De decoder controleert grenzen en exacte consumptie. Imports moeten exact passen bij de eigenaar: naam, concrete layout/edges, signature en effecten. Een lookuphash mag vergelijken versnellen, maar is geen identiteit of formaatversie. Node/browser/ROMpack delen de serializer; guestadmission vergelijkt de actuele inhoud.

Zonder discriminator wordt geen universele herkenning van iedere historische bytevorm beloofd. De verplichting is volledige invalidatie/herbouw en strikte validatie van het actuele formaat. Historische artifacts zijn geen ondersteunde invoer.

Type descriptors and manifests live in immutable image rodata. Every live object.TypeId, Fn/prototype, continuation, stack map and cross-block metadata reference retains its metadata owner before descriptor use. An allocated-range check or closure-only capture is insufficient. Retire only after the last necessary edge, and allow reclamation then. A2 owns this protocol, bounded media leases/caches and contentidentity without hidden whole-ROM save scans. Reset/rebuild remains required if safe hot lifetime cannot be proven.

Save/replay/snapshots bind to the exact loaded image bytes/domain assignments. Replaying into a different recordlayout is rejected. Hot resume preserves TypeIds for unchanged nominal types, pins the descriptor AND its transitively referenced metadata at their existing qualified addresses, and validates descriptor bytes and closure/signature layout; changing a live layout/signature, or inability to retain those addresses, requires restart, never reinterpretation. Owner-context resolution forms reader addresses without mutating ROM or a live object TypeId. Debuggers show nominal type, named fields and arraylength using descriptors; no pretending record fields are Table keys.

### Continuations

At each safepoint the map describes the **actual** register/RAM homes after parallel moves. Return links use the issuing call's continuation, preserving the existing predecessor/successor rule in `gc_stack_map.lua` and `blua32_revision.ts`. Unwinding and protected calls preserve the root-owner chain; suspension records code image/domain, signature, framebasis, exact live roots and tupleextent. A result awaiting caller placement is rooted before any poll. The correctness contract covers nested allocations, recursion, escaping captures, tail transfers that exist, faults and yield/resume; it is not satisfied by a raw pointer held in a test.

## 13. Compiler IDs, facts en effecten

Semantic values have immutable `ValueId`, blocks `BlockId`, nominal types `TypeId` and functions `FunctionId` within a compilation unit; source identity separately uses `SourceSpanId`, `StatementId`, `InlineChainId` and `ResumePointId`. IDs are dense u32 indexes scoped by their explicit owning unit/image, never machinePCs, physical registers, hostobjectidentity or hashes masquerading as unique identity.

A semantic call owns its callee, argument pack ValueIds and cardinality/presence, possible result packs, effect contract and normal/exceptional/suspension successors. Blocks have parameters/phis and one explicit terminator. Def/use includes real operands/results only. Semantic types (bool, u32, row, array<row?>) are separate from physical form (word, pair, flattened aggregate, location). A branch-only bool need not be materialized. An `and/or` Value operation preserves its chosen operand.

Machine-IR owns wordwidths, address modes, guards, concrete copies, calls with virtual lanes and safepoints. Final placement owns clobbers, moves/spills, stackhomes and rootmaps. Encoder owns actual words/PCs. A mutating pass declares which analyses become invalid; no reuse of stale dominance/liveness/typefacts. I1 removes the old mixed logical-register, window and repeated-SSA owners rather than translating through them twice.

Recordlayout facts are immutable; contents facts are invalidated by an aliasing write/callback. Table slot facts additionally die at possible insert/move/rehash; even no-growth insertion can relocate a collision node. Nonmoving GC does not make raw unrooted references safe. No implicit Any to reconcile mixed lane layouts.

## 14. Strings en Table-hash

Preserve content-based interning/equality across ROM/RAM/domains. A2 replaces eager complete poolbinding with explicit runtime ownership and bounded access; all simultaneously live equal Strings must retain one canonical identity, including after lookupcache eviction. A String value is an interned identity; contenthash is not equality, and a hash collision cannot merge strings. Existing `blua32_rom_strings.ts` writes contenthash in the immutable String record.

**Chosen Table-buckethash: preserve interned String identity hashing** (`payload >>> 3`), not contenthash. For other canonical keys preserve current word mixer: `b = imul(word XOR rotl(word,14),0x85ebca6b); hash = b XOR (b >>> 13)`; nil/false/true constants remain 0x27d4eb2d/0x85ebca6b/0x9e3779b9. Nil and NaN remain inadmissible keys after metamethod handling. Integral Float keys canonicalize exactly to i32 only when existing numeric semantics allow it; -0 canonicalizes to integer zero. Record/arraykeys use their referenceword with the same mixer and exact tag+payload equality.

The conceptual operation is `table_key_hash(canonical_key) -> u32`, owned by the guest Table runtime contract with shared static constants in compiler/reference helpers; frontends do not invent alternatives. R4 may reduce duplicated algorithm emission, but this register does not authorize changing String buckets. That change would require a separately amended contract and simultaneous update of lookup/insert/resize/compilerfastpaths/images/tooling.

## 15. Normatieve layoutfixtures

Zie [blua32-redesign-layout-fixtures.json](blua32-redesign-layout-fixtures.json). De fixtures onderscheiden actieve R1/R2-layouts van historische, nog niet geactiveerde L1-kandidaten. D1 trekt hun status als definitieve toekomstige freeze in: die kandidaten missen onder meer het herziene presence-/pack-/Value-/effectcontract. Behoud de bestaande fixturebytes als historie tot een complete nieuwe freeze; gebruik ze niet om D1-semantiek af te wijzen. R2 bevat arrays, Buffer en concrete unsigned bronsemantiek; algemene typed callables/cells en de herziene inferentie/effecten blijven inactief. De illustratieve `records`/`arrays` zijn afzonderlijke schemas naast de actuele `runtime_bench`-`productLayouts`. `runtime_bench.row` blijft body40; zijn `history`-reference staat op +36 en heeft edgekind14 op payloadoffset20. De aparte historyarray heeft acht i32-elementen, body48, request56 en geen elementedges. `buffer<u32>` heeft body24, request32, een arrayedge op payloadoffset0 en een niet-getraceerd unsigned lengtewoord op payloadoffset4. Fixturebytes omvatten de 16-byte objectheader maar geen allocatorchunkmetadata; de allocation request voegt de bestaande 8-byte prefix toe, met chunkalignment/overhead apart gemeten.

Required negative fixtures: recordunknownfield; recordmetatable; invalid Table-to-record binding; incompatible consumed argument/result or missing required presence; implicit Value fallback; u32 overflow-conversion; zero/negative/out-of-bounds/fractional arrayindex; managed ref in unregistered raw buffer; mutable capture of physical register; missing temporaryroot; mismatched descriptor/signature; borrowed Tableslot across invalidating insertion. Extra Lua arguments, ordinary result adjustment and nullable scalars are not blanket-negative target fixtures. Active R2 limitations remain historical until their complete replacement.

## 16. Metadata: actieve representatie en nog te bewijzen opvolger

De actieve immutable R1/R2-TypeRef is 8 bytes `{kind:u32,detail:u32}`, alignment4.
R2 activeert U32-kind3 met detail0, vier-byte payload en geen GC-edge; Buffer
gebruikt Record-kind11, `data` Array-kind12 en `length` U32-kind3. De actieve
nullable-bitregels en gekwalificeerde imageadressen blijven tot hun volledige
vervanging van kracht. De historische fixture bevat ook gereserveerde toekomstige
codes. Zij activeert geen Fn, word/addr, optional scalar of fixed inline array.

Het actuele R1/R2-typecontract begint met zes u32-velden:
`{descriptor_kind,body_bytes,alignment,stride,field_count,edge_count}`. Een
managed array (kind2) heeft daarna direct de canonieke element-TypeRef; geen
fixedLength-woord. Record/structfields staan in declaratierijvolgorde met naam,
offset, flags en TypeRef, gevolgd door de 8-byte edgedescriptors. Buffer gebruikt
hetzelfde recordcontract met data/length. Deze actieve bytes en de historische
R2-acceptatie worden door D1 niet veranderd.

A2 sluit owner-lokale imageverwijzingen, live TypeId-identiteit, imports,
inhoudsvalidatie, metadata-lifetime en bounded admission. De L1-freeze sluit
vervolgens optional-scalar/Value-encoding, semantische parameterpresence en packs,
Fn-contractcompatibiliteit, effecten, closure/cell-layouts, roots en alle readers.
Zij legt concrete bytes, grenzen en fixtures vast voordat implementatie op die
bytes steunt. Geen Function48/Signature32 of effectmasker aannemen omdat een
gepauzeerde branch die al heeft geschreven.

Een capturing closure heeft één logisch getypeerde omgeving en mutable captured
identities delen hun cell. Metadataowners blijven bereikbaar volgens A2. Een
intern layoutvoorstel mag geen tweede onnodige allocatie, universele Value-capture
of registeridentiteit afdwingen. Static Fn-transfer vergt geen runtime graphwalk;
een echt dynamische check krijgt vooraf bewezen werk/opslag en rooting.

Bij iedere formaatwijziging veranderen alle producers/readers tegelijk en worden
artifacts/caches volledig herbouwd. Geen runtimeversie, compatibiliteitsdecoder
of verborgen schemahash als versiemechanisme. Semantic nominal identity en exacte
inhoudsvalidatie blijven verplicht.

Arraybodybytes blijven `alignUp(16 + length * stride, 8)` met overflow- en
RAM/allocatorpreflight vóór reserve. Lege arrays zijn geldig; private initialisatie
publiceert pas na complete header/payload/padding. Die correcte R2-owners blijven
bestaan terwijl andere contracts worden herzien.
