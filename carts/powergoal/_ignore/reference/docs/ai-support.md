# Formatie, verdediging en bewegen zonder menselijke invoer

`logic/recovered_ai_support.c` bevat drie samenhangende oorspronkelijke
onderdelen: een bestemming uit de formatie bepalen, naar die bestemming
bewegen en de verdedigende AI-beslissingen. Het zijn vertalingen van de
Power Goal 2.5O-ROM, met dezelfde tabellen, signed/unsigned-vergelijkingen,
byte-/wordoverflow en opgeslagen vervolgadressen.

De suite heeft **6.800 geslaagde oorspronkelijke-instructievergelijkingen**:
2.200 formatiebestemmingen, 1.400 bewegingsintervallen en 3.200 verdedigende
beslissingen. Drie aanvullende, ongewijzigde MAME-captures bevestigen echte
runtimegevallen. Die drie worden afzonderlijk gerapporteerd en niet bij de
6.800 gevarieerde gevallen opgeteld.

## Codekaart

| C-functie | Oorspronkelijke code | Resultaat |
|---|---|---|
| `powergoal_ai_formation_target` | `0x33002..0x33234`, helpers `0x33374..0x333c6` | Nieuwe bestemming op actor `+0xcc/+0xce` en de live D2-/D3-woorden |
| `powergoal_ai_formation_move` | `0x33236..0x33372` | Beweging tot oorspronkelijke idle-, teken- of contactgrens |
| `powergoal_ai_defend` | `0x3127e..0x3180e` | Verdere beslissing, met exact vervolgadress en benodigde argumenten |

De machineleesbare koppeling staat in
`build/pwrgoal/ai-support/routine-map.json`. Zij scheidt instructiebereiken,
formatietabellen, gedeelde C-helpers en externe actie-/renderergrenzen.
Het actuele bewijs staat in `build/pwrgoal/ai-support/validation.json`.

## Oorspronkelijke formatiebestemming

De code leest de oorspronkelijke formatietabel via teampointer en rosterindex.
Daarna past zij de aangetroffen teamzijde, actorafwijkingen en actuele
wedstrijd-/balstate toe. Afhankelijk van de state gebruikt zij onder andere
de voorspelde balpositie, de huidige balbezitter, de vrije balpositie of de
opgeslagen herstartpositie. De aparte branches voor matchstates 3, 4 en 5
behouden hun oorspronkelijke rekenregels en uitzonderingen.

De tabel bevat 43 teamverwijzingen en gedeelde positiegegevens. De zes korte
records bij `0x33794` bevatten actorindex, hoekafwijking en afstand voor een
specifieke herstartpositie. Deze gegevens zijn niet vervangen door een nieuwe
formatie of een berekening die aannemelijk voetbalgedrag oplevert.

Het returntype `powergoal_ai_anchor` bewaart de lage woorden van D2 en D3.
Dat is nodig omdat de oorspronkelijke verdediging op `0x31602` een waarde
uit D2 van deze voorafgaande call gebruikt. De native keten geeft dat expliciet
door; zij kiest geen vervangende coördinaat op basis van een vermoedelijke bedoeling.

## Bewegen en verdedigen

De formatiebeweging berekent richting en afstand met de gereconstrueerde
integergeometrie. Zij behoudt de oorspronkelijke vertrekdrempel, wachtteller,
afstandsafhankelijke snelheid, richtingvertraging en facing. De bestaande
veldgrenzen en nabijheidsroutine worden via hun eigen C-helpers uitgevoerd.
De uitvoer eindigt bij één van de echte grenzen `0x17aa4`, `0x2fb0a`,
`0x32ddc` of `0x32e78`; de renderer voert die vervolgens uit.

De verdediging bewaart zijn beslisfase op actor `+0xbc`, het vervolgadress op
`+0xbe` en de teller op `+0xba`. De branches onderscheiden een voorspelde bal,
vrije bal, balbezitter, toenadering, tijdelijke terugtrekking en terugkeer
naar formatie. Selectie van de eerst/tweede betrokken speler, stats,
teamvelden en randomwoorden volgt de ROM. Een gekozen omkeer- of tacklepad
blijft het oorspronkelijke actieadres; het wordt niet als voltooide actie
behandeld door deze beslisroutine.

## Onafhankelijke runtimecontrole

De captures zijn gemaakt met MAME 0.276, zonder gewijzigde instructies,
game-RAM of registers:

| Capture | Begin | Eindgrens |
|---|---|---|
| `captures/ai-formation-001` | `0x33002`, actuele matchstate nul | De echte return naar de oorspronkelijke caller |
| `captures/ai-defense-001` | `0x3127e`, actor `0x412ec8` | Eerste echte gekozen actie-/bewegingsgrens |
| `captures/ai-set-piece-001` | `0x33236`, actor `0x4130c8` | Eerste echte teken-/idlegrens |

Elke vergelijking begint met de volledige vastgelegde before-RAM en de echte
registerwoorden. Alle 128 KiB RAM matcht buiten de beschreven 256 bytes
begrensde stackruimte en vier retourbytes. De formatiecontrole vergelijkt ook
D2/D3; de andere controles vergelijken het geselecteerde vervolgadress en zijn
live snelheid of teken-selector waar van toepassing. De volledige registers,
traces, hashes en commando's blijven bij de captures bewaard.

## Reproductie en begrenzing

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_ai_support.py
```

De gevarieerde tests voeren de ongewijzigde MC68020-instructies uit; geen
instruction patch is nodig. De cases stoppen bij vooraf beschreven grenzen.
Zij vergelijken volledige RAM, alle waargenomen schrijftoegangen, het juiste
eindadres en de live argumenten. Niet elke kunstmatig gevarieerde teststate
wordt als normaal bereikbaar tijdens een wedstrijd voorgesteld.

De algemene taakplanner, inputupdates tussen de intervallen, volledige
cameraweergave en alle geselecteerde actiehandlers zijn afzonderlijke
contracten. De gekoppelde host moet de juiste beginstate, volgorde en
vervolgacties leveren. [runtime-dispatch.md](runtime-dispatch.md) beschrijft de
afzonderlijk waargenomen oorspronkelijke taakvolgorde.
