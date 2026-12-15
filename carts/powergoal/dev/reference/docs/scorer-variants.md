# M17 — scoreracties `10296` en `10118`

Beide scoreracties die de native M16-run daadwerkelijk bereikten, zijn nu
vertaald in dezelfde [goalactorcoroutine](../logic/recovered_goal_actor.c).
De implementatie bewaart de oorspronkelijke benadering, animatietabellen,
registers, callbacks, tekenvolgorde, geluidverzoeken en gedeelde voltooiing.
Er is geen nieuwe publieke C-functie of gewijzigde struct-layout nodig.

De [nieuwe validatie](../build/pwrgoal/scorer-variants/validation.json) bevat
**8.320 geslaagde vergelijkingen met de oorspronkelijke MC68020-instructies**:
5.474 intervallen in elf complete ketens tot een echte formatieaankomst en
2.846 gerichte gevallen voor teller-, hoek-, fase-, hoogte- en callbackranden.
Dit is nieuw uitvoeringsbewijs met actuele bronhashes. De oudere goalactor-
receipt blijft bewijs van de toen geteste bronnen; de nieuwe gevallen worden
niet achteraf aan dat oude rapport toegeschreven.

## Directe koppeling tussen C, bytes en assembly

De [routinekaart](../build/pwrgoal/scorer-variants/routine-map.json) bevat de
oorspronkelijke code- en databereiken, SHA256-hashes, C-cases en de relevante
assemblybestanden. Alle eindadressen zijn exclusief.

| Oorspronkelijk bereik | Betekenis in `powergoal_goal_actor_tick` | Assembly |
|---|---|---|
| `10296–102a0` | Geluidselector `b8`; echte geneste aanroep van `10c06`; terugkeer `102a0`. | [Scorer 10296](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010296-01032c.asm) |
| `102a0–102ce` | Initialisatie, drie herhalingen, WORD-duur/poseprogramma en gesigneerde relatieve rewind. | [Scorer 10296](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010296-01032c.asm) |
| `102ce–1031e` | Sinus uit hoge fasebyte; beweging; onderbeeld; contactprojectie; overlay; yield. | [Scorer 10296](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010296-01032c.asm) |
| `1031e–1032c` | Facing herstellen, snelheid 32, branch naar `f5d8`. | [Scorer 10296](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010296-01032c.asm) |
| `10118–10148` | Tegenovergestelde Q14-doeloffset; echte aanroep van `10b7a`; terugkeer `10148`. | [Scorer 10118](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010118-01025c.asm) |
| `10148–10192` | Facingbyte kiest `ff0e` of LONG-programma; D5/D6-initialisatie; getagde callbackaanroepen. | [Scorer 10118](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010118-01025c.asm) |
| `10192–101f4` | Lage fasebyte, D4-hoogte, lichaam, afzonderlijke grondschaduw, yield en rechtstreekse `f5f0`-staart. | [Scorer 10118](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010118-01025c.asm) |
| `101f4–10202`, `1023a–1025c` | Vier werkelijk gebruikte callbacks met RTS. | [Callbackbytes](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010118-01025c.asm) |
| `fd40–fd4e` | `EXT.W D7`, geluid `89`, RTS. | [Geluidcallback](../build/pwrgoal/m16-host/next-scorer-assembly/mame/00fd40-00fd4e.asm) |
| `f5c4–f5cc` | Keuze-offset laden, gesigneerde `ADDA.W` en indirecte JMP; correcte fysieke A3 bewaren. | [Selector](../build/pwrgoal/m16-host/next-scorer-assembly/mame/00f550-00f5f0.asm) |

De callbacks op `10202` en `1021a` liggen in dezelfde disassembly, maar staan
niet in het gekozen LONG-programma `100b4`. Zij zijn niet als nieuwe
vertaalde of geteste routines opgevoerd. De routinekaart maakt deze grens
expliciet.

## `10296`: drie reeksen met afzonderlijk loopbeeld en overlay

