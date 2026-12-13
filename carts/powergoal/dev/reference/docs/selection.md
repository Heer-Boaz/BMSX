# Spelerselectie en teamvoorbereiding

`logic/recovered_selection.c` reconstrueert de oorspronkelijke teamtaak van
`0x2bef6` tot `0x2c508`. Dit is de voorbereiding vóór het tekenen van de
controllerlabels. De routine bepaalt nabije tegenstanders, werkt teamvelden bij,
kiest voor één tot vier menselijke controllers de betreffende actors en kopieert
hun invoer. Zij behoudt ook de gevallen waarin een actor wel aan een controller
is gekoppeld, maar nog niet het bit voor menselijke uitvoering krijgt.

De implementatie heeft **4.984 geslaagde vergelijkingen met ongewijzigde
MC68020-instructies**, met **495.816 gecontroleerde schrijftoegangen** en nul
onverwachte writes. Daarnaast matchen **82 echte MAME-intervallen**, inclusief
een daadwerkelijke wisseling van de P1-actor. Die onafhankelijke captures worden
niet nog eens bij de 4.984 instructiegevallen opgeteld.

## Bronnen en afbakening

De bron is de aangeleverde Power Goal 2.5O-ROM, met dezelfde programmahash als de
andere modules:

```text
3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
```

| Bestand | Inhoud |
|---|---|
| [recovered_selection.c](../logic/recovered_selection.c) | Leesbare implementatie van de teamvoorbereiding en selector |
| [recovered_selection.h](../logic/recovered_selection.h) | Publieke API en exacte invoervoorwaarden |
| [validate_selection.py](../scripts/validate_selection.py) | Vergelijking met oorspronkelijke instructies en captures |
| [validation.json](../build/pwrgoal/selection/validation.json) | Aantallen, writes, bezochte branches, hashes en MAME-uitkomsten |
| [routine-map.json](../build/pwrgoal/selection/routine-map.json) | Per C-functie de oorspronkelijke assemblybereiken, entry's, gedeelde staarten, tabellen en bijbehorende testgroepen |
| [selection-task-001](../captures/selection-task-001/run.json) | Twaalf echte intervallen met behoud van dezelfde P1-actor |
| [selection-task-switch-001](../captures/selection-task-switch-001/run.json) | Zeventig echte intervallen, waaronder de omschakeling naar een andere P1-actor |

De twee teamtaken hebben allebei oorspronkelijk taak-ID `0x20`; hun afzonderlijke
taakslots en teampointers bepalen welk team wordt bijgewerkt. Dit is geen
implementatie van de algemene taakplanner. De uitvoergrens `0x2c508` ligt vóór
de controllerlabels, teamnaam-animatie en yield van de oorspronkelijke taak.

## Codekaart

| ROM-adres | Gedrag |
|---|---|
| `0x2bef6..0x2bf9e` | Voor tien veldspelers een nabije tegenstander bepalen |
| `0x2bf9e..0x2c026` | Balzijde, teamtellers, score-afhankelijke waarde en byte-timer bijwerken |
| `0x2c7e8` | Knoprand voor de geregistreerde overslaanroute signaleren |
| `0x2c030`, tabel `0x2c03c` | Alle zestien controllerbitmaskers dispatchen |
| `0x2c092..0x2c200` | Selectie, behoud en ontkoppeling voor één controller |
| `0x2c204`, tabel `0x2c29e` | Kandidaat kiezen met balrechthoek, rangorde en richtingsvoorkeur |
| `0x2c2d4..0x2c4d4` | De oorspronkelijke route voor twee, drie of vier controllers |
| `0x2c4d8`, `0x2c4de`, `0x2c4f8` | Koppelen, invoer kopiëren en multiplayer-wisselteller afbouwen |

## Nabije tegenstanders en teamvelden

De nabijheidslus behandelt tien veldspelers per team; de keeper heeft zijn eigen
reactielogica. Voor iedere actor wordt eerst `+0x78` op `0xffff` gezet. Alleen
een actieve actor met de voorgaande geprojecteerde positie binnen X `−208..208`
en Y `−80..224` doorloopt daarna de zoeklus.

