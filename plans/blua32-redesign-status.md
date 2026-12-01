# Voortgang blua32-herontwerp

Plan: [blua32-redesign.md](blua32-redesign.md)

**R2 is afgerond: homogene typed arrays, de volledige Buffer-API, concrete unsigned scalars en de aangewezen echte consumers zijn geïntegreerd. De verse 153/153-budgetvergelijking en 75/75-Buffercontrole zijn geslaagd. De oplevercommit blijkt uit de gitgeschiedenis; publicatie wordt na verse fetch op commit en volledige tree gecontroleerd.**

**Actieve opdracht: L1 — algemene verplichte signatures/effecten, expliciete dynamiek, typed callable/cell-layouts en systeemgrenzen. Gestart op 2026-12-01 vanaf gepubliceerde R2 `f3c090a417999263d605370192657ce9d27499d4`; inventarisatie en contractcontrole zijn in uitvoering. De concrete u32-voorwaarde voor Buffer is al in R2 geïmplementeerd.**

R1 levert managed records in de bestaande productiecompiler en runtime, met de echte `runtime_bench`-producer en alle directe consumers. De [implementatie, metingen en acceptatie](blua32-redesign-reports/R1.md), [validatieregistratie](blua32-redesign-reports/R1-validation.json), [actuele consumerinventaris](blua32-redesign-consumers.md) en [layoutfixtures](blua32-redesign-layout-fixtures.json) horen bij dezelfde integratie. De vergelijkingsgate slaagt 133/133; alle koude medianen blijven binnen 110% van de verse referentie. De bestaande baselineafwijkingen zijn afzonderlijk geregistreerd en worden niet als groene tests gepresenteerd.

Opdracht 00 is eerder afgerond zonder productiecompiler-/runtimewijzigingen. Haar [historische rapport](blua32-redesign-reports/00.md) bewaart de referentieproeven, de toenmalige 58/59-selectie en de oorspronkelijke broncensus.

Historische opdracht-00-referenties: referentiecompiler `f1a232cb2ea7de9dec6fbf14b3898a214a7e877b`, master bij opstellen `bf6b537f7f456ca6561508fe8f378d0d6fac4972`, gecontroleerde productiegrondslag `5ed9e1ea7d500da3aae8c7608a0f0cbef946f2af`. Alleen voor die oorspronkelijke vergelijking waren de productieinputs sinds de referentiecompiler gelijk. R1 bouwt voort op de gepubliceerde opdracht-00-commit `573e333502073c295e62ef3f09c10a12d8241858` en heeft zijn eigen verse voor/nametingen.

De oplevercommit van R1 blijkt uit de gitgeschiedenis bij dit rapport; een document bevat niet zijn eigen toekomstige commit-SHA. Nieuwe gesprekken beginnen bij de dan actuele `origin/master`.

## Opdrachten

| ID | Resultaat | Vereist | Status | Geïntegreerde commit / rapport |
| --- | --- | --- | --- | --- |
| 00 | Contracten, inventaris en meetbasis | Actuele master | Geïntegreerd | [00.md](blua32-redesign-reports/00.md); oplevercommit via gitgeschiedenis |
| R1 | Managed records, tracing en echte consumer | 00 | Geïntegreerd | [R1.md](blua32-redesign-reports/R1.md); oplevercommit via gitgeschiedenis |
| R2 | Typed arrays, Buffer, concrete u32 en echte consumers | R1 | Geïntegreerd | [R2.md](blua32-redesign-reports/R2.md) |
| L1 | Verplichte signatures, expliciete dynamiek, systeemgrenzen | R1, R2 | In uitvoering; nog niet geïntegreerd | Start vanaf `f3c090a417999263d605370192657ce9d27499d4` |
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

R2 heeft één integratie-eigenaar (`/root`) op de werkbranch `redesign/r2-work` en remote checkpointref `redesign/r2-checkpoint`. De oorspronkelijke lokale ontwikkelgeschiedenis blijft op `redesign/r2-local-history`; de aanvullende Buffer/u32-integratiegeschiedenis blijft op `redesign/r2-buffer-local-history`. Uitgangsbasis is `a764ad10daa1904660784e01639d1b2cbd35d811`. De onderstaande componenten zijn na de gedeelde arraycontractfreeze en de gezamenlijke Buffer/u32-voortzetting uitgevoerd en op integratiestand `534af7902` samengevoegd. Zij vormen één R2-productintegratie, geen losse masterfasen. De Buffer/u32-componenten starten vanaf arraycheckpoint `1f42a98aadfe356584a73286bf2356e0d919ad14`.