De oorspronkelijke `10c06`-aanroep gebruikt de bestaande geneste
benaderings- en uitlijncode. De native returnstack bewaart zowel `102a0`
als de tussentijdse `10c0a`; iedere oorspronkelijke scheduler-yield behoudt
de juiste registers. De code begint de animatie pas nadat die aanroep echt
terugkeert.

Vervolgens worden snelheid 24, fasewoord nul en herhalingsteller drie
geschreven. D5 laag bewaart het volledige actorwoord `+5c`; D5 hoog houdt
het renderwoord vast. A3 gaat naar `10262`. De ROM bevat:

| Pose | 5 | 6 | 7 | 8 | 9 | 0 | 1 | 2 | 3 | 4 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Duurwoord | 8 | 22 | 6 | 6 | 6 | 8 | 22 | 6 | 6 | 6 |
| Werkelijke tekenintervallen per herhaling | 7 | 22 | 6 | 6 | 6 | 8 | 22 | 6 | 6 | 6 |

Het eerste duurwoord wordt vóór de eerste tekening al verlaagd. Daarom duurt
iedere herhaling **95 intervallen**, en de drie samen **285**. De laatste
WORD `ffd6` betekent −42 vanaf de al opgeschoven A3. Eerst daalt de echte
herhalingsteller op `410778`; alleen wanneer de gesigneerde `BLE` niet
wordt genomen, volgt de rewind. Ook `8000`, `ffff`, nul en overloopranden
zijn met oorspronkelijke instructies vergeleken.

Iedere interval leest de **hoge byte** van `41077a` en verhoogt daarna het
hele fasewoord met `02aa`. De sinushelper `200a` leest een Q15-ROM-woord.
`EXT.L`, `ASL.L #6` en `SWAP` bepalen de hoekafwijking. Afhankelijk van D5
bit 31 telt een byte-instructie deze bij de lage facingbyte op of trekt haar
ervan af. De hoge facingbyte blijft behouden.

De volgorde is exact:

1. De originele woordbeweging `10c7a` werkt positie en snelheid bij.
2. `10d52` produceert het gewone loopbeeld en schrijft de werkelijke D6-fase.
3. `dad4` verzorgt de contactoffset in projectieruimte.
4. `31a0` ontvangt een afzonderlijke overlay: ROM-base `1277` plus de pose
   onder A3, met D5 hoog als renderwoord.
5. `974` krijgt wachttijd één; de oorspronkelijke terugkeer is `1031a`, de
   native voortzettingscase `102ba`.

Na de derde reeks herstelt `1031e` de facing uit D5 en zet snelheid 32.
De branch naar `f5d8` voert vervolgens **veertig** echte beweeg-/tekenupdates
uit, waarna dezelfde actortaak doorgaat naar `f5f0` en de formatiecode.

## `10118`: LONG-programma met echte callbackaanroepen

Deze actie berekent eerst de richting van actor naar het verpakte D7-doel.
De hoek wordt met een bytebewerking 128 gedraaid; de originele Q14-vector
`2062` met lengte `0200` wordt met woordwrap bij het doel opgeteld. De
bestaande `10b7a`-benadering keert echt terug op `10148`.

Die voortzetting gebruikt actorbyte **`+5d`**. Na byte-optelling met 16,
byteverschuiving naar rechts met vijf en aftrekken van twee gaat een
nulresultaat rechtstreeks naar **`ff0e`**. Dat is de al vertaalde
slide-voortzetting; er volgt geen tweede `ff04`-benadering. Beide
richtingbranches en deze fallback zijn als complete keten vergeleken.

De andere richtingen kiezen D5 bit 31, schrijven snelheid 16, zetten A3 op
`100b4`, voeren `MOVEQ #0,D6` uit en wissen het fasewoord. De tabel bevat
17 positieve duur/pose-LONGs, zeven getagde callbackaanroepen en één nul.
Een positieve LONG wordt D7; zijn lage woord gaat naar D5; `SWAP D7`
maakt de duur het nieuwe lage woord. Een negatieve LONG bevat een
callbackadres met bit 31 gezet. De code wist die bit en voert een echte
aanroep uit; na RTS leest zij **in dezelfde interval** de volgende LONG.

