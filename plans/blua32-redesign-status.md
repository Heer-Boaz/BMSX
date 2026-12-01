# Voortgang blua32-herontwerp

Plan: [blua32-redesign.md](blua32-redesign.md)

**R2 is afgerond: homogene typed arrays, de volledige Buffer-API, concrete unsigned scalars en de aangewezen echte consumers zijn geïntegreerd. De verse 153/153-budgetvergelijking en 75/75-Buffercontrole zijn geslaagd. De oplevercommit blijkt uit de gitgeschiedenis; publicatie wordt na verse fetch op commit en volledige tree gecontroleerd.**

**Actuele oplevering: D1 — ontwerp herzien; L1 blijft gepauzeerd.** De
[ontwerpherziening](blua32-redesign-design-review.md) legt de RISC-grens,
codekwaliteit, gewone Lua-bronsemantiek, immutable imagebinding en resource-/
lifetimevoorwaarden vast. Dit is uitsluitend documentatie; productiecode blijft
R2. De volgende implementatieopdracht is **A1**, daarna A2 en pas daarna de herziene
L1. D1 hervat geen implementatie automatisch.

**Aanvullend herstelonderzoek (2026-12-01):** de
[host-baseline-audit](blua32-host-baseline-audit.md) en de
[repositorybrede selectie](blua32-recovery-selection.md) zijn afgerond als
brononderzoek. Het hersteladvies gebruikt `c6ce4c19` als samenhangende
productbasis, met geselecteerde latere correcties en onafhankelijke verbeteringen;
migratieafhankelijke IDE-/host-/testaanpassingen vormen geen portlijst. R1/R2
herbouwen is afzonderlijk featurewerk en valt buiten dit hersteladvies. Dit
alternatief wijkt bewust af van D1's strikte RISC-grens. Er is geen productiecode
teruggezet, geen herstelimplementatie gestart en geen nieuwe meting uitgevoerd.
De actieve ontwerpkeuze is hiermee niet stilzwijgend vervangen; L1 blijft
gepauzeerd.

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
| D1 | Generieke ontwerpregels, semantisch profiel, herstelvolgorde en bewaarde checkpoints | R2 | Ontwerp afgerond; documentatieoplevering | [D1](blua32-redesign-design-review.md); publicatiecommit via gitgeschiedenis |
| A1 | RISC-primitieven, directe arithmetic en codebudgetten | D1; doelenvelop vóór productie | Niet gestart | Eerstvolgende implementatieopdracht |
| A2 | Immutable images, raw constants, media/cache en metadata-lifetime | A1 | Niet gestart | [D1 §7–8](blua32-redesign-design-review.md) |
| L1 | Inferentie, packs, gewone typed/dynamische overgangen, effecten, library- en systeemcontracten | A1, A2, nieuwe freeze | Gepauzeerd; niet geïntegreerd | Vier expliciet onvoltooide remote checkpoints hieronder |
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
- R1/R2 blijven de geïntegreerde productbasis. D1 corrigeert ongeschikte toekomstige en aangetroffen architectuurkeuzen. A1/A2 gaan vóór hervatting van L1; een eerdere functionele acceptatie heft hun nieuwe ownership-/resourcevoorwaarden niet op.
- Na C4 is I1 de volgende hoofdopdracht. C5/C6/C7 zijn paralleliseerbare componenten met één gezamenlijke productintegratie; geen losse halfwerkende masterversies.
- blua blijft. Geen C-port, LLVM-migratie of selecteerbare tweede compilerroute opgedragen.
- blua-bronnamen blijven lowercase, inclusief nominale en builtin typenamen; geen uitzondering voor records of type-imports. De R1-contracten zijn geïntegreerd. R2-arrays, de ingebouwde Buffer en concrete unsigned scalars zijn geïmplementeerd en geaccepteerd. De algemene L1-werkzaamheden zijn begonnen en gepauzeerd; typed callables/cells, managed `word`/`addr` en de nieuwe systeem-/taalcontracten zijn niet geïntegreerd.
- Browsercompilatie, TS/C++-pariteit en bestaande hardwarelimieten blijven productvoorwaarden.
- De opdracht-00-worldbaseline is 293.050.987 guestcycli, 1.644.936 B fysieke piek, één natuurlijke epochstart plus twee expliciete starts en drie completions totaal. Historische percentages zijn vervangen door deze afgebakende bron-/heap-/epochmeting.
- ROM-contenthash bestaat al; het Table-buckethashcontract wordt afzonderlijk beslist.
- De Pietious/Float/DBE-onderzoekslijn is geparkeerd, behalve een aantoonbaar noodzakelijke owning-gatecorrectie.

