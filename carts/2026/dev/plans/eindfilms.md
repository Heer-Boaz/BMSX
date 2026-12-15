# De drie films na het wereldkampioenschap

De World 2.2O-ROM kiest bij `25c90` één keer met de gewone spel-RNG. De BMSX-code doet dezelfde trekking; er is geen keuzemenu. Een camera, twee elftallen en de losse aftiteling lopen in dezelfde spelticks. Geen van de poses of camerastanden komt uit een opgenomen film.

| Origineel | BMSX | Waarop de scène wacht |
|---|---|---|
| `261c0/2674e/26c7a → 2626e` | `game/ending_camera.lua`, `finale/lap`, `finale/salute` | Ereronde langs vijf punten met de oorspronkelijke jitter. Eerst alle elf op hun plaats en bijgedraaid; vervolgens alle elf klaar met groeten. De andere elf blijven staan tot ze uit beeld zijn. |
| `262d0/268b0/26cfc/270a8 → 25f64` | `finale/partner`, `finale/chase`, `game/medal_presenter.lua` en de tweede camera | De winnaars volgen elf onzichtbare bewegende doelen. De uitreiker geeft elke ontvanger persoonlijk vrij, en de camera kan die ontvanger volgen. De eerste van twee echte eindseinen zet de beeldfade in gang. |
| `26446/269d4/26b26/26db6 → 2658c` | `finale/exchange` en de derde camera | Elf paar spelers met eigen aankomst, wacht, overgave en shirtpose. Alleen de vijf stofkleuren veranderen in het alternatieve palet; de huidskleur gaat niet mee. De camera rijdt door naar het eindsignaal. |
| `265ba/26608`, `24106/24296` | `content/ending_lens.lua`, `game/celebration_motion.lua` | Q16-punt en vier lensregisters, gesigneerde deling, echte doelspeler of balrecord als cameradoel. De laatste bocht in de ereronde gebruikt het door de voorgaande rechte beweging achtergelaten richtingwoord. |
| `27220..27366`, `27494`, `25db2` | `game/staff_roll.lua`, `content/credits.lua` | De oorspronkelijke D6/D7 worden niet nagebootst als registers. Twee lichtniveaus sturen veld en tekst. Overslaan erft de resterende duur van de lichtstap, de tijdsuitgang begint opnieuw. De aftiteling loopt onafhankelijk door wanneer de veldspelers verdwijnen. |
| `26022/26c02`, `2738c..2741e`, `27f54/280b8` | `video/ending_film.lua`, `dev/tools/film_art.py` en `staff_roll.py` | VRAM-kopie van de actuele tenues, oorspronkelijke 18×2 confettitegels met sinus-rowscroll en de afzonderlijke lineaire blauwe letters. De andere tekstbanken gebruiken niet automatisch diezelfde kleurconversie. |

De paden onder `finale` staan in `actors/celebration/finale.lua`. Elke speler en keeper gebruikt zijn bestaande `celebration`-FSM en Timeline. De poseparen uit `26f64/26fc8` worden in `content/ending_cast.lua` verwerkt tot stapsporen; de duur van een herhaalde pose blijft behouden. De uitreiker en de camera hebben elk hun eigen FSM op de wedstrijd. Bij zwart of voortijdig stoppen beëindigt `end_film` ook lopende animaties.

De controlesommen voor de zichtbare rollen in `tests/ending_film_assert.lua` vergelijken de drie volledige films met de cart vóór de omzetting (`bb3805b7e`), niet met een nieuwe kastopname. De onderbrekingstest stopt tijdens de eerste uitreiking.

**Kosten.** De lens- en spelerprogramma's gebruiken 200 en 510 gemapte ROM-bytes. Elf gedeelde 32×224-stroken met vier bits per texel representeren de verschuivingen van het confettivlak. Inclusief palet en kolomkeuzes: 39.726 ROM-bytes, tien ongeschaalde GPU-rechthoeken per getoond beeld. Geen 27 beeldvullende bitmaps en geen 224 CPU-drawlussen. De film bezit tijdelijk één VRAM-rechthoek van 88×236 16-bitwoorden (41.536 bytes, inclusief shirtpaletten). Bij GAME OVER wordt die vrijgegeven. De composiettegels gebruiken de gewone gedeelde sprite-cache. De werkset groeit niet met de filmlengte. Referentie voor pen/laag/mengsel: MAME [F3-video](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp), met name `get_pf_scroll`, `get_sprite_info` en `scanline_draw`.

## Toetsen tegen de oorspronkelijke kast

Dit zijn gameticks na de trekking; een vblank op de BMSX-display is niet hetzelfde als een tick in de voetbalsimulatie.

| Film | Muziek start | Veld volledig weg | Natuurlijke stop | Actieflank → handmatige stop |
|---|---:|---:|---:|---:|
| Ereronde | 218 | 2559 | 5805 | 2512 → 2584 (tijdens eerste fade) |
| Medailles | 218 | 3689 | 5805 | 3602 → 3667 (vóór eerste fade) |
| Shirtwissel | 222 | 2686 | 5809 | 5172 → 5244 (lange tijd ná het zwart worden) |

De gewone MAME-beker kiest de shirtwissel. Voor de andere twee start de referentie eveneens met een munt, maar de proef zet **alleen voor de trekking** de RNG op 1 of 2. Alle drie de MAME-bekers versnellen de wedstrijden door de klok en score bij het fluitsignaal te zetten. De gasttests starten bovendien met dezelfde veldinvoer. Per film worden op vijf momenten alle 22 XY-paren, alle elf richtingen van de winnaars, de lens en beide scrollwoorden exact vergeleken. Ook de drie natuurlijke en drie handmatige uitgangen zijn op de gast uitgevoerd. Voor de echte betaalde release geldt de aparte, niet-versnelde invoerproef.