De zoeklus bekijkt de tien tegenstanders in recordvolgorde. Een kandidaat moet
de oorspronkelijke actieve status hebben, geen negatieve statusword hebben en
binnen een vierkant van `±1152` wereldcoördinaateenheden vallen. De afstand en
richting worden berekend met de eerder teruggewonnen integer-geometrie en de
oorspronkelijke ROM-tabellen. **Bij gelijke afstand wint de later bekeken
tegenstander**: de originele branch slaat alleen een strikt grotere afstand
over. De uitkomst wordt geschreven naar index `+0x78`, pointer `+0x7a`, richting
`+0x7e` en afstand `+0x80`.

De teamvoorbereiding bewaart de precieze betekenis van de bronvelden:

| Teamoffset | Bewezen effect |
|---|---|
| `+0x16` | Bitmasker van de menselijke controllers, `0..15` |
| `+0x17` | Zijdebyte: `0` of `0xff` |
| `+0x18` | Wordt `0xff` wanneer de zijde uit balbyte bit6 afwijkt van `+0x17`; wordt anders nul |
| `+0x19`, `+0x56` | Bij afwijkende balzijde en matchstate nul loopt een teller; vanaf `0x32a` wordt de vlag gezet en de teller `0x384` |
| `+0x1a` | Tweemaal de score van het andere team, begrensd op tweemaal zes |
| `+0x50` | Controllerindex voor de oorspronkelijke beurtverdeling bij meerdere spelers |
| `+0x58` | Wordt modulo vier verhoogd wanneer `+0x18` van niet-nul naar nul gaat |
| `+0x6c` | Daalt met één zolang de oorspronkelijke signed byte niet negatief is |
| `+0x6d` | Wordt verhoogd wanneer de bovengenoemde teller voor het eerst zijn drempel bereikt |

De term "balzijde" is bewust precies: deze routine leest een balflag. Dat is
geen algemene test dat er op dit moment fysiek balbezit bestaat.

## Welke actor wordt geselecteerd?

De selectie gebruikt de twee vier-elementlijsten die de oorspronkelijke
[balrelaties](field.md) voorbereiden: huidige balafstand op team `+0x2c` en
voorspelde balafstand op `+0x3c`.

Met één controller zijn de voornaamste routes:

- Bij eigen balzijde en vastgehouden bal wordt de oorspronkelijke balowner
  gekoppeld, of de bestaande koppeling behouden.
- Bij een vrije bal gebruikt de routine de oorspronkelijke bit2-markering van
  de voorspelde ontvanger. In deze route wordt actor byte1 bit7 **niet** gezet.
- Bij de andere balzijde kan een bestaande actor behouden blijven. De exacte
  vlaggen, afstanden `0x500` en `0x1e0` en signed wisselteller bepalen dat.
- Wanneer een vervanger nodig is, kiest `0x2c204` uit de huidige kandidaten.
- De oorspronkelijke match-/keepervoorwaarden kunnen de keeper selecteren.
- Ongeldige kandidaat-ID's of bepaalde bijzondere balflags ontkoppelen de
  controller volgens hun afzonderlijke oorspronkelijke paden.

`0x2c204` toetst vier kandidaten aan de balrechthoek. Het X-verschil krijgt een
zijde-afhankelijke correctie van 64; vervolgens gelden X `−1120..1120` en
Y `−672..1184`. Dit zijn signed wordvergelijkingen na oorspronkelijke word-wrap.
De routine bewaart de eerste geldige kandidaat als fallback. Een geldige
richtingsinvoer geeft voorrang aan de eerste kandidaat binnen de oorspronkelijke
byte-hoektolerantie van 32 eenheden. Ongeldige/tegenstrijdige richtingscombinaties
behouden de negatieve waarden in de ROM-richtingstabel.

Bij meerdere controllers lopen verschillende owner-, vrije-bal- en
keeperroutes eerst, waarna de overige controllers in oorspronkelijke volgorde
worden behandeld. Een al door een andere controller gebruikte actor wordt niet
stilzwijgend opnieuw ontkoppeld. De algemene kandidaatselectie gebruikt de eerste
nog ongekoppelde actor uit de voorspelde lijst. Een nieuwe multiplayerkoppeling
zet de teller op 36 en verwerkt meteen de eerste afbouw; het resultaat is 35.

