# M18 — nabijheidsactie `16142`, contact en overtredingsmelding

De nieuwe [C-module](../logic/recovered_near_action.c) reconstrueert de gehele
`16142`-actie: de vier getimede poses, het contact met een tweede speler,
geluid `6c`, de zeven herstelbeelden en de echte terugkeer naar de caller.
Ook `51ce`, de gebruikte `2c7ba`-teamwrite en de overtredingsbeslissing
`7d98` tot en met matchstate 3 zijn vertaald. De
[publieke header](../logic/recovered_near_action.h) beschrijft de state,
registerkennis en expliciete uitvoergrenzen.

De [actuele instructiesuite](../build/pwrgoal/near-action/validation.json)
bevat **8.858 geslaagde vergelijkingen** met de oorspronkelijke MC68020-code.
Daarnaast zijn **58 intervallen** van twee complete ketens onafhankelijk in
MAME 0.276 uitgevoerd. Die MAME-gevallen gebruiken bewust geïnjecteerde
begin-RAM/registers en begrensde uitvoerhelpers; zij zijn geen natuurlijke
spelopname en tellen niet nogmaals mee in de 8.858 gevallen.

## Rechtstreekse koppeling met assembly

De [routinekaart](../build/pwrgoal/near-action/routine-map.json) bevat per
C-functie de oorspronkelijke adressen, opcodebytes, SHA-256-hashes,
letterlijke tabelwoorden en kleine `asm_c_blocks` met C-ankers. Eindadressen
zijn exclusief. De algemene assembly-export neemt deze kaart mee.

| Oorspronkelijke code | C-functie of lokaal blok | Betekenis |
|---|---|---|
| `16142..1616e` | `powergoal_near_action_tick`, case `16142` | BYTE-flags, snelheid, hoogte, facing, tabellen en volledige D6=3. |
| `17830..17850` | cases `16142` / `1783a` | Hitwoord wissen, D7 laden en pose tekenen met het oorspronkelijke registerbehoud. |
| `17850..178b6` | case `17858` | Echte yield en daarna fase-2-contact; callback, teamwrite, overtredingsonderzoek en geluid. |
| `178b6..178c8` | D7-decrement en cursorovergang | WORD-DBRA, pose/count-cursors en negatieve eindmarker. |
| `1616e..1619e` | cases `15560` / `155c0` | Zeven idle-yields, laatste overtredingsonderzoek, flag/hoogte-opruiming en RTS/reset. |
| `15510..15564`, `1556c..155c4` | `idle` | De rechtstreeks aangeroepen idle-helper; zonder de andere keuze op `14cdc`. |
| `51ce..5250`, `2062..208a` | `powergoal_near_action_contact`, `component` | Nabije speler, Q14-rechthoek, reactiebits en callback. |
| `2c7ba..2c7de` | `team_contact` | De oorspronkelijke BYTE-timer in het tegenoverliggende teamrecord. |
| `7d64..7eaa`, `5514..5530`, `1fbe..1fd2` | `powergoal_near_action_foul` | Zicht-/veld-/scheidsrechtervoorwaarden, RNG, penaltyvlag en matchstate 3. |
| `17188..171e8` | `powergoal_near_action_images` | Grondprojectie, clipping, vier beeldbases en echte spriteargumenten. |

De eerder geëxporteerde originele listings voor
[`16142`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/016142-01619e.asm),
[`17830`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/017830-0178c8.asm)
en [`17188`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/017188-0171e8.asm)
blijven behouden. De nieuwe routinekaart voegt de nu werkelijk vertaalde
contact- en overtredingshelpers aan de assemblykoppeling toe.

## Timing: 28 echte waits, daarna een afzonderlijke finishinterval

De tellerwoorden op `1619e` zijn **DBRA-begintellers** `2,3,10,2,ffff`.
Een teller 2 tekent daarom drie keer. De poses op `161a8` zijn `0,1,2,1`.

| Actie-interval | Actorfase `+58` | Pose | Werkelijke uitvoering |
|---|---:|---:|---|
| 1–3 | 0 | 0 | Drie bodybeelden en waits op `17854`; hervat op `17858`. |
| 4–7 | 1 | 1 | Vier bodybeelden met dezelfde wait. |
| 8–18 | 2 | 2 | Elf bodybeelden. Contact wordt bij hervatten **na** iedere wait onderzocht. |
| 19–21 | 3 | 1 | Drie laatste actiebeelden. |
| 22–28 | 4 | Idle | Zeven directe `15510`/`1556c`-aanroepen; resume `15560` of `155c0`. |
| 29 | 4 | Geen nieuw beeld | Eventueel tweede `7d98`, flags/hoogte opruimen, dan RTS `1619c` of reset `14ba8`. |

