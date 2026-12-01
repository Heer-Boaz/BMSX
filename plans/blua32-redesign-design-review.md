# D1 — historische ontwerpherziening; migratie vervallen

**Ingetrokken als uitvoeringsplan op 1 december 2026.** De gebruiker heeft de
migratie weg van de Lua-bewuste CPU/host-runtime laten vervallen en het
[herstelplan](blua32-recovery-selection.md) gekozen. De strikte RISC-grens,
A1/A2/L1-volgorde en latere migratieverplichtingen hieronder zijn historisch,
ook waar de bewaarde tekst gebiedende of normatieve formuleringen gebruikt.
Zij zijn geen actieve voorwaarden of vervolgopdrachten voor het herstel.
De algemene eisen aan doelhardware, eigenaarschap, kosten en taalontwerp blijven
actief via `AGENTS.md`; [de status](blua32-redesign-status.md) registreert het
gekozen herstel en de feitelijke, nog ongewijzigde productiecode.

## Historische D1-beoordeling

Datum: 1 december 2026. Integratie-eigenaar: `/root`.

**Toenmalig besluit:** L1-implementatie werd gepauzeerd op verzoek van de gebruiker. Deze
wijziging levert het herziene ontwerp, de herstelvolgorde en acceptatievoorwaarden;
zij integreert geen gedeeltelijke compiler-, BIOS-, ISA- of imagewijziging.
Productbasis blijft R2, commit `f3c090a417999263d605370192657ce9d27499d4`.
De onderzochte master `d4b12b97c7798c2d0fc07a2db1500e5089292442` voegde alleen
de startregistratie van L1 toe. Alle bronbevindingen hieronder betreffen die basis,
tenzij uitdrukkelijk een gepauzeerde branch wordt genoemd.

Dit besluit vervangt strijdige toekomstige afspraken uit opdracht 00 en de
vroege L1-freeze. Bestaande R1/R2-rapporten blijven historische bewijsstukken.
Een geaccepteerde R2-meting bewijst haar gemeten eigenschappen; zij rechtvaardigt
geen ongeschikte ROM-owner, verplichte representatiesyntax of toekomstige ABI.
De toenmalige afspraken stonden ook in het [contractregister](blua32-redesign-contracts.md)
en het [inmiddels vervallen uitvoeringsplan](blua32-redesign.md). De
[voortgang](blua32-redesign-status.md) beschrijft nu de gekozen herstelrichting.

## 1. Algemene eisen die iedere ontwerpbeslissing begrenzen

### 1.1 Doelhardware, eigenaar en beschikbaarheid

Iedere operatie heeft een benoemde eigenaar, invoercontract, levensduur,
toegangspatroon en begroting voor geheugen, werk en opslagaccesses. Het ontwerp
moet op alle ondersteunde targets en voor de ondersteunde gegevensomvang werken.
Een consument mag immutable, gedeeltelijk beschikbare of incrementeel verwerkte
data niet ongemerkt veranderen in een eis voor volledige residentie, schrijfbare
opslag of een volledige scan. Kosten volgen het noodzakelijke werk en de levende
werkset, niet de grootte van een toevallige container of ongebruikte assets.

Volledige scans kunnen bij een expliciete build, verificatie of export nodig zijn.
Hun eigenaar moet dat werk en zijn invoer verklaren. Ze worden geen impliciete
voorwaarde van attach, één lookup, gewone inspectie of het hervatten van uitvoering.
Een gunstige desktopmeting heft een geschonden toegangsovereenkomst niet op.

### 1.2 Taalbetekenis en compilerverantwoordelijkheid

Bronconstructies drukken betekenis, typen en relevante garanties uit. Gewone
Lua-expressies blijven voorspelbaar en samenstelbaar. De compiler bezit opslag,
transport, boxing, narrowing, roots en overgangen die ondubbelzinnig uit de
bron- en contextkennis volgen. Een implementatiebeperking is geen reden voor een
nieuw verplicht keyword, cast-ritueel, dummyargument of wrapperrecord.

Volledig bekende compilercontracten vereisen geen volledig uitgeschreven
functieheaders. Body-, context- en recursiegroepinferentie leveren kennis waar
dat mogelijk is. Een annotatie is nodig voor een echte resterende keuze of een
bewuste publieke garantie. Ontbrekende monomorfe kennis wordt een diagnose,
geen automatische `value` of willekeurig maximaal effectmasker.

Aanwezigheid, nil, resultaatomvang, numerieke betekenis en fysieke representatie
zijn afzonderlijke eigenschappen. Zij mogen niet samenvallen omdat een register
of een reference toevallig een bruikbaar nulpatroon heeft.

### 1.3 Rechtstreeks gebruik van beschikbare informatie

Interne beslissingen gebruiken bestaande semantische feiten rechtstreeks.
Een tag naar een publieke typenaam omzetten en die naam weer herkennen, een
getal formatteren en terugparsen, of metadata opnieuw in een algemene Table
verpakken om dezelfde velden te ontdekken, vereist een inhoudelijke reden.
Het bestaan van een publieke API is daarvoor onvoldoende.

`type(v)` blijft een publieke functie die een string retourneert. Een interne
`tonumber`-implementatie onderzoekt de waardeclassificatie rechtstreeks. Gewone
gebruikerscode `type(v) == 'number'` blijft geldig; optimalisatie ervan vereist
bewijs van de echte builtinbinding. Een gelijknamige lokale of vervangen functie
mag niet speciaal worden behandeld. Een aantoonbare alias van de echte builtin
mag wel dezelfde optimalisatie krijgen. Bewijs geldt op de daadwerkelijke call,
inclusief tussentijdse writes/vervanging; argumentevaluatie, fouten en bijwerkingen
blijven gelijk en de waarde wordt eenmaal geëvalueerd.

De huidige `base.lua:tonumber` maakt daadwerkelijk de omweg tag → publiek label
→ labelvergelijking. Dat bewijst geen nieuwe tekstallocatie, inhoudshash of parse
van de typenaam: de labels zijn geïnterneerd. De parser verwerkt pas de echte
stringinvoer. De onnodige classificatie-/callafhankelijkheid is de ontwerpfout.

### 1.4 Een bruikbare RISC-instructieset

De CPU bezit algemene bewerkingen op woorden, scalars, adressen en geheugen,
control flow, faults, interrupts en timing. De taalruntime bezit Tables,
metamethods, objectlevensduur, allocatie en GC. De compiler verbindt de twee.
Een primitieve operatie mag op Lua-semantiek aansluiten, bijvoorbeeld floor
division, zonder dat de CPU Lua-objecten of dynamische tags gaat interpreteren.