## Afgeronde R1/R2 en grens naar L1

R1 heeft `runtime_bench/model.lua` naar `row`/`velocity`/`stats` gemigreerd: i32-scalars, bodies van 40/24/32 bytes, één allocatie per record en alle readers/writers gezamenlijk aangepast. Gewone roots, barriers, objectaccounting, begrensde tracing/sweep, image-/debug-/save-/replayreaders en TS/C++-pariteit zijn onderdeel van die integratie. De 16/128/512-oracles, alle drie modes en restart zijn behouden en geslaagd; de bestaande afwijkingen blijven in het rapport zichtbaar.

De R2-integratie bouwt voort op de gepubliceerde R1 en migreert `history` naar `array<i32>`, rows naar `array<model.row?>` en actor_ids naar `array<string?>`, inclusief alle directe consumers. De vaste arrays behouden hun extent; de afzonderlijke ingebouwde `buffer<T>` met `length:u32` en `buffer.resize` maakt en publiceert een nieuwe vaste backing. Oude aliases behouden hun oorspronkelijke array. De oorspronkelijke Buffer/u32-activeringsgrens is in R2 opgelost. Latere L1-werkzaamheden staan in de pauzeregistratie hieronder; zij veranderen deze historische R2-acceptatie niet.

De nieuwe owning selecties zijn afgerond: compiler 190/190, Buffer/preflight 27/27, BIOS 258/258 en geïntegreerde unsigned observatie/native/browser/replay 24/24. De productieoracles zijn opnieuw 3/3 geslaagd; 16 echte PCRTC-ticks leveren vier voltooide updates en 2048 extra work. De brede compiler/debugselectie blijft 87/95, met dezelfde acht geregistreerde failurenamen als op de referentie. Deze afwijkingen blijven zichtbaar en tellen niet mee als geslaagde tests. Selecties overlappen en worden niet opgeteld.

De nieuwe ruwe wereldmeting is 272.663.371 guestcycli, 1.429.208 B fysieke piek, 687.384 B na levende collectie en 145.064 B eindheap. De exclusieve koude meetserie is volledig uitgevoerd: drie trials per target en zijde, alle zes medianen binnen 110% van verse R1. De actuele vergelijkingen slagen 153/153 voor de ongewijzigde array-/productiebudgetten en 75/75 voor het aanvullende Buffercontract. Alle drie onbelaste runs per zijde reproduceren exact de geobserveerde guestcycli, resultaten en eindheap. De finale bestaande record-/arrayuitvoering slaagt bovendien 10/10; de geïntegreerde toolchainbuild is groen. Historische arraymetingen blijven als afzonderlijke historie in git bewaard.

De concrete API, componentuitslagen en grenzen staan in [R2-buffer.md](blua32-redesign-reports/R2-buffer.md); de centrale [R2-rapportage](blua32-redesign-reports/R2.md) bevat de volledige verse metingen, kostenattributie, bewijsgrenzen en acceptatie. De volledige broncodecheckpoint `0f369ff9912bfe0c4e7974e7cddf3fdc2c5c34d4` is via de GitHub-app gepubliceerd en na verse fetch op tree `5b58bda9c15f724455686f9d76f93d7c1f2511f2` gecontroleerd, gelijk aan de lokale `714effe7b`-tree. Dit is het historische herstelcheckpoint. De definitieve R2-oplevering is gepubliceerd als `f3c090a417999263d605370192657ce9d27499d4` en behoort tot de huidige mastergeschiedenis. De daarna gepubliceerde `d4b12b97c7798c2d0fc07a2db1500e5089292442` registreerde uitsluitend de L1-start.

## D1 en de gepauzeerde L1-werkstromen (2026-12-01)