| Tabelpositie | Callback | Werkelijke bewerking |
|---|---|---|
| Na de eerste poses 0 en 1 | `101f4` | Snelheid op 16. |
| Na de eerste pose 5 | `101fc` | Snelheidswoord wissen. |
| Na de volgende pose 0 | `101f4` | Snelheid opnieuw op 16. |
| Na de korte pose 1 | `101fc` | Snelheidswoord opnieuw wissen. |
| Voor pose 6 | `1023a` | Actorhoogte en fasewoord wissen; D6 volledig op 4. |
| Voor pose 8 | `fd40` | `EXT.W D7`, vervolgens geluidverzoek `89`, dan RTS. |
| Voor pose 9 | `10246` | Geluidverzoek `74`, actorhoogte en fasewoord wissen, D6 volledig op nul. |

De werkelijke poseduren zijn:

`0:8, 1:8, 2:8, 3:8, 4:8, 5:8, 0:8, 1:8, 2:8, 3:8, 4:8,
1:4, 5:8, 6:8, 7:8, 8:16, 9:30`.

Deze body heeft **162 tekenintervallen**. Een nul-LONG springt direct naar
`f5f0`; de afzonderlijke veertig-update-staart hoort alleen bij `10296`.
De geluidverzoeken `89` en `74` staan in de eventlijst vóór de body- en
schaduwverzoeken van hun interval.

### Hoogte en grondschaduw zijn zelfstandige gegevens

`ADD.B D6,41077b` verandert uitsluitend de lage fasebyte. Voor een niet-nul
fase wordt het Q15-sinuswoord met **logische** `LSR.W #7` verschoven. De
uitkomst gaat naar actor `+0a` en naar D4. Een negatieve Q15-WORD is hier
dus niet een negatieve hosthoogte; de instructie gebruikt een unsigned
woordshift. De gerichte suite bestrijkt alle 256 fasebytes.

Bij fase nul blijft de eerder opgeslagen actorhoogte `+0a` staan, maar D4
is nul. Het lichaam moet dan toch op hoogte nul worden getekend. Daarom
gebruikt de renderrequest de daadwerkelijke intervalhoogte in `g.height`;
de host mag die niet achteraf vervangen door `actor+0a`.

De lichaamrequest komt via `45fa`, `4730`, `31a0`, met base `1002` uit
LOD-tabel `100ae`, de lage D5-pose en D5 hoog als renderwoord. Daarna
worden de grondcoördinaten opnieuw geprojecteerd via `4580`, gevolgd door
`4730` en **een zelfstandige `3220`-request voor graphic `03d5`** met
renderwoord nul. Lichaam en schaduw behouden ieder hun eigen clipping.
De echte yield-return is `101ec`; de native case hervat op `1017a`.

## Registers en onveranderde M16-fixtures

De vier geselecteerde M16-checkpointparen blijven bytegelijk. De nieuwe
validator gebruikt de twee daadwerkelijke grensparen uit
`captures/native-m16-boundaries` en neemt hun hashes op in het rapport.

| M16-scenario | Opgeslagen native `sequence` | Bewerkingen in de originele selector | Fysieke A3 bij de gekozen actie |
|---|---|---|---|
| Neutraal | `f474` | `f474 + sign16(0e22)` | `10296` |
| Held8 | `f470` | `f470 + sign16(0ca8)` | `10118` |

De oude native adapter had alleen het keuze-offsetadres bewaard. De
oorspronkelijke `ADDA.W (A3),A3` op `f5c8` was bij de JMP al uitgevoerd.
M17 bewaart vanaf de selector meteen de fysieke A3. Bij het importeren van
de **oude** grensfixture wordt de bovenstaande bewezen omzetting eenmaal
toegepast op de nieuwe oracle-startstate; het checkpointbestand zelf wordt
niet gewijzigd. De omzetting staat afzonderlijk in het validatierapport.

