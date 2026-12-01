# blua32: uitvoeringsplan voor taal, runtime en compiler

Opgesteld op 1 december 2026 voor overdracht tussen ChatGPT-/Codex-conversaties.

Repository: <https://github.com/Heer-Boaz/BMSX>

**Integratie R1 en R2:** managed records en de R1-`runtime_bench`-consumerovergang zijn afgerond; implementatie, metingen en bekende baselineafwijkingen staan in [R1.md](blua32-redesign-reports/R1.md). De R2-uitvoeringsbron bevat typed arrays met hun aangewezen echte consumers, de ingebouwde `buffer<T>`-collectie en de daarvoor benodigde volledige typed `u32`-semantiek. Het Buffer/u32-activeringsconflict is hiermee inhoudelijk opgelost; de concrete contracten staan in [R2-buffer.md](blua32-redesign-reports/R2-buffer.md), [R2-u32-compiler.md](blua32-redesign-reports/R2-u32-compiler.md) en het [contractregister](blua32-redesign-contracts.md). De gezamenlijke acceptatie is geslaagd (153/153 vaste budgetcontroles en 75/75 aanvullende Buffercontroles); metingen en publicatie staan in [R2.md](blua32-redesign-reports/R2.md) en de [voortgang](blua32-redesign-status.md). L1 is daarna gestart en op gebruikersverzoek gepauzeerd. De [D1-ontwerpherziening](blua32-redesign-design-review.md) vervangt de eerdere toekomstige taal-/machine-/imagekeuzes en voegt A1/A2 vóór hervatting van L1 in. Productiecode blijft R2; deze publicatie bevat alleen ontwerp en status.

Dit is een uitvoeringsopdracht voor een overeengekomen architectuurrichting. De code en de actuele `AGENTS.md` blijven de bron voor bestaand gedrag. Controleer iedere voorgestelde fasegrens tegen de actuele implementatie. Een noodzakelijke correctie van dit plan mag geen aanleiding worden om het eindontwerp te verkleinen, een verkeerd model in te pakken of ontbrekende voorwaarden met een fallback te omzeilen.

## 1. Opdracht en eindresultaat

De gebruiker wil een structurele herbouw. Migratiekosten, hoeveelheid werk en behoud van bestaande implementaties zijn geen argumenten om een slechter eindontwerp te kiezen.

Het gekozen eindresultaat:

- blua behoudt zijn Lua-achtige schrijfwijze. Dit plan voert geen migratie naar C uit.
- Functies hebben complete bekende parameter-/pack-/effectcontracten, afgeleid uit body, context en interfaces waar mogelijk. Geen verplichte herhaling van afleidbare kennis; ontbrekend monomorf bewijs wordt geen impliciete `Any`/`Value`.
- Gewone spelgegevens gebruiken managed records met vaste velden en homogene typed arrays. Echte dynamiek gebruikt expliciete `Table`- en `Value`-types.
- De GC traceert records en arrays aan de hand van onveranderlijke typedescriptors. Scalarvelden worden niet als dynamische tabelslots bezocht.
- De BIOS-kernel gebruikt een getypeerde systeemlaag voor woorden, adressen, descriptors, allocator, collector en hardware. Dynamische waarden bestaan alleen aan een inhoudelijk dynamische grens.
- De compiler heeft duurzame semantische SSA, afzonderlijke type- en representatiefeiten, een aparte machine-IR en late ABI-/registerplaatsing.
- De compiler blijft bruikbaar in Node én in de browser-IDE. Hetzelfde guestcontract blijft uitvoerbaar in de TypeScript- en C++-machine.
- Er blijft één productiecompiler, één eigenaar per runtimecontract en één actueel artifact-/ABI-contract bestaan.
- De CPU blijft RISC: elementaire native arithmetic gebruikt machineprimitieven/korte sequences; Tables, metamethods en GC blijven software.
- ROM en constants krijgen expliciete immutable owners en bounded toegang; totale live en tijdelijke werksets moeten op de doelhardware passen.
- Gewone Lua-bronvormen behouden hun betekenis. De compiler bezit representatieovergangen; interne software gebruikt bestaande classificatie rechtstreeks, zonder publiek typelabel als tussenprotocol.
- Generated code heeft per operatie concrete instructie-/branch-/call-/code-/resourcebudgetten. Inlining is een kostenkeuze, geen bewijs van efficiëntie.

### De beslissende volgorde

**R1/R2 blijven de productbasis. D1 corrigeert het doelcontract. Eerst A1 voor machineprimitieven/codekwaliteit en A2 voor images/werkset/lifetime; vervolgens de herziene L1 en de compilerkern.**

De volledige afweging, bronbevindingen en hervattingsgrens staan in D1. Correcte bestaande owners blijven bruikbaar; aantoonbaar verkeerde contracts worden volledig vervangen. Geen automatische integratie van de gepauzeerde L1-checkpoints.

Een managed record dat via een raw pointer alleen in een test blijft leven, is geen voltooide feature. De vroege record- en arrayfasen bevatten ook compilerroots, tracing, barriers, sweep, tooling en een echte gebruiker van de feature. Hun definitieve runtimecontract blijft bestaan wanneer later de compilerimplementatie wordt vervangen.

## 2. Startprompt voor een nieuwe conversatie

Geef een nieuwe conversatie deze prompt. Vervang `00` door de gewenste opdracht-ID, of gebruik `volgende` voor de eerstvolgende opdracht in de standaardvolgorde.

```text
Werk in https://github.com/Heer-Boaz/BMSX.

Lees de actuele AGENTS.md-bestanden, plans/blua32-redesign.md en
plans/blua32-redesign-status.md en plans/blua32-redesign-design-review.md.
Voer de gekozen opdracht <ID> volledig uit. Bij `volgende` is na D1 A1 aan de
beurt; L1 blijft gepauzeerd tot haar nieuwe voorgangers en freeze gereed zijn.
Het plan is de overdracht; controleer de genoemde eigenaars en afhankelijkheden
tegen de actuele code. Voer de implementatie uit, niet alleen een nieuwe analyse
of een nieuw plan.

Werk standaard rechtstreeks op de actuele master. Fetch eerst origin en werk
alleen op een schone, bijgewerkte uitgangsstand; behoud andermans lokale werk.
Er is toestemming om het noodzakelijke werk te doen, relevante tests en metingen
uit te voeren, afgeronde wijzigingen te committen en naar origin/master te pushen.
Vraag daarvoor niet opnieuw om bevestiging.

Gebruik aparte branches/worktrees voor werkelijk onafhankelijk parallel werk
volgens het plan. Bewaar daarnaast samenhangende tussenstanden op een expliciete
checkpointwerkbranch volgens §3, ook tijdens langdurig sequentieel werk. Leg taak,
eigenaars, basiscommit en integratie-eigenaar vast. Een checkpoint is niet
geïntegreerd; de fase is pas gereed na gevalideerde integratie op master.

Respecteer de architectuur: definitieve records/arrays en GC-contracten, expliciete
dynamische Table/Value, blijvende SSA, gescheiden representatie en late ABI.
Geen tijdelijke shims, oude-IR-adapters, v1/v2-switches, stille Any-fallbacks,
hostobjecten als guestrepresentatie of uitgestelde verwijdering van vervangen code.
Een gewijzigd contract omvat alle producenten en consumenten in dezelfde wijziging.

Gebruik de voorgeschreven begrensde npm-testroutes. Meet de gewijzigde contracten
en hot paths; verlaag geen kwaliteit, semantiek of hardwarelimiet om een gate te halen.
Een vooraf bestaande testfout is alleen uitgezonderd na concrete vergelijking met
de uitgangscommit. Een ontbrekende essentiële voorwaarde is een blokkade, geen
reden om een omweg te bouwen.

Werk voortgang en overdracht bij, commit de complete fase, push en controleer de
remote commit. Meld wat veranderde, welke oude eigenaar verdween, wat is getest
en gemeten, de commit(s), pushstatus en de precieze volgende opdracht.
Stop na deze opdracht; begin geen ongevraagde volgende architectuurfase.
```

Als een opdracht over een vervolgconversatie loopt, geef ook het laatste overdrachtsrapport en de actuele branch-/commitinformatie mee. Een grote fase wordt niet kunstmatig verkleind om binnen één antwoord klaar te lijken. Gebruik waar nodig de expliciete parallelle deelopdrachten uit §7; een gedeeltelijk vervangen contract mag niet als afgeronde masterfase worden gepubliceerd. **C5, C6 en C7 zijn componentopdrachten binnen integratieopdracht I1.** Geef na C4 standaard `I1` als opdracht; afzonderlijke C5/C6/C7-conversaties werken uitsluitend als de afgesproken parallelle componenttaken.

## 3. Werkwijze, Git en overdracht

### Voor iedere opdracht

