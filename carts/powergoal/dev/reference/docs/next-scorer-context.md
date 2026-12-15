# Volgende scorergrenzen: 0x10296 en 0x10118

> **Historische M16-startbrief.** De hier besproken acties `10296` en `10118`
> zijn in M17 inmiddels vertaald en gericht gevalideerd. De oude fixtures en
> hun adapter/registerstatus blijven exact bewaard. Lees voor de actuele
> implementatie [scorer-variants.md](scorer-variants.md) en voor het volgende
> werk [next-m17-boundaries.md](next-m17-boundaries.md).

**M16-overdracht, 2026-12-05.** Dit bestand geeft oorspronkelijke assembly en
een werkbrief voor M17. De twee nieuwe bodies zijn nog niet in C vertaald en
hebben nog geen eigen uitvoeringsvergelijking. De onderstaande observaties
komen uit de bestaande, geteste selector en uit bytegecontroleerde MAME-
disassembly van de aangeleverde Power Goal 2.5O-ROM.

## De werkelijk bereikte grenzen

| Invoer vanaf de gewone native aftrap | Voltooide updates | Nieuwe externe ingang | Scorer | Stand |
|---|---:|---|---|---|
| Neutraal, held mask 0 | 5526 | `0x10296` | `0x412ec8` | 0–2 |
| Richtingknop vast, held mask 8 | 8741 | `0x10118` | `0x412ec8` | 0–1 |

De poging tot de volgende update bereikt de onbekende ingang; de teller van
**volledig voltooide** updates stijgt dan niet. Eerdere taakslots kunnen in
die poging wel zijn uitgevoerd. De
[vastgelegde team-hostreceipt](../evidence/index.json) bewaart beide eindgrenzen,
de volledige bytegelijke M15-prefixen en de batch/reset/terminalvergelijking.
De oorspronkelijke M15-grenzen `738a` en `31810` zijn hiermee gepasseerd.
Dit zijn native scenario’s, geen reconstructie van een volledige natuurlijke
MAME-schedulercontext.

De hervatbare bestanden zijn aanwezig in
[de expliciete checkpointselectie](../evidence/contexts.json):

| Grens | Volledige 128 KiB RAM | Publieke snapshot en opgeslagen native taakcontext |
|---|---|---|
| `10296` | [neutral-at-boundary-workram.bin](../captures/native-m16-boundaries/neutral-at-boundary-workram.bin) | [neutral-at-boundary-snapshot.json](../captures/native-m16-boundaries/neutral-at-boundary-snapshot.json) |
| `10118` | [held8-at-boundary-workram.bin](../captures/native-m16-boundaries/held8-at-boundary-workram.bin) | [held8-at-boundary-snapshot.json](../captures/native-m16-boundaries/held8-at-boundary-snapshot.json) |

Het compacte contextregister bindt de oorspronkelijke bytes en gebruikte
bronnen. Het beschrijft alle 26 checkpoints; alleen de vier relevante vóór-/na-
pogingparen zijn als payload opgenomen. De overige actuele native checkpoints
zijn met de huidige C-kern opnieuw te maken. Voor actor `412ec8` is de
via de openbare read-only API opgeslagen native context:

| Veld | Neutraal / `10296` | Held8 / `10118` |
|---|---|---|
| `sequence` | `0000f474` | `0000f470` |
| `table` | `00000000` | `00000000` |
| D5 | `80030000` | `80030000` |
| D7 | `07ff1000` | `1b7f01c0` |
| Opgeslagen D6 | `00000050`, **known = false** | `00000050`, **known = false** |
| Native return-depth | 0 | 0 |
| Callback | `168d6` | `168d6` |

De opgeslagen D6-waarde is geen bewezen CPU-registerwaarde: de known-flag
blijft false. De nieuwe acties mogen geen kunstmatige known-waarde krijgen.
De `10118`-body definieert D6 zelf voordat haar sinusfase het register leest.
De `10296`-body heeft geen eigen D6-input. De mapping van `sequence` naar de
oorspronkelijke A3 op deze selectorgrens staat verderop expliciet uitgelegd.

## Originele listings en bytes