Het eerste fase-2-beeld staat in interval 8. De eerste mogelijke contactcall
staat daardoor in **interval 9**, na de achtste wait. Bij een later bereikbare
tegenstander kan contact verderop in die fase ontstaan; een gerichte proef
verplaatst de tegenstanderrelatie tussen waits en raakt pas in interval 13.

Een volledige facing-WORD van nul kiest pose 0–2. Iedere niet-nul-WORD
voegt drie toe. Dus ook `0100`, waarvan de lage hoekbyte nul is, kiest de
andere drie beelden. Dit is rechtstreeks `MOVE.W`/`BEQ`, geen afgeronde
acht-richtingenkeuze.

## Contact verandert ook de andere speler en de wedstrijd

`51ce` gebruikt de rechthoek van `521a`: eerst de gesigneerde
nabijheidsindex, daarna de bestaande Q14-vector en twee unsigned gewrapte
WORD-grenzen. De gebruikte waarden zijn forward `00e0`, halfbreedte `00e0`
en halve hoogte `00a0`. In tegenstelling tot ingang `51b6` bevat **deze
ingang geen nulhoogtevoorwaarde en geen eis dat de tegenstander balbezit heeft**.
De bit-5-voorwaarde van de tegenstander geldt wel.

Bij een treffer schrijft de originele code de facing van de andere actor,
zet diens hoge flags en pending-reactiebit 3, bewaart de aanvaller op
tegenstander `+82` en vraagt via `b8a` diens echte actor-ID aan. De eigen
actor krijgt daarna `+a6=tegenstander` en BYTE `+96=ff`. Alleen wanneer de
tegenstander bit 6 in BYTE `+1` heeft, volgt de `2c7ba`-timerwrite. Vervolgens
komen `7d98` en het geluidverzoek `6c`, vóór het volgende bodybeeld.

`7d98` is een echte beslissing met game-RAM-gevolgen. Het controleert onder
meer matchstate, replay-/ballflags, de gecachte projectie van doelspeler en
scheidsrechter, veldcoördinaten, de oudere geometrie `4ea8`, afstand en een
gesigneerd BYTE-hoekvenster. Een teamflag kan bovendien de oorspronkelijke
RNG-stap op `1fbe` vereisen. De geometriehelper behoudt zijn echte scratchwrite
op `40fc94`.

Bij acceptatie worden controllerherkomst, aanvaller, slachtoffer en de
plaats van de overtreding gepubliceerd op `410140..41014f`. Het oorspronkelijke
penaltygebied en de side/X-byteberekening bepalen `4107a2`, `4107a3` en
`4106d6`. De gedeelde `5514` wist `4106ea`, schrijft matchstate **3** en
vraagt taak **`21`** via `aee` aan. De uitvoering van die matchtaak is een
aparte schedulergrens. Aan het einde van `16142` wordt `7d98` bij een eerder
contact nogmaals aangeroepen; een eerste afwijzing kan dan alsnog acceptatie
worden. De suite heeft een keten die pas in interval 29 de matchtaak wekt.

## Werkelijke registers en callers

`MOVEQ #3,D6` definieert D6 volledig vóór contact. De herstelstaart doet
`MOVEQ #6,D6` en zeven WORD-DBRA-stappen; het uiteindelijke register is
`0000ffff`. D7 behoudt zijn inkomende hoge helft bij ieder `MOVE.W` en
`DBRA`. De native state bewaart daarom de volledige waarde én een
`d7_known_mask`. Bij onbekende invoer start die mask op nul; de eerste
ROM-count maakt alleen `0000ffff` bekend.

De oracle varieert de onbekende registers daadwerkelijk. De inactieve
M17-goalcontext wordt niet als CPU-invoer gebruikt. Ook het native
`powergoal_ai_action.d1`-veld wordt niet naar een fysiek register gekopieerd:
de echte `30348 LSR.W #8,D1` is al uitgevoerd vóór de indirecte JSR.

| Echte aanroep | Succesvolle terugkeer na `1619c` |
|---|---|
| `31638 MOVEM.W` → `3163e JSR 30336` | `3035e MOVEQ #0,D0` → `30360 RTS` → `31644 BNE` niet genomen → `31646 RTS`. |
| `313bc MOVEM.W` → `313c2 JSR 30336` | Dezelfde `3035e`-staart → `313c8 BNE.L 2fb0a` niet genomen → `313ce RTS`. |
| `3148a MOVEM.W` → `31490 JSR 30336` | Dezelfde `3035e`-staart → `31496 BNE` niet genomen → `31498 RTS`. |
| Speler: directe `14db8 BEQ 16142` | RTS keert terug naar **`14c4c`**, afkomstig van `14c48 BSR 14d2e`. Die spelercontinuation is nog een afzonderlijke integratiestap. |