1. Lees `AGENTS.md`, toepasselijke onderliggende instructies, dit plan en het [voortgangsbestand](blua32-redesign-status.md).
2. Controleer worktree, branch, remote en uitgangscommit. Fetch `origin`; gebruik op een schone master een fast-forward naar `origin/master`. Geen reset, automatische stash of overschrijving van onbekend werk.
3. Controleer of de vereiste contracten werkelijk aanwezig zijn. Een statusregel is geen vervanging voor broninspectie.
4. Leg in het opdrachtrapport vast: uitgangs-SHA, eigenaars, contractwijziging, geraakte consumers en concrete gates. Hergebruik actuele fixtures en eerdere betrouwbare metingen.
5. Voer de complete contractwijziging uit. Verwijder de vervangen eigenaar en zijn productieconsumenten in dezelfde integratie.

Een ontbrekende essentiële voorwaarde wordt met bronbewijs gemeld, overeenkomstig `AGENTS.md`. Markeer de opdracht als geblokkeerd en benoem de concrete voorganger of aangepaste integratiegrens. Bouw geen adapter om toch een groene test te krijgen. Dit vraagt niet automatisch om nieuwe toestemming voor werk dat al in een gereedstaande voorganger is opgedragen.

### Regelmatig gepushte checkpoints

Bewaar voortgang in de remote repository tijdens de uitvoering. Een lokale commit, tijdelijke werkboom of conversatielog is geen duurzaam checkpoint. De R1-reconstructie na verlies van de lokale omgeving maakt dit een expliciete werkverplichting.

- Commit en push na ieder afgerond samenhangend subonderdeel. Doe bij langdurig werk ook tussentijdse expliciete checkpoints, in ieder geval vóór een lange meetreeks, omgevingswissel of verwachte onderbreking.
- Gebruik daarvoor een duidelijk benoemde werkbranch, bijvoorbeeld `redesign/<opdracht>-checkpoint`. Registreer de basis en eigenaar. Een checkpoint mag open werk bevatten, maar vermeldt wat werkt, wat nog ontbreekt en welke gates wel of niet zijn uitgevoerd. Markeer het duidelijk als **niet geïntegreerd**.
- Bewaar de feitelijke bronwijzigingen, reproduceerbare commandorecepten en kleine relevante bewijsdatasets samen. Neem geen grote buildcaches, dependencydirectories, gegenereerde ROMs, credentials of onbekend gebruikerswerk mee. Een beknopte samenvatting vervangt de gewijzigde bron niet.
- Master blijft de publicatiegrens voor de complete fasemigratie met alle geraakte producenten/consumers en gates. Regelmatige checkpoints geven geen toestemming om halve contractovergangen op master te publiceren of de opdracht te verkleinen.

De agent voert commit en push zelf uit in zijn beschikbare omgeving. Als de CLI geen GitHub-inloggegevens kan lezen, gebruik dan de gekoppelde GitHub-app wanneer die voor dezelfde al geautoriseerde repositoryactie beschikbaar is. Vraag bestaande toestemming niet opnieuw en schuif geen onuitvoerbare lokale opdrachten naar de gebruiker. Ontbreekt ook daar de toegang of blokkeert een repositoryregel de actie, meld dan precies welke publicatie is geblokkeerd en welke commit nog alleen lokaal bestaat.

Verifieer vóór een ref-update de verwachte remote SHA. Gebruik bij een app/API-update een expected-SHA-controle of gelijkwaardige lease, en bij gewone Git-publicatie een non-force fast-forward. Een gewijzigde remote ref wordt opnieuw gefetcht en veilig geïntegreerd; andermans commits worden niet overschreven. Deze controle autoriseert geen force-push of herschrijven van master.

Doe na iedere publicatie een verse fetch. Controleer de werkelijk gepubliceerde commit en vergelijk zijn bestandstree exact met de gecontroleerde lokale tree. Als de remote inmiddels verder is gegaan, bewijs dat de eigen commit een ancestor is en vergelijk de tree van die gepubliceerde commit, niet die van de latere head. Alleen een geslaagde API-respons of lokale commit is onvoldoende publicatiebewijs.

Geef bij een checkpoint of overdracht compact door: basis-SHA, werkbranch, gepubliceerde commit-SHA en tree, gedaan werk, open werk en uitgevoerde/ontbrekende gates. Zo kan een vervolgconversatie vanaf Git verder zonder afhankelijk te zijn van verdwenen scratchbestanden of context.

### Committen en pushen is onderdeel van gereed

- Standaard is er **één schrijver naar master**. Parallelle gesprekken schrijven nooit ieder zelfstandig naar dezelfde masterwerkboom.
- Commit inhoudelijke, complete contractwijzigingen met tests en overdracht. Neem geen tijdelijke profielen, ROMs, dependencydirectories of onbekende gebruikerswijzigingen mee.
- Stage expliciete taakbestanden en controleer de staged diff. Een commit bevat de daadwerkelijke bronwijziging en geen claim dat niet-uitgevoerde tests geslaagd zijn.
- Fetch vlak vóór publicatie opnieuw. Als master is veranderd: integreer de nieuwe commits zonder andermans werk te herschrijven en herhaal de concrete gates die die integratie raakt.
- Push zonder force. Geen `--force`, geen force-with-lease op master en geen herschrijven van reeds gepubliceerde commits.
- Doe na de push een verse fetch en controleer commit én bestandstree tegen de gecontroleerde lokale oplevering. Als master daarna verder is gegaan, bewijs dat de eigen commit een ancestor van de actuele remote head is en vergelijk diens tree; eis dan geen onmogelijke head-SHA-gelijkheid.
- Committen is geen bewijs van pushen. Meld een mislukte of geblokkeerde push expliciet en bewaar de lokale commit.
- Branchbescherming of een afwijzing door automatische goedkeuringscontrole wordt niet omzeild. Gebruik de toegestane route, bijvoorbeeld een PR indien de repository dat vereist, en meld de exacte resterende blokkade. De toestemming in deze opdracht heft technische toegangscontroles niet op.

### Duurzame voortgang

Het centrale statusbestand wordt door de master-/integratie-eigenaar bijgewerkt. Parallelle branches wijzigen alleen hun eigen rapport onder `plans/blua32-redesign-reports/<ID>.md`; zo ontstaat geen strijd om dezelfde voortgangstabel.

Elk rapport bevat:

- opdracht-ID, basiscommit en gerealiseerd contract;
- actuele bron-/testeigenaars en verwijderde oude eigenaar;
- exacte testcommando's, uitkomst en relevante bestaande baselinefouten;
- vergelijkbare meetresultaten met workload, instellingen en omgeving;
- eventuele open blokkades, zonder ze als voltooid te tellen;
- precieze volgende opdracht en noodzakelijke integratievolgorde.

De rapportupdate hoort bij de implementatiecommit. Zet niet de nog onbekende eigen commit-SHA in diezelfde commit. Gitgeschiedenis is daarvoor de bron; de afsluitende chat vermeldt de werkelijke SHA. Een volgende opdracht mag de voorganger-SHA in de tabel invullen.

### Regels die gedurende het hele traject gelden

- Geen versioning of backwardscompatibility. Geen runtime-ABI-/formaatversies, capabilityonderhandeling, historische decoders, migratiefallbacks of tweede productcompiler. Iedere contractwijziging vervangt alle producenten en consumers tegelijk en vereist invalidatie van afgeleide artifacts/caches en volledige herbouw. Een historische checkout mag uitsluitend als externe gedragsreferentie dienen.
- Geen route `oude register-IR -> nieuwe SSA -> oude register-IR` als architectuurmijlpaal.
- Een definitieve dynamische `Table` naast een definitief managed `record` is geen compatibiliteitslaag: het zijn verschillende taalvoorzieningen. Een record stilzwijgend als Table implementeren is verboden.
- Geen verhoging van RAM-/ROM-limieten, testgeheugenlimieten of uitschakeling van GC/optimalisaties om de metingen te laten slagen.
- Geen hostintrinsics die guestwerk uit de meting halen. Een gedeelde native uitvoering van een expliciet machinecontract is toegestaan met dezelfde cycles, faults, memory- en interruptsemantiek; zij is geen verborgen taalservice. Wijzigingen aan gedeelde machinecontracten omvatten TS, C++, ROM/linker, BIOS, debugger en overige readers.
- Behoud numeric semantics, interrupts, coroutine-/exceptiongedrag, replay en het overeengekomen hot-resumecontract. Een gewijzigd type/layout vereist herbouw van de getroffen artifacts. Valideer de actuele inhoud en concrete type-/signaturebindingen; ondersteun geen eerdere formaten en voeg daarvoor geen versiemechanisme toe.
- De eerder geparkeerde Pietious/Float/DBE-bug is geen afzonderlijke werkstroom in dit plan. Alleen wanneer een owning gate aantoonbaar dezelfde fout raakt, behandel de noodzakelijke onderliggende correctheid met gerichte scope.
- Bewerk geen oude handleidingen onder `docs/` zonder opdracht. Het bijwerken van dit uitvoeringsplan en de bijbehorende overdracht is wel onderdeel van deze opdracht.

