# Kaarten, vrije trappen en de stem na de zevende winst

**Reguliere strafschoppen en betaalde PK GAME:** [originele muziek, eindfluit en wat er na de laatste trap gebeurt](strafschopmuziek.md).

**Nieuwste kaartproef:** [de twee partituren, fluit in de wedstrijdmix en het uitlopen na rood](kaartmuziek.md).

**Nieuwe uitvoering:** [knockdowns, het fluitsignaal en goals uit een pass](contact-en-pass.md).

**Vervolgmeting:** de [Super Shoot en Hyper Shoot](superschot.md) zijn inmiddels via de fabrieksinstelling speelbaar. Het betaalde WITH-menu hieronder is nog alleen op de originele kast aangetoond.

**International Cup ’94, World 2.2O.** In de releasecart kan een speler nu een tegenstander vastpakken, gezien worden, een kaart krijgen en het spel met één speler minder hervatten. Bij een overtreding in het eigen strafschopgebied krijgt de tegenstander één strafschop. Het speciale schot is in de originele kast gereproduceerd, **nog niet** in de cart. De achtergrondmuziek is ook nog open. De twee spellen of hun adressen zijn nergens verwisseld.

## Zelf spelen

**5 → 1** start een betaalde wedstrijd. Loop **zonder bal** tot vlak bij een tegenstander, kijk naar hem en druk opnieuw op de **tweede actieknop** (standaard **C** op het toetsenbord). Een gewone sliding is niet vanzelf een kaart. De official moet het contact op zijn kant van het veld, binnen bereik en vóór zich zien. Bij de geteste route krijgen *verschillende* spelers geel; de derde bestrafte overtreding van dezelfde controller levert rood op. Bij een eigen vrije trap richt je met de stick en trapt met een van de twee actieknoppen. De aparte krachtmeter, vlucht en doelman horen bij de strafschop, niet bij iedere vrije trap.

## Van originele instructies naar uitvoerbaar gedrag

| World-code | Eigenaar in de cart | Wat is gecontroleerd? |
|---|---|---|
| `a3de → bece → b490`, `c442..c54a` | `game/field_task`, `game/grapple`, `video/pitch` | De B-flank onderzoekt tien tegenspelers, niet alleen het laatst gepubliceerde doelwit. Twee tenues op één anker tijdens de greep; bij loslaten en neerkomen twee afzonderlijke kansen om het contact te zien. |
| `2071a..2086c`, `1aec0/1af34` | `game/referee`, `game/card_scene`, `game/card_actors` | Scherm- en veldbereik, kijkrichting en bezette scheidsrechter; het midden van de twee spelers bepaalt de plek. De actorteller en de controllerteller zijn afzonderlijk. Rood wordt beslist op teller 3/6/9 zolang de ploeg minder dan vier veldverwijderingen heeft. Protest, kaart omhoog, uitlopen en aanpassing van de bezetting horen bij dezelfde onderbreking. |
| `d0c6` | `game/card_scene`, selectie, formatie en presentatie | De weggestuurde speler tekent en speelt niet meer mee. De eerste twee slots houden hun aftraptaken: zo nodig neemt een andere veldspeler het slot over. |
| `17d1e..17e9a`, `75b8/75fa`, `17e9e..18196` | `game/free_kick`, `game/formation`, `video/camera` | De nemer op de toegekende plek; de keuze vergelijkt het hoge woord van de kwadratische afstand van negen kandidaten. Dicht bij het doel staan er vier of vijf spelers in de muur, met afwisselende posities rond het midden tussen bal en doel. De spelklok staat stil. De camera verlaat de kaartclose-up en kijkt van hoger op het veld. In de eerste originele proef: lenswoorden `40/98/158` bij de geplaatste bal; **geen** permanente loodrechte projectie van het gewone spel. |
| `17da2..17dd2`, `17e80 → 2c938`, `18702`, `1914a..193aa` | `game/discipline`, `game/penalties`, `video/penalties` | In het strafschopgebied van de verdedigende ploeg: één bal, geen extra credit, geen rij shootoutvakjes. Na een doelpunt aftrap voor de tegenpartij, anders komt de bal bij de verdedigende keeper. De betaalde serie na een gelijkspel blijft een andere spelroute. |
| `233bc/23b70`, `1884/1898` | `dev/tools/score_art.py`, `video/scoreboard`, `game/sound` | Opschriften zijn oorspronkelijke PF-letters; YELLOW / CARD heeft twee verschillende oorsprongen. De vijf stemmen zijn vijf afzonderlijke instrumenten uit de World-ROM. |
| `20092..200bc` | `game/full_time`, `video/result_card`, `game/sound` | Zevende winst, 128 originele ticks tot commando `49`. Dit zat al in de cart; nu ook **na zeven werkelijk gespeelde wedstrijden** als beeld én als PCM aan de uitgang gecontroleerd. |