| Component | Branch / worktree | Eigenaarschap | Integratie |
| --- | --- | --- | --- |
| Frontend/compiler | `redesign/r2-compiler`, `BMSX-r2-compiler` | `toolchain/ts/lua`, compiler/source-gates | `/root` |
| Guest runtime | `redesign/r2-bios`, `BMSX-r2-bios` | `machine/bios`, allocator/GC/admission-gates | `/root` |
| Images/native metadata | `redesign/r2-images`, `BMSX-r2-images` | ROMpack type contracts, TS/C++ image readers/relocation, metadata-gates | `/root` |
| Unsigned frontend/compiler | `redesign/r2-u32-compiler`, `BMSX-r2-u32-compiler` | Concrete u32-semantiek, source-/SSA-/debugproducenten en owning compilerproeven | `/root` |
| Buffer/unsigned guest runtime | `redesign/r2-buffer-bios`, `BMSX-r2-buffer-bios` | Unsigned helperentries, guestmetadata, Buffer-GC/roots en BIOS-regressie | `/root` |
| Buffer/unsigned images en observatie | `redesign/r2-u32-images`, `BMSX-r2-u32-images` | TS/C++ metadata/symbolen, typed unsigned observatie, native/browser/replay | `/root` |
| Integratie/product/tooling | `redesign/r2-work` | Gedeelde freeze, Bufferconstructie/resize, `runtime_bench`, debugger/stock readers, acceptatie, docs | `/root` |

Registreer hier uitsluitend daadwerkelijk afgesproken parallel werk, met opdracht-ID, basis-SHA, branch/worktree, bestanden/contracten en integratie-eigenaar. Branchgereed is niet mastergereed.

## Besluiten en blokkades

- Geen versioning of backwardscompatibility: één actueel formaat, alle producenten/consumers tegelijk aanpassen, afgeleide artifacts/caches ongeldig maken en volledig herbouwen. Geen runtime-ABI-versieveld, capabilityonderhandeling, historische decoder of verborgen vervangend versiemechanisme.
- Datamodel en GC-contracten gaan vóór de compilerkern; R1/R2 bewijzen complete definitieve capabilities met de bestaande productiecompiler.
- Na C4 is I1 de volgende hoofdopdracht. C5/C6/C7 zijn paralleliseerbare componenten met één gezamenlijke productintegratie; geen losse halfwerkende masterversies.
- blua blijft. Geen C-port, LLVM-migratie of selecteerbare tweede compilerroute opgedragen.
- blua-bronnamen blijven lowercase, inclusief nominale en builtin typenamen; geen uitzondering voor records of type-imports. De R1-contracten zijn geïntegreerd. R2-arrays, de ingebouwde Buffer en concrete unsigned scalars zijn geïmplementeerd en geaccepteerd. Algemene L1-signatures/effecten, typed callables/cells, managed `word`/`addr` en systeemtaalmigratie zijn niet gestart.
- Browsercompilatie, TS/C++-pariteit en bestaande hardwarelimieten blijven productvoorwaarden.
- De opdracht-00-worldbaseline is 293.050.987 guestcycli, 1.644.936 B fysieke piek, één natuurlijke epochstart plus twee expliciete starts en drie completions totaal. Historische percentages zijn vervangen door deze afgebakende bron-/heap-/epochmeting.
- ROM-contenthash bestaat al; het Table-buckethashcontract wordt afzonderlijk beslist.
- De Pietious/Float/DBE-onderzoekslijn is geparkeerd, behalve een aantoonbaar noodzakelijke owning-gatecorrectie.

## Afgeronde R1/R2 en grens naar L1

R1 heeft `runtime_bench/model.lua` naar `row`/`velocity`/`stats` gemigreerd: i32-scalars, bodies van 40/24/32 bytes, één allocatie per record en alle readers/writers gezamenlijk aangepast. Gewone roots, barriers, objectaccounting, begrensde tracing/sweep, image-/debug-/save-/replayreaders en TS/C++-pariteit zijn onderdeel van die integratie. De 16/128/512-oracles, alle drie modes en restart zijn behouden en geslaagd; de bestaande afwijkingen blijven in het rapport zichtbaar.

De R2-integratie bouwt voort op de gepubliceerde R1 en migreert `history` naar `array<i32>`, rows naar `array<model.row?>` en actor_ids naar `array<string?>`, inclusief alle directe consumers. De vaste arrays behouden hun extent; de afzonderlijke ingebouwde `buffer<T>` met `length:u32` en `buffer.resize` maakt en publiceert een nieuwe vaste backing. Oude aliases behouden hun oorspronkelijke array. De oorspronkelijke Buffer/u32-activeringsgrens is inhoudelijk opgelost; de overige L1-verplichtingen zijn niet gestart.

