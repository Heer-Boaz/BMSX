# Scorerbeelden bij `0x10296` en `0x10118`

Deze uitbreiding haalt **20 oorspronkelijke composietbeelden** uit de ROM en
voegt ze toe voor alle zes aanwezige renderwoorden: `0000`, `0003`, `0006`,
`8000`, `8003` en `8006`. Dat zijn **120 nieuwe atlasrecords**. De 23.696 eerdere
records en alle eerdere atlaspagina's blijven bytegelijk behouden. De
atlasinventaris komt hiermee op **4.401 verschillende graphic-ID's en 23.816
renderrecords**. De gebruikte ROM-hash is
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

De nieuwe beelden staan in de [posegalerij](../build/pwrgoal/scorer-variants/gallery.html).
Die galerij is een inventaris met oorspronkelijke ankers. De vertaalde
spelcode en de oorspronkelijke CPU-vergelijkingen bepalen de echte
animatietiming, hoogte, beweging en geluidscalls.

## Assembly, tabellen en lagen

| Routine | Oorspronkelijke tabel | Nieuwe graphic-ID's | Oorspronkelijke tekenaanroepen |
|---|---|---|---|
| `10296` | Drie WORD-bases op `1025c`: alle `1277`. Duur/pose-WORD's op `10262`. | `1277` t/m `1280`, pose 0–9. | Eerst bestaand loopbeeld via `10d52`; daarna een afzonderlijke overlay via offsethelper `dad4` en `31a0`. |
| `10118` | Drie WORD-bases op `100ae`: alle `1002`. Getagde LONG-reeks op `100b4`. | `1002` t/m `100b`, pose 0–9. | Eerst lichaam via `45fa`/`4730`/`31a0`; vervolgens afzonderlijke grondschaduw `03d5`, renderwoord 0, via `4580`/`4730`/`3220`. |

De [originele `10296`-listing](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010296-01032c.asm)
en [originele `10118`-listing](../build/pwrgoal/m16-host/next-scorer-assembly/mame/010118-01025c.asm)
bevatten adressen en opcodebytes. De bronwaarden staan ook expliciet in
[animations.json](../build/pwrgoal/scorer-variants/animations.json); de exporter
leest ze opnieuw uit de ROM. Het bestaan van drie tabelslots betekent hier
geen drie verschillende beeldfamilies: alle drie slots wijzen naar dezelfde
base. De oorspronkelijke projectie kan de uiteindelijke grootte nog wijzigen.

Bij `10296` is het nieuwe beeld een **bovenlaag**. De losse plaatjes zien er
daarom uit als een bovenlichaam met uitgestrekte armen. De bestaande
loopbeeldroutine levert het onderbeeld, inclusief haar eigen facing-, fase-
en clippinggedrag. De overlay gebruikt zijn eigen oorspronkelijke
projectie-offset. Een samengestelde bitmap zou dit gedrag verliezen; de
exporter houdt de lagen afzonderlijk.

Bij `10118` geeft de animatiecode de lichaamsprojectie de huidige D4-hoogte.
Als de lage fasebyte nul is, is die renderhoogte nul, ook wanneer actor+0a
nog een oude waarde bevat. De schaduw projecteert altijd opnieuw vanaf de
grondpositie. De opgegeven volgorde is de **oorspronkelijke volgorde van
queue-aanroepen**, niet een aanname over de uiteindelijke F3-depthsort. Voor
leesbaarheid tekent de statische HTML-inventaris eerst een kleine schaduw en
dan het lichaam op een vast voorbeeldanker; dat is geen bewijs van de
runtime-hoogte of de oorspronkelijke sortering.

### WORD-programma `10262`

De oorspronkelijke paren zijn:

| Duurwoord | Pose | Overlay |
|---:|---:|---|
| 8 | 5 | `127c` |
| 22 | 6 | `127d` |
| 6 | 7 | `127e` |
| 6 | 8 | `127f` |
| 6 | 9 | `1280` |
| 8 | 0 | `1277` |
| 22 | 1 | `1278` |
| 6 | 2 | `1279` |
| 6 | 3 | `127a` |
| 6 | 4 | `127b` |

Het laatste WORD `ffd6` is een gesigneerde relatieve terugsprong van −42 vanaf
de reeds verhoogde A3, terug naar `10262`. Het is geen beeldnummer of extra
pose. De originele body gebruikt een herhalingsteller van drie. De eerste
`SUBQ.W`, tellerwissels en de gedeelde `f5d8`-staart moeten uit de C-/CPU-
vergelijking worden gelezen; de galerij zet de duurwoorden niet om in een
zelfbedachte animatieklok.

### Getagde LONG-reeks `100b4`

Een positief LONG bevat een duur in het hoge WORD en de pose in het lage
WORD. Een negatief LONG bevat een callbackadres met bit31 gezet. De originele
code wist dat bit en roept het adres aan; zo'n callback is geen afbeelding en
veroorzaakt op zichzelf geen extra yield. LONG nul springt naar `f5f0`.

| Getagde waarde | Oorspronkelijke callback | Betekenis voor de animatie |
|---|---|---|
| `800101f4` | `101f4` | Snelheid 16. |
| `800101fc` | `101fc` | Snelheid 0. |
| `8001023a` | `1023a` | Wis hoogte en fase; schrijf D6 = 4. |
| `8000fd40` | `fd40` | Vraag geluid `89` aan. |
| `80010246` | `10246` | Vraag geluid `74` aan; wis hoogte en fase; schrijf D6 = 0. |

