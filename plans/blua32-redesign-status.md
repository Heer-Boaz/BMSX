# Voortgang blua32-herontwerp

Plan: [blua32-redesign.md](blua32-redesign.md)

**Actieve opdracht: R2 — homogene typed arrays. Geblokkeerd op de Buffer/u32-activeringsgrens; arrays geïmplementeerd en gemeten, niet op master geïntegreerd.**

**Na R2: L1 — verplichte signatures, expliciete dynamiek en systeemgrenzen. Niet gestart.**

R1 levert managed records in de bestaande productiecompiler en runtime, met de echte `runtime_bench`-producer en alle directe consumers. De [implementatie, metingen en acceptatie](blua32-redesign-reports/R1.md), [validatieregistratie](blua32-redesign-reports/R1-validation.json), [actuele consumerinventaris](blua32-redesign-consumers.md) en [layoutfixtures](blua32-redesign-layout-fixtures.json) horen bij dezelfde integratie. De vergelijkingsgate slaagt 133/133; alle koude medianen blijven binnen 110% van de verse referentie. De bestaande baselineafwijkingen zijn afzonderlijk geregistreerd en worden niet als groene tests gepresenteerd.

Opdracht 00 is eerder afgerond zonder productiecompiler-/runtimewijzigingen. Haar [historische rapport](blua32-redesign-reports/00.md) bewaart de referentieproeven, de toenmalige 58/59-selectie en de oorspronkelijke broncensus.

Historische opdracht-00-referenties: referentiecompiler `f1a232cb2ea7de9dec6fbf14b3898a214a7e877b`, master bij opstellen `bf6b537f7f456ca6561508fe8f378d0d6fac4972`, gecontroleerde productiegrondslag `5ed9e1ea7d500da3aae8c7608a0f0cbef946f2af`. Alleen voor die oorspronkelijke vergelijking waren de productieinputs sinds de referentiecompiler gelijk. R1 bouwt voort op de gepubliceerde opdracht-00-commit `573e333502073c295e62ef3f09c10a12d8241858` en heeft zijn eigen verse voor/nametingen.

De oplevercommit van R1 blijkt uit de gitgeschiedenis bij dit rapport; een document bevat niet zijn eigen toekomstige commit-SHA. Nieuwe gesprekken beginnen bij de dan actuele `origin/master`.

## Opdrachten

| ID | Resultaat | Vereist | Status | Geïntegreerde commit / rapport |
| --- | --- | --- | --- | --- |
| 00 | Contracten, inventaris en meetbasis | Actuele master | Geïntegreerd | [00.md](blua32-redesign-reports/00.md); oplevercommit via gitgeschiedenis |
| R1 | Managed records, tracing en echte consumer | 00 | Geïntegreerd | [R1.md](blua32-redesign-reports/R1.md); oplevercommit via gitgeschiedenis |
| R2 | Typed arrays en echte consumer | R1 | Geblokkeerd | [R2.md](blua32-redesign-reports/R2.md) |
| L1 | Verplichte signatures, expliciete dynamiek, systeemgrenzen | R1, R2 | Niet gestart | — |
| R3 | Slot/barrier/insertiecontracten | L1 | Niet gestart | — |
| C1 | Functieroots en bereikbaarheid | L1; standaard na R3 | Niet gestart | — |
| C2 | Semantische calls en tuples | C1, R3 | Niet gestart | — |
| C3 | Expliciete CFG en bronidentiteit | C2 | Niet gestart | — |
| C4 | Gescheiden type- en representatiefeiten | C2, C3, L1 | Niet gestart | — |
| C5 | Duurzame SSA en analyses; component van I1 | C4; gezamenlijke integratie met C6/C7 | Niet gestart | — |
| C6 | Machine-IR/lowering; component van I1 | C4-contracten, R1–R3; C5 bij integratie | Niet gestart | — |
| C7 | Late ABI/allocatie/roots; component van I1 | C4-contracten; C6 bij integratie | Niet gestart | — |
| I1 | Complete nieuwe compilerroute, C5–C7 samen | C4, R1–R3, L1; omvat C5–C7 | Niet gestart | — |
| C8 | Compact eigenaarschap, metadata en kostenmodel | I1 | Niet gestart | — |
| R4 | Dynamische constructors, hash- en groeicontract | C6, C7, C8, R3 | Niet gestart | — |
| M1 | Getypeerde BIOS-systeemlaag | C8, R4 | Niet gestart | — |
| M2 | Cartlib en alle geraakte publieke consumers | M1 | Niet gestart | — |
| M3a | Resterende Pietious-spelgegevens | M2 | Niet gestart | — |
| M3b | Resterende Nemesis_s-spelgegevens | M2 | Niet gestart | — |
| M3c | Overige carts en generators | M2 | Niet gestart | — |
| G1 | GC-pacing en heapacceptatie op nieuw model | M1, M2, M3a, M3b, M3c | Niet gestart | — |
| Z1 | Productintegratie en eindbudgetten | Alle bovenstaande | Niet gestart | — |

## Uitgevoerde parallelle componenten

R2 heeft één integratie-eigenaar (`/root`) op de werkbranch `redesign/r2-work` en remote checkpointref `redesign/r2-checkpoint`. De oorspronkelijke lokale ontwikkelgeschiedenis blijft op `redesign/r2-local-history`. Master blijft de gepubliceerde R1. Uitgangsbasis is `a764ad10daa1904660784e01639d1b2cbd35d811`. De onderstaande disjuncte componenten zijn uitgevoerd na de gedeelde contractfreeze; zij zijn samen één R2-productintegratie, geen losse masterfasen.