## Twee onafhankelijke uitvoeringen

- **Originele kast:** met een koude start en alleen fysieke schakelaars: geel bij teller 1 en 2, rood bij 3, vervolgens geel/geel/rood bij 4/5/6. De eerste drie overtreders zijn drie verschillende records. Bij de eerste vrije trap staat de bal op `033a/0b71`. Voor een tweede, uitdrukkelijk **gecontroleerde** vergelijking verandert de debugger alleen de al toegekende plek naar `1500/0e00`. De ROM kiest dan zelf de eenmalige strafschop; de score wordt 0–1 en de aftrap volgt.
- **BMSX:** 79 scenario’s (25 cartsuites), waaronder de natuurlijke kaartketen en gecontroleerde strafschoppen met een goal en een misser. Twee afzonderlijke inputreplays starten koud op de gewone WSL-Libretro-release, zonder gastgeheugen te wijzigen. Eén eindigt na de vrije trap met tien spelers. De andere gebruikt één munt en wint alle zeven duels. `cup_pixels.py` leest vlaggen en beide eindscores uit de gepresenteerde HUD; het kampioensbeeld klopt op **71.680/71.680** actieve RGB555-pixels.
- **Opschriften:** de 30.312 **ondoorzichtige** pixels van FOUL, YELLOW CARD, RED CARD, FREE KICK en EXIT komen allemaal overeen tussen de gepresenteerde releaseframe en MAME. Dit is geen vergelijking van twee volledige speelsituaties. Bij geel toont de F3 onder de grote letters ook land/rugnummer, naam, individuele score en aantal overtredingen (`2a148/2a2aa`); **die kleine spelerskaart ontbreekt nog**. Niet vervangen door hosttekst.
- **Stem:** sample-ROM `D49-04.38` noemt instrument 28 in de tweede directory letterlijk `SUPER HERO`. Het gemeten fragment is 2,00 s vanaf 50 ms na de aanzet, geen vergelijking met de door de cart zelf gegenereerde WAV. Genormaliseerde correlatie met de originele MAME-DAC: **0,9989**, gain 1,006. De vijf aankondigingen tijdens de wedstrijd zijn op dezelfde manier over 420 ms teruggevonden: FOUL 0,9471, FREE KICK 0,9991, YELLOW CARD 0,9996, RED CARD 0,9990, EXIT 0,9983. De aparte probe observeert de publieke core-callback vóór de SDL-wachtrij; de luidspreker en de totale mix zijn hiermee niet getest.
- **Kosten:** de release is 10.974.204 bytes. De 32.034 unieke 16×16-tegels blijven in cart-ROM; bestaande vier cachepagina’s van 64 KiB, niet de hele atlas, blijven in VRAM. Voor de twee kleurvarianten van de official komen er 256 bytes VRAM bij. Geen nieuwe per-tick scan voor een speler die géén greep uitvoert; de uitgebreide tegenstanderscan gebeurt op de knopflank. Er is geen nieuwe Mini- of browsertijdmeting gedaan.

Alle runs, hashes, oorspronkelijke events, frames en PCM-vensters staan in [de meting](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-kaarten-meting.json). Dit zijn geen BMSX-afhankelijkheden. Er staan geen ROMs, screenshots, stemmen of muziek in Git.

## Afbakening en hervatpunten