De verschillen tussen de single- en multiplayerpaden zijn behouden. Er is geen
nieuwe algemene "dichtstbijzijnde speler"-regel overheen gelegd.

## Binding is niet hetzelfde als menselijke uitvoering

Een koppeling schrijft controller `+8` en `+6`, actor `+0x6a` en `+0x6e`, en
de vier invoerbytes op actor `+0x28`. De routes `0x2c1a8` en `0x2c4de` slaan
echter het voorafgaande zetten van actor byte1 bit7 over.

Een host moet daarom de oorspronkelijke AI-/besturingsdispatch uitvoeren en
niet uit alleen de geselecteerde actorpointer concluderen dat de gewone
menselijke controller moet draaien. De marker, koppeling en daadwerkelijke
uitvoerroute zijn afzonderlijke oorspronkelijke gegevens.

## API en integratievoorwaarden

```c
void powergoal_selection_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t team_address,
    const uint8_t *program,
    const int16_t q15[256]);
```

`team_address` is `0x4139c8` of `0x413a48`. Beide complete rosters van elf
actors moeten bestaan, net als de vier controllerrecords, de balowner en de
vier pointers in ieder van de twee kandidaatlijsten. De ROM en de Q15-tabel
zijn de gecontroleerde originele data. De routine wijzigt RAM rechtstreeks
volgens de bron; de host kan daarna de daadwerkelijke controllerkoppeling lezen.

De bestaande kleine oefeningen kunnen deze functie niet veilig activeren
terwijl zij slechts één of drie spelers uitvoeren. De originele selector
controleert niet opnieuw of een pointer uit de voorbereide lijst toevallig
door de host is uitgeschakeld. Een volledige rosteropstelling en bijbehorende
actoruitvoering zijn nodig voor de integratie.

De zelfstandige helper `powergoal_selection_candidate` ontvangt ook het
controlleradres en retourneert de oorspronkelijke actorpointer of nul. Zij
wijzigt geen RAM.

## Validatie

| Testgroep | Gevallen |
|---|---:|
| Alle controllerbitmaskers, zijden, balflags en bestaande koppelingen | 640 |
| Kandidaatrechthoek en signed wordgrenzen | 1.216 |
| Richtingstolerantie, byte-wrap en kandidaatvolgorde | 512 |
| Nabijheidsgrenzen en gelijke afstanden | 168 |
| Specifieke controllerbranches en timergrenzen | 720 |
| Gemengde fixtures met vaste randomseed en geldige records | 768 |
| Opeenvolgende koppelingsovergangen met behouden volledige RAM-state | 960 |
| **Totaal** | **4.984** |

De tests vergelijken alle 128 KiB Work RAM, behalve 128 bytes begrensde
stackruimte en het synthetische retouradres. Iedere oorspronkelijke write
moet binnen de gedocumenteerde actor-, controller-, team- of stackvelden vallen.
De helper vergelijkt ook zijn gekozen actor; de taakintervalcontrole vergelijkt
eind-PC en onveranderde SP. Alle **43 expliciet gevolgde branch-ingangen** zijn
daadwerkelijk uitgevoerd. De ROM-instructies zijn nergens gepatcht.

De synthetische fixtures testen ook vlag- en grenscombinaties die niet allemaal
als in een wedstrijd bereikbaar worden voorgesteld. De onafhankelijke
MAME-opnamen gebruiken daarentegen uitsluitend de bewaarde gewone
coin/start/selectie-/richtingsinput, zonder RAM- of registermutaties.

In `selection-task-switch-001` verandert de P1-koppeling in interval 8
(bestanden `before0007` en `after0007`) van actor `0x4124c8` naar `0x4123c8`.
De zeven voorgaande intervallen behouden de eerste actor; de overige 62
behouden de tweede. Alle betrokken RAM-writes komen overeen met de C-routine.

Opnieuw uitvoeren, vanuit de projectmap met `requirements-analysis.txt`
geïnstalleerd:

```bash
python3 scripts/validate_selection.py
```

De oorspronkelijke markerweergave en teamnaam-animatie, de algemene scheduler
en de verdere uitvoering van de gekozen spelers zijn afzonderlijke modules.
