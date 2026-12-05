# Grafische assets van Power Goal

De extractor leest de echte ROM-data en levert de oorspronkelijke **16×16-pixel
bouwstenen** op. Hij behoudt de tilevolgorde en alle zes bits van iedere pixel.
Het resultaat is een complete inventaris van de ROM-graphics. Daarnaast gebruikt
`frame_assets.py` echte MAME-captures om waargenomen spriteblokken in hun originele
kleuren en resolutie samen te stellen. Het vervolg in
[animations.md](animations.md) gaat terug naar de oorspronkelijke composietrecords
en selectielogica: een veldspelerloop en zes keepersequenties zijn inmiddels
geëxporteerd, met afzonderlijk vastgelegde runtimecontrole.

## Resultaat van deze pilot

De door de gebruiker aangeleverde `pwrgoal.zip` is door de projectloader tegen de
MAME-manifestgegevens gecontroleerd. De grafische uitvoer staat in
`build/pwrgoal/assets/`:

| Onderdeel | Aantal tiles | PNG-atlassen | Ongecomprimeerde indexdata |
|---|---:|---:|---:|
| `sprites` | 98.304 | 96 | 25.165.824 bytes / 24 MiB |
| `tilemap` | 16.384 | 16 | 4.194.304 bytes / 4 MiB |

Open `index.html` in die map om de atlassen te bekijken. Beweeg over een tile voor
het oorspronkelijke tilenummer. Een klik opent de PNG. De viewer heeft geen
netwerkverbinding nodig. `assets.json` legt aantallen, uitvoerbestanden, bronhashes,
pixelvolgorde en beperkingen vast. `validation.json` bevat de aparte controle van
de daadwerkelijke uitvoer tegen een onafhankelijk uitgewerkte generieke
MAME-layoutdecoder.

De grijstinten zijn **diagnostisch**. Ze laten de opgeslagen pixelindices zien;
ze zijn niet de oorspronkelijke spelkleuren. In de eerste pagina's zijn onder
meer spelersfragmenten, fonts, `INSERT COIN` en achtergrondtekeningen herkenbaar.
Verschillende onderdelen van één speler kunnen over meerdere tiles en
verschillende locaties in de ROM verdeeld zijn.

## Samengestelde sprites met de echte kleuren

`build/pwrgoal/frame-assets/index.html` bevat de reconstructies uit acht captures
van de attract mode. De eerste vijf captures hebben geen zichtbare spriteblokken;
de latere captures leveren respectievelijk 4, 18 en 20 samengestelde blokken op.
Dit zijn aantallen per capture en geen aantallen unieke personages.

De meest bruikbare voorbeeldmap is `frame-assets/frame-001560/`. Daarin staan:

* `assembled-blocks.png`: een overzicht van 20 spriteblokken in oorspronkelijke
  pixelresolutie, met onder meer spelers, een duikende keeper, de bal, doelen,
  een cameraman en zijn camera;
* `blocks/block-*.png`: dezelfde onderdelen afzonderlijk als transparante PNGs;
* `used-sprite-tiles.png`: 200 tilevarianten met hun echte palettebank, masker
  en flips;
* `sprite-layer.png`: de uit sprite-RAM gereconstrueerde zichtbare laag;
* `frame-assets.json`: oorspronkelijke descriptoradressen, tilenummers,
  palettebanken, maskers, posities, schaal en de gebruikte chaining.

De invoer bevat 313 geselecteerde descriptors. Een hardwareblok wordt geselecteerd
als ten minste één deel het zichtbare beeld raakt; ook de overige delen van dat
blok worden meegenomen om het originele object te kunnen reconstrueren. Vier
volledig transparante blokken worden niet als losse asset gepubliceerd. De
hardwaregroep bepaalt de samenstelling; namen als `player_run_03` zijn bewust
nog niet aan de data toegekend.

De omzetting naar oorspronkelijke resolutie gebeurt alleen wanneer alle delen
van een blok dezelfde x-/y-schaal gebruiken en hun onderlinge posities exact
terugrekenen naar gehele originele pixels. Andere gevallen worden met een reden
in de metadata gemeld. De renderer volgt de spritebank- en sprongcommando's,
de multitegelposities, palette-lock, flips, pixelmaskers en spritevolgorde uit
de MAME-bron. Het begin met spritebank nul staat expliciet in de metadata;
deze captures bevatten vervolgens een graphicscommando vóór de eerste tile.

