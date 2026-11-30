# Voortgang BLua32-herontwerp

Plan: [blua32-redesign.md](blua32-redesign.md)

**Eerstvolgende opdracht: 00 — Contracten, inventaris en reproduceerbare referentie.**

Dit bestand is op 1 december 2026 aangemaakt. Alleen het plan is opgesteld; geen implementatieopdracht hieronder is al uitgevoerd. De architectuurreview en eerdere optimalisaties zijn geen bewijs dat een nieuwe fase voltooid is.

Referentiecompiler: `f1a232cb2ea7de9dec6fbf14b3898a214a7e877b`.
Master bij opstellen: `bf6b537f7f456ca6561508fe8f378d0d6fac4972`.
Nieuwe gesprekken beginnen bij de dan actuele `origin/master`.

## Opdrachten

| ID | Resultaat | Vereist | Status | Geïntegreerde commit / rapport |
| --- | --- | --- | --- | --- |
| 00 | Contracten, inventaris en meetbasis | Actuele master | Niet gestart | — |
| R1 | Managed records, tracing en echte consumer | 00 | Niet gestart | — |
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

- Datamodel en GC-contracten gaan vóór de compilerkern; R1/R2 bewijzen complete definitieve capabilities met de bestaande productiecompiler.
- Na C4 is I1 de volgende hoofdopdracht. C5/C6/C7 zijn paralleliseerbare componenten met één gezamenlijke productintegratie; geen losse halfwerkende masterversies.
- BLua blijft. Geen C-port, LLVM-migratie of selecteerbare tweede compilerroute opgedragen.
- Browsercompilatie, TS/C++-pariteit en bestaande hardwarelimieten blijven productvoorwaarden.
- Historische GC-percentages worden in 00 opnieuw gegrond; ze zijn geen actuele baseline.
- ROM-contenthash bestaat al; het Table-buckethashcontract wordt afzonderlijk beslist.
- De Pietious/Float/DBE-onderzoekslijn is geparkeerd, behalve een aantoonbaar noodzakelijke owning-gatecorrectie.

## Bijwerken

De integratie-eigenaar werkt deze tabel en de volgende-opdrachtregel bij in dezelfde commit als het afgeronde werk. Noteer exacte resultaten in `plans/blua32-redesign-reports/<ID>.md`. De eigen implementatie-SHA wordt na commit in de afsluitende chat vermeld; een volgend gesprek kan die SHA hier aanvullen. Gitgeschiedenis blijft de bron voor de commit die een fase heeft opgeleverd.

Gebruik statussen `Niet gestart`, `Bezig`, `Geblokkeerd`, `Klaar voor integratie` en `Geïntegreerd`. Een fase is pas `Geïntegreerd` na haar relevante gates, volledige contractovergang en publicatie op master; beperkingen of onuitgevoerde gates blijven expliciet zichtbaar.
