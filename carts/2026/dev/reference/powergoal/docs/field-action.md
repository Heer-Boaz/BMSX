# Bewegende veldactie `0x3271A` / `0x32722`

De M14-proef met ingedrukt rechts stopte na 2754 volledige updates bij
veldspeler `0x4130C8`, ingang `0x32722`. Deze actie en haar gedeelde
schotvariant `0x3271A` zijn nu als volledige oorspronkelijke coroutine
vertaald, inclusief beweging, contact, vasthouden, vrijgave, beeldselectie,
herstel en de echte terugkeer naar de caller. De naam beschrijft het
waargenomen gedrag; er is geen onbewezen voetbalterm aan de beweging gegeven.

De kern staat in [recovered_field_action.c](../logic/recovered_field_action.c)
en [recovered_field_action.h](../logic/recovered_field_action.h). De
[routinekaart](../build/pwrgoal/field-action/routine-map.json) koppelt alle
betrokken oorspronkelijke code- en databereiken aan C en
[uitvoeringsbewijs](../build/pwrgoal/field-action/validation.json).
De [posegalerij](../build/pwrgoal/field-action/gallery.html) toont de drie
oorspronkelijke lichaamsposes, alle richtingen en de normale/vergrote tabellen.

## Ingang en werkelijk voortgezette caller

De selector `0x2FE2C` roept `0x32722` aan met `JSR`; de return is
`0x2FE32`. De overeenkomstige schotvariant wordt aangeroepen bij `0x2FE46`
en keert terug naar `0x2FE4C`. Beide returntakken gaan naar `0x2FE7E`, dat
`D0 = 0xFFFFFFFF` teruggeeft aan de bovenliggende selector of aanvalstaak.

| Onderdeel | Oorspronkelijk adres | Contract |
|---|---|---|
| Schotingang | `0x3271A` | Schrijft actorwoord `+0x8A = 0xFFFF`. |
| Passingang | `0x32722` | Wist actorwoord `+0x8A`. |
| Gedeelde initialisatie | `0x32726` | Zet globaal `0x410836 = 0x11`, actorbit 5, wist snelheid `+4/+0x88`, kopieert facing `+0x5C` naar `+0x5E`, initialiseert `D6 = 32`. |
| Schaduw-/lichaamshelper | `0x32924` | Eigen drieposeset en oorspronkelijke projectie-/clipregels. |
| Gedeeld herstel | `0x32EE8` | Bewaart A3 als posepointer en D5 als posewoord over de waits. |
| Echte action-return | `0x32F2E` | `RTS` verbruikt alleen de oorspronkelijke action-return op de stack. |

Er zijn geen verborgen inkomende D-registerargumenten voor de actie. A2
wijst naar de actor en A5 is `0x410000`. Het volledige D6-register begint
met `MOVEQ #32`; daarna is D6.w de levende bewegingssnelheid. De routines
voor beweging, rendering, schothoek en vrijgave behouden dit register.
De native `state.speed` is daarom een bewezen registerwaarde die ook bij
een latere onderbreking door een andere actoractie behouden moet blijven.

Na `RTS` hervat de host de bewaarde caller **in dezelfde actorupdate**.
Bij de buitenste selector is dat de bestaande reset van AI-keuzes bij
`0x2F79A`; bij de aanvalscallers `0x31100` en `0x3125C` wordt de echte
aanvalstaart uitgevoerd. Die schrijft `actor+0x28 = 0xFFFFFF00` en
`actor+0xC2 = 0xFFFF` voordat de AI-dispatch verdergaat. De actie voegt
geen spelerreset `0x14BA8` toe.

De oorspronkelijke instructieproef controleert beide action-returns met
alle drie deze bovenliggende callers, inclusief D0, stackverbruik en RAM.

## Timing en beweging

De actorwoorden `+0x58` en `+0x5A` blijven de oorspronkelijke countdown en
letterlijke pose. Een native aanroep loopt tot de volgende werkelijke
`0x974`-yield of de echte RTS. Een nieuwe fase kan dus al in dezelfde
aanroep beginnen wanneer een countdown negatief wordt.