Alle onderstaande listings zijn door MAME 0.276 gemaakt en byte voor byte
vergeleken met de ROM. Het
[disassemblerbewijs](../build/pwrgoal/m16-host/next-scorer-assembly/disassembler-receipt.json) omvat
**255 instructies en 820 opcodebytes**. De
[scope](../build/pwrgoal/m16-host/next-scorer-assembly/scope.json) classificeert ze expliciet als externe
context. De [datatabellen](../build/pwrgoal/m16-host/next-scorer-assembly/tables.json) bevatten alle
oorspronkelijke bytes, woordweergaven, adressen en SHA256-hashes.

| Listing | Betekenis en grens |
|---|---|
| [00f550-00f5f0.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/00f550-00f5f0.asm) | Reeds vertaalde registratie, camerawacht, RNG-/tabelkeuze en gemeenschappelijke veertig-update-staart. |
| [010296-01032c.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010296-01032c.asm) | Volledige nieuwe `10296`-body tot de rechtstreekse branch naar `f5d8`; volgende bytes zijn andere data. |
| [010118-01025c.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010118-01025c.asm) | Nieuwe `10118`-body tot `101f0`, gevolgd door zes korte oorspronkelijke callbackbodies. Niet elke aangrenzende callback wordt door de gekozen tabel gebruikt. |
| [00fd40-00fd4e.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/00fd40-00fd4e.asm) | Tabelcallback die geluid `89` aanvraagt en retourneert. |
| [010b7a-010be2.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010b7a-010be2.asm) | Bestaande doelbenadering, echte yields en RTS. D7 wisselt woordvolgorde bij aankomst. |
| [010c06-010c3a.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010c06-010c3a.asm) | Bestaande benadering plus uitlijning, gebruikt door `10296`. |
| [00200a-00201a.asm](../build/pwrgoal/m16-host/next-scorer-assembly/mame/00200a-00201a.asm) | Originele sinusopzoeking: bytehoek + `c0`, masker `ff`, Q15-woord uit de ROM. |

Deze externe listings tellen niet mee als nieuwe gereconstrueerde
corefuncties in de assemblyviewer. De bestaande selector, benadering en
gedeelde voltooiing staan daar wel naast hun C-definities in
`logic/recovered_goal_actor.c`.

## Welke selector deze ingangen werkelijk kiest

`f570` projecteert de huidige scorerpositie via `4580`. Alleen als
`unsigned_word(projected_x + 0x120) < 0x240` slaagt, wordt een variant gekozen.
Een afgewezen projectie doet één echte yield op `974` en gebruikt geen RNG.

Daarna kiest `(RAM[40e860].word & 0x78)` één van zestien achtbyteparen op
`f476`. Het eerste LONG wordt D7, aanvankelijk verpakt als **Y:X**. De
actorzijdebit kan alleen het X-woord negatief maken. D5 hoog krijgt het
renderwoord, inclusief bit 15 voor de betrokken zijde; D5 laag begint op nul.
Het tweede LONG is een van vier keuzetabellen. De originele RNG `1fbe` levert
het randomwoord. De keuze is het hoge woord van `random × aantal`, gevolgd
door een **gesigneerde relatieve offset vanaf het adres van dat offsetwoord**.
Er is geen vaste `JSR 10118` of `JSR 10296`: `f5ca` doet een indirecte JMP.

| Keuzetabel | Aantal | Oorspronkelijke doelen, in tabelvolgorde |
|---|---:|---|
| `f458` | 3 | `f7a0`, `f6f2`, `f84e` |
| `f460` | 2 | `fc98`, `fe08` |
| `f466` | 5 | `fc98`, `fe08`, `ff04`, `10036`, **`10118`** |
| `f472` | 1 | **`10296`** |

Voor `10118` staat de offset `0ca8` op `f470`: `f470 + 0ca8 = 10118`.
Voor `10296` staat `0e22` op `f474`: `f474 + 0e22 = 10296`.
De zestien doelparen en alle relatieve keuzeoffsets staan in `tables.json`.
Het concrete eerste seedwoord, gekozen paar en levende registers van de
nieuwe grens moeten uit de bijbehorende native fixture worden gelezen; zij
mogen niet uit de eindpositie worden gegokt.

**Adaptergrens bij A3:** de huidige C-selector bewaart in `state.sequence`
nog het adres van het keuzeoffsetwoord (`f470` of `f474`). De oorspronkelijke
instructie `ADDA.W` op `f5c8` heeft A3 bij de uiteindelijke JMP al naar
`10118` of `10296` verplaatst. De volgende actie initialiseert later opnieuw
haar eigen animatie-A3. Een opgeslagen native `sequence` is op deze ene
grens daarom geen letterlijke fysieke A3-registerdump. Bewaar zowel de
ongewijzigde native state als deze bewezen omzetting; pas de native dump
niet achteraf aan om een registermatch te suggereren.