De drie AI-successtaarten schrijven geen RAM, resetten de keuzes niet en
voegen geen wait toe. Bij een niet-nul BYTE `actor+9e` gaat `16198` direct
naar reset `14ba8`; de geneste returnadressen worden dan niet doorlopen.
Beide uitkomsten zijn met originele instructies gecontroleerd.

## Tekencontract en de onbekende clipped D4

`17188` projecteert de **grond-XY**, ook al bewaart de actor hoogte 1.
Het vraagt geen schaduw aan en voegt geen afzonderlijke facing-index toe.
De vier WORD-bases op `1613a` zijn `09d6,1271,1271,18ea`. LOD 0 houdt de
eerste base. Bij een niet-nul LOD en raw scale kleiner dan `00020000`
wordt de vierde base gekozen en de schaal vóór `4730` verdubbeld.

De zichtbaarheid gebruikt unsigned gewrapte WORDs:
`(x+224)<448` en `(y+128)<384`. De volledige actor-renderword `+20` blijft
onderdeel van het spriteverzoek. De 18 graphic-ID's van de drie unieke
families en zes poses worden via de M18-assetextractor opnieuw gemaakt.

De cachewrites hebben een relevante nuance: zowel de zichtbare als de
afgeclipte tak schrijft D2/D3/**D4** naar `+4c/+4e/+50`. Alleen zichtbaar
worden daarnaast `+52` en raw scale `+54` bijgewerkt. Bij clipping is D4
nog de inkomende fysieke waarde; `4580` definieert D4 niet. De image-oracle
varieert deze D4 en controleert alle zes cachebytes. De native presentatie
blijft een expliciete `4730`/D4-grens en bewijst geen onbekende clipped D4=0.

## Bewijs en opnieuw uitvoeren

| Groep | Nieuwe vergelijkingen |
|---|---:|
| Contactbreedtes, rechthoek, flags, facing en reaction-bits | 2.048 |
| Overtredingsvoorwaarden, geometrie, penaltyvlaggen en RNG | 1.340 |
| Complete gerichte actieketens | 3.016 intervallen |
| Oorspronkelijke callerprefixen | 54 |
| Beide M17-neutral-checkpoints met alle drie AI-callers | 1.392 intervallen |
| `17188` LOD, schaal, clipping, cache en spriteargumenten | 1.008 |
| **Totaal** | **8.858** |

Elke actie-/helpervergelijking omvat de volledige 128 KiB Work RAM, behalve
512 begrensde stackbytes en 16 bytes voor synthetische returns. Daardoor
blijven ook writes aan de tegenstander, teams, RNG, referee- en matchvelden
onderdeel van het bewijs. Na iedere echte yield worden D6, D7, waitwoord 1
en resume-PC vergeleken. De onafhankelijke MAME-run bevestigt twee ketens
van elk 29 intervallen met dezelfde RAM-/event-/registerscope.

Alleen de al geselecteerde M17-neutral inputparen en de ROM zijn nodig:

```bash
. ../powergoal-tools/env.sh
python3 scripts/validate_near_action.py
```

De MAME-run maakt tijdelijk 58 RAM-bestanden, samen 7.602.176 bytes. Ze worden
na vergelijking verwijderd. Het pakket bewaart de kleine originele receipt,
code, routinekaart en reproduceerbare begininvoer. Een nieuwe agent heeft
geen oude intervaldumps of eerdere chat nodig.

## Native bereikte grens blijft afzonderlijk

De volledige oorspronkelijke actie is hierboven als caller-lokale keten
bewezen. De geïntegreerde neutrale native run hervat vanaf M17 op update
6828. Na het eerste fase-2-beeld op update 6835 volgt in de volgende poging
het echte contact, geluid `6c`, matchstate 3 en task-21-request. De host
bereikt daarmee de nog niet vertaalde matchroutine **`cdf0`**. Er zijn dan
**6.835 volledig voltooide updates**; de gestopte poging heeft al writes.

Die geïntegreerde route heeft de resterende `16142`-beelden en finish nog
niet uitgevoerd. De twee nieuwe checkpointparen en
[de volgende werkbrief](next-m18-foul.md) bewaren precies dit onderscheid.
De verdere overtredingsafhandeling, andere actortaken, originele F3-queue en
volledige audiomix worden door deze module niet als voltooid aangemerkt.