### Vergelijking met de draaiende emulator

De apart opgenomen opeenvolgende frames bevestigen de spritevertraging van
één frame. De gereconstrueerde RGB-waarde komt op **iedere ondoorzichtige
spritepixel** exact overeen met de echte MAME-screenshot van het volgende frame:

| Sprite-RAM uit frame | Screenshot van frame | Exact gelijke spritepixels |
|---:|---:|---:|
| 1559 | 1560 | 11.390 / 11.390 |
| 1560 | 1561 | 11.384 / 11.384 |
| 1561 | 1562 | 11.317 / 11.317 |

Deze controle gaat over de drie vastgelegde scènes. Andere lagen, transparante
pixels en nog niet waargenomen bijzondere F3-effecten worden daarmee niet
automatisch geverifieerd. De beperkte sprite-reconstructie past geen algemene
line-RAM-menging toe en weigert captures die sprite-trails vereisen.

De vergelijking kan zonder extra Python-packages opnieuw worden uitgevoerd:

```bash
python3 tools/verify_sprite_captures.py \
  --capture-dir captures/attract-adjacent-001 \
  --sprite-indices build/pwrgoal/assets/sprites/tiles.indices.bin \
  --out build/pwrgoal/frame-validation
```

`build/pwrgoal/frame-validation/comparisons.json` bevat alle gemeten paren en de
drie exacte assertions. MAME 0.276 is gebruikt voor de captures. De relevante
sprite-walker en tekenlogica zijn vergeleken met de gepinde actuele bron; in dat
deel verschillen alleen de namen van de rechthoektoegangsfuncties.

## Welke ROM-regions worden gebruikt?

De invoer van `export_assets()` is een dictionary met de vier regionnamen van
MAME. De bytes moeten eerst volgens de ROM-loadermacro's op hun plaats zijn
gezet; losse chips simpelweg achter elkaar plakken geeft een ander resultaat.

| Region | Grootte | Betekenis | Chipindeling |
|---|---:|---|---|
| `sprites` | `0xc00000` | Laagste 4 pixelbits | `ROM_LOAD16_BYTE`; paren even/oneven bytes |
| `sprites_hi` | `0x600000` | Bovenste 2 pixelbits | Drie aaneengesloten ROMs van elk 2 MiB |
| `tilemap` | `0x200000` | Laagste 4 pixelbits | `ROM_LOAD32_WORD`; twee woordlanen |
| `tilemap_hi` | `0x100000` | Bovenste 2 pixelbits | Eén aaneengesloten ROM van 1 MiB |

Per tile zijn dat 128 bytes lage vlakken en 64 bytes hoge vlakken. Een decoded
tile bevat 256 bytes: eerst rij 0 van links naar rechts, dan rij 1, enzovoort.
Iedere byte ligt in het bereik 0–63. `tiles.indices.bin` bewaart tiles achter
elkaar, zodat tile `N` precies begint op byte `256*N`.

Een PNG-pagina bevat maximaal 32×32 tiles: 512×512 pixels. De PNG's gebruiken
8-bit palette indices en zijn verliesloos. Alle pixels zijn in de diagnostische
viewer ondoorzichtig, ook index nul. Transparantie is onderdeel van de verdere
renderinterpretatie; de indexdata blijven behouden.

## Bitvolgorde

Voor beide families gebruiken de lage vlakken de `gfx_16x16x4_packed_lsb`-layout:
het lage nibble van iedere byte is de linker pixel, het hoge nibble de rechter.
De hoge vlakken hebben verschillende indelingen:

* **Sprites:** iedere byte bevat vier 2-bit pixelwaarden, van de laagste twee
  bits naar de hoogste twee bits. Die worden als pixelbits 4 en 5 toegevoegd.
* **Playfield:** per groep van acht horizontale pixels bevat de eerste byte
  pixelbit 4 en de tweede byte pixelbit 5. Bit 0 hoort bij de meest linkse pixel
  van de groep. Per rij zijn er twee van zulke groepen.

MAME combineert de decodeerresultaten met `(low & 0x0f) | (high & 0x30)`.
De pilot voert dezelfde combinatie rechtstreeks op de ROM-regionbytes uit.
Er hoort vooraf geen tweede graphics-omzetting op de invoer te worden toegepast.

## Kleuren en het aantal actieve vlakken