## 4. Vast vertrekpunt en te toetsen claims

De architectuurreview vond plaats op compilercommit `f1a232cb2ea7de9dec6fbf14b3898a214a7e877b`. Bij het opstellen van dit plan is master bijgewerkt tot `bf6b537f7f456ca6561508fe8f378d0d6fac4972`; de tussenliggende wijziging betrof editorconfiguratie. Iedere nieuwe opdracht gebruikt de dan actuele master, niet blind deze historische SHA.

### Bestaande, gemeten compilerbaseline

Op dezelfde meetmachine, drie verse processen per target/variant, debug/O3 en geïsoleerde stores:

| Lua-compilatie | Vóór `f1a232c` | Na `f1a232c` |
| --- | ---: | ---: |
| BIOS, mediaan | 10,21 s | 9,05 s |
| Pietious, mediaan | 34,06 s | 29,38 s |

Pietious gebruikte nog ongeveer 2,1 GiB piek-RSS. Executablebytes en gedecodeerde debugsymbolen bleven gelijk. Dit bewijst winst in de compilerimplementatie, niet een opgelost geheugenprobleem. De commitbeschrijving bevat de meetopzet en de beperkte teststatus: 116 gerichte tests groen; de bredere selectie is onderbroken en de 35 daar gerapporteerde fouten bestonden ook op de parent. Claim geen volledig groene historische testsuite.

De eerdere BIOS-ROMoverflow was voor een belangrijk deel een probleem met ingebedde debugsymbolen. Houd executablebytes, debugmetadata en totale ROM apart. Bestaande limieten blijven gelden.

### Historische GC-cijfers uit Claudes aangeleverde review

De gebruiker leverde een ouder wereldopbouwprofiel aan: circa 52% guestcycli in GC, 19,5% stores, 14% reads en 0,9% cartcode; circa 22 volledige collecties bij 33.000 tabellen. Dat profiel dateert van vóór recente table-loweringwijzigingen. De percentages en epochcount zijn **geen actuele baseline** en de precieze meetmethode is hier niet geverifieerd.

De huidige bron ondersteunt wel de architecturale aanleiding:

- [gc_table_trace.lua](../machine/bios/kernel/gc_table_trace.lua) scant array-/hashcapaciteit en classificeert levende keys/values dynamisch, ook bij scalarvelden.
- [gc_objects.lua](../machine/bios/kernel/gc_objects.lua) en [dlmalloc_record.lua](../machine/bios/kernel/dlmalloc_record.lua) laten zien dat een Table meerdere fysieke allocaties en frees kan hebben.
- [heap_admission.lua](../machine/bios/kernel/heap_admission.lua) kent verschillende pacing-/assistpaden. Minder tracewerk bewijst niet automatisch minder collecties.
- [gc_full.lua](../machine/bios/kernel/gc_full.lua) gebruikt `full_epochs` als resterend werk voor een lopende full-collection, niet als cumulatieve collection counter.

Splits GC-kosten daarom in hoeveelheid bezocht werk, guestcycli per bezoek, allocatie/sweep/barriers en frequentie/triggers van collecties. De BIOS wordt door dezelfde compiler gecompileerd: betere collectorcode en een beter datamodel kunnen allebei winst geven. Verwar guest-GC niet met de host-GC van Node tijdens compilatie.

### Twee aanvullende bronfeiten

ROM-strings krijgen al een inhoudshash in [blua32_rom_strings.ts](../toolchain/ts/rompack/blua32_rom_strings.ts). Dynamische Table-buckets gebruiken voor String-keys momenteel de geïnterneerde identiteit in [table_reinsert.lua](../machine/bios/kernel/table_reinsert.lua). De bestaande inhoudshash voor Table-buckets gebruiken is een aparte keuze; records hebben geen hash nodig. Voeg geen tweede inhoudshash toe en wijzig niet slechts één lookup-/insertowner.

De browser-IDE compileert werkelijk in-process via [lua_pipeline.ts](../ide/runtime/lua_pipeline.ts) en [source_media.ts](../ide/workbench/services/execution/source_media.ts). Browseruitvoerbaarheid is dus een productgate. C als brontaal, LLVM als backend en Wasm als uitvoeringsvorm zijn verschillende besluiten. Dit plan kiest de getypeerde blua-richting en maakt geen ongevraagde C-/LLVM-migratie.

## 5. Contracten die opdracht 00 moet vastleggen

Opdracht 00 heeft deze keuzes oorspronkelijk vastgelegd. D1 herziet aantoonbaar onjuiste toekomstige afspraken expliciet; het actuele contractregister en D1 gelden samen. Implementatie kiest semantiek niet ad hoc opnieuw, maar behandelt de oude fysieke L1-layouts niet langer als aangenomen freeze. Onderstaande namen zijn ontwerpbegrippen, geen claim dat die syntax nu al bestaat.

| Onderwerp | Vereist besluit |
| --- | --- |
| Scalars | Concrete `i32`, `u32`, `f32`, `bool`; literal typing, overflow, shifts, floor division, conversies en NaN-gedrag. |
| Functies | Complete gepubliceerde contracten met body-/context-/SCC-inferentie; Lua-packs, aanwezigheid, result adjustment en gewone receivers. Fysieke ariteit bepaalt geen taalregel. |
| Records | Managed referentie-identiteit, vaste velden/offsets, onveranderlijk TypeId en referencedescriptor. Geen key-addition, `pairs()` of metatable alsof het een Table is. |
| Inline structs | Vast-layout inline data, onderscheiden van managed recordreferences. Referencevelden en toegestane opslaglocaties expliciet. |
| Arrays | Managed, homogeen, concrete stride en vaste lengte. Indexbasis, bounds, initialisatie en foutgedrag vast. Groei is een aparte containeroperatie. |
| Dynamiek | Bewuste `table`/`value`, gewone calls en compilerbeheerde overgangen. Value draagt gewone geactiveerde waarden verliesloos; geen box/unbox/dynamic-call-ritueel. |
| Nullable/union | Exacte toegestane vormen en representatie; geen stilzwijgende universele union. |
| Polymorfie | Wat nodig is voor cartlib, callbacks en collecties; hoe signatures/layouts worden gedeeld. Geen onbeperkte monomorfisatie of verborgen code-explosie. |
| Closures | Getypeerde function/environment, expliciete mutable cells. Gewone captures observeren geen fysieke registerplaats. |
| Unsafe | Raw pointers, MMIO, interrupt-entry, ruwe jumps/registers: expliciete effects, clobbers, lifetime- en aliasregels binnen een afgeschermde systeemlaag. |
| GC | Moving/nonmoving, interior pointers, safepoints, rootlocaties, barrierregels, weak/dynamic gedrag en publicatie. Geen late vrije wijziging hiervan. |
| Constructie | RHS-volgorde, tijdelijke roots, allocatiefalen, initialisatie en publicatiemoment. Een initializer zonder GC/callback is een bewezen effectcontract. |
| Call-ABI | Woordvorm per type, arguments/resultaten, frame-/unwind-/rootmetadata, supervisor- en suspend/resume-grenzen. Publiceer alle echte externe ABI-verplichtingen. |
| Images/tooling | Owner-relative immutable metadata, raw CPU-constants, bounded media/cache, metadata-lifetime en exacte BIOS/cart-inhoudsbinding. Save/replay/debug/hot-resume; geen versioning of backwardscompatibility. |
| Compiler | Semantische waarde-/block-/type-ID's en effecten; aparte machinevormen, liveness en allocatie. Geen callBase of machine-PC in de semantische eigenaar. |
| Strings | Bestaande interning/equality en ROM/RAM-binding behouden of bewust vervangen. Kies het Table-hashcontract afzonderlijk; contracteer de operatie zodat niet iedere frontend het algoritme dupliceert. |

Het register bevat concrete voorbeelden, toegestane/verboden programma's, fysieke layouts en de grens tussen bestaande en nieuwe semantiek. Het herontwerpen van de complete collectorstrategie is geen automatisch subdoel; kies een correct, begrensd model op basis van de machine en leg de compilerverplichtingen vast.

De besluiten van 00 staan in [blua32-redesign-contracts.md](blua32-redesign-contracts.md), met [layoutfixtures](blua32-redesign-layout-fixtures.json), [consumers](blua32-redesign-consumers.md) en [volledige meetbasis/overdracht](blua32-redesign-reports/00.md). Deze concrete afspraken zijn het vertrekpunt voor R1.

## 6. Uitvoerbare opdrachten

Standaardvolgorde:

