# Keeperstate5: losse bal benaderen, contact en hervatting

M15 reconstrueert de werkelijk bereikte ingang **`0x1d85e`** en haar
bewegingslus tot de originele stateoverdracht. De kleine, aansluitende
**state7-animatie vanaf `0x1dd96`** is eveneens vertaald. De code staat in
[`recovered_keeper_route.c`](../logic/recovered_keeper_route.c), de directe
assemblykoppelingen in
[`keeper-route/routine-map.json`](../build/pwrgoal/keeper-route/routine-map.json)
en de oorspronkelijke-instructievergelijking in
[`keeper-route/validation.json`](../build/pwrgoal/keeper-route/validation.json).

## Werkelijke caller en volgende dispatch

De behouden M14-fixtures laten twee verschillende momenten zien. Vóór de
onbekende poging heeft actor `0x412dc8` de volgende velden:

| Veld | Waarde | Betekenis in de oorspronkelijke code |
|---|---:|---|
| `+0xde` | `0x1c29c` | Opgeslagen vervolg bij de stateaanvraag |
| `+0xe2` | `5` | Gevraagde state |
| `+0xe4` | `1` | Laatst uitgevoerde state |
| A6 | `0x40a73c` | Eigen 58-byte keepercontext |

De echte caller staat op `0x1c23a..0x1c29c`. Na de oorspronkelijke gebieds-
en afstandstesten schrijft `0x1c28c` state5 en vervolg `0x1c29c`, waarna
`RTS` op `0x1c29a` terugkeert naar `0x1bed0`. De dispatcher ziet pas bij de
volgende keeperupdate het verschil tussen `+0xe2` en `+0xe4`. Hij gebruikt de
pointer op `0x1bf04` in de tabel `0x1bef0` en kiest `0x1d85e`.

De nieuwe C-functie hervat precies de door de bestaande dispatcher teruggegeven
ingang. Zij voert die dispatcher niet opnieuw uit. A2, A5 en A6 zijn de
actor, de basis `0x410000` en de context. De nieuwe ingangen vereisen geen
inkomende levende D-registers of een opgeslagen A3/A4.

Deze fixtures zijn **native invoer**, geen oorspronkelijke MAME-opname. Zowel
de echte caller als de volgende dispatch zijn daarnaast tegen de ongewijzigde
MC68020-instructies uitgevoerd.

## De oorspronkelijke volgorde binnen state5

1. `0x1d85e` reset de animatiefase en wist actorflags5 en7.
2. `0x1d870` trekt de actorpositie van de balpositie af met woordbreedte.
   `0x4dce` levert de richting. Die gaat naar context `+0x0a` en actor `+0x5e`.
3. De posehoek gebruikt **`ADDI.B #0x10`, gevolgd door `LSR.W #5`**.
   De lage byte loopt rond; dit is geen opgetelde brede hosthoek.
4. Het oorspronkelijke LOD-veld kiest `0x21930`, `0x2195c` of `0x21988`.
   `0x228e2` voert de animatie en tekenaanvraag uit vóór contact of beweging.
5. Een niet-nul matchstate vraagt state1 aan en keert werkelijk terug.
6. `0x213aa` voert het oorspronkelijke contactonderzoek uit. Een negatief
   resultaat claimt via `0x2b22a` de bal. De contextflag `+0x35` kan eerst
   state7 aanvragen.
7. Bezit schrijft vervolg `0x1d914` en voert **`RTS` op `0x1d912`** uit.
   Het al gereconstrueerde herstel vanaf `0x1d914` begint in de volgende
   update, via de bestaande state6-module die deze gedeelde staart bevat.
8. Zonder bezit controleert `0x22b32` het oorspronkelijke gebied. Buiten
   dat gebied wordt state9 aangevraagd. Balbezit bij een andere actor vraagt
   state6 aan. Anders beweegt `0x23448` de keeper met snelheid actor `+0x40`
   en wordt `0x1d870` als volgende ingang opgeslagen.

Elke stateaanvraag bewaart de originele vervolgwaarde en de echte return.
Er is geen directe hostsprong die een volgende update naar voren haalt.

### Gebiedstesten en integergrenzen

De helper `chase_area` volgt `0x22b32..0x22bb6`. De laagste absolute X is
`0x1800`, of `0x1700` bij de oorspronkelijke combinatie van het signed
woord `0x411b9c >= 10` en teamveld `+0x16 == 0`, of bij globale bit6 op
`0x40f7b5`. De grootste absolute X is `0x1c00`. Y moet signed binnen
`0x0700..0x1900` liggen. Alle grenspunten zijn inclusief.

De absolute X gebruikt `NEG.W`: `0x8000` blijft `0x8000`. Vervolgens zijn de
X-vergelijkingen unsigned, terwijl de Y- en `0x411b9c`-vergelijkingen signed
zijn. De tests onderscheiden die gevallen expliciet.

### Gedeelde bezitstaart

De bestaande `0x1d914..0x1da62`-vertaling stopt de baltaak, publiceert
matchstate5 volgens de bestaande guards en voert het oorspronkelijke
opstaan met baloverlay uit. Binnen het veld eindigt zij met de verpakte
continuation **`0x0d01e60a`**. Dat is een verzoek om state13 met de specifieke
ingang `0x1e60a` in de volgende dispatch. Buiten het veld blijft de bestaande
verpakte carrying-route `0x0201cace` behouden.

