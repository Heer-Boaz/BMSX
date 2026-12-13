# Volgende grenzen na M19: `16cfe` en `14c26 → 15dc4`

De M18-grenzen `cdf0` en `1c7e6` zijn in M19 aangesloten. De twee vaste
native invoerscenario's stoppen nu op onderstaande volgende ingangen.
De hier beschreven nieuwe acties zijn **context voor vervolgwerk**;
deze export voegt geen C-vertaling of originele uitvoeringsvergelijkingen toe.

| Invoer | Laatste complete update | Eerste gestopte poging | Ingang | Actor | Matchstate |
|---|---:|---:|---|---|---:|
| Neutraal, masker0 | 6.836 | 6.837 | `16cfe` | Slachtoffer `412cc8` | 3 |
| Rechts aangehouden, masker8 | 13.131 | 13.132 | `14c26`, selecteert `15dc4` | Menselijke speler `4125c8` | 0 |

Beide scenario's hebben stand0–2 en drie voltooide aftrappen. Een gestopte
poging kan al eerdere taakslots en RAM-writes hebben uitgevoerd. Het
updategetal neemt pas toe als de gehele update is voltooid. De twee
momenten per scenario blijven daarom afzonderlijke, exacte invoeren.

## Kleine, exacte vervolgset

| Scenario/moment | Work-RAM | Snapshot en native adapters |
|---|---|---|
| Neutraal vóór volgende poging | [RAM](../captures/native-m19-boundaries/neutral-before-next-attempt-workram.bin) | [JSON](../captures/native-m19-boundaries/neutral-before-next-attempt-snapshot.json) |
| Neutraal op `16cfe` | [RAM](../captures/native-m19-boundaries/neutral-at-boundary-workram.bin) | [JSON](../captures/native-m19-boundaries/neutral-at-boundary-snapshot.json) |
| Held8 vóór volgende poging | [RAM](../captures/native-m19-boundaries/held8-before-next-attempt-workram.bin) | [JSON](../captures/native-m19-boundaries/held8-before-next-attempt-snapshot.json) |
| Held8 op `14c26` | [RAM](../captures/native-m19-boundaries/held8-at-boundary-workram.bin) | [JSON](../captures/native-m19-boundaries/held8-at-boundary-snapshot.json) |

Elk RAM-bestand is128 KiB. Deze vier paren volstaan voor deze nieuwe
boundary-export. De hashes, actorbytes, relevante velden en herkomst staan
in [contexts.json](../build/pwrgoal/m19-host/next-boundary-assembly/contexts.json).
Oudere checkpoints blijven ongewijzigd. De extra tussenbeelden van de
M19-keeperproef en de langere native trace zijn geen afhankelijkheid van
dit script.

Dit zijn native checkpoints, geen fysieke oorspronkelijke CPU-dumps.
A2 is het bekende actoradres en A5 de globale basis `410000` uit de
native caller. Andere inkomende fysieke registers, SR, A7 en de volledige
schedulerstack zijn niet gemeten. Inactieve goal-/near-adapters mogen die
ontbrekende registergegevens niet invullen.

## Neutraal: slachtofferreactie `16cfe`

### Echte caller en gelijktijdige overtredingstaak

Actor `412cc8` heeft pending reaction-WORD `+3c=0008`. De oorspronkelijke
callbackdispatcher `168d6` scant de pending bits en kiest bit3. De
LONG-tabel `168fe` bevat op index3 `00016cfe`.

Het listing bewaart zowel `168d6..168fe` als `1693e..1694e`. Bij `1693e`
worden D0/D1 als LONGs op de stack opgeslagen; de echte indirecte JSR
`16942` zet **returnadres `16948`** daarboven. Dat is een werkelijk
callerreturn op de stack, geen claim dat de normale reactie daarop met
RTS eindigt: de onderzochte route gaat uiteindelijk via `16c16` met
een **JMP naar `14ba8`** terug naar spelerinitialisatie.

De aparte CDF0-overtredingstaak is tegelijk actief op resume `d3fe`, met
een waitword1. Haar eigen native context bewaart top-first:

```text
0000d3fe 0001 0000ce32
```

Dat zijn tien relatieve stackbytes van de matchtaak, zonder gemeten
fysiek A7. De taak wacht nog via `d400` op de actieve aanvaller
`412ec8`. Zij heeft haar eigen bekende-bitmaskers voor D/A-registers;
haar D7 en stack behoren niet tot de slachtofferactie. Laat zowel deze
matchtaak als de aanvalleractie in hun echte slots doorgaan wanneer
`16cfe` wordt aangesloten.

Op de gestopte poging verandert onder meer actor-WORD `+00` van `c081`
naar `c001` en actor-WORD `+6e` van `0000` naar `ffff`, voordat de body
van `16cfe` begint. De at-boundary-invoer bevat die voorafgaande writes al;
voer de pending-caller dus niet nogmaals ongemerkt over datzelfde seed uit.

### Body, hoogte, poses en echte waits