**00 -> R1 -> R2 -> D1 -> A1 -> A2 -> L1 -> R3 -> C1 -> C2 -> C3 -> C4 -> I1 (C5 + C6 + C7 gezamenlijk) -> C8 -> R4 -> M1 -> M2 -> M3a -> M3b -> M3c -> G1 -> Z1.**

De parallelle uitzonderingen staan in §7. Iedere kaart hieronder erft de commit-, push-, test- en overdrachtsinstructies uit §2–3. Alleen een plan schrijven telt niet als oplevering van een implementatiekaart.

### 00 — Contracten, inventaris en reproduceerbare referentie

**Vereist:** actuele master en dit plan.

**Werk:** sluit het contractregister uit §5, met syntaxvoorbeelden, type-/layoutfixtures en concrete signatures voor `init_object`, bestaande-slot/barrier, insert-zonder-groei en echte groei. Leg vast welke verplichtingen al gelden en in welke complete fase een nieuw contract wordt geactiveerd. Inventariseer alle product- en conformancecarts, BIOS/cartlib-API's, embedded Lua-testbronnen, sourcegenerators en IDE-/imageconsumers. Kies een echte recordrijke producer/consumer voor R1 en arrayconsumer voor R2; kies niet automatisch de geparkeerde collisionbug.

Maak met bestaande meetmechanismen een herhaalbare kleine kernelset en één afgebakend wereldopbouwtraject. Bewaar compacte meetresultaten, commandorecepten en omgeving in git; geen afhankelijkheid van een scratchpad uit een vorige conversatie. Gebruik eerdere metingen als referentie, herhaal alleen wat voor de actuele baseline ontbreekt. Leg concrete performancebudgetten vast voor codekwaliteit, buildkosten, heap en guestwerk. Productdoel is een kleine, snel bouwende game; verzin geen gegarandeerde secondenwinst zonder meting.

**Gereed wanneer:** de representatie-/GC-keuzes gesloten zijn; de inventaris sluitend is; een nieuwe omgeving dezelfde baseline kan produceren; actuele data historische percentages vervangt. Meet echte GC-epochovergangen en triggers. Een beleidsbudget of `full_epochs` is geen cycli-/collectieteller. Deze kaart is een begrensde contractspecificatie plus werkende meetbasis, geen uitnodiging tot eindeloos onderzoek.

### R1 — Managed records, complete verticale productfeature

**Vereist:** 00.

**Werk:** implementeer de definitieve recordlayout, TypeId/reference-descriptor, allocatie, initialisatie, publicatie, veldread/write, barrier, trace en sweep. Voeg de noodzakelijke record- en typekennis toe aan de bestaande productiecompiler en sourcefrontend. Hergebruik correcte struct-/typed-memorybouwstenen; maak geen generieke Table achter de recordsyntax. Werk alle nieuwe tag-/objectkind-/root-/image-/inspectieconsumers bij, inclusief TS/C++ waar die het formaat lezen.

Migreer de gekozen echte producer/consumer inclusief zijn aanroepers. De nieuwe bronvoorziening is een blijvend eindcontract; geen tijdelijke runtime of adapter voor de toekomstige compiler. De algemene taalbrede signature-enforcement volgt in L1, zonder hiervoor nu een extra permissieve modus te introduceren.

**Gereed wanneer:** scalarvelden vaste offsets hebben; recordreferences zonder handmatige testroots calls en collectie overleven; scalarbits die op een pointer lijken geen edge worden; referentie-overwrites en aliasing correct zijn; sweep echt vrijgeeft; een scalar-only record geen veldscan krijgt. Het objectbezoek telt wel als GC-werk. Nieuwe objectkinds hebben vanaf introductie correcte workaccounting en begrensde trace-/sweepvoortgang over collectorkwanta; G1 stelt noodzakelijke accounting niet uit. Constructie evalueert RHS'en eenmaal in de afgesproken volgorde, bewaart tussenresultaten over allocatie/GC en publiceert geen half object. Bij bekende vaste layout is geen hashlookup, groei of algemene field-assignment nodig. Meet tableaantal, fysieke allocaties, gescande slots/references en guestcycli met dezelfde compiler vóór/na.

### R2 — Homogene typed arrays en Buffer als complete productfeature

**Vereist:** R1.

**Werk:** implementeer de definitieve arraylayout, lengte, elementstride, bounds/foutgedrag en tracingdescriptor. Onderscheid scalararrays van referencearrays. Integreer constructie, load/store, roots, barriers, sweep en tooling in de bestaande pipeline. Migreer de gekozen echte arrayconsumer en zijn gebruikers. De aangewezen `runtime_bench`-lanes gebruiken vaste arrays; de afzonderlijke ingebouwde Buffer-operatie behoort eveneens tot deze complete fase.

`buffer<T>` gebruikt de bestaande managed Record-representatie: body24, `data:array<T>` op +16 en `length:u32` op +20. Beide properties zijn readonly voor gewone bronwrites. `buffer<T>{...}` en `buffer<T>(length[,fill])` construeren de collectie; `buffer.resize(owner,new_length[,fill])` retourneert geen waarden en publiceert altijd een nieuwe vaste array. Evalueer owner, lengte en fill eenmaal van links naar rechts, lees daarna de actuele backing, kopieer de behouden prefix en initialiseer de tail. Publiceer de complete array vóór de gebarrieerde ownerwrite. Oude aliases behouden hun identiteit, extent en inhoud. Zonder geldige type-default of expliciete fill is groei een fout; krimp blijft toegestaan.

**Noodzakelijke unsigned activering:** R2 omvat concrete `u32`-locals, parameters/resultaten, managed velden en elementen, exacte literals in bekende typed contexten, modulo-arithmetic, unsigned ordening/quotient/remainder en expliciete checked conversies/bitinterpretaties. De bronchecker weigert impliciete signed/unsigned-vermenging, boxing/unboxing van u32 en het wissen van unsigned signatures aan dynamische grenzen. Gewone captures behouden unsigned type-/debuginformatie binnen de bestaande closure/upvalue-ABI. Ruwe `*u32`-opslag behoudt haar bestaande woordcodec. Dit activeert geen managed `word`/`addr`, algemene effect-/signatureverplichting, nieuwe typed Cell-layout of globale nieuwe defaultregel voor ongetypeerde decimale literals.

**Gereed wanneer:** scalararrays geen per-element value-tags of reference-tracing gebruiken; referencearrays alle levende elementen correct beschermen; null/vervanging oude edges niet vasthoudt; negatieve en te grote indices het afgesproken gedrag hebben. Grote referencearrays kunnen midden in tracing worden onderbroken en hervat zonder verloren edges, foutieve herhaling of onbegrensde collectorkwanta. Accounting en het bestaande mutation/barriercontract werken ook tijdens die onderbreking. Bufferconstructie en resize bewaren argumentvolgorde, defaults/fill, aliasing en gewone roots over allocatie/GC. Een ongeldige of onhaalbare extent wijzigt de gepubliceerde Buffer niet door de resize zelf; reeds geëvalueerde argumentbijwerkingen blijven zichtbaar. Arrayidentiteit of backing wordt nooit in plaats vergroot of verplaatst. Bewijs de unsigned bereikgrenzen, afwijzing van dynamische escapes en exacte typed inspectie, naast functieoverdracht, nested allocatie, suspend/resume en TS/C++-uitvoering met echte managed references.

### D1 — Ontwerpcorrectie en expliciete L1-pauze

**Vereist:** gepubliceerde R2, actuele broncontrole en aangescherpte gebruikerskeuzes.

**Resultaat:** [herzien ontwerp](blua32-redesign-design-review.md), generieke eisen
in AGENTS.md, gereconcilieerd contractregister, herstelvolgorde, bewijsgrenzen en
remote checkpoints. Alleen deze kaart is een ontwerpopdracht. Geen gedeeltelijke
productiecode integreren, geen L1-acceptatie of nieuwe benchmark claimen.

### A1 — RISC-primitieven en aantoonbare codekwaliteit

**Vereist:** D1. Vóór productie- of ISA-keuze: gemeenschappelijke doelenvelop voor
guest/hostgeheugen, VA, codewerkset en latency vastleggen uit echte targetgegevens,
plus concrete per-operatieplafonds. Ontbrekende cijfers zijn een benoemde gate,
geen reden om testhostlimieten als doelbudget te gebruiken.

**Werk:** complete native scalaroperaties en directe lowering voor reeds bewezen
concrete operands. Gewone u32-deling krijgt een unsigned machinebewerking; de
huidige computational helperroute verdwijnt bij alle consumers. Behoud exacte
numeric/faultsemantiek. Wijzig ISA/spec, TS/C++, JIT, encoder/decoder, assembler,
tooling en affected compiler/BIOSconsumers samen. Remainder mag een korte sequence
zijn; de oude vijf-opcodeencoding en cyclusprijzen zijn geen aangenomen plan.

