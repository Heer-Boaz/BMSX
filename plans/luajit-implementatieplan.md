# LuaJIT als referentie voor de BMSX-runtime

*Dit is het oorspronkelijke plan. De beschrijving van de toenmalige JIT en de woorden ‘eerstvolgende implementatiestap’ verwijzen naar de gemeten uitgangssituatie, niet naar de actuele voortgang.*

**Dan zou ik het in drie grote opleveringen opdelen. De eerste is een structurele herbouw van de waarde- en geheugenanalyse van de JIT, inclusief lussen, functie-inlining en herstel bij uitgangen.** Dat vormt het fundament waarop zowel tabeltoegang als grotere stukken Lua efficiënt kunnen worden.

De bron die ik nu heb nagelezen maakt ook duidelijk waarom de huidige aanpak vastloopt: BMSX houdt sommige bewijzen slechts binnen een lokale scope bij en gooit herbruikbare veldinformatie bij iedere tabelwrite weg. LuaJIT onderscheidt juist **de identiteit van de tabel, de locatie van een veld en de waarde in dat veld**. Die drie hebben verschillende redenen om ongeldig te worden.

## Het grotere stappenplan

| Oplevering | Structurele verandering | Wanneer het onderdeel klaar is |
|---|---|---|
| **1. Compiler/JIT die over lussen en functies heen optimaliseert** | Eén gespecialiseerde SSA-pipeline met precieze geheugeneffecten, inlining, registertoewijzing en herstelbeschrijvingen voor uitgangen | De veldlus én beide actorprogramma’s verliezen de gemeten herhaalde lookups, publicaties en functieoverhead |
| **2. Tabelconstructie, allocator en GC als samenhangend geheel** | Bekende tabelstructuren rechtstreeks initialiseren; runtimewerk en GC-behandeling laten aansluiten op het daadwerkelijke objectmodel | Ook constructie en verwerking van grotere objectnetwerken hebben vergelijkbare werkkosten, inclusief collecties |
| **3. De volledige uitvoeringsketen op niveau brengen** | Compileroutput, interpreter, compilatiebeleid en native uitvoering samen beoordelen op echte workloads | De verbeteringen zijn terug te zien in wereldopbouw, kamerwissels en gameplay op de Mini, met correcte uitvoeringscontracten |

De huidige [referentiebron](../third_party/luajit/) en [vergelijkingsharness](../tests/benchmarks/luajit_compare/README.md) zijn het gereedschap voor deze drie opleveringen.

### Aanvulling: Omgaan met tijdelijke regressies

**Beslisregel voor alle drie de stappen:** waar de semantiek overeenkomt, volgen we het concrete mechanisme uit de [gepinde LuaJIT-bron](../third_party/luajit/), ook als een tussenstap trager is dan de vorige commit. We rapporteren de regressie en onderzoeken waardoor die ontstaat; op zichzelf is ze geen reden om het oude algoritme te behouden of terug te zetten. Alleen een concrete BMSX-eis rechtvaardigt een afwijking.

Bij een vertakking betekent dit: neem eerst het werkelijk uitgevoerde pad op. Een snapshot maakt hervatten op het andere pad mogelijk. Wordt die uitgang heet, dan koppelt de JIT daar een zijtrace aan. Extra returns zolang die koppeling ontbreekt, zijn geen reden om de niet-uitgevoerde tak alvast in de oorspronkelijke trace op te nemen. Zie [`lj_snap_restore`](../third_party/luajit/src/lj_snap.c) en [`trace_hotside` en `trace_stop`](../third_party/luajit/src/lj_trace.c).

### Aanvulling: Richting en algoritmen

**Er is geen reden om een eigen richting te verzinnen.** LuaJIT heeft al de beste algoritmen en wij zijn niet slimmer dan de developers van LuaJIT.

**Maak van een implementatiedetail geen BMSX-eis.** Wie van LuaJIT wil afwijken, verwijst eerst naar het geldende ontwerpcontract of een expliciet besluit van de gebruiker en laat met een concreet geval zien welke eis het LuaJIT-mechanisme zou schenden. Gaat het om gastgedrag, benoem dan wat een gastprogramma volgens die afspraak mag waarnemen of sturen. Bestaande code, een test of een meting kan aantonen dát iets anders werkt, niet dat het zo móét werken. Zonder aangetoond conflict volgen we LuaJIT. Is een nieuwe ontwerpbeslissing nodig, leg die dan eerst aan de gebruiker voor.

## 1. Eén optimalisatiemodel voor waarden, geheugen, lussen en functies

Dit is de **concrete eerstvolgende implementatiestap**.