1. **SUPER SHOOT:** de World-ROM heeft een echte operatoroptie `SPECIAL MENU` (`516e → 5480`). De fabriekstoestand is `WITHOUT` (`4114a1=8d`); de C-knop met richting is dan een staminaburst (`9e34`). Met `WITH` (`85`) gebeurt iets anders. De meegeleverde fysieke **arcade**-invoer opent het menu, kiest rij 5 met vijf eenheden en drukt op de derde knop. Een eerste poging levert geen schot op en kost niets. Op de geslaagde poging komt de pass van `40f568`, het saldo gaat **5 → 1**, de ontvanger is `40f768`; daarna volgen de vergrote speciale animatie, bal en keeper. De vier visuele fasen en het menu zijn reproduceerbaar via `capture_super.py`, **niet** via een BMSX-knop. Volgende portgrens: kabinetinvoer/C én eenheden → menutabellen `2dcaa/2e1d2` → `d3d4/d262` → animatie van ontvanger en bal `108d0/10af0/10b7c` → keeper `12ec2`. Ook andere uitkomsten, de twee SUPER-varianten en de aparte HYPER-keuze zijn te onderzoeken. Geen gewone trap met een vermenigvuldigde snelheid als vervanging. Zie ook het [kastboekje van Taito](https://manualzz.com/doc/4558623/taito-international-cup-94-arcade-game-instruction-manual); de meting hierboven komt uit de World-ROM zelf.
2. **Muziek:** `53` (sequence 3), `65` (sequence 9, geel) en `66` (sequence 10, rood) zijn géén korte spraaksamples. De geïsoleerde `53` start met acht hardwarestemmen, `65` met vijf; pitch, volume, filters en loops zijn per stem onafhankelijk. Onderzoek de originele `D78-08.32/D78-09.33`-sound-CPU: `16028` wijst naar de directory op `c20000`. Pas die score- en instrumentbesturing inclusief start/stop, stemtoewijzing en looping toe en vergelijk de resulterende **mix** aan de uitgang. Het nu werkende `49` bewijst die muziek niet. Hardwarebronnen voor deze scheiding: [Taito EN-bankselectie](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_en.cpp) en [ES5505-lussen en filters](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp).
3. **Overtredingen en presentatie:** bewezen in open spel is de greep, niet dat iedere AI-overtreding, blessure, scheidsrechterreactie of coachscène klaar is. Naast `c450/c53e` roept de World-ROM de official ook aan op `c0ee/c198/c2f2/c376/c3fc/c5bc`; traceer de individuele aanlopen vóór hergebruik. Controleer dan de kleine spelerskaart tegen de World-roster en FIX-kleuren, de overige camerastanden en de interactie met de volledige geluidsmix. Historische stadion- en netmetingen staan in [stadion.md](stadion.md).

## Opnieuw uitvoeren

Vanaf de repo-root; `PY` is de project-Python met NumPy en Pillow, `MAME` de uitvoerbare MAME, `ROMS` de eigen directory met de World-ROM, `O` een lege werkmap. Voor headless MAME met Qt: `QT_QPA_PLATFORM=offscreen SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy`; gebruik zo nodig de library path van de eigen installatie.

```sh
T=carts/2026; S=$T/dev/tools; mkdir -p "$O/field" "$O/cup" "$O/voice49"
"$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
npm run test:exec -- "$PY" "$S/capture_discipline.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/f3"
npm run test:exec -- "$PY" "$S/capture_discipline.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/box" --in-box
npm run test:exec -- "$PY" "$S/capture_super.py" --mame "$MAME" --rom-dir "$ROMS" \
  --factory-nvram "$O/f3/intcup94/eeprom" --out "$O/super"
for file in "$T"/tests/*_assert.lua; do
  n=$(basename "$file" _assert.lua)
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "$file" \
    --capture-dir "$O/guest-$n" 2026 || exit 1
done
gzip -dc "$T/dev/replays/discipline-field-input.json.gz" > "$O/field/input.json"
gzip -dc "$T/dev/replays/discipline-cup-input.json.gz" > "$O/cup/input.json"
H=(dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software
   --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off)
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software "${H[@]}" --input-timeline "$O/field/input.json"
npm run test:exec -- "$PY" "$S/discipline_pixels.py" "$ROMS/intcup94.zip" "$O/f3" "$O/field"
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software IC94_PCM="$O/cup/output.raw" \
  IC94_PCM_START_CAPTURE=frame_89859.png IC94_PCM_STOP_CAPTURE=frame_90780.png \
  gdb -batch -x "$S/libretro_pcm.gdb" --args "${H[@]}" --input-timeline "$O/cup/input.json"
npm run test:exec -- "$PY" "$S/capture_cup.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/f3-cup"
npm run test:exec -- "$PY" "$S/cup_pixels.py" "$O/f3-cup" "$O/guest-cup_screen" \
  --route kaarten --replay "$O/cup/screenshots"
npm run test:exec -- env SDL_AUDIODRIVER=dummy IC94_OUT="$O/voice49" IC94_COMMANDS=49 "$MAME" intcup94 \
  -rompath "$ROMS" -inipath "$O/voice49" -cfg_directory "$O/voice49" -nvram_directory "$O/voice49" \
  -video none -sound sdl -wavwrite "$O/voice49/original.wav" -nothrottle -nosleep -frameskip 0 \
  -skip_gameinfo -noplugins -autoboot_delay 0 -autoboot_script "$S/probe_sound.lua"
npm run test:exec -- "$PY" "$S/compare_audio.py" "$O/voice49" "$O/cup/output.raw" 0x49 --after-attack .05 --duration 2
```