Inventariseer daadwerkelijk uitgegeven inline Table-probes en gedeelde vervolgcode,
Stringordering/interning en gewone native helpercalls. Leg instructie-, branch-,
call-, temporary-, cycle- en codebytesbudgetten vast. Gebruik concrete bekende
informatie; geen Value-dispatch voor typed arithmetic. Een algemene byte/range-
primitive wordt alleen gekozen met bewijs van behoefte en complete memory/fault/
progress/interruptsemantiek; geen Table-opcode. Grotere softwareprocedures mogen
één gedeelde body houden. Een lange geïnlinede expansie faalt dezelfde gate.

**Gereed wanneer:** native elementaire arithmetic heeft nul computational
BIOS-calls en backedges, blijft binnen de vastgelegde korte sequencegrenzen en
is in alle uitvoerders gelijk. Toon echte output en transitive kosten; inspecteer
zowel constante als variabele operands en faultgevallen. Voor brede/variabele
algoritmen worden alternatieven en kosten afzonderlijk gerapporteerd. Geen
veronderstelde winst op elke Stringkeylookup: die gebruikt al interned-IDhashing.

### A2 — Immutable images, begrensde uitvoering en metadata-lifetime

**Vereist:** D1/A1 en de gezamenlijke doelenvelop.

**Werk:** vervang whole-ROMrelocatie en taalafhankelijke CPU-constantmaterialisatie
met immutable owner-lokale references, raw fysieke constanttoegang en expliciete
compiler/linker/runtimebinding. Sluit media-ranges/leases, twee sockets, imports,
Stringcanonicalisatie, cache-eviction, savecontentidentiteit en resident metadata-
owners. Bepaal producer/admissionbewijs versus lokale PC/WIDE/fetch/jumpfaults;
geen stil gewijzigde foutsemantiek door volledige TEXT-scans alleen lazy te maken.
Begroot alle decode/native/metadata/pin/compileopslag, ook immutable code, vóór
allocatie. Sluit atomair rootwerk of een correct onderbrekingsprotocol.

**Gereed wanneer:** ongebruikte assets/code/constanten vergroten geeft geen volledige
residentieschaduw, copy of bindingsscan; alleen nodige ranges zijn vereist. De CPU
kent geen String-/Type-/Signature-/Fn-pooltags. Live gelijke Strings houden één
canonical identity, ook na cache-eviction. Iedere object-/Fn-/continuation-/cross-
blockreference behoudt metadata vóór dereference; na de laatste edge is reclamation
mogelijk. Faults, IRQ, replay, snapshots en debugger werken met dezelfde owners.
Alle producers/readers worden samen vervangen, zonder onafgeronde L1-layout te
activeren. Een gebrek aan hostcache verandert de machinebetekenis niet.

### L1 — Inferentie, gewone Lua-contracten en typed systeemgrenzen

**Status:** gepauzeerd. **Vereist:** A1/A2 en de herziene semantische/fysieke freeze.

**Werk:** complete type-/pack-/effectkennis uit annotaties, body en context. Gewone
calls, returns, selectors, colonreceivers en representatieovergangen; geen verplichte
box/unbox/dynamic_call/value.truthy. Bewaar actual presence en resultaatomvang;
ondersteun nullable ordinary scalars en verliesloze u32/typed-Fn-overdracht via
Value. Sluit callablecompatibiliteit, ordinary closures/shared mutable cells en
hun begrensde dynamische admission voordat het fysieke formaat wordt vastgezet.

Migreer alle getroffen BIOS-, cartlib-, cart-, generator-, test-, image- en IDE-
consumers samen. Inventariseer vóór de freeze iedere bestaande publieke library-
export/overload: aanwezigheid/defaults, conversies, packs, fouten, metamethods en
mutatievolgorde, met disposition per afwijking. D1's voorbeelden zijn geen volledige
stdlibinventaris. Herstel de gekozen betekenis van bestaande Lua-namen zonder
ongeopende bibliotheken te beloven. Interne classificatie gebruikt geen publiek
stringlabel als tussenprotocol.

Alle raw word/addr/packed-storage/signedness- en systeem-ABI-migratie die voor
L1-correctheid nodig is hoort bij deze integratie. M1 mag die niet uitstellen.
Static linkability maakt een gewone functie geen raw entry. IRQ/supervisorgrenzen
blijven expliciet; unsafe is een echte capabilitygrens, geen algemeen effectbit.

**Gereed wanneer:** geen onopgeloste kennis als Value/universele effecten wordt
verhuld, alle interfaces reproduceerbaar bekend zijn en alle geregistreerde
consumers hetzelfde contract gebruiken. De concrete `runtime_bench`-reset met
`local count:i32 = state.count` en gewone arraywrites werkt zonder representatie-
APIs. Pack/presence-, unsigned-, nullable-, closure-, stdlib-, root-, fault- en
suspendgevallen slagen in host/resident/browser en TS/C++. Geen oude optionele
route of onvoltooid checkpoint achterlaten. L1 wordt niet automatisch door D1
hervat.

### R3 — Bestaande-slotwrites, barriers en invoegen zonder groei

**Vereist:** L1; call-/effectcontracten staan vast.

**Werk:** behoud een reeds gevonden slot wanneer uitsluitend een GC-barrier resteert. Gebruik de bestaande GC-eigenaar voor de barrier; voer geen volledige `assign` en keyprobe opnieuw uit. Maak overwrite, insertie binnen bestaande backing en echte groei expliciet verschillende operaties. Integreer de runtime-entry, exports/signature en compilerconsumer samen.

**Gereed wanneer:** scalarwrites geen referentiebarrier uitvoeren; writes aan een zwarte eigenaar de nieuwe reference correct behouden; bestaande keys geen `__newindex` oproepen; het bewezen slot geldig blijft over de gebruikte leaf. Een beloofd niet-allocerend/niet-suspenderend pad bevat geen verborgen poll of callback. Insertie met een bruikbaar slot in de bestaande backing verandert storagepointers/capaciteit niet en roept geen allocator aan. Alleen `live_count < capacity` is daarvoor onvoldoende bewijs: het gekozen collision-/tombstonecontract bepaalt bruikbaarheid en eventuele noodzaak tot rehash. Stringkeys zijn zelf GC-edges; collisions, tombstones, nil/afwezigheid en cursorinvalidatie blijven correct. Een backing zonder bruikbare invoegpositie gaat eenmaal naar de juiste rehash-/groeieigenaar. Meet uitgevoerde guestinstructies en BIOS-entries per geval.

### C1 — Functie-eenheden, uitvoeringsroots en bereikbaarheid

**Vereist:** L1; standaard na R3.

**Werk:** maak stabiele functie-identiteiten en expliciete uitvoeringsroots eigenaar van de bodies die naar de backend gaan. Includeer publieke ABI-exports, escapes, indirecte callbacks, interrupts, capture-/resumecontracten en dynamisch bereikbare ingangen. Werk emitter en linker samen bij. Gebruik niet blind het huidige type-inference-rootset als linker-liveness.

**Gereed wanneer:** ongebruikte private bodies niet fysiek worden uitgewerkt of uitgezonden; gebruikte/ontsnapte functies blijven werken; boot, callbacks, closures en hot-resume blijven correct. Rapporteer aantallen bodies en backendwerk vóór/na en verklaar verwijderde functies. Geen willekeurige dead-codeclaim op basis van totale ROMgrootte.

### C2 — Semantische calls en tuples

**Vereist:** C1 en R3. Ook bij parallelle voorbereiding van R3/C1 wacht C2 totdat beide geïntegreerd zijn.

**Werk:** calls krijgen expliciete doelen, argumentwaarden, resultaten/tuples en effecten. Verwijder bronsemantische callbases, opeenvolgende argumenthomes en fictieve definities van de volledige registersuffix. Migreer emitter, inliner, visitors, analyses en backendconsumers samen. Fysieke plaatsing heeft één late eigenaar.

**Gereed wanneer:** fixed/dynamic calls, vaste/open tuples, nil-padding waar het taalcontract dat verlangt, recursie, captures, supervisorcalls en uitzonderlijke transfers slagen. De semantische def/use-set bevat echte resultaten en effecten. Normale calls veranderen niet achteraf van taaltype omdat scratchregisters bestaan.

### C3 — Expliciete control flow en stabiele bronidentiteit

**Vereist:** C2.

**Werk:** functies bezitten blocks met stabiele IDs en expliciete terminators. Source spans, statements, inlineketens en resumepoints hebben eigen IDs. Machine-skipgedrag, instruction-indexbranches en uiteindelijke woord-PC's verlaten de semantische eigenaar. Alle muterende passes gebruiken het nieuwe CFG-contract.