De [MAME-listing `16cfe..16d90`](../build/pwrgoal/m19-host/next-boundary-assembly/mame/016cfe-016d90.asm)
laat de volgende volgorde zien:

1. Zet actorbit7, zet verplaatsings-WORD `+88=16` en roep de echte
   eigenaarloslating `2b288` aan.
2. Stel D4 met `MOVEQ` volledig op1 in, zet actor `+9a=40`, fase `+58=0`,
   A3=`16cf6` en A4=`16d90`.
3. Laad de volgende duration met `MOVE.W (A4)+,D6`. De hoge helft van
   D6 wordt daarbij niet nul gemaakt.
4. Vanaf een niet-nulfase wordt D4.low met actor `+9a` verhoogd.
   De echte negatieve-resultaattak zet D4 volledig op0 en vraagt geluid
   `6d`; anders wordt `+9a` met4 verminderd.
5. Voer **`16f38`** uit. Dit is de bewegingsingang zonder de aansluitende
   draaicorrectie van `16f30`.
6. Kies D5.low uit de fase. De signed WORD-vergelijkingen met facing
   `0040` en `00c0` bepalen of er6 bij wordt opgeteld.
7. Schrijf D4.low naar actorhoogte. Bewaar D4–D6/A3–A4 als LONGs rond
   de echte bodyhelper `1717c` en de aparte helper `177fa`.
8. Vraag waitword1 aan via `974`, met echte resume **`16d7e`**.
   `DBRA D6` hervat `16d24`; na de fase volgt de volgende duration.
9. De negatieve durationterminator branch't rechtstreeks naar `16c16`.

De vier bodybasis-WORDs op `16cf6` zijn `09ba,1247,1247,18ce`.
De durationtabel `16d90..16d9e` bevat:

```text
2, 10, 10, 3, 3, 3, ffff
```

De zichtbare DBRA-structuur betekent statisch respectievelijk
3,11,11,4,4,4 draw/wait-iteraties, samen37 vóór de gedeelde recovery.
Dat is een interpretatie van de originele instructies en **nog geen
uitvoeringsbewijs voor deze nieuwe actie**. Vooral de lage/hoge
registerhelften, de echte helperwrites en de behoudende MOVEM-stacks
moeten in de volgende oracle worden vergeleken.

### Gedeelde recovery behouden

`16c16` zet snelheid `+88=0`. Bij matchstate3 schrijft de code
`MOVE.W #120,D7`; de andere tak maakt D7 eerst met `MOVEQ` leeg en
leest actor-BYTE `+46`. Ook hier zijn de WORD-breedte en de inclusieve
DBRA belangrijk. Via `17a3a` en wait1 ontstaat de ligperiode, met
resume `16c42`.

Daarna kopieert de originele code `+5e` naar `+5c`, kiest A4=`16b48`
en A3=`16c0e` en roept `17322` voor het opstaan aan. Zij wist vervolgens
de pending reactions, ruimt actorflags op en springt naar `14ba8`.
De bestaande `recovered_player_reaction.c` biedt deze gedeelde route;
de nieuwe prefix mag geen eigen vereenvoudigde recovery verzinnen.

## Held8: menselijke selector `14c26` en doel `15dc4`

### De schaalfactor is onafhankelijk gecontroleerd

Actor `4125c8` bezit de bal en heeft op de grens **WORD `+60=0002`**.
De caller op `14c0c` voert `BSR14c18` uit, met return **`14c10`**.
`14c18` test bezit en selector-BYTE `+61`; die is2.

De originele dispatch doet exact dit:

| Adres | Instructie-effect |
|---|---|
| `14c26` | `MOVEQ #0,D0`: volledig D0 nul |
| `14c28` | Lees selector-BYTE `actor+61` naar D0.low |
| `14c2c` | Wis het volledige actor-WORD `+60` |
| `14c30` | Trek1 van D0.low af: index1 |
| `14c32` | Lees WORD `14c3e + D0.w × 2` naar D0.low |
| `14c3a` | Spring relatief vanaf `14c3e` met signed D0.word |

MAME toont bij `14c32` letterlijk:

```asm
014C32: 303B 020A      move.w  ($a,PC,D0.w*2), D0
```

De scale2 is bovendien gecontroleerd in extension-WORD `020a`.
Capstone wordt voor deze export uitsluitend gebruikt om instructielengtes
te begrenzen; zijn tekst mist hier de schaalfactor. De keuze wordt dus
niet uit dat onvolledige operandtekstje afgeleid.

| Selector | Tabelindex | WORD-adres | Relatieve offset | Doelingang |
|---:|---:|---|---|---|
| 1 | 0 | `14c3e` | `1090` | `15cce` |
| **2** | **1** | **`14c40`** | **`1186`** | **`15dc4`** |
| 3 | 2 | `14c42` | `12d2` | `15f10` |