| Fase | Oorspronkelijke lus | Werking |
|---|---|---|
| Start | `0x3274C` | Maximaal vier tekenupdates met pose 0; na elk beeld kan contact plaatsvinden. |
| Bewegend contact | `0x32778` | Maximaal twaalf tekenupdates met pose 1; D6 blijft 32. Beweging komt vóór het beeld en de contactcontrole. |
| Vasthouden | `0x327AA` | Alleen zolang de actor daadwerkelijk bezit heeft: drie tekenupdates, telkens eerst D6 met één verminderen, bewegen en tekenen, daarna de bal aan de oorspronkelijke lichaamspositie plaatsen. |
| Volgen/afremmen | `0x3284E` | Vier tekenupdates met steeds één minder snelheid; ook als contact gemist is. |
| Liggende pose | `0x3287C` | Acht tekenupdates met pose 2, snelheidveld `+4 = 0` en actorbit 7 gezet. |
| Opstaan | `0x32EF2` | Vier poses gedurende respectievelijk 20, 10, 6 en 10 updates; daarna bits 7 en 5 wissen en echte RTS. |

Balbezit kan de start/contactfase eerder afbreken. Als iemand anders de
bal bezit, begint de eigen vasthoudfase niet. Verlies van eigen bezit in
de vasthoudlus gaat direct door naar de afremfase, zonder vrijgave of
verzonnen geluid. De beweging van deze actie gebruikt geen algemene
veldgrenscorrectie: die ontbreekt ook in de oorspronkelijke helper.

`0x32906` voert een **woordbrede** decrement op D6 uit en klemt alleen een
negatief resultaat naar nul. De ingang `0x3290C` slaat die decrement over.
Beide gebruiken de oorspronkelijke Q14-tabel via `0x2062`:
`MULS.W`, `ASL.L #2`, `SWAP`, gevolgd door woordbrede optelling bij actor X/Y.
Ook overloop en de ongebruikelijke signed-word grensgevallen zijn vergeleken.

De M14-grensfixture bereikt zonder wijzigingen van andere taakslots
74 yields en daarna RTS, dus **75 vergeleken intervallen**. In die
afzonderlijke replay wordt de bal niet geclaimd of vrijgegeven. Dat voorbeeld
bewijst daarom niet de vrijgavevariant; die wordt apart door instructiegevallen
en de natuurlijke MAME-opname hieronder bewezen.

## Contact, positie van de bal en vrijgave

Helper `0x328B4` controleert achtereenvolgens:

1. De bal mag niet al bezitbit 7 hebben.
2. De **signed** balhoogte moet maximaal `0x180` zijn.
3. De richting bepaalt een afstandslimiet uit zestien ROM-woorden vanaf
   `0x328E6`; de vergelijking met actorafstand `+0x72` is **unsigned**.
4. De gedeelde staart `0x31BD6` vereist matchstate nul.

Daarna voert de originele claimhelper `0x2B22A` de bezitsoverdracht uit,
zet de actie balbit 3 en wist zij balsnelheid en verticale snelheid. Het
lichaamsbeeld en de schaduw worden vóór deze claim aangevraagd.

De richtingindex verdient speciale aandacht. `MOVE.W actor+0x70` wordt
gevolgd door `SUB.B facing`, `ADD.B #8` en `LSR.B #4`. Alleen de lage byte
verandert; de hoge byte blijft deel van de signed-word tabelindex. De C-code
behoudt die werking, ook in gerichte tests met afwijkende hoge bytes.

Tijdens vasthouden gebruikt `0x327C2` een vergelijkbare `ADD.B #16` /
`LSR.B #5`-index in de XY-tabel `0x32894`. De oorspronkelijke acht offsets
worden bij actor X/Y opgeteld. De balhoogte is actorhoogte plus `0x120`, met
woordoverloop. De actie wist de actorhoogte niet stilzwijgend op haar ingang.

De vrijgave op `0x327F6` gebruikt directe, ongecurveerde routines:

| Variant | Voorwaarde | Oorspronkelijke parameters | Geluid |
|---|---|---|---|
| Schot | Buttonbit 4 gezet | Hoek via `0x303BA`, snelheid `0x40`, verticale snelheid `0xFFF40000` | Eén `0x69` |
| Schot | Buttonbit 4 gewist | Hoek via `0x303BA`, snelheid `0x42`, verticale snelheid `0x00170000` | Eén `0x69` |
| Pass | Buttonbit 5 gezet | Afstand `0x500`, snelheid `0x22` | Eén `0x68` |
| Pass | Buttonbit 5 gewist | Afstand `0x900`, snelheid `0x2A` | Eén `0x68` |

De aanroepen zijn `0x2AFA6` en `0x2B0E2`. Zij wissen de curvebyte vóór
de geluidsaanvraag. De nabijgelegen aerial-wrappers `0x32F92/0x32F42`
worden hier niet aangeroepen: die kunnen curve en een tweede geluidsaanvraag
toevoegen en zouden dus een andere werking geven.