De opgeslagen D6 is `50`, maar `live_d6_known` is false. De validator
herhaalt beide volledige ketens met de testwaarden `0`, `50`, `89abcdef`
en `ffffffff`; dit zijn expliciete onbekende-inputproeven, geen bewering
over een opgenomen oorspronkelijke CPU-waarde. De benaderings-/loophelpers
schrijven D6 zelf; `10118` voert bovendien zelf `MOVEQ #0` en `MOVEQ #4`
uit voordat zij D6 voor haar fase gebruikt. De host kan D6 pas daarna als
bekend markeren. Een bodyrequest met `table=100ae` is zo'n bewezen grens.

## Wat de nieuwe uitvoeringsvergelijking precies bewijst

De validator compileert de actuele C-kern en voert daarnaast de originele
ROM-instructies uit op een MC68020-oracle. Na iedere interval vergelijkt hij:

- Alle 128 KiB WorkRAM, met uitsluitend de expliciet externe
  projectiecaches `actor+4c..50` en `actor+54..58` en de synthetische
  oracle-stack als uitzondering.
- Alle geordende teken-, geluid-, scheduler-, registratie- en
  callbackrequests, inclusief hun argumenten.
- D6, en de levende D5/D7/A3/A4 gedurende benadering, scorerbody,
  slidefallback en de gedeelde loopstaart. De latere formatiecode mag
  A3/A4/D5 als tijdelijke registers gebruiken; de native adapter wordt
  daar niet als onbeperkte volledige CPU-registerdump voorgesteld.
- De echte `974`-wachttijd, oorspronkelijke return-PC en geneste
  coroutine-returnstack.
- Lichaamhoogte, onafhankelijke schaduw, contactoffset en LOD-tabelmetadata.

De twee ongewijzigde native M16-seeds bereiken in deze **afzonderlijke
actortaakproef met vaste omgevingsstate** respectievelijk op interval 529
en 544 een echte formatieaankomst. De neutrale body begint op interval 81;
de held8-body op interval 201. Beide fixtures worden daar kickoff-owner en
bereiken de eerste echte idle-yield `106fa`. De onafhankelijke
richting-/fallbackketens eindigen bij reset `14ba8`. Deze intervallen zijn
geen volledige natuurlijke MAME-matchtijdlijn.

Projectie, spritequeues, scheduler en audioqueues zijn in deze oracle
benoemde grenzen. Hun requests worden vergeleken; dit rapport beweert geen
nieuwe volledige audio-engine of natural-MAME-schedulervalidatie. Het
nieuwe assetrecept en de hostintegratie hebben hun eigen bewijs.

## Opnieuw uitvoeren zonder dumpgeschiedenis

De benodigde twee RAM/snapshotparen staan in het kleine bronpakket. Het
enige grote externe spelinput is de door de gebruiker aangeleverde juiste
ROM; `maincpu.bin` wordt door de bestaande extractierecepten opgebouwd.

```sh
. ../powergoal-tools/env.sh
python3 scripts/validate_scorer_variants.py
```

Het rapport is ongeveer 65 KiB en bewaart bron-/inputhashes, tellingen,
pose-intervallen, callbackovergangen en resultaatdigests. Het maakt geen
nieuwe serie volledige RAM-dumps. De volledige frames, oude Ghidra-database
en historische validatietijdlijnen zijn geen afhankelijkheid van deze test.

De graphics zijn reproduceerbaar met
`python3 -m powergoal.scorer_variant_animations`; de nieuwe families zijn
`1002..100b` en `1277..1280`. Het bestaande loopbeeld en de grondschaduw
worden gedeeld met de reeds geëxtraheerde assets. De
[animatiemetadata](../build/pwrgoal/scorer-variants/animations.json) bewaart
de letterlijke tabelwaarden, callbackdoelen en tekenvolgorde.
