# Voortgang blua32 — gekozen herstel, migratie vervallen

Datum: 1 december 2026. Actief plan:
[host-runtimeherstel en selectie](blua32-recovery-selection.md).
Brononderzoek: [host-baseline-audit](blua32-host-baseline-audit.md).

## Actueel besluit en feitelijke productie

**Het migratieplan weg van de Lua-bewuste CPU/host-runtime is op expliciet
gebruikersbesluit vervallen.** Het herstel is de gekozen architectuurrichting.
D1's strikte RISC-grens en de toekomstige A1/A2/L1- en overige migratiefasen zijn
geen actieve of gepauzeerde opdrachten meer.

| Onderdeel | Status |
| --- | --- |
| Gekozen herstelbasis | `c6ce4c19cade0466a6879e2d218d0e53e15b7e83`: heaptoestand in guest-RAM, algoritmen in TS/C++, met de bijbehorende compiler/CPU/JIT/IDE/hosts/tests |
| Selectie van latere wijzigingen | Brononderzoek afgerond; onafhankelijke correcties/verbeteringen meenemen volgens het herstelplan |
| Herstelimplementatie | Nog niet gestart; volgende implementatieopdracht |
| Productiecode op master | Nog de gepubliceerde R2-implementatie; dit architectuurbesluit zet geen code terug |
| L1 | Vervallen; onvoltooide checkpoints uitsluitend historie |
| A1/A2 en resterende R/C/I/M/G/Z-migratiefasen | Vervallen; geen voorgangers, backlog of automatische vervolgopdracht |
| R1/R2 opnieuw bouwen op de host-runtime | Buiten de herstelopdracht; geen impliciete featureport |
| Nieuwe builds/tests/metingen voor dit besluit | Niet uitgevoerd; uitsluitend instructies en planning aangepast |

## Volgende implementatieopdracht

Voer het gekozen herstel uit als één complete, samenhangende productintegratie:
C als basis, de toepasselijke correctheids-/optimalisatieselectie uit de audit,
de onafhankelijke product-/toolingverbeteringen uit het herstelplan, de bijbehorende
consumers en gerichte validatie. IDE-/host-/testaanpassingen die uitsluitend het
verlaten BIOS-model bedienen, zijn geen portlijst. De baseline brengt haar eigen
samenwerkende owners en tests mee.

De gebruiker heeft een afzonderlijke niet-gecommitte browserbackendfix genoemd.
De exacte diff is nog niet aangeleverd; die moet vóór integratie van de
browserbundel worden veiliggesteld en beoordeeld. Dit verandert de gekozen
architectuur of het vervallen van de migratie niet.

De algemene harde eisen uit `AGENTS.md` blijven gelden: doelhardware en begrensde
werksets, eigenaarschap/lifetime, compilerverantwoordelijkheid en idiomatische
bronsemantiek, TS/C++-pariteit, één actueel formaat zonder ABI-versioning of
backwardscompatibility, begrensde testroutes en regelmatig gepushte checkpoints.
Geen nieuwe RISC- of L1-fase wordt als voorwaarde aan dit herstel toegevoegd.

## Historische opleveringen

Deze registratie bewaart uitgevoerde publicaties; zij maakt de bijbehorende
migratieplannen niet opnieuw actief. De volledige eerdere status staat in
[de historie vóór intrekking](https://github.com/Heer-Boaz/BMSX/blob/b1afc83620539504d48e3582593879427136ae8b/plans/blua32-redesign-status.md).

| Oplevering | Gepubliceerde commit | Betekenis nu |
| --- | --- | --- |
| Opdracht 00 | `573e333502073c295e62ef3f09c10a12d8241858` | Historische contract-/referentieregistratie; [rapport](blua32-redesign-reports/00.md) |
| R1 | `a764ad10daa1904660784e01639d1b2cbd35d811` | Managed records destijds geïntegreerd; [rapport](blua32-redesign-reports/R1.md) |
| R2 | `f3c090a417999263d605370192657ce9d27499d4` | Arrays, Buffer en concrete unsigned scalars destijds geïntegreerd en nog in productie; [rapport](blua32-redesign-reports/R2.md) |
| L1-startregistratie | `d4b12b97c7798c2d0fc07a2db1500e5089292442` | Start van vervolgens gepauzeerd en nu vervallen werk |
| D1 | `c196feb0c1c72dd2510992a48fd7cd38585eea60` | Historische ontwerpherziening; toekomstige architectuur/fasering ingetrokken |
| Host-baseline-audit | `28f6f2e5341e1ff0ad871eac4da40bd0949fa5e4` | Brononderzoek voor het herstel |
| Repositorybrede selectie | `b1afc83620539504d48e3582593879427136ae8b` | Selectie uitgewerkt; de oorspronkelijke formulering als alternatief is door het huidige besluit vervangen |

R1/R2-rapporten, bron-/bewijsmanifests, meetbestanden en hun bekende afwijkingen
blijven ongewijzigd. Hun historische acceptatie is geen bewijs dat de nog te
bouwen herstelversie is gevalideerd of sneller is.

## Historische L1-checkpoints

Deze vier remote checkpoints waren eerder op volledige treegelijkheid gecontroleerd.
Ze zijn onvolledig en niet geaccepteerd. Ze blijven beschikbaar als historie;
er is geen opdracht om ze af te maken of in het herstel te mergen.

| Werkstroom | Remote branch en commit | Destijds gecontroleerde tree |
| --- | --- | --- |
| Integratie/resident | `redesign/l1-checkpoint`, `ee3c31ba1987c54032d607410d65e99609fbe0ff` | `3b9827b3f9533a1fa201d80c1a8e8534b5ea0462` |
| Frontend | `redesign/l1-frontend`, `d7305135e7d466ff57ffb0f2aa8993c4aaa50e59` | `358e3d32551fc82b978a8ff88b6060373d47195a` |
| Runtime/images | `redesign/l1-runtime`, `4328d3b3def3edd88df43fe6523c4ce2637bb7d5` | `f32f2fb3389bb6dcacf69b9420ffa23f4ed75f0e` |
| Bronmigratie | `redesign/l1-sources`, `574a70687c5f0fd5de44d625dc1597eb6d64558d` | `61f798635bec201041d32561ac59da9cd3b2fde9` |

Details over hun destijds bekende beperkingen staan in de historische
[D1-registratie](blua32-redesign-design-review.md#10-bewaarde-l1-tussenstanden).
De huidige publicatiecommit volgt uit de gitgeschiedenis; verifieer bij overdracht
steeds de actuele `origin/master` en de feitelijke werkboom.