Deze actie vraagt zelf geen taakstop, taakresume, callback of extra effect
aan. Zowel de oorspronkelijke code als de complete natuurlijke opname
ondersteunen die afbakening.

## Beeldselectie en projectiegrens

De oorspronkelijke code en data zijn bewust afzonderlijk opgenomen:

| Bereik, eindadres exclusief | Type |
|---|---|
| `0x3271A`–`0x32894` | Actiecode |
| `0x32894`–`0x328B4` | Acht XY-offsetparen voor vasthouden |
| `0x328B4`–`0x328E6` | Contactcode |
| `0x328E6`–`0x32906` | Zestien contactafstandslimieten |
| `0x32906`–`0x32924` | Bewegingscode |
| `0x32924`–`0x32996` | Beeldhelper |
| `0x32996`–`0x329A6` | Acht richtingwoorden: 0, 3, 3, 6, 9, 12, 15, 15 |
| `0x329A6`–`0x329B2` | Zes basiswoorden: `07D4,100C,100C,16C4,16C4,16C4` |
| `0x32EE8`–`0x32F30` | Gedeelde opstaancode en RTS |
| `0x32F30`–`0x32F42` | Opstaan-countdowns, poses en eindmarker |

`0x32924` projecteert actor X/Y/Z via `0x45FA`. De oorspronkelijke
zichtbaarheidscontrole is woordbreed unsigned:
`(x + 224) < 448` en `(y + 128) < 384`. Bij afwijzing verdwijnen zowel
lichaamsaanvraag als de latere schaduwaanvraag. Actorcache `+0x4C/+0x4E`
wordt ook dan bijgewerkt; de ruwe schaalwaarde `+0x54` alleen bij zichtbaarheid.

Een unsigned schaalwaarde kleiner dan `0x20000` kiest tabelpositie `LOD + 3`
en verdubbelt de schaal voor `0x4730`. De opgeslagen ruwe schaal blijft
onverdubbeld. Het **volledige facingwoord** wordt met `LSR.W #5` in de
richtingstabel geïndexeerd. Daarbij komen de letterlijke pose en de gekozen
basis. Het volledige renderwoord `actor+0x20` wordt behouden.

De aparte grondschaduw `0x177FA` projecteert opnieuw de grondpositie en
gebruikt graphic `0x3D5` met renderwoord nul. De host moet de schaduw dus op
de grond verankeren en actorhoogte niet als een pixelverschuiving gebruiken.
De pure C-imagehelper geeft beeld-ID's en schaalargumenten terug; originele
projectie, caches en queueallocatie blijven afzonderlijke verantwoordelijkheden.

Er zijn **54 verschillende nieuwe graphic-ID's** en zes renderwoordvarianten,
dus 324 geëxporteerde composieten. De twee normale LOD1/LOD2-basissen en de
drie vergrote basissen zijn opzettelijk gelijk, evenals richtingparen 1/2
en 6/7. Dat volgt rechtstreeks uit de ROM-tabellen.

De [gerichte assetcontrole](../build/pwrgoal/field-action/asset-review-validation.json)
controleert alle 324 RGBA-crops, 162 exacte spiegelparen en alle 36
galerijselecties. Daarbij worden de daadwerkelijke JavaScript-tekenaanroepen
uit de meegeleverde galerie uitgevoerd met native canvas: 864 lichaamsbeelden
en 864 schaduwen, inclusief hun ankers en voldoende ruimte binnen iedere cel.
De [visuele review](../build/pwrgoal/field-action/visual-review.json) legt de
afzonderlijke inspectie van zes contactvellen vast: alle drie poses en acht
richtingen van de drie verschillende tabellen, met renderwoord `0x0003` en
`0x8003`. Dat zijn 144 zichtbare cellen en 108 verschillende lichaamsbeelden.
De andere renderwoordvarianten hebben exacte pixelcontroles, maar worden
niet als afzonderlijk visueel bekeken opgevoerd.

De galerie laadt uitsluitend de zes nieuwe atlaspagina's en een klein,
pixelgelijk schaduwbestand. Dat vraagt 13.314.112 gedecodeerde RGBA-bytes,
tegenover 740.435.360 bytes voor de volledige globale atlasverzameling.
Dit is een berekening uit de afbeeldingsmaten, geen piekgeheugenmeting.
De globale atlasmanifest en alle native atlaspagina's blijven bytegelijk.
De galerie toont broncomposieten op een vaste inventarisschaal; de kleinere
beelden uit de vergrote tabel worden daar dus niet stilzwijgend verdubbeld.
De echte schaalverdubbeling behoort tot de afzonderlijk bewezen beeldhelper.

