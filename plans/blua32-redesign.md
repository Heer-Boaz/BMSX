# blua32 — migratieplan vervallen

**Besluit van 1 december 2026:** de gebruiker heeft het migratieplan weg van de
Lua-bewuste CPU/host-runtime laten vervallen. Het herstelplan vervangt deze
architectuurrichting; het is geen tijdelijk alternatief waarna de migratie hervat.

## Actieve opdracht

Volg het [herstelplan en de selectie](blua32-recovery-selection.md), de concrete
correcties uit de [host-baseline-audit](blua32-host-baseline-audit.md), de
[actuele voortgang](blua32-redesign-status.md) en `AGENTS.md`.

De gekozen productbasis is `c6ce4c19cade0466a6879e2d218d0e53e15b7e83`:
heaptoestand in guest-RAM, Table-/allocator-/GC-algoritmen in TS/C++, met de
bijbehorende Lua-bewuste CPU, compiler, JIT, IDE, hosts en tests. Latere wijzigingen
worden geselecteerd op toepasbaarheid. De herstelopdracht bouwt R1/R2-features niet
opnieuw en neemt geen migratieafhankelijke periferie over als verplichte portlijst.

De productiecode is door dit besluit nog niet hersteld: de huidige R2-code blijft
aanwezig totdat de complete herstelversie is gevalideerd en geïntegreerd.

## Ingetrokken opdrachten

De strikte RISC-doelgrens uit D1, de volgorde A1 → A2 → L1 en alle resterende
R/C/I/M/G/Z-migratiefasen zijn **vervallen**. L1 is geen gepauzeerde opdracht meer.
De oude faseprompts, freezes, consumerverdelingen en kandidaatlayouts geven geen
opdracht of voorwaarde voor de herstelversie. `volgende` betekent uitvoering van
het herstelplan, nooit automatisch A1 of een andere oude migratiefase.

De algemene eisen aan doelhardware, geheugen, eigenaarschap, compilerverantwoordelijkheid,
idiomatische taal en codekwaliteit blijven harde eisen via `AGENTS.md`.
Gewone dynamische Lua-semantiek hoeft niet eerst aan het ingetrokken L1-typesysteem
te voldoen. Er blijft één actueel formaat zonder ABI-versioning of
backwardscompatibility, met gezamenlijk aangepaste producenten en consumers.

## Overdracht voor uitvoering van het herstel

Lees de actuele herstelkeuze en status, controleer de remote en behoud bestaand
gebruikerswerk. Bouw de samenhangende herstelversie in een geïsoleerde werkboom
vanaf C, inclusief de geselecteerde onafhankelijke correcties en verbeteringen.
De nog ontbrekende lokale browserbackenddiff moet vóór integratie van die bundel
worden veiliggesteld; andere BIOS-modelwijzigingen worden niet automatisch geport.

Bewaar samenhangende tussenstanden regelmatig als expliciete remote checkpoints.
Voer relevante tests uit via de bestaande begrensde npm-routes. Gebruik de normale
productvalidatie en bestaande replay voor daadwerkelijke resultaten; start geen
historische A/B/C-buildcampagne. Publiceer de complete gecontroleerde eindtree als
voorwaartse wijziging op de dan actuele master, met behoud van geschiedenis en
onverwante wijzigingen. Controleer publicatie met een verse fetch en exacte
vergelijking van de volledige tree. Deze werkwijze staat ook in `AGENTS.md`.

## Historisch bewijs

De eerdere [volledige migratieopdracht](https://github.com/Heer-Boaz/BMSX/blob/b1afc83620539504d48e3582593879427136ae8b/plans/blua32-redesign.md)
blijft in Git beschikbaar. [D1](blua32-redesign-design-review.md), het
[oude contractregister](blua32-redesign-contracts.md) en de
[consumerinventaris](blua32-redesign-consumers.md) zijn expliciet historische
beschrijvingen. R1/R2-rapporten, meetbestanden en checkpoints blijven bewijs van
hun eigen toenmalige oplevering. Zij hervatten de vervallen migratie niet.
