# Voortgang blua32-herontwerp

Plan: [blua32-redesign.md](blua32-redesign.md)

**Actieve opdracht: R1 — Managed records als complete verticale productfeature, inclusief runtime_bench en alle directe consumers.**

Opdracht 00 is op 1 december 2026 afgerond: het [contractregister](blua32-redesign-contracts.md), de [volledige consumerinventaris](blua32-redesign-consumers.md), [layoutfixtures](blua32-redesign-layout-fixtures.json) en de [reproduceerbare meetbasis/overdracht](blua32-redesign-reports/00.md) zijn geleverd. De productiecompiler en runtime zijn in 00 niet gewijzigd; R1 wordt uitgevoerd; de actuele implementatie en gates staan in [R1.md](blua32-redesign-reports/R1.md). De geselecteerde bestaande compiler-/ABI-tests slagen 58/59; de bestaande protected-trapfailure en parserafwijking staan exact in het rapport. De nieuwe kernel-, world-, host-, productieframe- en buildproeven slagen.

Referentiecompiler: `f1a232cb2ea7de9dec6fbf14b3898a214a7e877b`.
Master bij opstellen: `bf6b537f7f456ca6561508fe8f378d0d6fac4972`.
Gecontroleerde opdracht-00-basis: `5ed9e1ea7d500da3aae8c7608a0f0cbef946f2af`. Alle productieinputs sinds de referentiecompiler zijn gelijk; de gepubliceerde resultaten onderscheiden archiefmetingen en nieuwe metingen.
Nieuwe gesprekken beginnen bij de dan actuele `origin/master`.

## Opdrachten

| ID | Resultaat | Vereist | Status | Geïntegreerde commit / rapport |
| --- | --- | --- | --- | --- |
| 00 | Contracten, inventaris en meetbasis | Actuele master | Geïntegreerd | [00.md](blua32-redesign-reports/00.md); oplevercommit via gitgeschiedenis |
| R1 | Managed records, tracing en echte consumer | 00 | Bezig | [R1.md](blua32-redesign-reports/R1.md) |
| R2 | Typed arrays en echte consumer | R1 | Niet gestart | — |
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

## Actieve parallelle opdrachten

Geen. Start geen tweede schrijver naar master.

Registreer hier uitsluitend daadwerkelijk afgesproken parallel werk, met opdracht-ID, basis-SHA, branch/worktree, bestanden/contracten en integratie-eigenaar. Branchgereed is niet mastergereed.

## Besluiten en blokkades

- Geen versioning of backwardscompatibility: één actueel formaat, alle producenten/consumers tegelijk aanpassen, afgeleide artifacts/caches ongeldig maken en volledig herbouwen. Geen runtime-ABI-versieveld, capabilityonderhandeling, historische decoder of verborgen vervangend versiemechanisme.
- Datamodel en GC-contracten gaan vóór de compilerkern; R1/R2 bewijzen complete definitieve capabilities met de bestaande productiecompiler.
- Na C4 is I1 de volgende hoofdopdracht. C5/C6/C7 zijn paralleliseerbare componenten met één gezamenlijke productintegratie; geen losse halfwerkende masterversies.
- blua blijft. Geen C-port, LLVM-migratie of selecteerbare tweede compilerroute opgedragen.
- BLua-bronnamen blijven lowercase, inclusief nominale en builtin typenamen; geen uitzondering voor records of type-imports. De R1-contracten zijn geïmplementeerd; R2-arrays en L1-signatures/effecten, typed callables/cells en unsigned semantics blijven niet gestart.
- Browsercompilatie, TS/C++-pariteit en bestaande hardwarelimieten blijven productvoorwaarden.
- De actuele worldbaseline is 293.050.987 guestcycli, 1.644.936 B fysieke piek, één natuurlijke epochstart plus twee expliciete starts en drie completions totaal. Historische percentages zijn vervangen door deze afgebakende bron-/heap-/epochmeting.
- ROM-contenthash bestaat al; het Table-buckethashcontract wordt afzonderlijk beslist.
- De Pietious/Float/DBE-onderzoekslijn is geparkeerd, behalve een aantoonbaar noodzakelijke owning-gatecorrectie.

## Precieze overdracht naar R1

Implementeer managed records in de bestaande productiepipeline volgens het register. Migreer `runtime_bench/model.lua` naar `row`/`velocity`/`stats` (i32-scalars; bodies 40/24/32 bytes) met alle readers/writers in actor, simulation, presentation, entry en de determinisme-oracle. `history` blijft in R1 een Table; R2 bezit typed arrays. Nieuwe kinds krijgen direct correcte roots, barriers, objectaccounting, bounded tracing/sweep, image-/debug-/save-/replayreaders en TS/C++-pariteit. Geen handmatige testroots en geen record-as-Table.

Meet dezelfde 00-proeven vóór/na en behoud de bestaande 16/128/512-oracles, alle drie modes en restart. Los geraakte owning gates volledig op; neem de bekende baselinefailure niet als groen over. De volledige owner-/consumerclosure en concrete budgetten staan in [00.md](blua32-redesign-reports/00.md). Werk op master en stop na R1 vóór R2; opdracht 00 heeft R1 niet aangevangen.

## Bijwerken

De integratie-eigenaar werkt deze tabel en de volgende-opdrachtregel bij in dezelfde commit als het afgeronde werk. Noteer exacte resultaten in `plans/blua32-redesign-reports/<ID>.md`. De eigen implementatie-SHA wordt na commit in de afsluitende chat vermeld; een volgend gesprek kan die SHA hier aanvullen. Gitgeschiedenis blijft de bron voor de commit die een fase heeft opgeleverd.

Gebruik statussen `Niet gestart`, `Bezig`, `Geblokkeerd`, `Klaar voor integratie` en `Geïntegreerd`. Een fase is pas `Geïntegreerd` na haar relevante gates, volledige contractovergang en publicatie op master; beperkingen of onuitgevoerde gates blijven expliciet zichtbaar.
