# Grondduel vanaf oorspronkelijke ingang `0x15b18`

`logic/recovered_ground_action.c` voert de volledige oorspronkelijke actie uit:
start, zes aanloop-/duelposes, de bal- en spelercontacten, korte balvrijgave,
twee herstelposes en de echte return of resetgrens. De oorspronkelijke
instructies, ROM-tabellen en C-functies staan in
[de routinekaart](../build/pwrgoal/ground-action/routine-map.json).

De module is toegevoegd naar aanleiding van de daadwerkelijk bereikte
M7-grens bij actor `0x4130c8`, na 953 complete updates. Die grens werd bereikt
via de verdedigende AI. Het volgende M8-verloop wordt bijgehouden in
[de teamhostdocumentatie](team-host.md); de geïsoleerde actie is ook los van
die host reproduceerbaar.

## Ingang en werkelijk behouden state

De ingang vraagt geluid `0x67` aan, zet actorflags 7 en 5, wist snelheid
`+0x88` en contactwoord `+0x96`, en kopieert de gekozen richting `+0x5c`
naar facing `+0x5e`. In attract-mode wordt actorhoogte één. De actie kiest
hitkind `0x8002` of `0x8006` uit het bytegewijze facingverschil met de huidige
balbezitter. Dat oorspronkelijke D6-woord blijft over alle yields behouden.

Het eerste tempo is 16. Vanaf pose twee kiest de oorspronkelijke ability-
controle tempo 60 of 80, waarna iedere update drie van het tempo aftrekt tot
het negatieve resultaat naar nul wordt teruggezet. De bestaande oorspronkelijke
veldgrenzen `0x16f6e` blijven actief. De implementatie gebruikt de Q14-ROM-tabel
en dezelfde woordwrap; zij vervangt dit niet door hosttrigonometrie.

| State | Oorspronkelijke plaats | Behouden betekenis |
|---|---|---|
| Actiepose | Actor `+0x58` | Zes poses, achtereenvolgens 0 tot en met 5 |
| Beweging | Actor `+0x88` en `+0x04` | Gewenst actietempo en gepubliceerd bewegingstempo |
| Contact | Actor `+0x96/+0x97` | Afzonderlijke latchbytes voor het balcontact en de opponentkeuze |
| Abilitykeuze | Actor `+0xa2` | Oorspronkelijke keuze tussen tempo 60 en 80 |
| Effectteller | Actor `+0xb6` | Iedere vierde hervatting een request tijdens poses 0–3 |
| Herstelpose | Actor `+0xa4` | Pose-offset 0 en 8 |
| Coroutine | Nieuwe `powergoal_ground_action_state` | Alleen de oorspronkelijke D6/D7/A4-betekenis en programmapositie |

Andere actors en de bal blijven tussen de yields veranderen. Iedere nieuwe
call leest daarom de actuele Work RAM. Alleen de echte levende
coroutineregisters en sequencepositie staan in de expliciete C-state.

## Contact en de tegenstander

Vóór iedere hoofdpose voert `0x15ba4` de oorspronkelijke nabije
balbezitterkeuze uit. Vereist zijn onder andere een andere teamzijde,
een facingvenster en een afstand van maximaal 384 volgens de oudere
geometrie `0x4ea8`. Statistieken en randombytes worden met **byte-optellingen**
gecombineerd. Teamflags voegen de oorspronkelijke bonussen toe. De uitkomst
schrijft de bestaande reactiecode `0x2000`, `3`, `1` of `2` naar opponent
`+0x60`. De laatste twee keuzes gebruiken de originele randomstap `0x1fbe`.
De module voert die gevraagde opponentreactie niet zelf uit.

Na iedere yield volgen de echte contacttests:

- Bij een vrije bal gebruikt `0x5250` het ruime actorrelatieve venster.
- Bij een bezittende tegenstander gelden extra team-, vlag- en hoogteguards
  en een kleiner balvenster.
- Wanneer dat kleinere venster mist, kan `0x51b6` de bestaande
  nearestactorvelden gebruiken voor een spelercontact.
