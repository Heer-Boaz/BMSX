# Volgende reconstructiestap na M19

## Einddoel en concrete ingang

Werk door naar volledig zelfstandig Power Goal 2.5O, inclusief alle animaties,
beelden, geluiden en muziek. Behoud originele integerbreedtes, overflow,
levende registers, code/data-grenzen en echte callbacks/yields/returns.
De oorspronkelijke assembly en opcodebytes blijven rechtstreeks aan de
C-logica en het uitvoeringsbewijs gekoppeld.

CDF0 en keeper-ready-jump1c7e6 zijn in M19 vertaald. Begin met
[next-m19-boundaries.md](next-m19-boundaries.md), [foul-controller.md](foul-controller.md)
en [keeper-ready-jump.md](keeper-ready-jump.md). De oudere M18-werkbrief
beschrijft haar historische bronstand; deze twee bodies hoeven niet opnieuw
als onvertaald onderzoek gestart te worden.

| Scenario | Laatste complete native update | Eerste gestopte poging | Volgende ingang |
|---|---:|---:|---|
| Masker0 | **6836** | **6837** | **`16cfe`**, slachtoffer `412cc8` |
| Masker8 | **13131** | **13132** | **`14c26 → 15dc4`**, menselijke speler `4125c8`, selector 2 |

Gebruik de vier geselecteerde vóór-/na-poging RAM/snapshotparen onder
`captures/native-m19-boundaries/`. Een gestopte poging bevat reeds uitgevoerde
writes; de boundaryseed is niet dezelfde ingang als de vóór-pogingseed.
Native adapters geven geen gemeten fysieke A7/SR/volledige registerdump.

## 1. Slachtofferreactie16cfe en afzonderlijke foultaak

De pendingdispatcher168d6 kiest bit3 van actor-WORD+3c=0008. De LONG-tabel168fe
selecteert16cfe. De echte indirecte JSR16942 heeft return16948, boven de
opgeslagen D0/D1-LONGs. De onderzochte body eindigt via de gedeelde recovery
16c16 met JMP14ba8; callerreturn16948 is geen bewijs dat deze route normaal
met RTS terugkeert.

De aparte CDF0-taak wacht tegelijk op resumed3fe met waitword1 en returnce32.
Zij wacht nog op de actieve aanvaller412ec8. Laat aanvaller, slachtoffer en
matchtaak in hun eigen oorspronkelijke slots werken. Geef hun D7, A7 of
stackframes geen gezamenlijke betekenis. De native proef bewijst tot nu toe
slechts één complete CDF0-interval; forceer geen actor-/announcementcompletion.

Op de gestopte poging zijn actorflags en+6e al gewijzigd. Begin een bodyoracle
op de boundaryseed of herhaal de volledige caller vanaf de vóór-seed, maar
voer de pending-caller niet tweemaal ongemerkt over dezelfde seed uit.
Gebruik de nieuwe werkbrief voor exacte hoogte-/posedata, waitreturns en
bestaande recoverystaarten; varianten blijven gericht oorspronkelijke
instructies uitvoeren voordat C of hostdekking wordt geclaimd.

## 2. Menselijke selector14c26 en gekozen actie15dc4

Actor4125c8 bezit de bal; WORD+60=0002 en selector-BYTE+61=2. De caller14c0c
roept14c18 aan met return14c10. De selector wist het hele+60-WORD en leest de
relatieve WORD-tabel met **D0.w×2**. Selector 2 leest14c40=1186 en springt
vanaf14c3e naar **15dc4**. MAME-tekst én extension-WORD020a bevestigen scale2;
de beperkte Capstone-operandenweergave mag die schaalfactor niet vervangen.

Reconstructeer deze concrete geselecteerde actie met haar echte
D4–D6/A3–A4-bewaring, balhoogte, actorhoogte, richting/offsets, drawhelpers,
soundcalls7f/89/74, waitword1 en resume15eb4. De ROM-durationtabel eindigt
op15ed6; het volgende programma hoort niet bij deze sequence. De statische
DBRA-counts zijn nog geen uitvoeringsbewijs. Bewaar de gedeelde cleanup16042
en echte returns zoals in de werkbrief; geef de actie nog geen onbewezen
specifieke gameplaynaam.

## 3. Gerichte vergelijking, integratie en presentatie

1. Bind de exacte ROM-code/data en caller-/body-/staartgrenzen aan leesbare C.
2. Vergelijk gerichte intervallen met oorspronkelijke MC68020-instructies:
   RAM, live registerhelften, taskstack, events en echte waits/returns.
3. Sluit de bewezen route aan op bestaande hosthelpers en schedulercontracten.
   Andere onbekende ingangen blijven zichtbaar; native registers behouden hun
   bekende-bitmaskers. CDF0-D0.low=3 is bekend, allocator D4/match D7 niet.
4. Inventariseer benodigde beelden tegen bestaande exports. Gebruik originele
   ankers, renderwoorden en afzonderlijke lagen; behoud oude atlasbytes.
5. Controleer concrete gewijzigde timing, laagvolgorde, batching en callbacks.
   Native-, asset- en clientchecks worden geen oorspronkelijke-instructiecases.
6. Importeer daadwerkelijk geslaagde nieuwe rapporten met hun echte bronhashes;
   behoud vervangen rapporten en eerdere inputparen als historie.

De boundaryexport zelf voegt nul C-functies of uitvoeringscases toe. Nieuwe
context kan gericht worden gemaakt met `scripts/export_m19_boundaries.py` en
`scripts/capture_native_m19_boundaries.py`, telkens met een nieuwe capturemap.
Een grote schone installatie of volledige oude matrix is hiervoor niet nodig.

## 4. Bewaar de bewezen basis en een klein totaalpakket

De M18-prefixen zijn exact behouden. CDF0 heeft 2873 cases(2560 gericht+313
natuurlijk); de16 afzonderlijke injected MAME-intervallen worden niet dubbel
geteld. Keeper-ready-jump heeft 2350 cases. Het actuele register selecteert
**48 suites/648.485 gevallen** en bewaart gewijzigde historische bronbindingen.
Een hashcontrole of nieuwe assetexport is geen nieuwe oude-testuitvoering.

De complete natuurlijke CDF0-opname blijft430.150 bytes over negen bestanden;
de eerste recorderbeperking blijft expliciet. De native CDF0-wachtgrens en
volledige geïsoleerde/natuurlijke uitvoering blijven verschillende claims.
D458, penalty10e50, oorspronkelijke announcement-tilemaprendering en volledige
muziek-/audio-engine zijn nog begrensde vervolgtaken buiten de twee huidige
native ingangen.

Bundel code, noodzakelijke exacte inputparen, kleine oorspronkelijke receipts,
assemblykoppelingen en geautomatiseerde recepten. Geen full-frame-dumphistorie,
grote gegenereerde assetboom, ROM of Ghidra-database. Gebruik
`tools/package_source.py` binnen64MB bronselectie/15MB ZIP en lees
[resume-evidence.md](resume-evidence.md) en [rebuild-from-rom.md](rebuild-from-rom.md).