**Bekende elementaire i32/u32-woordoperaties en de elementaire f32-primitieven gebruiken directe machinebewerkingen of korte, vast begrensde acyclische sequences.** Dit omvat signed en unsigned 32-bits quotient/remainder. Exponentiation, transcendentalen en echte multiwordberekeningen hebben hun afzonderlijke software-/primitieveafweging in §3.2. Geen reken-BIOS-call, softwarelus of
Value-dispatch om een normale ontbrekende machineprimitieve te compenseren.
Als geen korte correcte lowering mogelijk is, wordt de CPU aangevuld.
Een lange lus inlinen voldoet evenmin. Delen door nul en overflowrandgevallen
zijn expliciete machinecontracten, geen toevallig gevolg van een helperpad.

Variabele geheugenalgoritmen en echte multiwordberekeningen vormen een andere
categorie. Ze kunnen gedeelde softwareprocedures gebruiken. Een algemene
byte-/rangebewerking is ook een mogelijke ISA-uitbreiding; haar gegevenscontract,
kosten, faultvolgorde en onderbreekbaarheid bepalen de keuze. De naam 'string'
is op zichzelf geen reden voor toelating of afwijzing. Een opcode die Lua-Tables,
metatablelookup of managed String-layouts uitvoert past niet bij de gekozen grens.

## 2. Verdeling van verantwoordelijkheden

| Eigenaar | Verantwoordelijkheid | Grens |
| --- | --- | --- |
| Brontaal en bibliotheekcontract | Typen, calls, packs, truthiness, fouten en betekenis van publieke Lua-namen | Geen verplichte opslagrituelen |
| Compiler/linker | Inferentie, layouts, typechecks, semantische optimalisatie, instructieselectie, roots, code- en importbinding | Geen ontbrekend bewijs als dynamiek presenteren |
| CPU/ISA | Raw woorden/scalars, loads/stores, adressen, branches/calls, faults, interrupts, cycles | Geen Table-/GC-/metamethodowner of taalafhankelijke constantpooldecoder |
| BIOS/runtime | Dynamische lookup, stringalgoritmen, libraryvalidatie, allocatie, GC, echte runtimebinding | Interne concrete kennis behouden; normale arithmetic op machineprimitieven |
| Media-/busowner | Bereikstoegang, paginaresidentie, pinning, miss/stall en immutable identiteit | Geen verplichte volledige cartkopie of permanente volledige view |
| JIT/decode | Semantisch gelijkwaardige hostuitvoering en begrensde versnelling | Geen verborgen gratis guestwerk of budgetvrije ROM-codecache |

Een BIOS-builtin mag in Lua geschreven blijven. Die bronlocatie bepaalt niet of
iedere onderliggende operatie een call krijgt. Omgekeerd is een hosthelper van
de JIT niet automatisch een nieuwe taalservice: hij kan de uitvoering van een
algemene machinebewerking delen, mits hij precies dat machinecontract uitvoert.

## 3. Codekwaliteit is een contract, geen verwachting van de optimizer

### 3.1 Vier verschillende compileruitkomsten

1. **Instructieselectie:** een operatie wordt een passende machine-instructie.
2. **Expansie:** de compiler vormt een instructiereeks uit de operatie. Er hoeft
   nooit een helperfunctiebody te hebben bestaan.
3. **Function inlining:** de body van een daadwerkelijke functie wordt in de
   caller geplaatst en vervolgens geoptimaliseerd.
4. **Gedeelde call:** de uiteindelijke code roept een buiten de caller aanwezige
   implementatie aan. Callsetup, ABI, spills en de body blijven meetbare kosten.