Het spel schrijft zijn palette tijdens het draaien in RAM. Een bytegewijze dump
van `0x440000` tot en met `0x447fff` bevat 8192 big-endian 32-bit waarden.
Power Goal gebruikt daarvan de lage 24 bits als R, G en B. Een captured palette
kan aan `export_assets(..., palette_dump=..., palette_bank=...)` worden gegeven.
De gekozen bank is één diagnostische vaste bank voor alle tiles; dit identificeert
niet automatisch de bank die een bepaald object tijdens het spelen kiest.

Het banknummer is een hardwarecode in stappen van 16 kleuren. Met alle zes
pixelbits actief luidt de adresberekening:

```text
sprites:  0x1000 + ((palette_bank << 4) | pixel_index)
tilemap:           (palette_bank << 4) | pixel_index
```

De overlap wordt met **bitwise OR** gecombineerd. `bank*64 + pixel` is onjuist,
en ook gewoon `bank*16 + pixel` is niet altijd gelijkwaardig. Deze API accepteert
bank 0–255, het gemeenschappelijke bereik voor beide families. De hardware heeft
bij het playfield daarnaast meer bankcodes.

In de geraadpleegde MAME-versie wordt het actieve aantal pixelvlakken tijdens
het renderen bepaald. Voor sprites komt dat uit commandobits 8–9; voor playfield
tiles uit attributenbits 10–11. Waarden 0, 1 en 3 selecteren respectievelijk
4, 5 en 6 bits. De atlas bewaart altijd alle zes bits en legt geen aangenomen
globaal aantal vlakken op.

Voor een afbeelding die exact overeenkomt met het spel zijn dus ook de
sprite-/tilemapattributen, geselecteerde banken, flips, posities, schaal,
transparantie en menginstellingen nodig. Voor animaties zijn de opeenvolgende
objecttoestanden en de aansturende programmalogica nodig. RAM-gegenereerde text-
en pivotgraphics staan bovendien los van deze twee ROM-families.

## Controle

De negen tests in `tests/test_assets.py` controleren onder meer:

* iedere afzonderlijke bronbit in beide formaten tegen een generieke, apart
  geïmplementeerde decoder met de bitoffsets uit MAME;
* de eerste lage nibble, beide hoge vlakken en de x-/y-volgorde;
* big-endian RGB en de overlappende palette-bankbits;
* verliesloze PNG-indices, tilevolgorde en de overgang naar een volgende atlas;
* begrensde exports en onjuiste invoer vóór het schrijven van bestanden.

Vijf aanvullende tests in `tests/test_frame_assets.py` controleren bankwissels,
sprongen, chained posities, palette-lock, state-initialisatie, transparantie en
de verwerking van lege positioneringsdescriptors bij het beginnen van een blok.

Daarnaast wordt voor deze echte ROM-extractie iedere pixel van alle 114.688
tiles vergeleken met die onafhankelijke decoder. Dit is een controle tegen de
gedocumenteerde MAME-layouts; op zichzelf is het geen vergelijking met de live
videouitvoer van de emulator.

De hashes van de volledige indexbestanden zijn:

```text
sprites SHA-256
7efe7c400e5e92ce93beadc2a4988797d5d14e1795321dd287dc634ed9c05c5c

tilemap SHA-256
ac213bacb30a760a62ad6ef9a19303dd7b066fbe3d91eae455aea1244020ecda
```

## Bronnen

Alle gebruikte bronbestanden zijn opgenomen onder `reference/mame/`, inclusief
de oorspronkelijke auteurvermeldingen. `SOURCES.json` bewaart hun Git-blobhashes,
de permanente bronlinks en de MAME-commit:
`639adca12184cbbf9d4e4f073d0b05d265af0d49`.

* [taito_f3.cpp](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3.cpp):
  `ROM_START(pwrgoal)`, `gfx_taito_f3`, `layout_6bpp_sprite_hi`,
  `layout_6bpp_tile_hi`, `tile_decode()` en `init_hthero95()`.
* [generic.cpp](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/emu/video/generic.cpp):
  `gfx_16x16x4_packed_lsb`.
* [drawgfx.cpp](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/emu/drawgfx.cpp):
  `readbit()` en `gfx_element::decode()`.
* [taito_f3_v.cpp](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3_v.cpp):
  `palette_24bit_w()`, `get_tile_info()`, `get_sprite_info()` en `f3_drawgfx()`.