De aangrenzende callbacks `10202` en `1021a` worden door deze concrete tabel
niet gebruikt. De reeks bevat de tien nieuwe lichaamsposes; de geluiden
`89` en `74` zijn bestaande command-ID's en hebben geen nieuwe sample-extractie
nodig. Een bestaande WAV-auditie is nog geen volledige geluidsengine.

## Reproduceren zonder extra dumpgeschiedenis

Na de bestaande sprite-, palette- en atlasopbouw:

```sh
python3 -m powergoal.scorer_variant_animations
node scripts/review_scorer_variant_assets.cjs
```

De exporter gebruikt `build/pwrgoal/regions/maincpu.bin`,
`build/pwrgoal/assets/sprites/tiles.indices.bin`, het vastgelegde palette van
`captures/walk-controlled-001/frame-002580-palette.bin` en het bestaande
`build/pwrgoal/ai-animations/atlases/atlases.json`. Deze bronnen zijn onderdeel
van de bestaande automatische ROM-herbouw. De uitbreiding kan opnieuw worden
uitgevoerd zonder dubbele canonieke records of oplopende tellers.

De galerij laadt zes kleine atlaspagina's en één schaduwplaatje: samen
3.560.896 gedecodeerde RGBA-bytes. Alle oudere atlaspagina's hoeven daardoor
niet tegelijk in een browser te worden geladen. Gegenereerde PNG's en de
volledige globale atlas hoeven niet mee in het bronpakket; de recepten en
compacte bewijsidentiteiten zijn voldoende om ze opnieuw te maken.

De [exportcontrole](../build/pwrgoal/scorer-variants/animation-validation.json)
vergelijkt iedere nieuwe crop met de oorspronkelijke samengestelde pixels en
bindt iedere behouden pagina/record aan zijn hash. De
[galerijcontrole](../build/pwrgoal/scorer-variants/asset-review-validation.json)
voert de werkelijk geleverde JavaScript uit met native canvas. Zij controleert
120 RGBA-crops, 60 exacte spiegelparen, 36 galerijselecties, oorspronkelijke
ankers en alle celgrenzen. Dat is geen browserlayouttest. Vier contactbladen
zijn daarnaast werkelijk visueel bekeken; de
[visuele beoordeling](../build/pwrgoal/scorer-variants/visual-review.json)
noemt de bekeken bestanden en hun hashes. Deze beeldcontroles voegen geen
originele CPU-instructiegevallen toe.

## Kleine natuurlijke MAME-opnamen

`scripts/capture_scorer_variants.py` zoekt met gewone coin/start/buttoninvoer
naar een echte ingang `10118` of `10296`. Er zijn geen wijzigingen aan ROM,
spel-RAM of CPU-registers. De debugger gebruikt alleen breakpoints en eigen
tijdelijke variabelen. Elke poging heeft een frame-, interval- en wandtijdgrens.
Een poging die de ingang niet bereikt of onderweg stopt wordt expliciet
onvolledig opgeslagen en telt niet als succesvolle natuurlijke uitvoering.

```sh
python3 scripts/capture_scorer_variants.py --mame scripts/mame_headless.sh \
  --entry 0x10296 --out captures/scorer-10296-natural-new \
  --max-frame 36000 --timeout 240
python3 scripts/capture_scorer_variants.py --mame scripts/mame_headless.sh \
  --entry 0x10118 --out captures/scorer-10118-natural-new \
  --max-frame 24000 --timeout 240 --input-offset 180
```

De recorder bewaart alleen bij echte entry/finish een volledige 128 KiB
work-RAM plus shared-RAM. Per interval bewaart hij registers, het actorrecord,
scorerglobals, een klein projectiegebied, geluidsproducentstate, timers en
shared-RAM. De bytes worden lossless als SHA256-gebonden deltapatches in
`run.json` opgenomen; tijdelijke regiobestanden worden pas na reconstructie-
controle verwijderd. Dit geeft exact de genoemde geheugenscope terug, geen
impliciete volledige-RAM-vergelijking.

`SPRITE`-events zijn echte `31a0`-/`3220`-aanroepen na de betreffende clipping.
`PROJECT`, `DRAW` en `TABLE_CALLBACK` zijn werkelijk bereikte helperingangen.
De twee oorspronkelijke endpoints zijn `f5d8` voor de nieuwe `10296`-body en
`f5f0` voor `10118`; daarmee blijven hun verschillende vervolgstappen
zichtbaar. De bestaande native M16-grensfixtures blijven afzonderlijk
geclassificeerd en worden niet als natuurlijke MAME-opnamen gepresenteerd.

### Uitkomst van deze begrensde zoekpogingen

| Gevraagde ingang | Gewone inputverschuiving | Bereikte schermframegrens | Uitkomst |
|---|---:|---:|---|
| `10296` | 0 frames | 36.000 | Gevraagde ingang niet bereikt. Wel vijf andere echte scoreringangen: één `f7a0`, drie `fe08`, één `f84e`. |
| `10118` | 180 frames | 24.000 | Gevraagde ingang niet bereikt; één andere echte `fe08`-ingang geregistreerd. |

Beide pogingen zijn voltooid binnen hun vaste grens, maar **geen van beide is
een geslaagde opname van de gevraagde actie**. Er zijn nul nieuwe natuurlijke
instructiegevallen en nul volledige work-RAM-dumps toegevoegd. De compacte
[zoekstatus](../build/pwrgoal/scorer-variants/natural-capture-status.json)
bindt de volledige lokale pogingrapporten met SHA256. De voortgang van M17
rust voor deze twee acties op de oorspronkelijke instructie-orakels met
expliciet geclassificeerde native fixtures, niet op een beweerde natuurlijke
MAME-doorloop.