BMSX heeft al een regionstructuur, typepropagatie en livenessanalyse. Het ontbrekende fundament zit vooral in hoe waarde-identiteit en geheugenkennis over die regio worden behouden. In de gemeten basis maakt `NativeSlotValues::beginScope()` bijvoorbeeld nieuwe onafhankelijke identiteiten aan, en wist de veldanalyse haar kandidaten bij iedere tabelwrite. Dat staat daadwerkelijk in [`value_flow.cpp`](../machine/cpp/machine/cpu/jit/ir/value_flow.cpp) en [`field_addresses.cpp`](../machine/cpp/machine/cpu/jit/ir/field_addresses.cpp).

### Het essentiële nieuwe onderscheid

Neem:

```lua
p.x = p.x + p.vx
total = total + p.x + p.y
```

Na de eerste regel moet de optimizer weten:

| Feit | Gevolg van de write naar bestaand veld `x` |
|---|---|
| `p` verwijst naar dezelfde tabel | Blijft geldig, zolang geen relevante andere operatie dit verandert |
| De locatie van `x` in die tabel | Blijft geldig als de opslagstructuur niet verandert |
| De vorige waarde van `x` | Wordt vervangen door het resultaat van de optelling |
| De waarde van `y` en `vx` | Blijft geldig wanneer bewezen is dat de write die locaties niet raakt |

Daarmee kan de tweede regel de **zojuist berekende x direct gebruiken**. Er hoeft geen nieuwe lookup of load voor x te komen.

Dit mechanisme staat concreet in LuaJIT:

- `aa_ahref()` bepaalt of twee tabeltoegangen dezelfde locatie, verschillende locaties of mogelijk dezelfde locatie gebruiken.
- `fwd_ahload()` geeft bij een write naar exact dezelfde locatie direct de opgeslagen SSA-waarde terug.
- `lj_opt_fwd_tptr()` controleert afzonderlijk of tabelstructuur en opslagadressen nog geldig zijn. Een gewone scalarwrite wordt daar niet automatisch gelijkgesteld aan een structurele tabelwijziging.
  Zie [`lj_opt_mem.c`](../third_party/luajit/src/lj_opt_mem.c).

### Dit moet in dezelfde oplevering doorwerken naar lussen en calls

Het nieuwe model moet vervolgens vier dingen als één geheel ondersteunen:

1. **Waarden en bewijzen over lusiteraties heen behouden.**
   De tabeladressen en snelheden uit de veldlus zijn invariant; x, y, de som en de teller veranderen per ronde. LuaJIT verwerkt dit via `loop_unroll()`, hergebruik van dezelfde optimalisaties en PHI-waarden voor de veranderende toestand. Dat staat in [`lj_opt_loop.c`](../third_party/luajit/src/lj_opt_loop.c).

2. **Gewone Lua-functies opnemen in dezelfde optimaliseerbare uitvoering.**
   Bij `lj_record_call()` verschuift LuaJIT de virtuele framepositie van de recorder en gaat het verder met opnemen. De broncode-call hoeft daardoor geen machine-call te worden. Dit verklaart de actor-test waarin `move`, `update_status` en `update_actor` samen worden geoptimaliseerd. Zie [`lj_record.c`](../third_party/luajit/src/lj_record.c).

3. **Registers toewijzen aan die waarden en hun levensduur.**
   Een waarde moet niet verplicht naar een VM-slot worden teruggeschreven doordat de broncode een tijdelijk register of functiegrens passeert. Ook dit hoort bij de eerste oplevering; anders eindigt een betere IR alsnog in overmatige spills en publicaties.

4. **Bij een echte uitgang de juiste VM-toestand kunnen reconstrueren.**
   Voor guards, budgetuitgangen en andere noodzakelijke overgangen moet duidelijk zijn waar iedere benodigde waarde en ieder geïnlined frame zich bevindt. LuaJIT gebruikt daarvoor onder meer `lj_snap_restore()`. Dat herstelt register-/frametoestand; het draait reeds uitgevoerde heapwrites niet terug. Zie [`lj_snap.c`](../third_party/luajit/src/lj_snap.c).

**De grant- en exitregels moeten dus vanaf het begin in dit model zitten.** Waarden in registers houden en latere reads vervangen betekent niet dat we heapwrites zomaar voorbij een waarneembare uitgang mogen verplaatsen.

### Bewijs dat deze oplevering werkt

De bestaande drie soorten programma’s vormen samen de acceptatie:

- **Veldlus:** de acht herhaalde upvalueprocedures verdwijnen uit de gewone lusronde; stabiele veldadressen worden behouden; latere reads gebruiken de berekende waarden.
- **Actor-update inline:** binnen het verwerken van één actor worden eerder bewezen adressen en waarden hergebruikt.
- **Actor-update met functies:** de geschikte functies worden onderdeel van dezelfde optimalisatie, waardoor hun aanroep-/terugkeerpoorten uit het hete pad verdwijnen.