## 0x10296: eerste implementatievoorstel voor M17

De body schrijft `b8` naar `410786` en roept `10c06` aan. Die bestaande
subroutine benadert eerst het verpakte D7-doel en lijnt de actor uit. Er kunnen
dus echte yields plaatsvinden voordat de nieuwe animatiereeks begint.
De echte return is `102a0`.

Daarna schrijft de body snelheid 24 naar actor+88, wist fasewoord `41077a`,
zet de herhalingsteller op `410778` op 3 en wijst A3 naar `10262`. D5 laag
bewaart het volledige oorspronkelijke actorwoord +5c; D5 hoog houdt het
renderwoord en de zijdebit van de selector vast.

De reeks bevat de letterlijke duur/poseparen:

`8:5, 22:6, 6:7, 6:8, 6:9, 8:0, 22:1, 6:2, 6:3, 6:4, ffd6`.

`ffd6` is een gesigneerde relatieve rewind van −42 vanaf de al opgeschoven
A3, terug naar `10262`. Eerst daalt de echte herhalingsteller. `BLE` beëindigt
de reeks; anders wordt het eerste duurwoord opnieuw geladen en volgt meteen
de `SUBQ.W` op `102ba`. Controleer deze eerste-aftelling en de signed
overflowranden in het CPU-orakel; neem geen generieke animatieklok over.

Elke tekeninterval leest de **hoge byte** van fasewoord `41077a` en verhoogt
het hele woord vervolgens met `02aa`. De sinushelper `200a`, `EXT.L`,
`ASL.L #6` en `SWAP` leveren de hoekafwijking. Afhankelijk van D5 bit 31 wordt
die met `ADD.B` of `SUB.B` bij de lage byte van de bewaarde facing opgeteld.
De hoge facingbyte blijft staan. Daarna volgen beweging `10c7a`, onderbeeld
`10d52`, projectie-offsethelper `dad4` en een apart overlayverzoek via `31a0`.

De drie LOD-bases op `[1025c,10262)` zijn alle `1277`. De overlay gebruikt
de tabelpose onder A3 en D5 hoog als renderwoord. De echte yield-return is
`1031a`; de volgende interval springt terug naar `102ba`.

D6 is hier geen bewaarde snelheid of oorspronkelijke invoerparameter.
Het bestaande onderbeeld `10d52` begint met `MOVEQ #50,D6` en schrijft daarna
de uit actor+58 berekende loopfase naar D6. De
[bestaande listing van die gedeelde beeldstaart](../build/pwrgoal/assembly/mame/010d7c-010dc8.asm)
toont de write op `10dba` en de woordshift op `10dbc`. Hergebruik daarom de
geteste `draw_walk`-semantiek en vergelijk het resulterende D6 op de yields;
alleen de zichtbare graphic-ID kopiëren zou deze registerwrite missen.

Na de derde reeks herstelt `1031e` actor+5c uit D5 laag en schrijft snelheid
32 naar actor+88. `10328` springt naar de **bestaande `f5d8`-staart**:
veertig beweeg-/tekenupdates, daarna `f5f0` en de bekende formatievoltooiing.
Dit is een branch binnen dezelfde actortaak, geen RTS of nieuwe hostactie.

## 0x10118: getagde LONG-tabel en echte callbacks

Deze body schrijft eveneens `b8` naar `410786`, maar verandert eerst het
D7-doel. Zij berekent via `4dce` de richting naar het doel, verandert alleen
de lage hoekbyte met 128 en vraagt via `2062` een verplaatsing met lengte
`0200`. Beide delta’s worden met woordwrap bij het verpakte doel opgeteld.
Daarna wordt `10b7a` aangeroepen; de echte return is `10148`.

De afgeronde lage facingbyte wordt op `10150` met 2 verminderd. Nul springt
rechtstreeks naar **het al vertaalde `ff0e`**. Andere waarden kiezen D5 bit
31, snelheid 16, A3=`100b4`, D6=0 en fasewoord `41077a`=0. Deze fallback
naar `ff0e` moet een afzonderlijk volledig geval krijgen; zij mag niet opnieuw
de `ff04`-benadering uitvoeren.