## Uitgevoerd bewijs

De [instructieproef](../scripts/validate_field_action.py) heeft **5628**
geslaagde vergelijkingsgevallen in elf groepen:

| Groep | Gevallen |
|---|---:|
| Beide ingangen en volledige facingwoorden | 512 |
| D6-afremming en oorspronkelijke Q14-beweging | 512 |
| Signed hoogte, unsigned afstand en byte-index | 576 |
| Matchstategate | 4 |
| Baloffsets, byteafronding en woordoverloop | 142 |
| Ongecurveerde vrijgave en precies één geluid | 128 |
| Countdownoverloop en faseovergangen | 48 |
| 48 volledige actievarianten | 3252 |
| Originele replay van de echte M14-grensinvoer | 75 |
| Echte RTS, selector en twee aanvalscallers | 6 |
| Originele beeldhelper, clip, schaal en cachewrites | 373 |

De coroutineproef vergelijkt de volledige 128 KiB Work RAM, behalve de
begrensde synthetische stack, plus geordende beeld-/schaduw-/claim-/geluid-/
vrijgave-events en levende D6/A3/D5. De actie-instructies blijven ongewijzigd.
Rendering, audiopublicatie en scheduler-yield zijn benoemde grenzen; de
beeldbeslissingen en cachewrites van `0x32924` hebben een afzonderlijke
oorspronkelijke-instructieproef.

Daarnaast is [field-action-001](../captures/field-action-001/run.json) een
onafhankelijke, natuurlijke MAME-opname zonder writes aan spel-RAM, ROM of
CPU-registers. De bewaarde gewone inputscenario's sturen alleen invoerpoorten.
Deze opname bereikt `0x3271A` bij actor `0x412EC8`:

- 74 aaneengesloten originele intervallen, frames **8576–8649**.
- Claim op interval 12, frame 8587.
- Schotvrijgave en geluid `0x69` op interval 16, frame 8591.
- 27 custom-bodybeelden plus 46 opstaabeelden en 27 schaduwen.
- Alle 100 werkelijk aangevraagde queuebeelden gecontroleerd op graphic-ID
  en volledig renderwoord; de 322 capturebestanden op hun oorspronkelijke hashes.
- Echte RTS `0x32F2E`, selectorreturn `0x2FE4C` en bovenliggende caller
  `0x3125C`. Die twee returns verbruiken samen acht stackbytes; de volledige
  Work RAM blijft tussen RTS, selectorreturn en callerhervatting gelijk.
- D6 eindigt op 25; A3/D5 en de oorspronkelijke geluidsproducer zijn eveneens
  vergeleken. Alleen de afzonderlijk waargenomen audioconsumerpointer is
  als asynchroon audioproces uitgezonderd.

Deze 74 capture-intervallen worden niet opnieuw bij de 5628
oorspronkelijke-instructiegevallen opgeteld. De gerichte probe
[field-action-002](../captures/field-action-002/run.json) zocht uitsluitend
`0x32722` en bereikte die ingang niet binnen 18000 frames. Die probe blijft
zichtbaar als **incompleet**; er wordt geen natuurlijke MAME-passopname geclaimd.
De passingang heeft wel complete oorspronkelijke-instructieketens en de echte
M14-native invoer als afzonderlijk bewijs.

## Gericht herhalen

Na het inlezen van de bestaande toolomgeving:

```bash
python3 scripts/validate_field_action.py
python3 -m powergoal.field_action_animations
node scripts/review_field_action_assets.cjs
```

Een nieuwe natuurlijke opname, in een nog niet bestaande lege uitvoermap:

```bash
python3 scripts/capture_field_action.py --mame "$MAME" \
  --out captures/field-action-new --family 3271a \
  --gameplay-only --human --frame 1000 --max-frame 18000 \
  --updates 150 --timeout 150
```

De native integratie, volgende bereikte spelgrens en huidige openbare
scenario's staan in het actuele [teamrapport](../build/pwrgoal/team-host/validation.json)
en [team-host.md](team-host.md). De statische posegalerij en haar exacte
atlas-/spiegelcontroles bewijzen geen volledige oorspronkelijke F3-schermweergave.
De geluidsrequests bewijzen hier evenmin zelfstandige muziek- of audio-CPU-emulatie.