**Gereed wanneer:** een verifier block-/successor-/terminatorregels controleert; loops, goto, short-circuiting en uitzonderlijke exits behouden het overeengekomen gedrag. Een conditie die alleen een branch voedt hoeft geen Booleanwaarde te materialiseren. Een expressie zoals Lua `a and b` behoudt waar van toepassing haar operandwaarde-semantiek. Debugstappen en resume blijven geldig.

### C4 — Semantisch type en fysieke draagvorm scheiden

**Vereist:** C2–C3 en L1.

**Werk:** typefeiten, referenceclassificatie en opslagvorm zijn verschillende gegevens. Bewaar concrete record-/arraytypes en signatures. Maak boxing, unboxing, pairprojecties en canonisatie expliciet. Migreer alle consumenten die nu een semantisch typemasker gebruiken om wordbreedte of canonieke payload te veronderstellen.

**Gereed wanneer:** een bewezen Boolean semantisch Boolean kan blijven terwijl zijn draagvorm nog een pair is; phi's, guarded values, nil, floats, references en calls correct converteren. Geen semantisch `Any` als noodoplossing voor een onzekere lane-layout. Constante tags kunnen metadata zijn; alleen echte dynamische grenzen vereisen runtime-tags. Sluit voor I1 de gedeelde SSA-/machine-invoer- en uitvoercontracten, mutatie/invalidation, verifierregels, call-pseudo-operaties, safepoint/rootinformatie en encoderuitgang. Leg ze als concrete schemas en fixtures vast; maak daarvoor geen ongebruikte tweede productie-eigenaar.

### C5 — Duurzame semantische SSA en analyses

**Vereist:** C2–C4. **Component van I1; geen zelfstandige masterpublicatie.**

**Werk:** laat waarde-ID's, defs/uses en blockparameters de functie blijvend bezitten. Calls, recordvelden, typed arrays, dynamische Table-operaties, captures, traps en geheugeneffecten zijn rechtstreeks uitdrukbaar. Migreer constante-/kopiepropagatie, SCCP, DCE, escape-/tabel-/effectanalyse en hun verifiers. Verwijder de vervangen algemene registerdataflowrondes en herhaalde SSA-reconstructie bij de gezamenlijke omschakeling. Begrensd functie-/SCC-eigenaarschap en vrijgeven van vervangen representaties gelden direct; geen tijdelijke retentie van oude én nieuwe programmagraphen tot C8.

**Klaar voor integratie wanneer:** alle uses een geldige dominante definitie/blockparameter hebben en muterende passes expliciete analyse-invalidation hanteren. Geen SSA rond oude frameclobbers en geen rondreis via oude register-IR. Componentfixtures gebruiken het echte nieuwe semantische contract. **Geïntegreerd** wordt deze kaart pas in I1, wanneer dezelfde SSA rechtstreeks via C6/C7 tot werkende productie-ROMs leidt en de vervangen eigenaar weg is.

### C6 — Gerichte representatielowering en aparte machine-IR

**Vereist:** de bevroren C4-contracten, R1–R3; C5-output bij gezamenlijke validatie. **Component van I1; geen zelfstandige masterpublicatie.**

**Werk:** verlaag semantische operaties één richting op naar concrete woordwaarden, geheugenoperaties, conversies, guards en call-pseudo-operaties. Records en arrays gebruiken hun definitieve layouts; dynamische Tables hun expliciete runtimecontract. Machinebeperkingen worden niet teruggeschreven in semantische types. Vervang de gemengde instructievorm in alle geraakte owners bij de gezamenlijke integratie. De output is het echte machinecontract voor C7, geen oude logische register-IR. Eigenaarschap en lifetimes zijn vanaf deze component begrensd; C8 is geen cleanupuitstel.

**Klaar voor integratie wanneer:** een machineverifier legale operandvormen controleert; scalar recordaccess geen hashprobe/tagdispatch heeft; scalarstores geen GC-barrier krijgen; dynamic misses hun juiste semantiek behouden. Instructieselectie gebruikt bewezen integer-/floatsemantiek, verwijdert nutteloze tagstores en kiest passende strength reduction. Claim geen universeel instructieminimum dat guards, bounds of referencebarriers negeert. De productie- en uitvoeringsgates worden gezamenlijk met C5/C7 in I1 gehaald.

### C7 — Late ABI, allocatie, roots en continuations

**Vereist:** de bevroren C4-machinecontracten en ABI-/GC-contracten uit 00/L1; C6-output bij gezamenlijke validatie. **Component van I1; geen zelfstandige masterpublicatie.**

**Werk:** bepaal concrete argument-/resultaatlanes, parallelle transfers, clobbers, homes en spills in de machinefase. Normale waarden worden op hun lifetimes gealloceerd; pin alleen werkelijk observeerbare homes. Leid rootmaps af van de uiteindelijke machine-liveness. Vervang overlappende frame-/word-/window-eigenaars en werk iedere ABI-consumer samen bij.

**Klaar voor integratie wanneer:** de machinefixtures echte fysieke instructies en geldige root-/continuationmetadata opleveren. In I1 moeten recursie, vaste en dynamische calls, captures, tail transfers waar ondersteund, supervisorentries, exceptions en suspend/resume slagen. Roots omvatten tussenresultaten tijdens nested allocaties en registers/spills/cells in stilgezette frames. Copy-coalescing en parallelle moves behouden overlapcorrectheid. Geen ongelezen lokale tags of lege vensterbewegingen zonder waarneembaar effect; geen nieuwe semantische typeanalyse uitsluitend door fysieke verplaatsing. De actuele artifacts worden strikt gevalideerd; bij contractwijziging worden alle getroffen artifacts en caches ongeldig en opnieuw gebouwd, zonder eerdere formaten te ondersteunen.

### I1 — Gezamenlijke productie-integratie van C5, C6 en C7

**Vereist:** C4, R1–R3 en L1. Dit is de eerstvolgende hoofdopdracht na C4; zij omvat het voltooien en integreren van C5/C6/C7.

**Werk:** stel vóór parallelle uitvoering één gedeelde basiscommit met het complete SSA-/machine-/mutatie-/verifier-/backendcontract vast. Wijs C5, C6 en C7 ieder een disjuncte eigenaar toe. C6 kan tegen echte SSA-fixtures werken en C7 tegen echte machine-IR-fixtures; ze vereisen geen adapter naar de oude compiler. De integrator bezit de productentry, het samenstellen van de kandidaat en de volledige omschakeling. Zonder parallelle uitvoering worden C5–C7 binnen deze ene complete hoofdopdracht uitgevoerd; ze worden niet als onbruikbare tussenversies naar master gepusht.

Integreer de directe keten **frontend -> semantische SSA -> machine-IR -> allocatie/roots -> bestaande correcte encoder/linker**. Verwijder alle vervangen logische registeranalyses, lowerings- en frame/windoweigenaren in dezelfde productwijziging. Tot die omschakeling heeft master alleen zijn bestaande productieroute; daarna alleen de nieuwe route. Geen permanent tweede compilerpad of runtimekeuze.

**Gereed wanneer:** C5–C7 samen alle relevante semantische, machine-, GC-, coroutine-, debug-/resume-, native- en browsergates halen; BIOS en de afgesproken representatieve carts daadwerkelijk bouwen en uitvoeren; codekwaliteit, buildkosten en geheugen gemeten zijn. Geen missing-loweringstub, oude-IR-adapter of uitgestelde ownership-cleanup. Publiceer één complete contractintegratie op master, bijvoorbeeld een squashintegratie van de componentbranches, en markeer C5/C6/C7/I1 samen als geïntegreerd. Deze grotere publicatiegrens is noodzakelijk voor een bruikbare compiler en is vooraf bewust onderdeel van het plan.

### C8 — Begrensd eigenaarschap, compacte metadata en codekosten

**Vereist:** I1; C5–C7 zijn daarmee geïntegreerd.

**Werk:** verfijn het al sinds I1 begrensde eigenaarschap en bevestig het met een census. Gebruik compacte gedeelde locatie-/inline-ID's en sparse safepointmetadata. Houd na emissie voornamelijk bytes, relocaties en benodigde debug/rootinformatie. Laat inlining en unrolling rekening houden met geschatte uitgezonden machinekosten, guards, calls en codeomvang. Deze kaart mag geen sinds C5/C6 opzettelijk behouden oude eigenaar of volledige dubbele programmaweergave legitimiseren.

**Gereed wanneer:** een ownership-/heapcensus verklaart welke representaties gelijktijdig leven; debug, locals, breakpoints, GC en hot-resume behouden hun contract. Meet cold compile, piek-RSS, code en metadata afzonderlijk. Geen verbetering door debugfunctionaliteit of nuttige optimalisaties simpelweg uit te zetten. Verwijder vervangen analyses en ongebruikte productie-eigenaars meteen. Browsercompilatie is een expliciete gate.

### R4 — Dynamische constructors en definitief Table-hash/groeicontract

**Vereist:** C6–C8 en R3.