Het programma `[100b4,10118)` bestaat uit **LONGs**, niet uit dezelfde
WORD-reeks als `10296`:

- Een positief LONG verpakt `duur:pose`. MOVE.W neemt de pose in D5 laag
  over; SWAP zet de duur in D7 laag. De eerste draw volgt direct na het laden.
- Een negatief LONG is een getagde codepointer. BCLR wist bit 31 van D7 en
  `JSR (D7.L)` roept de oorspronkelijke callback aan. Daarna wordt in dezelfde
  interval het volgende LONG gelezen, zonder verzonnen yield.
- Het nul-LONG springt via `101f0` rechtstreeks naar **`f5f0`**. Deze route
  voert dus geen veertig-update-staart `f5d8` uit.

| Getagde waarde in deze tabel | Werkelijke callback | Zichtbare instructiebetekenis |
|---|---|---|
| `800101f4` | `101f4` | Zet actor+88 op 16. |
| `800101fc` | `101fc` | Wist actor+88. |
| `8001023a` | `1023a` | Wist actorhoogte en fasewoord, zet **volledig D6** op 4. |
| `8000fd40` | `fd40` | EXT.W op D7 en geluid `89`, daarna RTS. |
| `80010246` | `10246` | Geluid `74`, wist hoogte en fasewoord, zet **volledig D6** op 0. |

De aangrenzende callbacks `10202` en `1021a` staan ook in de listing; het
programma op `100b4` verwijst er niet naar. Behandel hun aanwezigheid niet
automatisch als bewijs dat deze route ze uitvoert.

Per interval telt `ADD.B D6,41077b` alleen bij de lage fasebyte op. Bij een
niet-nul byte wordt de Q15-sinus uit `200a` met **LSR.W #7**, dus unsigned,
verkleind en naar actor+0a en D4 geschreven. Bij nul wordt D4 nul gebruikt,
maar wordt actor+0a op die plaats niet opnieuw geschreven. De callbacks
bezitten de expliciete resets. Daarna volgen beweging, hoogteprojectie
`45fa`, conversie `4730`, een bodyverzoek en een afzonderlijk grondschaduw-
verzoek `3220` met graphic `03d5`.

De drie bodybases op `[100ae,100b4)` zijn exact `1002`. De body gebruikt D5
hoog als renderwoord en de actuele pose uit D5 laag. De echte yield-return
is `101ec`, waarna `1017a` de countdown verlaagt.

## Wat al herbruikbaar is en wat nog bewezen moet worden

| Al beschikbaar en aan originele assembly gekoppeld | Nog nodig voor deze twee ingangen |
|---|---|
| Selector `f550/f570`, RNG, getypeerde volledige D5/D6/D7 en A3/A4-state | Nieuwe bodies, beide concrete selectorinputs en complete RAM-/registervergelijkingen. |
| Benadering `10b7a`, uitlijning `10c06/10c20`, beweging `10c7a` | Nieuwe callreturn-adressen en behoud van de bestaande coroutine-stack. |
| `10d52`-onderbeeld, `dad4`-offsets, directe `31a0`-requests | De nieuwe LOD-bases, poses en geordende body/overlay-/schaduwverzoeken. |
| Gedeelde staarten `f5d8/f5f0`, echte formatieaankomst en aftrap | Juiste keuze tussen beide eindstaarten; geen extra reset of yield. |
| Originele Q14/Q15-tabellen | Verschil tussen hoge/lage fasebyte, bytefacing, signed branches en unsigned hoogteverschuiving. |
| M16-native scenario’s en benoemde eindgrenzen | Nieuwe sprites/poses daadwerkelijk decoderen en in de preview binden; daarna zichtbare controle. |

Begin met de volledige `10296`-keten omdat die uit een gewone duur/pose-
reeks en bestaande helpers bestaat. Voeg daarna de getagde LONG-callback-
machine van `10118` toe. Controleer per oorspronkelijke yield de levende
A3/D5/D6/D7, de exacte renderrequestvolgorde, geluiden en echte eindstaart.
Leg eventuele natuurlijke MAME-opnamen afzonderlijk vast. Behoud alle M16-
bewijsbestanden en actualiseer de routinekaarten pas nadat de nieuwe C-
contracten werkelijk zijn uitgevoerd en vergeleken.