De veldlus is hiermee de eerste controle op een algemeen bruikbaar model. **De oplevering is pas compleet als dezelfde mechanismen ook de grotere actorprogramma’s verbeteren.**

## 2. Tabelconstructie, allocator en GC gezamenlijk aanpakken

Een snelle bestaande tabel gebruiken en een wereld vol nieuwe tabellen bouwen zijn verschillende kostenposten. Daarom krijgt constructie een eigen grote oplevering, voortbouwend op het eerste model.

Er bestaat in BMSX al recordfusie. Maar `collectRecordFields()` verlangt een zeer specifieke opeenvolging van veldwrites naar hetzelfde register. Een tussenliggende berekening of een andere operatie kan die herkenning afbreken. Dat is zichtbaar in [`record_fusion.cpp`](../machine/cpp/machine/cpu/jit/ir/record_fusion.cpp).

De structurele verandering wordt:

**Herken de betekenis van een tabelconstructie in de IR: een nieuwe tabel, bekende sleutels, hun waarden en de momenten waarop het object bereikbaar wordt.**

Daaruit volgen:

- Een vooraf bepaalde opslagindeling voor bekende velden.
- Rechtstreekse initialisatie van die velden.
- Correcte afzonderlijke objectidentiteiten voor geneste tabellen.
- De noodzakelijke GC-registratie en schrijfbarrières op de plaatsen waar het GC-algoritme ze vereist.
- Een algemene invoeg-/groeiroute voor werkelijk dynamische wijzigingen.

De concrete referentie is onder meer `lj_tab_dup()`: LuaJIT maakt een nieuwe tabel met passende afmetingen, kopieert de template-inhoud en past interne verwijzingen aan. Het lost de bekende sleutels daardoor niet voor iedere instantie opnieuw op. Zie [`lj_tab.c`](../third_party/luajit/src/lj_tab.c).

De allocator en GC horen hierbij omdat een efficiënte constructor alsnog kan worden gedomineerd door allocatieboekhouding of het telkens doorlopen van objecten.

**Acceptatie:** de grotere constructieproef en echte objectnetwerken, met alle runtimehelpers en relevante GC-arbeid meegeteld. De eerdere metingen lieten immers zien dat de gekozen GC-fase de totale factor sterk beïnvloedt. Let op dat tijdelijke regressies tijdens de implementatie mogelijk zijn en geen reden zijn om af te wijken van LuaJIT's aanpak.

## 3. Zorgen dat de hele uitvoering de winst benut

Daarna moet de volledige keten hetzelfde niveau halen. Goed gegenereerde code levert weinig op als een belangrijk deel van het programma lang in de interpreter blijft of geschikte code nauwelijks wordt gepubliceerd.

Deze oplevering omvat daarom:

- **Compiler en interpreter:** welke onnodige werkzaamheden blijven vóór native uitvoering over, en welke daarvan kan de compiler al voorkomen?
- **Compilatie en publicatie:** worden de belangrijke lussen en functies tijdig gecompileerd en daadwerkelijk gebruikt, zonder overmatige hercompilatie?
- **Echte workloads:** wereldopbouw, kamerwissels en gewone gameplay, inclusief helpers, allocatie, GC en noodzakelijke uitgangen.
- **Semantische integratie:** correcte waarden, fouten, aliasing, gastcyclusboekhouding en hervatting; runtimewijzigingen worden passend in TS en C++ doorgevoerd.

Tijdens de implementatie blijven de bestaande gerichte QEMU-proeven het belangrijkste middel om extra instructies, geheugenverkeer en aanroepen zichtbaar te maken.

## Wat Codex hierna concreet moet bouwen

De eerstvolgende opdracht zou dus zijn:

> **Vervang de lokale waarde- en veldbewijzen van de huidige JIT door één gespecialiseerde SSA-analyse over hete lussen en geïnlineerde callees. Neem LuaJITs concrete mechanismen voor aliasanalyse, load/store-forwarding, lusrecurrences en herstel bij uitgangen als uitgangspunt. Laat zowel de veldlus als beide actorprogramma’s via deze algemene implementatie compacter worden.**

Dat is een substantiële eerste oplevering met toekomst: dezelfde waarde- en effectenanalyse maakt daarna ook bredere constructoroptimalisatie mogelijk.

**“Dezelfde performance als LuaJIT” blijft het te bewijzen einddoel.** We kunnen nu geen exact percentage beloven. Wel kunnen we eisen dat de grote, gemeten bronnen van extra werk verdwijnen en dat overblijvende verschillen met concrete code en noodzakelijke BMSX-contracten worden verklaard. De broncode en de vergelijkingsharness maken dat nu toetsbaar.