Integratie-eigenaar: `/root`. Productbasis: gepubliceerde R2
`f3c090a417999263d605370192657ce9d27499d4`. De vroege geautoriseerde masterpush
`d4b12b97c7798c2d0fc07a2db1500e5089292442` registreerde L1 en bevestigde toegang.
De gebruiker heeft daarna L1 expliciet gepauzeerd en ontwerpcorrectie opgedragen.
D1 werkt op een schone masterbasis; geen gedeeltelijke productiebranch is gemerged.

| Werkstroom | Remote branch en commit | Gecontroleerde tree | Status |
| --- | --- | --- | --- |
| Integratie/resident | `redesign/l1-checkpoint`, `ee3c31ba1987c54032d607410d65e99609fbe0ff` | `3b9827b3f9533a1fa201d80c1a8e8534b5ea0462` | Onvolledig; niet geïntegreerd/geaccepteerd |
| Frontend | `redesign/l1-frontend`, `d7305135e7d466ff57ffb0f2aa8993c4aaa50e59` | `358e3d32551fc82b978a8ff88b6060373d47195a` | Onvolledige lowering; latere wijzigingen niet uitgevoerd bewezen |
| Runtime/images | `redesign/l1-runtime`, `4328d3b3def3edd88df43fe6523c4ce2637bb7d5` | `f32f2fb3389bb6dcacf69b9420ffa23f4ed75f0e` | Teruggenomen CPU-binding/ABI-kandidaten; onvolledig |
| Bronmigratie | `redesign/l1-sources`, `574a70687c5f0fd5de44d625dc1597eb6d64558d` | `61f798635bec201041d32561ac59da9cd3b2fde9` | 201 beoordeelde grenzen, geen compileracceptatie; bekende onjuiste nullable keuzes |

Alle vier zijn via de GitHub-app met expected-SHA/non-force bijgewerkt. Een verse
fetch bevestigt volledige gelijkheid met de lokale checkpointtrees. Hun rapporten
staan op de betreffende branch; [D1 §10](blua32-redesign-design-review.md) beschrijft
beperkingen en bekende fouten. Een oude gedeeltelijk geslaagde testselectie is
geen bewijs voor deze onvoltooide eindtrees.

### Besluiten uit D1

- Elementaire native arithmetic, inclusief signed/unsigned quotient/remainder,
  krijgt machineprimitieven of korte acyclische sequences. De gewone u32-deelhelper
  is als doelpad afgewezen. Exacte encodings/prijzen worden in A1 bewezen.
- Compilerkennis wordt uit annotaties, body en context afgeleid. Geen verplichte
  box/unbox/dynamic_call/truthiness-rituelen, dummyargumenten of publieke typenaam
  als intern classificatieprotocol.
- Packs, presence, nil, effecten en numerieke betekenis staan los van fysieke
  lanes. Nullable ordinary scalars en verliesloze ordinary Value/Fn-overdracht
  horen bij de herziene L1-overgang.
- Publieke Lua-namen volgen het gekozen profiel; iedere bestaande export/overload
  krijgt vóór de L1-freeze een volledige disposition. Bestaande afwijkende tests
  worden meegenomen als migratiebewijs, niet als ontwerprechtvaardiging.
- Images blijven immutable; raw CPU-constanttoegang, bounded media/cache en echte
  metadataowners vervangen volledige materialisatie/ROMkopie. De gehele werkset
  en niet-onderbreekbare work worden tegen de doelhardware begroot.
- Function48/Signature32, lowbit-handles, exacte cells/effectbits en vroegere
  opcodeprijzen zijn kandidaten, geen aangenomen nieuwe freeze.

### Verificatie en volgende opdracht

D1 wijzigt alleen `AGENTS.md` en actuele plandocumentatie. Geen nieuwe
productiebuild, benchmark of testselectie uitgevoerd of geclaimd. Broncontrole,
primaire referenties, onafhankelijke ontwerpchecks, documentconsistentie en
publicatie-/treecontrole vormen het bewijs voor deze ontwerpopdracht.
R1/R2-rapporten, productiecode en historische meetbestanden blijven ongewijzigd.

Volgende implementatieopdracht: **A1 — RISC-primitieven en codekwaliteit**, met
vaststelling van de gezamenlijke doelenvelop en per-operatieplafonds vóór
productie/ISA-keuze. Daarna A2; L1 blijft tot de nieuwe voorwaarden gepauzeerd.
R3 en alle latere implementatieopdrachten zijn niet gestart.