| Component | Branch / worktree | Eigenaarschap | Integratie |
| --- | --- | --- | --- |
| Frontend/compiler | `redesign/r2-compiler`, `BMSX-r2-compiler` | `toolchain/ts/lua`, compiler/source-gates | `/root` |
| Guest runtime | `redesign/r2-bios`, `BMSX-r2-bios` | `machine/bios`, allocator/GC/admission-gates | `/root` |
| Images/native metadata | `redesign/r2-images`, `BMSX-r2-images` | ROMpack type contracts, TS/C++ image readers/relocation, metadata-gates | `/root` |
| Integratie/product/tooling | `redesign/r2-work` | Shared spec freeze, `runtime_bench`, debugger/stock readers, acceptance, docs | `/root` |

Registreer hier uitsluitend daadwerkelijk afgesproken parallel werk, met opdracht-ID, basis-SHA, branch/worktree, bestanden/contracten en integratie-eigenaar. Branchgereed is niet mastergereed.

## Besluiten en blokkades

- Geen versioning of backwardscompatibility: één actueel formaat, alle producenten/consumers tegelijk aanpassen, afgeleide artifacts/caches ongeldig maken en volledig herbouwen. Geen runtime-ABI-versieveld, capabilityonderhandeling, historische decoder of verborgen vervangend versiemechanisme.
- Datamodel en GC-contracten gaan vóór de compilerkern; R1/R2 bewijzen complete definitieve capabilities met de bestaande productiecompiler.
- Na C4 is I1 de volgende hoofdopdracht. C5/C6/C7 zijn paralleliseerbare componenten met één gezamenlijke productintegratie; geen losse halfwerkende masterversies.
- blua blijft. Geen C-port, LLVM-migratie of selecteerbare tweede compilerroute opgedragen.
- blua-bronnamen blijven lowercase, inclusief nominale en builtin typenamen; geen uitzondering voor records of type-imports. De R1-contracten zijn geïntegreerd. R2-arrays zijn op de checkpointbranch geïmplementeerd; de Buffer-activering staat open. L1-signatures/effecten, typed callables/cells en unsigned semantics zijn niet gestart.
- Browsercompilatie, TS/C++-pariteit en bestaande hardwarelimieten blijven productvoorwaarden.
- De opdracht-00-worldbaseline is 293.050.987 guestcycli, 1.644.936 B fysieke piek, één natuurlijke epochstart plus twee expliciete starts en drie completions totaal. Historische percentages zijn vervangen door deze afgebakende bron-/heap-/epochmeting.
- ROM-contenthash bestaat al; het Table-buckethashcontract wordt afzonderlijk beslist.
- De Pietious/Float/DBE-onderzoekslijn is geparkeerd, behalve een aantoonbaar noodzakelijke owning-gatecorrectie.

## Afgeronde R1 en grens naar R2

R1 heeft `runtime_bench/model.lua` naar `row`/`velocity`/`stats` gemigreerd: i32-scalars, bodies van 40/24/32 bytes, één allocatie per record en alle readers/writers gezamenlijk aangepast. Gewone roots, barriers, objectaccounting, begrensde tracing/sweep, image-/debug-/save-/replayreaders en TS/C++-pariteit zijn onderdeel van die integratie. De 16/128/512-oracles, alle drie modes en restart zijn behouden en geslaagd; de bestaande afwijkingen blijven in het rapport zichtbaar.

Op master blijft de gepubliceerde R1 staan. De R2-checkpointbranch migreert `history` naar `array<i32>`, rows naar `array<model.row?>` en actor_ids naar `array<string?>`, inclusief alle directe consumers. De vaste performancevergelijking slaagt 153/153; de compilerselectie eveneens 153/153. BIOS-, image-, native/browser/replay-, inspectie- en productieoracles zijn uitgevoerd en in R2.md geregistreerd.

**Open blokkade:** opdracht00 §2 deelt een aparte Buffer-operatie voor groei aan R2 toe. Contract §6/§8 beschrijft `buffer<T>` met `length:u32`, terwijl §1 u32-typed fields/expressies tot L1 verbiedt. De gewone newarray/kopie/ownerfield-publicatie en oude-aliassemantiek zijn getest, maar een ingebouwde Buffer-collectie is niet geïmplementeerd. De fasegrens mag niet stil worden gewijzigd. Volgens AGENTS.md zijn tijdelijke facades en bouwen om een ontbrekende voorwaarde heen verboden. Er is een expliciet besluit nodig over Buffer nu met de noodzakelijke u32-voorwaarden, of een expliciete verplaatsing van die voorziening naar L1. Er lopen geen componentjobs meer.

## Bijwerken

De integratie-eigenaar werkt deze tabel en de volgende-opdrachtregel bij in dezelfde commit als het afgeronde werk. Noteer exacte resultaten in `plans/blua32-redesign-reports/<ID>.md`. De eigen implementatie-SHA wordt na commit in de afsluitende chat vermeld; een volgend gesprek kan die SHA hier aanvullen. Gitgeschiedenis blijft de bron voor de commit die een fase heeft opgeleverd.

Gebruik statussen `Niet gestart`, `Bezig`, `Geblokkeerd`, `Klaar voor integratie` en `Geïntegreerd`. Een fase is pas `Geïntegreerd` na haar relevante gates, volledige contractovergang en publicatie op master; beperkingen of onuitgevoerde gates blijven expliciet zichtbaar.