De nieuwe owning selecties zijn afgerond: compiler 190/190, Buffer/preflight 27/27, BIOS 258/258 en geïntegreerde unsigned observatie/native/browser/replay 24/24. De productieoracles zijn opnieuw 3/3 geslaagd; 16 echte PCRTC-ticks leveren vier voltooide updates en 2048 extra work. De brede compiler/debugselectie blijft 87/95, met dezelfde acht geregistreerde failurenamen als op de referentie. Deze afwijkingen blijven zichtbaar en tellen niet mee als geslaagde tests. Selecties overlappen en worden niet opgeteld.

De nieuwe ruwe wereldmeting is 272.663.371 guestcycli, 1.429.208 B fysieke piek, 687.384 B na levende collectie en 145.064 B eindheap. De exclusieve koude meetserie is volledig uitgevoerd: drie trials per target en zijde, alle zes medianen binnen 110% van verse R1. De actuele vergelijkingen slagen 153/153 voor de ongewijzigde array-/productiebudgetten en 75/75 voor het aanvullende Buffercontract. Alle drie onbelaste runs per zijde reproduceren exact de geobserveerde guestcycli, resultaten en eindheap. De finale bestaande record-/arrayuitvoering slaagt bovendien 10/10; de geïntegreerde toolchainbuild is groen. Historische arraymetingen blijven als afzonderlijke historie in git bewaard.

De concrete API, componentuitslagen en grenzen staan in [R2-buffer.md](blua32-redesign-reports/R2-buffer.md); de centrale [R2-rapportage](blua32-redesign-reports/R2.md) bevat de volledige verse metingen, kostenattributie, bewijsgrenzen en acceptatie. De volledige broncodecheckpoint `0f369ff9912bfe0c4e7974e7cddf3fdc2c5c34d4` is via de GitHub-app gepubliceerd en na verse fetch op tree `5b58bda9c15f724455686f9d76f93d7c1f2511f2` gecontroleerd, gelijk aan de lokale `714effe7b`-tree. Dit is een herstelcheckpoint. De definitieve oplevercommit wordt via dezelfde GitHub-app gepubliceerd; de remote commit en volledige tree worden daarna na verse fetch met de gecontroleerde lokale oplevering vergeleken. De overige L1-werkzaamheden zijn niet gestart.

## L1 — start en eigenaarschap (2026-12-01)

- Integratie-eigenaar: `/root`; basis is de gepubliceerde R2 `f3c090a417999263d605370192657ce9d27499d4`.
- De eerste masterwijziging registreert uitsluitend de start van L1 en toetst de geautoriseerde GitHub-publicatie vroeg in de sessie. Zij verandert geen productiecontract en claimt geen L1-acceptatie.
- Eerst actuele bronowners, contractregister, consumerinventaris en L1-gates controleren. Parallelle implementatietaken worden pas na een gedeelde syntax-/API-freeze met disjunct eigenaarschap geregistreerd.
- Implementatiecheckpoints worden op `redesign/l1-checkpoint` bewaard. De volledige enforcement en alle getroffen consumers worden gezamenlijk naar master geïntegreerd na validatie.
- R3 en latere opdrachten zijn niet gestart.

## L1 — algemene ontwerpregels en herstelpunten (2026-12-01)

De gebruiker heeft de oorspronkelijke ontwerpkeuzes voor ROM-relocatie en
representatiesyntax afgewezen. De algemene architectuur- en taalontwerpeisen in
AGENTS.md en het contractregister zijn bindend voor de volledige migratie.
Ownerbinding mag geen ROMkopie, assetwalk of volledige beschikbaarheid vereisen;
boxing/narrowing, gewone dynamische calls en truthiness horen bij de compiler.
De methodesyntax en contextuele lambdas behouden hun gewone bronvorm.

Deze componentcheckpoints zijn via de GitHub-app gepubliceerd. Een verse fetch
en volledige treevergelijking bevestigen elke lokale/remote combinatie:

| Component | Lokale commit | Remote checkpointcommit | Branch |
| --- | --- | --- | --- |
| Frontend/checker | `46e0a3477` | `0761167f7f9bbdc5a58559646f93b19f349487c8` | `redesign/l1-frontend` |
| Runtime/images | `89d8bbdae` | `0ab82835c6f04f29666fc2912e5375cd9f38009e` | `redesign/l1-runtime` |
| Bronnen/generators | `174677a02` | `e5acf914039e301348268ce1e500cfddcb260f6a` | `redesign/l1-sources` |

Dit zijn onvoltooide implementatiecheckpoints, geen L1-acceptatie. De guestcompiler,
BIOS, volledige bronsignatures en geïntegreerde gates zijn nog in uitvoering.
R3 is niet gestart.