## State7-animatie

`0x1dd96` reset eenmalig de fase. Het team bepaalt de richting 0 of 128; het
LOD-veld kiest uit de vier originele programma's `0x21e94`, `0x21eb4`,
`0x21ed4` en `0x21ef4`. Daarna loopt `0x228e2`. De oorspronkelijke N-conditie
bepaalt of opnieuw `0x1dda0` wordt opgeslagen of state1 met vervolg
`0x1de34` wordt aangevraagd.

De oorspronkelijke tabelinterpreter blijft verantwoordelijk voor de aantallen
beelden, countdowns en eindmarker. De acht volledige combinaties van team
met LOD 0, 1, 2 en een andere LOD-waarde duren hier elk **58 intervallen**.
De animatieteller wordt niet door een hosttimer vervangen.

De bestaande contacthelper laat de nog niet hier aangesloten same-team
bal-lanceercalls `0x2b0f0` en `0x2b01e` expliciet zien met hun oorspronkelijke
D0/D1/D2-argumenten. Deze nieuwe module verbergt die grens niet. State7 is wel
zelfstandig tegen haar volledige oorspronkelijke programma gecontroleerd.

## Gerichte vergelijking

Uitvoeren in de bestaande analyseomgeving:

```bash
python3 scripts/validate_keeper_route.py
```

De suite bevat **6.774 oorspronkelijke-instructiegevallen**:

| Onderzoek | Gevallen |
|---|---:|
| Initialisatie, flags, LOD en richtingsberekening met woordoverflow | 416 |
| Matchguard vóór contact en werkelijke return | 120 |
| Gebiedsgrenzen, signed woord, human/AI-veld en globale bit6 | 3.150 |
| Contact, claim of expliciete lanceergrens | 196 |
| Volgorde van pending-flag, bezit en andere eigenaar | 12 |
| Beweging: alle 256 richtingen met zes snelheidswaarden | 1.536 |
| Aanvullende richtings-/gebiedsgevallen met willekeurige woorden | 512 |
| Acht volledige oorspronkelijke state7-ketens | 464 |
| Exacte M14-grensinvoer, stateaanvraag en echte caller | 3 |
| Zes volledige state5-claim/herstelketens tot state13-verzoek | 306 |
| Originele instructies met de natuurlijke MAME-intervalinvoer | 59 |

De oracle voert de originele ROM-instructies uit zonder ROM-patches.
Alle 128 KiB Work RAM worden vergeleken, behalve de private oraclestack
`0x416f00..0x417004`. Daarnaast controleert hij de volgorde en alle argumenten
van teken-/geluid-/taakrequests, de oorspronkelijke PC/RTS/stackbeweging,
behouden A2/A5/A6 en de argumenten van een bereikte externe lanceercall.
De servicebodies voor spriteallocatie, audio en taakbeheer zijn expliciete
callgrenzen; dit is geen volledige originele scheduler- of F3-pixelvergelijking.

De C-kernen van eerdere subsystemen zijn hierbij niet gewijzigd. De nieuwe
bewijsreceipt bindt de gebruikte bronbestanden en invoerhelpers aan hun hashes.


## Onafhankelijke natuurlijke MAME-opname

[`captures/keeper-route-002/run.json`](../captures/keeper-route-002/run.json)
bevat **59 opeenvolgende oorspronkelijke intervallen, frames 9052..9110**.
De opname gebruikt gewone controllerinput en de bewaarde NVRAM-seed. Er zijn
geen ROM-, RAM- of CPU-registerwrites toegevoegd. De eerste attractzoekrun
bereikte binnen zijn vastgelegde limiet geen passende caller; zijn mislukte
zoekreceipt blijft als zodanig bewaard en telt niet mee als bewijs.

De geslaagde opname legt de echte caller `0x1c28c` vast, zijn `RTS` naar
`0x1bed0`, de volgende tabeldispatch naar `0x1d85e`, acht benaderingsintervallen,
de balclaim op frame 9060 en de taakstop/matchpublicatie op frame 9061. Het
opstaan eindigt op frame 9110 met **`0x0d01e60a`**. De latere state13-uitvoering
valt buiten deze natuurlijke opname.

Alle **261 capturebestanden** zijn op hun oorspronkelijke hashes gecontroleerd.
De vergelijking controleert elk van de 59 intervallen tegen de originele
instructies én tegen de opname. Voor de natuurlijke opname betreft dit alle
actorrecords, de eigen keepercontext, het balrecord en de expliciet opgesomde
gameglobals; scheduler-/audio-/videoallocatiegeheugen blijft bij de externe
servicebodies. Alle **109 body-/baloverlayrequests** zijn met hun volledige
zes queue-argumenten vergeleken, evenals de volgorde van de baltaakstop en
matchwake. De natuurlijke caller schrijft alleen de oorspronkelijke state-
en continuationvelden. De opname verandert de 6.774-gevaltelling niet nogmaals:
de 59 intervalinvoeren zijn daarin al één keer inbegrepen.

Dit is geen replay van de volledige native M14-sessie: de oorspronkelijke
MAME-opname en de native proef hebben een verschillende voorafgaande
wedstrijdgeschiedenis. Zij toetsen hetzelfde teruggewonnen routinecontract.
De native integratie en haar actuele volgende grens staan in
[team-host.md](team-host.md) en de actuele overdracht.
