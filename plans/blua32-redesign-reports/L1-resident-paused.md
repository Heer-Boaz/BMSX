# L1 resident compiler — gepauzeerd herstelcheckpoint

**Status: gepauzeerd op gebruikersinstructie, onvolledig en niet geïntegreerd.**
De actuele opdracht is het ontwerp herzien. Dit checkpoint autoriseert geen
hervatting van productie-implementatie.

Basis: gepubliceerde R2 `f3c090a417999263d605370192657ce9d27499d4`, met
startregistratie `d4b12b97c7798c2d0fc07a2db1500e5089292442`.
Lokale branch: `redesign/l1-work`. Eigenaar: `/root`.

## Bewaarde wijzigingen

- Guest parser/factoryvelden voor signatures, effecten en typecontext; exacte
  literalspelling wordt doorgegeven maar is nog niet volledig verwerkt.
- Een nieuw guest contractcheckermodel met concrete contextconversies en
  effecten. Dit is nog niet aangesloten op de productiecodegenerator. De
  selectie-/truthinessregels zijn nog niet volledig afgemaakt of gecontroleerd.
- Semantic captures krijgen lexical identity. De bestaande codegenerator en
  linker verwachten nog oude registercapturevelden; de overgang is onvolledig.
- Een nieuwe private resident metadatawriter plant descriptor48/signature32,
  typed fields/edges en address-free contractbytes. De module is nog niet
  aangesloten op de arena/linker, niet compleet getypeerd en niet getest.
- De algemene ontwerpregels in AGENTS.md en de centrale ontwerpdocumenten zijn
  afzonderlijk gecommit. Zij worden in de actieve ontwerpherziening verder
  verzoend; de eerste fysieke L1-freeze is geen geaccepteerd eindontwerp.

## Open integratie

Typed cell/closure-emissie, gewone contextconversies, codegeneratie, exacte
literals, resident metadata-lifetime, arena/linker/publicatie, eigen expliciete
bronsignatures en de gedeelde BIOS/helpers zijn nog niet voltooid. De rootcode
is geen bouwbare of aanvaardbare productoplevering. Een vervolgstap moet het
herziene ontwerp volgen en elke bewaarde wijziging opnieuw beoordelen.

## Validatiegrens

Geen nieuwe resident compilerproef, productbuild of prestatiemeting is op deze
wijzigingen uitgevoerd. Eerdere componentresultaten gelden uitsluitend voor de
bijbehorende componentcommits. Er wordt geen groene testsuite of typecheck
geclaimd. Het bewaren van dit checkpoint is geen integratieacceptatie.