Deze drie bekende tabelwoorden vormen geen aangetoonde runtime-clamp;
de dispatcher zelf controleert alleen de eerdere nulvoorwaarde.
Het gekozen doel heet voorlopig **de geselecteerde menselijke actie
`15dc4`**. Een specifieke gameplaynaam is nog niet door deze context-export
bewezen.

### De gekozen body en shared cleanup

De [MAME-listing `15dc4..15ec8`](../build/pwrgoal/m19-host/next-boundary-assembly/mame/015dc4-015ec8.asm)
bevat onder meer:

- Geluiden `7f` en `89`, actorbit7 en balbit3.
- Actor-WORDs `+9a=40`, `+9c=58`, balhoogte1 en volledig D4=1.
- Fase0, facingkopie `+5c→+5e`, bodybases A3=`15d9c` en
  durationcursor A4=`15ec8`.
- Een afzonderlijke balhoogteberekening zolang de balbezitbit actief is,
  en D4.low-hoogtebeweging vanaf fase2; de landing vraagt geluid `74`.
- Verplaatsing **én draaihelper** via `16f30` met snelheid `+88=24`.
- Eigenaargebonden bal-X/Y en een richtingsafhankelijke offsettabel
  vanaf `15da4`. Beide indexed reads gebruiken `D0.w*4`, onafhankelijk
  door MAME en opcodebits bevestigd.
- D5.low=`fase×8`, actorhoogte=D4.low, echte bodyhelper `179c4`
  en aparte `177fa`, met D4–D6/A3–A4 beschermd door MOVEM.L.
- Waitword1, echte resume **`15eb4`**, en `DBRA D6` naar `15e0a`.

De bodybasis-WORDs zijn `0912,117a,117a,182c`. De volledige
durationtabel eindigt exclusief op **`15ed6`**:

```text
2, 2, 14, 14, 2, 2, ffff
```

De data direct ná dat negatieve terminatorwoord horen bij een andere
actie en worden niet als deze body gedecodeerd. De zichtbare DBRA telt
statisch 3,3,15,15,3,3 iteraties, samen42 draw/wait-momenten vóór cleanup;
dit is nog geen originele uitvoeringsvalidatie.

Na de terminator volgt een gewone branch naar **`16042`**. De gedeelde
staart wist balhoogte, balbit3, actorbit7 en actor-WORDs `+0a/+60/+90/+94`,
en voert een echte RTS uit. Met de oorspronkelijke menselijke caller
wordt **`14c10`** hervat; die branch't naar `14bf0`. Voeg hier geen
`14ba8`-reset, extra wait of nieuwe returnstack toe.

## Export, bewijsgrens en volgende gerichte stap

De nieuwe [exporter](../scripts/export_m19_boundaries.py) bewaart
**201 MAME-instructies, 714 gecontroleerde opcodebytes, 8 listings,
7 afzonderlijke databereiken en 4 native contexten**. Alle opcodebytes
worden vergeleken met de ongewijzigde, SHA-256-gecontroleerde ROM.
De [scope](../build/pwrgoal/m19-host/next-boundary-assembly/scope.json)
en [MAME-receipt](../build/pwrgoal/m19-host/next-boundary-assembly/disassembler-receipt.json)
houden de actuele scripts/bronnen en de drie schaalfactorcontroles vast.

| Bereik, eind exclusief | Type |
|---|---|
| `16cfe..16d90` | Nieuwe slachtofferactiecode |
| `16c16..16c6a`, `16f30..16f6e` | Bestaande gedeelde recovery-/bewegingscode |
| `168d6..168fe`, `1693e..1694e` | Echte pending-caller en indirecte handlercall |
| `14bf4..14c3e` | Menselijke caller en selectorcode |
| `15dc4..15ec8`, `16042..16062` | Geselecteerde actiecode en gedeelde cleanup |
| `16cf6..16cfe`, `16d90..16d9e` | Slachtofferbodybases en durations |
| `168fe..1693e` | Pending-handler-LONGs |
| `14c3e..14c44` | Relatieve actie-WORDs |
| `15d9c..15da4`, `15da4..15dc4`, `15ec8..15ed6` | Bodybases, XY-paaroffsets en durations |

```sh
python3 scripts/export_m19_boundaries.py --mame scripts/mame_headless.sh
```

Een volgende implementatie kan op deze geselecteerde seeds een kleine
oorspronkelijke-MC68020-oracle bouwen. Vergelijk niet alleen fase/hoogte,
maar ook hele actor-/bal-RAM, geluiden, body/shadowvolgorde, onbekende
registerhelften, echte wait/returnstack en de gedeelde staarten. De
slachtofferroute heeft andere caller-/tailvoorwaarden dan de menselijke
actie. De aparte foultaak blijft een derde registercontext.

De export zelf draagt **nul uitvoeringsgevallen en nul C-functies** bij.
Er is geen nieuwe natuurlijke MAME-opname geclaimd. Een volledige oude
testmatrix, installatieproef of omvangrijke frame-dumphistorie is voor dit
gerichte vervolg niet vereist.