Clang/LLVM gebruiken alle vier, afhankelijk van operatie, target en optimalisatie.
De [Clang-toolchaindocumentatie](https://clang.llvm.org/docs/Toolchain.html#compiler-runtime)
beschrijft runtimecalls wanneer hardwareondersteuning ontbreekt en inline
expansie ongeschikt is. De officiële LLVM 19.1.7-fixtures maken de verschillen
concreet:

| Upstreamfixture | Verwachte code |
| --- | --- |
| [ARM/div.ll](https://github.com/llvm/llvm-project/blob/llvmorg-19.1.7/llvm/test/CodeGen/ARM/div.ll), `f2`, `arm-none-eabi/cortex-a8` | Call naar `__aeabi_uidiv` voor `udiv i32` |
| Dezelfde `f2`, `armv7/cortex-a7` | `udiv` |
| Dezelfde fixture, `f4`, geschikte ARM/Thumb2-target | Remainder via `udiv` en `mls` |
| [X86/i128-udiv.ll](https://github.com/llvm/llvm-project/blob/llvmorg-19.1.7/llvm/test/CodeGen/X86/i128-udiv.ll), x86_64, `test1` | Shiftsequence voor deling door 2^66 |
| Dezelfde fixture, x86_64, `test2`/`test3` | Werkelijke `callq __udivti3@PLT` |

Dit zijn gelezen upstream testverwachtingen, **geen lokaal uitgevoerde Clangproef**
en geen BMSX-performancebewijs. Inlining over modules vereist daarvoor geschikte
invoer en optimalisatie; [LLVM LTO](https://llvm.org/docs/LinkTimeOptimization.html)
werkt daarvoor met beschikbare bitcode. Een reeds gelinkte machinecodebibliotheek
wordt niet automatisch alsnog een zichtbare sourcebody. BMSX heeft bovendien zeggenschap
over zijn eigen ISA. De beperkingen van een vaste historische processor zijn
daarom geen reden om gewone BMSX-woorddeling als softwarealgoritme te behouden.

### 3.2 Harde gates per operatieklasse

Voor iedere gekozen lowering worden vóór acceptatie de grenzen gepubliceerd:
`I_static` (encoded woorden, inclusief WIDE), `I_max` (uitgevoerde instructies),
`J_max` (branches), `R_temp` (temporaries/spills), `C_max` (guestcycli), calls,
stackgebruik en allocaties. Een probe telt transitive callees mee. Foutpaden en
noodzakelijke guards worden afzonderlijk zichtbaar; zij zijn geen vrijbrief
voor een omvangrijk normaal rekenpad.

| Klasse | Verplichte uitkomst |
| --- | --- |
| Bekende i32/u32 add/sub/low-mul, bits, shifts, vergelijking; bestaande f32-primitieven | Directe primitives of korte vaste sequence; nul Value-dispatch, rekenhelpercalls en softwarebackedges |
| Native i32/u32 quotient/remainder | Dezelfde eis. Een unsigned quotientprimitieve is noodzakelijk; remainder mag een kort quotient/mul/sub-pad zijn. Een aparte remainderopcode volgt niet automatisch |
| i32/u32 ↔ f32 | Exacte rounding/range/faultsemantiek; korte concrete lowering. Checked conversie en truncatie modulo 2^32 zijn verschillende operaties |
| Gemengde numerieke vergelijking met concrete scalars | Exact en onder hetzelfde korte-padbudget, zonder computational helper; geen voorafgaande f32-rounding die equality verandert |
| Bekend recordveld, arraylengte, String-lengte | Layoutkennis, gewone loads en noodzakelijke guards; geen algemene Table-/Value-lookup |
| Brede 64/32-algoritmen, exponentiation, parsing en variabele byte-/Table-algoritmen | Begrensde typed procedure of gemotiveerde machineprimitieve; eigen schaal-, code- en pauzebegroting |

De concrete numerieke plafonds worden in A1 per echte operatie en target gekozen
en als fixtures vastgelegd. 'Kort', 'de JIT lost het op' of alleen een gemiddeld
wereldpercentage is geen opleverbewijs. Het verplichte verbod op rekenhelpercalls,
backedges en dynamische classificatie voor bekende native arithmetic geldt nu al.
Er wordt geen fictieve maximale instructieprijs of hostgeheugengrens verzonnen.

### 3.3 Besluit over de unsigned helper

De R2-compilerentry `STOCK_UNSIGNED_DIVIDE` bindt rechtstreeks aan
`word_arithmetic.internal.divide_word`. `word_unsigned.modulus` gebruikt diezelfde
helper. Deze route is **afgewezen als doelimplementatie van gewone u32-deling**. De native unsigned
machinebewerking en alle compilerconsumers vervangen haar gezamenlijk in A1.
Het bestaande divide-by-zero-gedrag blijft expliciet behouden. Een wrapper
weghalen, de helper hernoemen of dezelfde software-expansie inlinen sluit deze
opdracht niet. De huidige `divide_word` is zelf een vertakte sequence, geen lus;
de 32-iteratielus staat in de afzonderlijke brede `divide_words_by_word`. Ook een
lusloze computational BIOS-call voor normale woorddeling faalt het gekozen doel.

`multiply_add_words` en `divide_words_by_word` berekenen werkelijk bredere
resultaten. Hun nut en kosten worden apart beoordeeld. Een high-word multiply
kan een goede algemene primitive zijn, maar volgt niet uit alleen hun bestaan.
`float_to_word` levert truncatie/modulo plus een validityflag en is niet dezelfde
operatie als een exact-checked f32→u32-conversie. De eerder voorbereide vijf
opcodes UDIV/UMOD/UTOF/FTOU/MULHU zijn geen geaccepteerde encoding- of prijstabel.

## 4. Strings, Tables, inlining en gedeelde native procedures

### 4.1 Wat de huidige bron wel en niet doet

| Geval | Huidige eigenaar en gedrag |
| --- | --- |
| Bekend managed recordveld | `compiler.ts:resolveManagedStorage/emitManagedLoad`: vast veldadres; geen Stringkey of hashlookup |
| Bestaande String als Table-key | `table_reinsert.hash_canonical_table_key`, `table_grow.find_hash_node`, `table_access.lowerTableAccesses`: bucket uit `(StringId >>> 3) & mask`, match op tag en ID |
| Gewone String-equality | Bekende String/String naar IEQ; `value_order.equal` vergelijkt interned IDs |
| ROM-string en binding | `blua32_rom_strings` berekent/bewaart inhoudshash bij ROM-opbouw; `system_image_bind` gebruikt die hash en kandidaatinhoud voor canonicalisatie |
| Dynamische stringconstructie | `allocate_string_slice`/`string_slice` hashen de werkelijk gevormde bytes en zoeken de canonieke identiteit |
| Lexicografische Stringordering | `value_order.compare`: bytes lezen tot verschil of einde |
| `warm_bindings` | Runtime-retirement van namespaces/backings. In de huidige zoekinventaris geen productiecaller gevonden; geen hot-pathclaim op basis van alleen deze module |

De hypothese dat iedere Table-read opnieuw alle stringbytes hasht wordt door
deze code niet ondersteund. De zorg over veel lookupcode heeft wel concrete
aanknopingspunten:

- De O3-lowering maakt per geschikte Table-access een inline home-slotprobe plus
  een cold BIOS-call. Er is geen expliciet codeomvangbudget in die selectie.
- Een collisionmiss draagt alleen receiver/key over. De algemene read begint
  opnieuw bij de home bucket; eerdere loads en de probe kunnen worden herhaald.
- `table_store_barrier.emitOverwriteBarrier` kan een al gevonden slot naar de
  algemene missroute verliezen. De BIOS begint dan opnieuw met `unprobed`.
- Pairprojecties, callargumenttransport en tijdelijke registers komen boven op
  de probe. De uiteindelijke bytes/spills moeten in echte output worden gemeten.

**Besluit:** behoud semantisch noodzakelijke stringcanonicalisatie en gebruik
haar identiteit rechtstreeks. Budgetteer kleine inline probes; deel grotere
collision-, metamethod-, growth- en foutprocedures. Behoud bewezen slotinformatie
tot de eerstvolgende operatie die haar kan invalideren. Een borrow mag geen
callback, insertie, rehash of lifetimegrens overleven zonder nieuw bewijs.
R3 blijft de eigenaar van de volledige slot-/barrierovergang; A1 levert het
codebudget en de codegeneratie-audit. Winst is hier nog niet gemeten.

### 4.2 JIT-deling is al een bruikbaar mechanisme

De native JIT deelt al functiecode via `prepareNativeFunction` en
`nativeResidentFunctions`. JAL/JREG koppelen native edges/dispatchcellen aan
dezelfde code. `NativeBlockGate` is een gedeelde gegenereerde ingang.
`NativeLowering::emitLocalIoWrites` toont een bestaande call naar een vaste
C++-procedure via `sljit_emit_icall`, met spill/reload.

Een gedeelde procedure is dus uitvoerbaar binnen de bestaande architectuur;
een algoritme hoeft niet per callsite volledig te worden uitgezonden. Er is op
de onderzochte master geen specifieke native Stringcompare-/FNV-fastpath gevonden.
De huidige stringloops worden als gewone guestcode vertaald.

Voor lexicografische vergelijking/hash blijft een gedeelde softwareprocedure
de basis. A1 vergelijkt waar werkelijk relevant:

1. een eenmaal gecompileerde guestprocedure;
2. een gedeelde native versnelling met bewijs van dezelfde machine-uitvoering;
3. een expliciete algemene byte-/rangeprimitive met een volledig ISA-contract.

Geen kandidaat krijgt goedkeuring op alleen minder regels broncode. Vereist zijn
data-accessgrenzen, exacte memory/faultvolgorde, aliasing, cycles, polling/IRQ-
latency, codeomvang en cachegebruik. Een lange hostcall mag geen noodzakelijke
guestonderbreking of geheugenfault overslaan. Een gewone host `memcmp` is niet
zonder meer equivalent bij MMIO, paginamisses of verschillende faultvolgorde.
Er komt geen Table-lookupopcode en geen semantisch herkenningspad op een toevallige
functienaam. De relevante hot cases bepalen of een rangeprimitive nodig is. Vóór zo een keuze
ligt vast waar gedeeltelijke voortgang, gelatchte operands en resultaatcommit
leven. Interrupt, debugger en save/restore moeten de exacte guesttoestand kunnen
reconstrueren; een verborgen continuation op de C++-stack voldoet niet.
Een aantoonbaar kleine atomaire bewerking of een expliciet hervatbare bewerking
is de keuze. Acceptatie omvat nul lengte, paginaovergang, een vroeg verschil vóór
een ontoegankelijke suffix, interrupts/save/restore tijdens voortgang, exact
één cyclebetaling/read per vereist deel en de bestemmingstoestand bij een fault.

## 5. Het herziene taalcontract

### 5.1 Bekende signatures, normale bronvormen

De compiler combineert annotaties, context, bodyconstraints en recursieve SCC's.
Een module publiceert een complete reproduceerbare interface. Andere modules
hoeven daarvoor niet alle callers te analyseren. Expliciete signatures blijven
bruikbaar om een API vast te leggen; geen verplichting om afleidbare resultaten
en effecten op iedere helper, export of closure opnieuw te schrijven.

Gewone syntax blijft voldoende:

```lua
local item: row = dynamic_rows[index]
local n: i32 = candidate or 0
local increment: fn(i32): i32 = function(x) return x + 1 end
object:update(dt)
```

De concrete consumer controleert waar nodig een dynamische waarde. Bij `or`
wordt eerst de oorspronkelijke truthiness bepaald en pas de geselecteerde waarde
gecontroleerd. Evaluatie gebeurt eenmaal. Alleen nil en false zijn falsy;
ook nul, lege strings en u32 nul zijn truthy. `and/or` retourneren hun gekozen
operand. De bron-APIs `box`, `unbox`, `dynamic_call` en `value.truthy` vervallen
in de complete L1-overgang, inclusief generators en voorbeelden.

Numerieke conversies die bereik, rounding, signedness of bitinterpretatie kiezen
blijven expliciet waar die keuze niet uit context volgt. Een exacte literal in
een bekende u32-context vraagt geen herhaalde `u32(...)`-spelling.

Het concrete `runtime_bench`-resetfragment wordt als acceptatiegeval behouden:

```lua
local count<const>: i32 = state.count
local rows<const> = array<row?>(mode == 1 and count or 0)
local actor_ids<const> = array<string?>(mode == 1 and 0 or count)
state.rows, state.actor_ids = rows, actor_ids
```

Bij een dynamische state-Table controleert de compiler de count-consumer en
verzorgt hij arraytransport, roots en barriers. Bij een statisch bekende state-
recordlayout kan die count-check vervallen. Dit vereist complete compiler-
ondersteuning, geen losse tekstuele verwijdering van box/unbox.

Een weggelaten effectset in een Fn-annotatie is een inferentievariabele, noch
leeg noch maximaal. Body, complete context of interface lossen haar op. Een
onafhankelijk callbackcontract zonder afleidbare grens vraagt een expliciete
grens; er is geen stille default.

### 5.2 Packs, aanwezigheid en nil

Calls, assignments, returns, varargs en colon-calls behouden Lua-expressielijsten.
De laatste multires-expressie kan expanderen; een enkele-valuepositie kiest het
eerste resultaat of nil. Haakjes dwingen één resultaat af. Consumers laten
overige waarden vallen of binden ontbrekende posities aan nil. Daarna worden
de daadwerkelijk gebruikte waarden op hun typen gecontroleerd.

Extra argumentexpressies behouden hun bijwerkingen, ook wanneer een gewone
niet-variadische callee de waarden niet gebruikt. De compiler bewaart de echte
ontvangen cardinaliteit los van formele binding en fysieke lanes. Een geschreven
vaste resultaattuple is een echte belofte; zonder zo'n belofte kunnen meerdere
bekende returnvormen worden afgeleid en exact overgedragen. Geen automatisch
`return nil, nil` om een functie met één eindresultaat te laten passen. Een
returnstatement produceert zijn werkelijke pack; een resultaatannotatie controleert
die en voert zelf geen padding/truncatie uit. Aanpassing gebeurt bij de ontvangende
context. Een onjuiste vaste belofte is een diagnose.

`...` kiest al bewust een open pack; een redundant `...:value` is niet overal
verplicht. Statisch bekende forwarding, `select` en protected calls bewaren de
packtypen waar mogelijk. Echte dynamiek houdt haar open contract.

```lua
rawset(t, key)       -- ontbrekend vereist derde argument: fout
rawset(t, key, nil)  -- aanwezige nil: verwijdering
select('#')         -- 0
select('#', nil)    -- 1
```

`T?` betekent T of nil voor gewone geactiveerde typen, inclusief scalars. Een
optionele i32 gebruikt geen numerieke nul als nilsentinel. De compiler kiest de
opslag; een pointeroptimalisatie is geen taalgrens. Dit introduceert geen
algemene user-defined union- of onbeperkte generiekentaal. De nullable scalar-
representatie en al haar readers worden gezamenlijk in L1 geactiveerd.

### 5.3 Value en first-class functies

`value` is een bewust dynamisch domein dat alle geactiveerde gewone taalwaarden
verliesloos kan bevatten, inclusief u32 en gewone typed functies. De R2-beperking
op unsigned escapes is een historische fasegrens en vervalt in het doelcontract.
Een caller hoeft geen wrapperrecord te maken om een u32-resultaat via `pcall`
te ontvangen. Raw `word`, `addr`, pointers en hardwareentries blijven een aparte
capability-/systeemgrens. Zelfstandige inline structs worden hierdoor niet
voortijdig geactiveerd; hun latere overdracht moet hun value-copysemantiek bewaren.

Unsigned waarden behouden hun numerieke soort en alle bits. `type` geeft
`'number'`; formattering, debugger en save/replay behouden de unsigned betekenis.
Numerieke equality en ordering vergelijken waarden exact, ook tussen concrete
numerieke soorten; Table-keys die numeriek gelijk zijn krijgen één canonieke key.
Een negatieve i32 wordt niet gelijk aan hetzelfde u32-bitpatroon. Arithmetic
krijgt door boxing geen verborgen signednesspromotie. Alle numeric/keyowners
en readers migreren samen; een nieuwe tag is nog geen vastgesteld wireformaat.

Gewone functies behouden identiteit, captures en werkelijk argument-/resultaat-
contract in een Fn-context, Table, Value en protected call. Statische compatibiliteit
wordt bij compilatie gecontroleerd; echte dynamische overgangen krijgen alleen
de benodigde runtimecheck. Callablecompatibiliteit is structureel over het
semantische call-/packcontract. Een daadwerkelijke functie kan een verwacht
Fn-contract vervullen wanneer iedere toegestane verwachte argumentpack door de
functie wordt geaccepteerd volgens gewone Lua-binding, haar mogelijke werkelijke
resultaatpacks binnen de verwachte typen/cardinaliteiten vallen en haar effecten
een subset van de toegestane effecten zijn. Nominale datatypes vergelijken op
identiteit; er is geen verborgen numerieke conversie. Extra arguments blijven
voor actual count bestaan, ook wanneer een gewone callee ze niet bindt. Een
vijfparameterfunctie kan daarom een zesargument-callback vervullen als de overige
contracten passen; er hoeft geen dummyparameter bij. Fysieke adaptatie introduceert
geen extra conversies voor argumenten die de daadwerkelijke callee negeert; hun
oorspronkelijke evaluatie en vereiste bijwerkingen blijven behouden.

Een Fn-view projecteert geen resultaten weg en versterkt geen onbewezen belofte.
Een functie met algemeen Value-resultaat wordt niet door een cast een functie
die voor iedere call i32 belooft. Gelijke fysieke lanes bewijzen deze semantische
substitutie niet; eventuele representatieoverdracht wordt door de compiler/ABI
bewezen en begroot. Een view mag zichtbare resultaatomvang niet veranderen. Er wordt geen wrapperallocatie of heapgraphvergelijker voorgeschreven.
Een bounded canonical contract/DAG en de kosten van onbekende Fn-admission moeten
vóór de fysieke ABI-freeze worden bewezen.

### 5.4 Effecten en fysieke feiten

Iedere functie heeft een afgeleide en gecontroleerde summary. Een geschreven
effectset is een bovengrens met een echte garantie, geen verplichte inventarisatie
van compilerboekhouding. Houd afzonderlijk:

- lezen/schrijven van veranderlijke waarneembare toestand, allocatie, fouten,
  suspension en geordende I/O/MMIO;
- callbackmogelijkheden en de relevante contracten van die callbacks;
- backendfacts zoals fysieke reads, clobbers, safepoints, roots en collectorwerk;
- lexicale toestemming voor raw/unsafe operaties.

Een immutable capture maakt een call niet semantisch onzuiver omdat de omgeving
op de heap staat. Closureconstructie en closureaanroep hebben eigen effecten.
Een veilig ingekapselde systeemfunctie maakt gewone callers niet `unsafe`.
Een dynamische callee heeft de effectgrens van het expliciet gekozen dynamische
domein; ontbrekende inferentie mag die grens niet uit het niets verzinnen.
Een onbeperkte Value-callee kan iedere gewone functie bevatten en heeft daarom
als conservatieve grens state-read/write, allocatie, fouten, suspension en I/O/MMIO.
Dat volgt uit het expliciet gekozen domein; het geldt niet automatisch voor elke
Value-operator, Table-read of onbekende monomorfe call. Een smallere garantie
vereist een Fn-contract of bewijs van een kleinere calleeset. Raw/unsafe is geen
extra transitief effect.
Table-reads krijgen callbackeffecten als hun werkelijke metamethodcontract dat
vereist, niet omdat iedere fysieke load universeel effectvol zou zijn.

IRQ/noalloc/nosuspend-voorwaarden worden tot in de gegenereerde code bewezen.
Een verborgen poll of allocator in een beloofde leaf blijft een contractbreuk.
De oude vaste negen-bit effectindeling en implicatieregels zijn geen definitieve
nieuwe ABI. De spelling en serialisatie volgen het gesloten semantische model.

## 6. Publieke Lua-betekenis en bestaande afwijkingen

De bestaande publieke Lua-namen volgen het gekozen Lua 5.4-gedrag binnen de
ondersteunde taalvoorzieningen. BMSX behoudt zijn i32/f32-model, expliciete u32,
records/arrays/buffers, byte-strings, hardware-API's en determinisme. Dit is geen
toezegging van alle Lua-bibliotheken, userdata, finalizers, OS- of bestands-API's.
Ontbrekende voorzieningen worden als zodanig geïnventariseerd, niet nagebootst
met een succesvolle dummyroute. Lua zelf kent ook een 32-bit configuratie;
numerieke breedte alleen rechtvaardigt geen afwijkende argumentsemantiek.

| Bestaand geval | Doelbesluit |
| --- | --- |
| `rawequal = function(a,b) return a == b end` | Eigen raw-equalitysemantiek, twee aanwezige argumenten, exacte numerieke equality, geen `__eq`. Huidige gewone equality heeft zelf nog geen `__eq`; er wordt geen huidige metamethodcall gefingeerd |
| `select` met `selector & -1` en clamp naar 1 | Exacte selectorvalidatie; 0 en te negatieve indices geven fout, voorbij het einde geeft nul resultaten, nil-posities blijven tellen |
| `type` gevolgd door typenaamvergelijkingen in `tonumber` | Publieke `type` behouden; intern rechtstreeks classificeren, API-specifieke exacte conversie/argumentvalidatie |
| `table.insert/remove` | Lua-argumentvorm en bereik; geen fractionele flooring. `remove(t,n+1)` mag niet het laatste echte element wissen |
| `table.concat` | Toegestane string/number-elementen en echte integerindices; geen nil-gaten leegmaken of bool/Table-labels formatteren |
| `table.unpack` | Echte integerindices, inclusief negatieve keys; geen stringachtige herbasering, nul-default of fractionele flooring; exacte resultaatomvang |
| `print` | Nul resultaten; BMSX-console als uitvoerbestemming blijft |
| `tostring` en `..` | Afzonderlijke semantische owners en hun eigen metamethods; geen algemene concatenatie als universele formattering |
| Ongeldige ordering en `math.min/max` | Juiste fout-/metamethodroute; geen stil overslaan van onvergelijkbare waarden |
| `table.sort` | Comparator volgens truthiness; begrensde scans en passende fout bij vastgestelde invaliditeit. Geen volledige correctheidsbelofte voor willekeurige comparator |
| `getmetatable/setmetatable`, `pairs` | Correcte aanwezigheid, bescherming via `__metatable` en `__pairs` binnen ondersteunde waarden |
| `string.byte`, RNG-overloads/resultaten | De bestaande publieke naam krijgt haar Lua-bereik-/packcontract. BMSX-RNG en numerieke breedte blijven expliciet; geen desktopreeksidentiteit beloofd |
| `table.copy`, `collectgarbage('capacity')` | Expliciete BMSX-uitbreidingen met eigen contract; geen vervanging van standaardbetekenis |

De bestaande tests van nil-gaten, negatieve Table-indices, één nil uit `print`
en tolerante `math.min` zijn bewijs van huidige afwijkingen. Zij worden met de
semantische migratie aangepast; ze vormen geen ontwerpvetorecht.

Ondersteunde gewone dynamische operaties krijgen hun bijbehorende metamethods
en foutvolgorde; raw operaties slaan die bewust over. De inventaris benoemt per
operatie zoekvolgorde, argumenten, returnaanpassing, callbackeffecten en suspension.
De bestaande dynamische operaties omvatten `__index`, `__newindex`, `__len`,
`__call`, `__eq`, `__lt`, `__le`, `__concat` en de arithmetic-/bitmetamethods van
reeds ondersteunde operatoren. Publieke functies omvatten `__tostring`, `__pairs`
en `__metatable`; bestaande weak-tablewerking via `__mode` blijft. Dit activeert
geen userdata, `__gc`, `__close`, debugbibliotheek of andere nog ontbrekende
voorziening. Records/arrays krijgen niet stil de Table-metamethodmogelijkheden.
`#table` is met `__len` niet universeel i32: het eerste callbackresultaat kan een
andere waarde zijn. De Table-library controleert zelf waar een integerlengte
vereist is. `#array` en `#string` blijven concreet. Vergelijkingsmetamethods en
sortcomparators gebruiken truthiness; 0 is true.

Referentie-eigenaren: [Lua-manual](https://www.lua.org/manual/5.4/manual.html),
[basisbibliotheek](https://www.lua.org/source/5.4/lbaselib.c.html),
[argument/conversiehelpers](https://www.lua.org/source/5.4/lauxlib.c.html),
[Table-library](https://www.lua.org/source/5.4/ltablib.c.html),
[VM-operaties](https://www.lua.org/source/5.4/lvm.c.html).
De concrete implementatie hoeft hun C-code of algoritmekeuze niet over te nemen.

## 7. Immutable images, binding en de totale werkset

### 7.1 Gekozen model

ROM bevat onveranderlijke woorden en owner-lokale metadatareferences. De
compiler/linker en runtime-ABI vormen het benodigde live adres met de
daadwerkelijke image-/socketcontext. De CPU leest raw woorden via algemene
memory/constanttoegang. Hij classificeert geen String-, TypeDescriptor-,
SignatureDescriptor- of Fn-constanten en materialiseert geen volledige pool.

Een expliciete linkageblock is alleen toegestaan voor werkelijk tijdens
uitvoering te binden imports of levende canonical handles. Ieder slot heeft
een concrete bindingsreden, owner, maximum en retirement-/rollbackcontract.
Geen extra slot voor iedere ROM-constante en geen lazy hostpool die onbeperkt
groeit tot alle ooit gebruikte constanten. De exacte contextdrager hoort bij de
ABI; een nieuw verborgen register is geen onbesproken implementatiedetail.

Stringcontentgelijkheid en de huidige canonical identity blijven behouden over
System en beide sockets. Ongebruikte literalstrings hoeven geen vooraf
gematerialiseerde binding te krijgen. Een runtime internowner kan op gebruik
canonicaliseren met begrensde lookupcache; levende Stringidentiteiten blijven
via echte roots behouden. De autoritatieve membership van levende strings staat los van de wegwerpbare
lookupcache: alle gelijktijdig levende gelijke strings hebben één identiteit.
Een Table-key die als enige root overblijft moet na cache-eviction en constructie
van dezelfde bytes uit andere socket/RAM dezelfde ID en lookuphit blijven geven.
Alleen de oude key-ID onveranderd laten is onvoldoende als een nieuwe gelijke
string daarna een tweede live ID kan krijgen.
Binding mag de relevante stringbytes lezen, geen ongebruikte assets. De precieze
storage/pinningkeuze moet samen met Stringkeys, GC en save/replay in A2 sluiten.

### 7.2 De correctie is groter dan de relocatiefunctie

| Huidige bronbevinding | Verplichte correctie/gate |
| --- | --- |
| `relocateBlua32RomTypeReferences` kopieert bij patches de volledige ROM | Verwijder ROM-mutatie/clone en alle consumers; owner-relative metadata met lokale kwalificatie |
| `CPU.decodeConstantPool/materializeExecutionImage` kent taalconstanten en maakt volledige arrays | Raw constanttoegang; geen taaldecoder of volledige hostschaduw |
| `readRomFunctionDirectory` vraagt volledige TEXT, sorteert extents en loopt code door | Leg valid-PC/WIDE/branch/admission vast: welk producerbewijs wordt vertrouwd of bounded gelezen, welke fout is lokaal. Lazy maken mag niet ongemerkt foutmomenten veranderen |
| Decoded pages zonder eigen eviction; native cap sluit immutable code uit | Alle live decode/native/cacheopslag onder een doelbudget |
| `compile_image.cpp` alloceert functiepaginavector vóór warmupadmission | Admission vóór proportionele allocatie; begrensde compilewerkset |
| Herhaalde lineaire descriptorlookups en naamvergelijkingen | Eenmaal indexeren of doorzoekbare immutable directories; werk naar benodigde metadata/edges |
| `content.cpp` hasht bij eerste externe save/load volledige media | Contentidentiteit bij de producer/provider vastleggen en binden; geen verborgen first-save-volledige scan |
| `gc_thread_trace` scant stackroots zonder het meegegeven limit te gebruiken | Maximaal bewezen atomair rootwerk of correct snapshot/barrierprotocol; geen algemene quantumclaim op basis van alleen heapedges |

De native host gebruikt al read-only mmap; dat is geen volledige fysieke kopie.
De eis van een volledige span/adresruimte en de extra relocatiekopie blijven
afzonderlijke problemen. De huidige volledige `Uint8Array`/span-media-API bewijst
nog geen streaming. De nieuwe contracten definiëren bounded ranges/views, pinning,
miss/stall, twee sockets en snapshotbinding. Een volledige mmap blijft een
toegestane hostoptimalisatie als het target haar kan dragen. De provider bindt
contentidentiteit aan een coherente revisie: gedurende de geldige levensduur
leveren alle gelezen/gepinde ranges dezelfde bytes van die revisie. Een label
of read-only view alleen bewijst dat niet. De eigenaar sluit identiteit, revisie,
leases en replay zonder alsnog een volledige attach-/first-save-scan te eisen.

### 7.3 Levensduur van resident metadata

Iedere levende verwijzing die later metadata kan derefereren houdt de eigenaar
van die metadata levend: object.TypeId, Fn/prototype, stack-map/continuation en
cross-block type-/signatureedges. Markeer de owner vóór descriptorgebruik.
Een allocated-rangecheck is geen lifetimebewijs. Een closure die de poolowner
capturet dekt niet vanzelf een record dat langer leeft dan die closure.

Gebruik één duidelijk block-owner-edgeprotocol; geen permanent sterke globale
map die alle resident blocks vasthoudt. Hergebruik is pas toegestaan na de laatste
noodzakelijke edge en moet daarna ook mogelijk worden. Onmogelijke referentievormen
moeten door producer/admission worden afgedwongen, niet verondersteld.

### 7.4 Meetbare resourcevoorwaarden

Gebruik ten minste R=ROMbytes, T=TEXTbytes, N=constanten, D=descriptors/signatures,
E=metadataedges, B=levende bindings, P=gepinde pagina's, K=levende resident blocks
en C=continuations. Houd persistent geheugen, tijdelijk piekgeheugen en niet-
onderbreekbaar werk afzonderlijk bij.

- Vergroten van uitsluitend ongebruikte assets verandert bindingwerk/-geheugen
  niet; binding leest nul assetbytes en maakt nul volledige ROM-kopieën.
- Een gelijkblijvende gebruikte werkset met grotere ongebruikte code/constantdata
  veroorzaakt geen groei van een verplichte volledige hostschaduw.
- Tel decodepages, native code, dispatchcellen, metadata, in-flight compilation
  en pins gezamenlijk; immutable ROM-code is niet budgetvrij. Tel ook vaste
  machine/host/audio/video-opslag, guest-RAM, gelijktijdig oude/nieuwe publicatiestate,
  nog niet retirebare code en noodzakelijke fout-/voortgangswerkruimte. Gebruik één
  toerekening van RSS/gemapte pagina's, zonder dubbel tellen.
- Een volledig metadataonderzoek heeft expliciete kosten in D/E/naam-/contractbytes;
  geen ongemelde kwadratische herhaling per consumer.
- Uitputting van een versnellingscache heeft semantisch gelijkwaardige gewone
  uitvoering. De minimaal noodzakelijke media-fetch-/pinwerkset moet apart bewezen
  passen; bij ontbrekende noodzakelijke ranges geldt het concrete stall-/resource-
  contract. Dit belooft geen uitvoering met een willekeurig kleine paginareserve.

De huidige machine heeft 4 MiB geïnstalleerd guest-RAM en een 512 KiB resident-
codearena binnen dat RAM. Address windows zijn geen geïnstalleerd geheugen.
De SNES Mini-toolchain target Cortex-A7/ARMv7-A. Een volledig host-RSS/VA- en
latencybudget is in de onderzochte configuraties niet vastgelegd. De gezamenlijke
doelenvelop wordt vóór A1-productie/ISA-keuze vastgesteld, niet uit de 8 GiB-testcap
afgeleid. A2 implementeert vervolgens de structurele media-/cachecorrectie onder
dezelfde grenzen.

## 8. Herstelvolgorde en hervattingsgrens

De nieuwe volgorde is **R2 → D1 → A1 → A2 → L1 → R3 → C1…**. D1 is deze
ontwerpopdracht. A1 en A2 zijn complete architectuurcorrecties met hun volledige
consumerketens; geen tijdelijke adapters of half werkende masterfasen.

| Opdracht | Resultaat | Acceptatie vóór vervolg |
| --- | --- | --- |
| D1 | Dit besluit, generieke eisen, semantisch profiel, aangepaste plannen en checkpoints | Alleen ontwerp-/statuswijzigingen; production tree blijft R2 |
| A1 | Eerst gezamenlijke doelenvelop en per-opplafonds; daarna volwaardige scalarprimitieven/directe lowering en audit van inline/shared paden | TS/C++/JIT/encoder/tools gelijk; native arithmetic zonder computational helper/backedge; actuele output en cycles/bytes bewezen |
| A2 | Immutable images, raw constants, werkset-/lifetime-/media-eigenaren | Geen whole-ROMrelocatie of CPU-taalpool; bounded availability/cache; metadata- en continuationlifetime; save/replay/twee sockets |
| L1 herzien | Inferentie, packs, gewone typed/dynamische overgangen, effecten, ordinary callable/cellcontract, publieke Lua-semantiek en raw systeemgrenzen | Alle geraakte producers/consumers samen; geen representatierituelen, verloren cardinaliteit of semantische stdlibomwegen |
| R3 en compilerfasen | Slot/barrierkennis, vervolgens duurzame semantische IR en late fysieke plaatsing | Behouden eerdere semantiek/resource/codegates; geen uitstel van noodzakelijke correctheid tot C8/G1 |

A1 hoeft niet alle latere type-inferentie te bouwen, maar mag voor reeds bewezen
concrete operands geen ongeschikte lowering laten staan. A2 activeert geen
onafgeronde L1-signaturelayout. In L1 hoort alle noodzakelijke raw signedness-/
ABI-migratie om zijn contract waar te maken; M1 mag die voorwaarde niet uitstellen.
M1 behandelt daarna resterende interne systeemdata en specialisatie.

Vóór de L1-freeze wordt iedere bestaande publieke export en overload
geïnventariseerd: aanwezigheid/defaults, waarden/conversies, resultaatvorm, fouten,
metamethods en mutatievolgorde. Iedere afwijking krijgt een disposition en owner.
§6 bevat voorbeelden, geen volledige exportinventaris. Bestaande extra gevallen
omvatten `string.rep/sub/len`, pattern-/packnormalisatie en `math.abs`-conversie;
ze vallen niet buiten de scope omdat ze niet in de eerste steekproef stonden.

L1 begint pas na deze voorgangers en een sluitende semantische/fysieke contract-
freeze. Function48, Signature32, low-bit callablehandles, exacte Cell-offsets,
effectbits en de eerder voorgestelde opcodeprijzen zijn bewaarde kandidaten,
geen dwingende nieuwe architectuur. De herziening hervat L1 niet automatisch.

## 9. Acceptatiegevallen en bewijsgrenzen

De volgende gevallen zijn verplichte toekomstige owning gates, geen nieuw
uitgevoerde tests:

- Native arithmetic: u32 bereikgrenzen, nuldeling, signed floor/remainder,
  INT_MIN/-1, shifts buiten bereik, conversies, NaN/inf; volledige machinecode
  inclusief branches, calls, WIDE-woorden, temporaries en cycles.
- Libraryclassificatie: `tonumber` zonder tag→label→herkenning; gewone `type`
  behoudt zijn API; shadowing/vervanging blokkeert ongeldige builtinoptimalisatie.
- Calls: ontbrekend versus aanwezige nil, extra argument met bijwerking, nul
  resultaten versus één nil, open packs met gaten, colonreceiver eenmaal,
  protected unsigned returns en verschillende bekende returnvormen.
- Bronergonomie: het exacte state/rows/actor_ids-resetfragment hierboven werkt
  zonder box/unbox en bewaart allocatie-/argumentvolgorde en referencebarriers.
- Selectors: false/nil kiezen de andere operand vóór concrete narrowing; nul
  blijft truthy; concrete types gaan niet via een algemene Value-route.
- Public Lua-contracten: `select`-grenzen, raw versus gewone equality,
  metamethod/foutvolgorde, Table-grenzen, concat/unpack en ongeldige comparator.
- Images: assets vergroten zonder meer bindingwerk, lazy paginabeschikbaarheid,
  miss/fault/pinning, imports/twee sockets, uitgeputte caches en save/restore.
- Lifetime: resident object of continuation overleeft creatorclosure; eigenaar
  blijft live zolang nodig en wordt na laatste edge reclaimbaar.
- Toolchain: Node/browser/resident, TS/C++, debugger, rootmaps, metadata en
  snapshots zien hetzelfde contract; compilergeheugen en codeomvang blijven begroot.

Deze D1-wijziging voert geen nieuwe productiebuild, benchmark of testselectie uit.
Validatie bestaat uit bron-/primaire-documentatiecontrole, onafhankelijke reviews,
documentconsistentie, beperkte diffscope en exacte remote-treecontrole. Historische
L1-selecties gelden alleen voor hun toenmalige commits, nooit voor de latere
onvoltooide checkpoints. De R2-validatieregistratie wordt niet herschreven.

## 10. Bewaarde L1-tussenstanden

Alle vier zijn via de GitHub-app gepubliceerd en na verse fetch vergeleken met
de volledige lokale tree. Geen daarvan is geïntegreerd of geaccepteerd.

| Werk | Remote checkpoint | Gelijke lokale tree |
| --- | --- | --- |
| Integratie/resident compiler | [ee3c31ba1987c54032d607410d65e99609fbe0ff](https://github.com/Heer-Boaz/BMSX/commit/ee3c31ba1987c54032d607410d65e99609fbe0ff), `redesign/l1-checkpoint` | `1f8b5cac0` |
| Frontend | [d7305135e7d466ff57ffb0f2aa8993c4aaa50e59](https://github.com/Heer-Boaz/BMSX/commit/d7305135e7d466ff57ffb0f2aa8993c4aaa50e59), `redesign/l1-frontend` | `486a6c3b0f838c0ad204aa7b5fdd00d8fd2961d1` |
| Runtime/images | [4328d3b3def3edd88df43fe6523c4ce2637bb7d5](https://github.com/Heer-Boaz/BMSX/commit/4328d3b3def3edd88df43fe6523c4ce2637bb7d5), `redesign/l1-runtime` | `8d209cd56` |
| Bronmigratie | [574a70687c5f0fd5de44d625dc1597eb6d64558d](https://github.com/Heer-Boaz/BMSX/commit/574a70687c5f0fd5de44d625dc1597eb6d64558d), `redesign/l1-sources` | `048d53d35295c0b2a2bd56f430808462c696987d` |

Bekende beperkingen: frontendlowering is na latere edits niet uitgevoerd bewezen;
de resident contract/metadataowners zijn onvolledig aangesloten; het runtime-
checkpoint bevat teruggenomen CPU-constantbinding en een 0-based queue tegen
1-based arrays; de bronmigratie bevat onjuiste niet-nullable timelineannotaties
bij bestaande nil-argumenten. De 201 beoordeelde bronranden zijn geen 201 bewezen
contracten. Deze stukken zijn herbruikbaar bewijsmateriaal, geen mergekandidaten.

## 11. Actuele bronankers voor verdere uitvoering

De paden hieronder behoren tot de gecontroleerde d4b12b97-master; functienamen
zijn de zoekankers. De gepauzeerde varianten kunnen andere inhoud hebben.

- [Unsigned helper](../machine/bios/kernel/word_unsigned.lua),
  [multiword arithmetic](../machine/bios/kernel/word_arithmetic.lua),
  [concrete numeric lowering](../toolchain/ts/lua/compiler/word_numeric.ts).
- [Publieke basisfuncties](../machine/bios/base.lua),
  [Table-library](../machine/bios/table.lua),
  [waardeordening](../machine/bios/kernel/value_order.lua),
  [lengte](../machine/bios/kernel/value_length.lua).
- [Table-fastpaths](../toolchain/ts/lua/compiler/table_access.ts),
  [barrierovergang](../toolchain/ts/lua/compiler/table_store_barrier.ts),
  [keyhash](../machine/bios/kernel/table_reinsert.lua),
  [lookup](../machine/bios/kernel/table_grow.lua).
- [ROMrelocatie](../machine/ts/rompack/blua32_type_relocation.ts),
  [CPU/imagebinding](../machine/ts/machine/cpu/cpu.ts),
  [TEXT-admission](../machine/ts/machine/cpu/execution_image.ts).
- [Resident arena](../machine/bios/compiler/arena.lua),
  [managed tracing](../machine/bios/kernel/gc_managed_trace.lua),
  [threadroots](../machine/bios/kernel/gc_thread_trace.lua).

De oplossing behoudt correcte owners en vervangt aantoonbaar onjuiste contracts
volledig. Het bestaan van deze fouten bewijst geen noodzaak om de gehele BIOS
weg te gooien; de bestaande directe arithmetic, vaste recordvelden, Stringidentiteit
en gedeelde native functies zijn juist bouwstenen voor de correctie.