**Werk:** geef geschikte dynamische tableliterals bulkconstructie met vooraf bekende capaciteit/indeling waar de semantiek dat toestaat. Gebruik het in 00 gekozen hash/equality-contract en de geïnstalleerde stringidentiteiten. Voeg geen tweede ROM-contenthash toe. Indien het gekozen contract inhoudshashes voor Table-buckets gebruikt, migreer lookup, insert, compilerfastpaths, resize, referentiehelpers, images en tooling gezamenlijk.

Bewaar een duidelijke eigenaar voor echte groei, publicatie en allocatiefalen. Contentskennis, vaste recordlayout en verplaatsbare tablebacking zijn verschillende feiten: een opaque call kan contents wijzigen, een resize kan slotadressen ongeldig maken, een vaste recordlayout blijft onveranderlijk.

**Gereed wanneer:** RHS-volgorde, duplicaten, nil, keycanonicalisatie, collisions en metamethodes correct blijven; allocatiefalen geen half object publiceert; insertie met een bruikbaar slot in bestaande backing niet groeit; echte groei mappings en GC-cursors correct overzet. Nominale vrije capaciteit bewijst zonder het collision-/tombstonecontract geen bruikbaar slot. Een vaste recordconstructor gebruikt nooit dit algemene Table-pad. Meet de concrete dynamische gevallen; herontwerp niet zonder bewijs iedere tabelinterne routine.

### M1 — BIOS-kernel volledig naar de getypeerde systeemlaag

**Vereist:** C8, R4; R1–R3/L1 zijn al geïntegreerd.

**Werk:** migreer resterende interne BIOS-data en specialisatie voor counts, hashes, adressen, tags, kleuren en descriptors. Alle voor L1 noodzakelijke woord-/pointer-/signedness-/ABI-contracten zijn dan al correct; M1 is geen uitstel daarvan. Beperk dynamische Value-afhandeling tot echte taalservices. Maak allocator-, GC-, barrier- en hardwareleaves expliciet qua effecten; gebruik de juiste vaste opslag. Migreer alle betrokken callsites en verwijder overbodige dynamische interne interfaces.

**Gereed wanneer:** de collector, tablekernel en allocator niet telkens dynamische taaltypes hoeven terug te ontdekken voor hun eigen interne woorden; bewuste dynamic services blijven correct. Controleer gegenereerde code en guestcycli van trace, mark, sweep, barrier, allocatie en lookup afzonderlijk. BIOSboot, interrupts, OOM/faults en TS/C++-pariteit slagen. Dit is een blua-systeemlaag, geen stilzwijgende C-port.

### M2 — Cartlib: vaste gegevens en volledige publieke contractmigratie

**Vereist:** M1.

**Werk:** migreer vaste component-, entity-, FSM-, timeline-, render- en physicsgegevens naar passende records/arrays. Gebruik expliciete dynamische maps alleen waar keys/semantiek werkelijk variëren. Assets/configuratie krijgen concrete schemas of een gecontroleerde omzetting aan de invoergrens. Iedere gewijzigde publieke API omvat alle cartconsumers in dezelfde wijziging; geen oude facade om gameaanpassingen uit te stellen.

**Gereed wanneer:** lifecyclevolgorde, aliases, callbacks/captures, FSM-/timelinegedrag en bronsemantiek behouden blijven. De geïnventariseerde vaste objecten zijn echte vaste opslag. Resterend gebruik van Table/Value heeft een concrete reden. Meet allocaties, fysieke bytes, GC-edgewerk, calls en guestinstructies bij dezelfde workloads. Bouw alle geraakte carts; de latere M3-kaarten behandelen hun eigen resterende spelgegevens, niet uitgestelde API-breuken.

### M3a — Pietious-spelgegevens migreren

**Vereist:** M2 en bevroren cartlib-contracten.

**Werk:** migreer de resterende vaste Pietious-data op basis van de inventaris en actuele allocatie-/guestprofielen. Behoud inhoud en gameplay; geen gameplayherschrijving als performance-oplossing. Gebruik typed arrays voor geschikte dichte data en records voor vaste objecten.

**Gereed wanneer:** de vastgelegde wereldopbouw en replay dezelfde waarneembare speluitkomst hebben; echte dynamische eigenschappen expliciet blijven; de primaire targets van de dataomzetting geen generieke tabelobjecten meer zijn. Rapporteer world-build guestcycli, table/recordaantallen, allocaties, GC-werk/epochs en hosttijd apart. Heropen de geparkeerde bug niet zonder concrete gate-afhankelijkheid.

### M3b — Nemesis_s-spelgegevens migreren

**Vereist:** M2; lees ook `carts/nemesis_s/AGENTS.md`.

**Werk:** migreer de resterende vaste Nemesis_s-data en buffers naar de overeengekomen opslag. Behoud assets, art, timing, hardware-/rendergedrag en gameplay. De opdracht is een gegevens-/codegeneratiemigratie.

**Gereed wanneer:** representatieve scènes en replay slagen, gedeelde cartlib-contracten ongewijzigd blijven en de relevante allocatie-, GC- en guestcodeverbeteringen zijn gemeten. Geen aanpassing aan visuele inhoud om de test gemakkelijker te maken.

### M3c — Overige carts, generators en conformance-inventaris sluiten

**Vereist:** M2.

**Werk:** werk alle overige geregistreerde carts en generators af, waaronder `2025` indien nog geregistreerd, plus relevante conformance-/studiofixtures. Hercontroleer de inventaris uit 00 tegen actuele buildregistraties. Geraakte typed API's moeten al sinds L1/M2 geldig zijn; deze fase sluit de resterende inhoudelijke opslagmigratie.

**Gereed wanneer:** iedere geïnventariseerde consumer is gemigreerd of met een expliciet inhoudelijk besluit buiten de nieuwe capability valt. Geen producten stilzwijgend uit buildlijsten verwijderen. Werp tests van vervangen representaties om naar het nieuwe gedrag; behoud dynamische Table-tests als dat taalgedrag blijft bestaan.

### G1 — GC-pacing en heapkosten op het nieuwe datamodel afronden

**Vereist:** M1–M3 en de nieuwe workloads.

**Werk:** herhaal de exacte wereldopbouw-/GC-metingen uit 00. Scheid minder objecten/backings, minder gescande slots, cycli per werkelijk bezoek, sweeping en de frequentie van assists/epochs. Onderzoek logische versus fysieke allocatiecharge, live-set/vrije ruimte, recovery en VBlank-/allocatieassists. Pas pacing alleen aan wanneer de gemeten oorzaak en het begrensde collectorcontract dat onderbouwen.

**Gereed wanneer:** GC behoudt bereikbare objects, reclaimt onbereikbare objects en respecteert de afgesproken uitvoerings-/suspensionbudgetten; world-build en langdurige gameplay voldoen aan de gekozen heap-/deadlinegates. Minder collecties wordt niet bereikt door verzamelen uit te zetten of het RAMbudget te vergroten. Een goede bestaande policy hoeft niet voor de vorm herschreven te worden; dan levert deze kaart de actuele bewezen acceptatie en sluit de historische hypothese.

### Z1 — Productintegratie, budgetten en definitieve oplevering

**Vereist:** alle voorgaande kaarten daadwerkelijk geïntegreerd op master.

**Werk:** voer de afgesproken integratiesuites, productiebuilds, browser-IDE-builds, TS/C++-pariteit en representatieve replays uit op één exacte kandidaatcommit. Herhaal prestatiemetingen in dezelfde omgeving en configuratie. Controleer eigenaren en verwijder eventuele aantoonbaar vergeten obsolete paden; dit is geen toestemming om eerdere fasen met uitgestelde cleanup af te tekenen.

**Gereed wanneer:** alle expliciete product-/correctheids-/performancegates gehaald zijn, alle geïdentificeerde consumers bijgewerkt zijn en er één productiepad staat. Rapporteer cold compile en peak RSS, executable/debug/ROMbytes, guestinstructies/cycli, hostframekosten, object/allocatie-/GC-kosten en beperkingen afzonderlijk. Vergelijk met actuele baseline én historische cijfers waar vergelijkbaar. Een lokaal ontbrekend essentieel native/browserplatform wordt als onuitgevoerde gate gemeld, niet als groen. Commit, push en remote-verificatie sluiten de opdracht af.

## 7. Parallel werk: alleen na een werkelijk stabiele grens

De integratie blijft standaard sequentieel op master. Aparte parallelle werkbranches vereisen meerdere actieve gesprekken die onafhankelijk werk kunnen uitvoeren. De checkpointwerkbranches uit §3 bewaren ook sequentieel werk duurzaam en vormen geen extra parallelle architectuuropdracht. Een lange of lastige taak is op zichzelf geen bewijs van onafhankelijkheid.