- Die spelercontacthelper schrijft de oorspronkelijke flags, reactiebit en
  aanvallerpointer en vraagt callback `0xb8a` aan met het echte actor-ID.
- Het vervolg kan vervolgens **nogmaals** een callback voor dezelfde actor
  aanvragen. Beide events blijven in oorspronkelijke volgorde bewaard.

Een geslaagd contact in gewone spelstatus claimt de bal via `0x2b22a`,
plaatst haar 256 eenheden vóór de actor op grondhoogte en laat haar via
`0x2b01e` weer los met afstand 512 en snelheid 20. Daarna volgt geluid
`0x89`. Het is dus een oorspronkelijke korte balvrijgave; er wordt geen
hostregel voor een generieke tackle of balbezit toegevoegd.

De body van callback `0xb8a` is een afzonderlijke schedulergrens. De native
host verwerkt het callbackevent bij de betrokken actor. Als haar pending
reactie nog niet is teruggewonnen, blijft die reactie een expliciet
oorspronkelijk vervolgadres. Het uitvoeren van de grondduelactie betekent
niet dat iedere mogelijke slachtofferreactie al gereconstrueerd is.

## Exacte poses, tekenmomenten en effecten

| Deel | Tabel | Duur per pose | Tekenpositie |
|---|---|---|---|
| Hoofdactie `0x1761a` | `0x15b10` | 3, 3, 4, 17, 6, 6 updates | Actorpositie **na** de beweging, via `0x179d0` |
| Herstel `0x17322` | `0x15caa` | 7, 7 updates | In D2/D3 bewaarde positie **vóór** de beweging, via `0x17368` |

De oorspronkelijke DBRA-tellers zijn respectievelijk `2,2,3,16,5,5` en
`6,6`; de negatieve sentinel beëindigt elke reeks. Dat geeft **53 echte
yields** en een 54e call die zonder extra yield terugkeert. Er is in deze
actie geen afzonderlijk schaduwverzoek. De atlasfamilies `ground_action`
en `ground_recovery` bevatten de oorspronkelijke beelden, acht richtingen,
vier detailbases en de gebruikte renderwoorden.

Effecthelper `0x15c92` vraagt type 0 aan bij allocator `0x52be`. Zoals bij de
bestaande beweging en dribbel blijft effectallocatie een expliciete
rendereruitgang. Het event bewaart type, XYZ en facing.

Hier zit een relevante bijzonderheid in de oorspronkelijke assembly:
`0x15ca0` gebruikt **BEQ** na de allocator. Een geslaagde allocatie geeft
Z=1 en slaat de facing-write over. Een volle pool geeft Z=0 en retourneert
het eindslot `0x40fe96`; `0x15ca2` schrijft dan de facing naar slot `+0x0a`,
oftewel `0x40fea0`. De validator voert beide vlaguitkomsten uit en controleert
die twee outputbytes afzonderlijk tegen de facing in het effectevent.
De C-actiemodule modelleert de allocatorpool, effectworker en effectpixels
niet. Die renderergrens wordt niet als teruggewonnen actie-RAM voorgesteld.

## Einde en hostintegratie

Initialiseer bij de daadwerkelijk gekozen actie een nieuwe state en roep
de tickfunctie eenmaal per oorspronkelijke game-update aan:

```c
powergoal_ground_action_begin(&state, 0x15b18);
powergoal_ground_action_events event = powergoal_ground_action_tick(
    ram, actor, &state, program, cosine_q14, cosine_q15);
```

`event.player` bevat de bestaande render-, effect-, sound- en kickvelden.
`callbacks[0..callback_count)` bevat maximaal twee geordende actor-/ID-paren.
`claimed` geeft aan dat de oorspronkelijke claimweg in deze interval liep.
`yielded` betekent een echte `0x974`-yield met wachtwoord één.

Na het herstel worden snelheid `+0x88`, actorhoogte en flags 7/5 gewist.
De volgende stap hangt af van de **oorspronkelijke caller**:

| Voorwaarde of caller | Uitgang | Hostgedrag |
|---|---|---|
| Actor `+0x9e` niet nul | `0x14ba8` | Voer de bestaande oorspronkelijke reset/dispatch in dezelfde update uit |
| Actor `+0x9e` nul | RTS op `0x15b94` | Hervat de bewaarde caller in dezelfde update |
| Verdedigende AI `0x316fa` | Tail-JMP naar de actie; return via `0x2f7b8` | Hervat `0x2f77e`, **zonder choice-reset** |
| Natuurlijk vastgelegde attractcaller | Return naar `0x14bfe` | Attractdispatcher is een eigen bestaande grens |

`finished` is geen extra spelupdate en activeert geen universele reset.
Een caller die nog niet bekend is, blijft expliciet als callergrens staan.

## Uitvoeringsbewijs

[Het validatierapport](../build/pwrgoal/ground-action/validation.json) vergelijkt
**17.968 gevallen** met de oorspronkelijke instructies:

| Groep | Gevallen |
|---|---:|
| Balrechthoek, hoeken, hoogte en woordwrap | 3.072 |
| Nearestactor, flags, facing en callback | 2.048 |
| Nabije opponent, statbytes en randomkeuze | 2.048 |
| 200 volledige acties, samen 10.800 intervallen | 10.800 |

De acties omvatten acht richtingen, beide abilitytempo's, beide eindroutes,
vrije en bezeten balcontacten, nearestcontact, missers, een latere bal en
een geblokkeerde matchstate. Acht aanvullende reeksen controleren de
controllergebonden abilitykeuze voor alle vier controllerindices.
De oracle behoudt de oorspronkelijke registers
over de yields. Alle 128 KiB Work RAM worden vergeleken buiten 256 bytes
begrensde callstack en acht synthetische retour-/argumentbytes. De twee
rendereroutputbytes bij allocatorfailure hebben hun eigen exacte
payloadcontrole. Zeventien afzonderlijke oorspronkelijke uitvoeringen van
`0x15c92` met de **ongewijzigde allocator `0x52be`** controleren bovendien
alle zestien mogelijke eerste vrije slots en een volle pool, inclusief de
volledige niet-stack-RAM-writes en het teruggegeven adres. Deze oorspronkelijke
allocatorproeven worden niet bij de C-equivalentiegevallen opgeteld.
Callback-, sound-, effect- en renderargumenten worden in
volgorde vergeleken; actie-instructies worden niet door teststubs vervangen.

Daarnaast bevat `captures/ground-action-001` een **natuurlijk bereikte
MAME-actie zonder spel-RAM-, ROM-, register- of inputwijzigingen**. Zij heeft
54 intervallen: 39 hoofdbeelden, 14 herstelbeelden en de echte return naar
`0x14bfe`. De zeven effectrequests en geluid `0x67` zijn vastgelegd. De
betrokken actor-/bal-/opponentvelden, oorspronkelijke renderargumenten en
2.046 gedeelde soundbytes worden per interval vergeleken. De twee overige
bytes zijn de consumerpointer op `0xc00482`: die is eigendom van de apart
draaiende audio-CPU. Op interval 43 verandert hij van `0x2b2` naar `0x2b4`
zonder main-CPU-geluidsaanroep. Die gemeten externe wijziging staat apart in
het rapport; producerpointer, packets en overige shared-RAM blijven exact.
Deze specifieke actie
raakt geen bal of tegenstander; de contacttakken hebben het afzonderlijke
oorspronkelijke-instructiebewijs hierboven.

De exacte bronhashes, gecontroleerde geheugengebieden en beperkingen staan
in het rapport. De capture bewijst geen volledige F3-renderer, effectlifetime,
audiosynthese of volledige wedstrijd.

## Herhalen

```bash
python3 scripts/validate_ground_action.py
```

Voor een nieuwe onafhankelijke capture, met een nieuwe lege uitvoermap:

```bash
python3 scripts/capture_ground_action.py \
  --mame /pad/naar/mame \
  --out captures/ground-action-new
```

Gebruik de dependencyversies en omgevingsinstructies uit
[handoff.md](handoff.md). De capture bewaart debuggercommando's, originele
begin-/eindregisters, RAM, gedeelde sound-RAM, bronmetadata en checksums.