**Wat het beeldbewijs wel en niet zegt.** Bij tick 340 zijn voor elk van de drie films alle 10.541 zichtbare PF0-tekstpixels en alle 2.855 zichtbare PF1-confettipixels gelijk aan MAME bij dezelfde RGB555-precisie. Tijdens de eerste fade is de graskleur gecontroleerd midden in een acht-ticksstap (de kopie naar het F3-raster en de BMSX-scanout hebben andere presentatiegrenzen). Na het verdwijnen van het veld, bij `PRESENTED BY`, zijn de volle 320×224 pixels gelijk op alle drie routes. Dit bewijst **niet** dat iedere tussenpresentatie pixelgelijk is. Met name de horizontale onthulling van naamregels (`27d64..27de2`), de kolomgewijze kleurbeweging (`27cc0..27d62`), en veld- en sprite-rasterisatie bij sterke zoom wijken nog af. Vervolg: vergelijk per scanline de PF0-zoom/rowscroll uit de bestaande MAME-opname, naast dezelfde kleuren en dezelfde camera; niet het schrift of de choreografie vervangen door een opgenomen plaatje.

Bij de shirtwissel zijn bovendien alle 22 gewijzigde World-paletrijen gecontroleerd: de vijf stofpennen komen van de tegenpartij, pennen 6..31 blijven van de drager. Op de close-up bij tick 1500 hebben 2.273 van 2.400 herkenbare figuurpixels in BMSX exact dezelfde kleur op dezelfde plaats; voor de afzonderlijke stofkleuren zijn het er 172 van 181. De steekproef sluit kleuren uit die in het veld, de letters of de confetti voorkomen.

## Eén munt op de release

[Meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-07-eindfilms-meting.json) · [reproduceerbare knoppeninvoer](../replays/eindfilms-beker-input.json.gz)

De software-Libretro-core doorloopt met één munt en 3.836 opgenomen knopgebeurtenissen zeven volledige wedstrijden (finale 2–0). Daarna volgen de originele winstkaart met stem, de **medailleceremonie**, GAME OVER en de terugkeer naar de titel; er is geen score-, klok- of RNG-injectie in deze replay. Gebruik voor vroeg of laat overslaan `ending_inputs.py "$W" --paid .../eindfilms-beker-input.json.gz --film 2`. De oorspronkelijke schermafbeeldingen en PCM blijven privaat.

| Native route, tegen het World-geluidsbord | Duur aftitelmuziek | Native stop min World-duur |
|---|---:|---:|
| Hele beker en aftiteling | 94,793 s | +8 ms |
| Vroeg overslaan | 4,180 s | +24 ms |
| Laat overslaan, rond de start van de geluidsfade | 85,228 s | +28 ms |

De drie routes en de normale verliesroute zijn elk gepaard met dezelfde release-invoer met alleen de twee muziekgains op nul. Het gemeten verschil wordt stil ná de filmstop; GAME OVER geeft op alle vier routes 118 inzetten en het echte stemfragment. De eindfilm en muziek kiezen niet meer onafhankelijk een stopmoment. Deze milliseconden zijn **geen** afwijking van zeven gameticks: er wordt op verschillende display- en audiosamplegrenzen gemeten.

Op x86-64 WSL: 1.000 opeenvolgende presentaties tijdens de medailles, gemiddeld **0,907 ms** per `retro_run`, **p99 in de 1-ms-bucket**, **maximum 1,767 ms**, geen budgetoverschrijding of gedropte presentatie. Ongepaceerde software-uitvoer zonder fysieke blit/swap of audiodevice; dit is geen Mini-, browser- of hardwarelatencymeting. Op de geïntegreerde branch zijn daarnaast 38 gerichte gastcases uitgevoerd, inclusief de twee lokale spelers en het recht van de deelnemende speler om over te slaan.

## Herhalen (eigen ROM, niets naar Downloads)

1. Maak de private resources met `dev/tools/prepare_cart.py`, bouw release en debug op de actuele BMSX. Geen engine-, cartlib- of BIOS-pin. Een schone extractie uit de eigen World-ROM gaf voor alle 114 bestanden dezelfde SHA-256 als de resources van de geteste cart. De hash van het volledige manifest staat onder `clean_factory_assets` in de meetstaat. Vanuit de map met gegenereerde bestanden: `(export LC_ALL=C; sha256sum -- *) | sha256sum`.
2. Draai `capture_cup.py --mame "$MAME" --rom-dir "$ROMDIR" --trace-film --out ...` drie keer voor een natuurlijke afloop: respectievelijk met `--ending-seed 1`, `--ending-seed 2` en zonder override. Herhaal met respectievelijk `--skip-credits 2510`, `3600` en `5170`. De fysieke knoppen worden op een latere cabinetpoll gezien.
3. Draai de debug-gasttests `tests/ending_film_assert.lua` en `tests/ending_screen_assert.lua` via de bestaande testhost met `--capture-dir "$SHOTS"`. Op de beeldroute zijn de laatste 64 gameticks vóór iedere aanvraag gewone schermuitvoering; de test schrijft niet naar de framebuffer. `compare_ending_film.py "$ROM" "$SHOTS" --world "$W1" "$W2" "$W3" --manual "$M1" "$M2" "$M3" --json "$RESULT"` vergelijkt de echte zichtbare vlakken en reproduceert de actorwoorden.
4. Zie ook de [geluidstest](aftiteling-muziek.md). De knoptest gebruikt de eigen film van de betaalde invoer als tijdsbasis; niet meer 222 voor iedere film. De live meetbasis staat alleen bij het resultaat.