| Mogelijkheid | Wanneer | Eigenaarschap en integratie |
| --- | --- | --- |
| R3 naast C1 | Na L1, uitsluitend als huidige code geen gedeelde ownerwijziging vereist | R3 bezit table-/barrierentries en directe consumers; C1 functie-eenheden/roots. Leg gedeelde signature-/registrywijzigingen vooraf bij één integrator. Integreer en test afzonderlijk; anders gewoon sequentieel. |
| Hervatting van L1 | Na A1/A2, volledige exportinventaris en nieuwe gezamenlijke freeze | Frontend, runtime/ABI en bronconsumers kunnen disjunct werken. De oude checkpoints zijn uitsluitend bewijs; de volledige contractovergang integreert gezamenlijk. |
| C5, C6 en C7 binnen I1 | Na C4 en een gedeelde basiscommit met volledige SSA-/machine-/mutatie-/invalidation-/verifiercontracten | C5 bezit duurzame SSA en passes, C6 de gerichte lowering, C7 fysieke ABI/allocatie/roots/encoderuitgang. I1 bezit de productentry en gezamenlijke integratie. Componentfixtures gebruiken echte nieuwe invoercontracten, geen oude-IR-adapter. Alleen de complete I1-keten wordt op master gepubliceerd. |
| Finale metadata/encoding | Na I1, wanneer source-ID-, PC-, fixup- en rootcontract stabiel zijn | Splits alleen disjuncte eigenaars met gezamenlijke integratietest; twee agents verbouwen niet dezelfde centrale lowering. |
| M3a, M3b, M3c | Na M2 en stabiele cartlib-/taal-/runtimecontracten | Aparte cartdirectories en fixtures. Geen gedeelde cartlibwijziging zonder coördinatie. Integreer branches na elkaar op actuele master. |

Voor iedere parallelle opdracht noteert de integrator in het statusbestand: basis-SHA, exacte taak, branch/worktree, bestands-/contracteigenaar en integratie-eigenaar. Namen kunnen bijvoorbeeld `redesign/c5-ssa`, `redesign/c6-lowering`, `redesign/c7-abi`, `redesign/pietious` en `redesign/nemesis-s` zijn.

De branch-eigenaar commit en pusht zijn branch na de afgesproken componentgates en meldt `klaar-voor-integratie`. Hij pusht niet zelfstandig naar master. Voor gezamenlijk veranderende contracten maakt de integrator één complete productwijziging, bijvoorbeeld via een squashintegratie, nadat alle onderdelen samen gevalideerd zijn. Geen halve ABI op master en geen permanente integratiebranch in plaats van voortgang.

Een parallelle startprompt is de algemene prompt uit §2 met deze toevoeging:

```text
Dit is de afgesproken parallelle deelopdracht <ID>.
Basiscommit: <werkelijke SHA>. Branch: <afgesproken branch>.
Jouw eigenaarschap: <bestanden en contracten>.
Integratie-eigenaar: <conversatie/taak>.
Werk in een eigen checkout/worktree. Commit en push alleen deze branch.
Werk alleen het eigen rapport bij. Meld klaar-voor-integratie met exacte commit
en gates; wijzig master of het centrale statusbestand niet zelfstandig.
```

## 8. Validatie en metingen

### Gerichte gates per wijziging

Gebruik uitsluitend de door `AGENTS.md` toegestane routes: `npm test -- <bestanden>`, bestaande `npm run test:*`-scripts of `npm run test:exec -- <command>`. Gebruik op Windows de voorgeschreven runner. Omzeil of verhoog de geheugenlimiet niet.

Inspecteer de actuele scripts vóór uitvoering. Bestaande relevante ingangen bij het opstellen van dit plan:

- `npm test -- tests/machine/compiler_call_abi.test.ts tests/machine/compiler_value_types.test.ts`
- `npm test -- tests/conformance/heap_allocator/compiler_table_access.test.ts tests/conformance/heap_allocator/stock_table_store_barrier.test.ts`
- `npm run test:bios-table-growth`
- `npm run test:bios-table-constructor`
- `npm run test:system-rom-entry`
- `npm run test:heap-allocator-parity`
- `npm run test:gc-stress`
- `npm run test:coroutines`
- `npm run test:runtime-replay`
- `npm run test:hot-resume`
- `npm run test:exec -- npm run compile:toolchain`
- `npm test -- tests/rompacker/production_bios.test.ts`

Dit is een menu van eigenaars, geen verplichte volledige lijst voor iedere commit. Selecteer de tests die het gewijzigde contract bezitten. Brede suites en productie-/browserbuilds horen bij hun integratiegrens. Gebruik bestaande browser-Studiofixtures voor de browsergate. Nieuwe tests verifiëren gedrag en echte IR-/machine-invarianten; geen productie-API's die uitsluitend voor tests bestaan.

### Referentieproeven voor codekwaliteit

D1/A1 voegen harde per-operatiegates toe: encoded woorden inclusief WIDE, uitgevoerde instructies, forwardbranches/backedges, transitive computational calls, temporaries/spills, cycles en statische bytes. Native elementaire arithmetic heeft nul rekenhelpercalls/backedges/Value-dispatch. De plafonds worden vóór kandidaatacceptatie gekozen en niet achteraf verhoogd om een expansie passend te noemen. Meet callsetup en callees mee; een microkernelgemiddelde vervangt geen worst-case of totale werkset.

De meetbasis bevat ten minste bekende scalarberekening/branch, fixed call, recordscalarread/write, recordreferencewrite naar een relevante GC-eigenaar, scalar/referencearray, recordconstructor met allocerende RHS'en, bestaande dynamische hashhit, collision, insertie zonder groei en echte groei. Voeg recursion/captures/suspension toe waar het gewijzigde contract die raakt.

Leg per probe vast: bron, invoer, resultaat, uitgevoerde guestinstructies en cycles, BIOS-entryverdeling, statische codeomvang en benodigde barriers/roots. Meet het uitgevoerde pad; alle cold branches optellen is geen runtimeprijs van één read. Binaire identiteit is alleen een gate voor wijzigingen die die identiteit bewust beloven; bij verbeterde lowering/layout zijn gedrag en verklaarde codeverschillen leidend.

### GC en wereldopbouw

Meet een vast traject en rapporteer afzonderlijk:

- echte epoch-starts/completions en hun trigger;
- roots, tracing, markerdispatch, remark/weak, sweep en pacing;
- bezochte objecten, slots, echte references en rescans;
- aantallen/groottes van objecten en backings per constructorlocatie;
- logische en fysieke bezetting, live-set, vrije ruimte en gereclaimde bytes;
- guestcycli/instructies, hostduur en frame-/deadlinegedrag.

Gebruik bestaande execution hooks en conformance-infrastructuur; voeg geen permanente guest-/hoststate uitsluitend voor profilering toe. Vermijd dubbel tellen van inclusieve profileringscategorieën. Laat een compilerverbetering en een gegevensmodelverbetering waar mogelijk afzonderlijk zien.

### Bouwkosten

Bewaar toolversies, machine, exacte commit, optimalisatieniveau, debugmodus, target, store/cache-instelling en de behandeling van een reeds gebouwde BIOS. Gebruik verse processen en voor belangrijke vergelijkingen drie vergelijkbare runs met medianen. Profielruns en onbelaste tijdmetingen zijn verschillende datasets. Warm-cache hergebruik is geen cold-compilewinst.

Rapporteer Lua-/compilerfase, volledige build, peak RSS, heapcensus, executable, debuginformatie en totale ROM afzonderlijk. Vergelijk browser- en Node-uitvoering op hun eigen consistente workload. Verzin geen performancepercentage wanneer de inputs of omgeving gewijzigd zijn.

## 9. Praktijkreferenties

Gebruik de huidige primaire documentatie en broncode als ontwerpvoorbeeld, niet als garantie dat een bibliotheek zonder eigen target-/runtimewerk BMSX ondersteunt:

- [Cranelift: SSA, machine-IR, registerallocatie en emissie](https://docs.wasmtime.dev/api/src/cranelift_codegen/machinst/mod.rs.html)
- [LLVM: codegenerator](https://llvm.org/docs/CodeGenerator.html)
- [LLVM: analyse-eigenaarschap en invalidatie](https://llvm.org/docs/NewPassManager.html)
- [LLVM: garbage-collectioncontracten](https://llvm.org/docs/GarbageCollection.html)
- [Pallene: getypeerde taal, tables en records](https://github.com/pallene-lang/pallene/blob/master/doc/manual.md)
- [Luau: veldtoegang, specialisatie en constructie](https://luau.org/performance/)
- [Lua: bestaande-slot- en insertie-/rehashgedrag](https://www.lua.org/source/5.4/ltable.c.html)

Het doel is een helder taal-, gegevens- en machinecontract met aantoonbaar goede code. Een algoritme of externe backend kiezen vervangt die contracten niet.
