# Wat je hoort bij geel en rood — International Cup ’94, World 2.2O

Bij **geel** zet de muziek in zodra de scheidsrechter de overtreding toekent, vóór de fluit. Bij **rood** klinkt het andere nummer pas als de speler na het protest het veld mag verlaten. De route van die speler bepaalt wanneer het nummer stopt. Een korte wandeling kapt het stuk af; bij een lange wandeling begint het niet opnieuw. Daarna gaat de wedstrijd met tien spelers en een echte vrije trap verder.

Zelf proberen: **5** (munt), **1** (Start), kies lid en land. Druk zonder bal vlak vóór een tegenstander opnieuw op **C** voor een greep, in het zicht van de scheidsrechter. Niet iedere sliding is een geziene overtreding. De twee meegeleverde [wedstrijden](../replays/) bevatten alleen knopflanken en fotomomenten, geen spelersposities, beslissingen of geluid.

## Van de World-ROM naar het speelveld

| World-code en waarneming | Wat de cart ermee doet |
|---|---|
| Geel: `1af9c → 1884` geeft 65 aan de geluidskaart. Op de natuurlijke route: fluit op +12 spelticks, stem **FOUL** op +40, **YELLOW CARD** op +166. `1aff2 → 1a58` zet het nummer op +309 stil; nog 30 ticks tot de hervatting. | [Kaartscène](../../game/restart_sequence.lua): de muziek volgt de beslissing, niet de animatie of de lengte van een audiobestand. |
| Rood: het tweede opschrift begint op +124. Op `1b050/5a/64` vraagt de kast drie publieksstrips aan. Na het protest: `1b0f2` stopt strip 2F, `1b102` start 66, +40 klinkt **EXIT**. `1b180/186` beëindigt de spelerstaak en het nummer. In drie volledig waargenomen uitlopen duurde de originele cue 7,261 / 7,448 / 9,993 s. | Dezelfde controller wacht op het sein van de [speler](../../game/card_actors.lua). `24634..24786`: dezelfde streep passeren, al dan niet struikelen; de getekende tussenhoudingen en de remdrempel −1/0/+1 tellen mee. Twee originele startrecords zijn los doorgerekend tot de juiste eind-X én tick, zonder bewegingsspoor in de cart. |
| EN `C158a6/b4`: dirigent en acht instrumentbanen; `C1594a` maakt onderscheid tussen herhalen en eenmalig. FOUL (sequence 09): 114 BPM, 480 pulsen, 89 toetsen. EXIT (0A): 112 BPM, 1.536 pulsen, 333 toetsen. Dit is niet het herhalende selectienummer 03. | [Bouwer](../tools/en_music.py) leest de originele partituur inclusief akkoord, gate, pitchwiel en de B1-modulatie van de bas. [BLua32-speler](../../game/music.lua) geeft elke inzet aan de APU op de sampleklok en stopt uitsluitend zijn eigen slots. |
| `549a/55b6` en dispatch `18be..18ce`: de operatoroptie **CHEERS** bepaalt of voor het commando een bit uit de ROM-tabel op `1862` moet worden getest. Fabrieks-EEPROM: `8d` (WITHOUT); WITH: `9d`. | `prepare_cart.py --cheers without` is de standaard. `--cheers with` laat de extra stadiongeluiden toe, waaronder de drie strips bij rood. Het masker is 22 bytes; het onderdrukt bijvoorbeeld niet de fluit, de stemmen, de muziek of cue 3D. Het verandert de tribunes op het scherm niet. Dit is een bouwoptie; de servicepagina van de kast is niet geport. |

De offline instrumentproef meet de originele oscillatoren per **losse toets**. De klank wordt opgebouwd uit de eigen sample-ROM, met de fysieke [EN-bankaansluiting](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_en.cpp), [ES5505-filters en fase-einden](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp) en de [eerder gemeten stereo-bordrespons](selectiemuziek.md). De afzonderlijke startproef levert precies één getal per partituur: de extra EN-dispatchtijd vóór de eerste toets (490 / 521 APU-samples). Er wordt geen muziek uit een kastopname in de cart gezet.

**Kosten.** Tijdens kaarten zijn er tien stereoslots voor de partituur, twee voor fluit/stem/effect en vier voor het stadion. Alleen waar nodig deelt een gelijktijdig akkoord **op dezelfde oorspronkelijke instrumentbaan** één stereo-inzet; nooit achtereenvolgende noten. FOUL: 69 inzetten, 46 toets-/akkoordvarianten, 881.376 bytes gemapte BADP en 592 bytes partituur. EXIT: 273 inzetten, 131 varianten, 1.757.062 bytes BADP en 1.920 bytes partituur. Geen nieuwe tabel per noot en geen PCM-kopie in gast-RAM. Release-ROM: 17.375.228 bytes. Stock WSL-softwarecore, 3.200 wedstrijdframes na 1.400 opwarmframes: **0,693 ms gemiddeld, p99 in de 1-ms-bak, 2,141 ms maximum**, nul over budget of gedropt. Ongestuurd tempo, geen swap of fysieke luidspreker; niet op een Mini gemeten.

## Onafhankelijke controle

* **Oorspronkelijke kast:** koude betaalde wedstrijden met alleen schakelaars. Voor WITH is uitsluitend de operatorkeuze in de EEPROM aangepast, mét checksum. Geen schrijfacties in het werkgeheugen van de wedstrijd. De [referentiecontrole](../tools/card_music_reference.py) leest de gepubliceerde EN-pakketten en de uitgifteplek van de 68020. Apart zijn beide volledige partituren voorbij E9 gevolgd: 144 / 537 echte ES-inzetten op de verwachte instrumenten, inclusief de drielaagse FOUL-toets. Geen tweede omloop.
* **BMSX-release, geen geïnjecteerde toestand:** twee keer geel en daarna rood, met dezelfde invoer voor beide CHEERS-standen. De lange uitloop doet 273/273 inzetten en een STOP op 11,234 s; de tweede invoerroute doet 219/273 en een STOP op 6,813 s. Alle verwachte APU-inzetten zijn in volgorde, maximaal 19,26 ms verschil op de bemonsterde uitgifteklok. Bij beide routes zijn de 30.312 ondoorzichtige RGB555-pixels van de vijf oorspronkelijke opschriften gelijk. Dat vergelijkt de letters, niet de hele scène.
* **Wat werkelijk uit de core komt:** leg de publieke stereo-uitgang naast de DAC van de kast. Synchroniseer elke scène één keer op dezelfde **gesproken** FOUL of EXIT; pas de muziektijd erna niet aan. Op de lange fabrieksroute liggen de genormaliseerde spectrale correlaties van het stereoverschil met het geïsoleerde origineel op 0,867–0,904 voor geel en 0,840–0,848 voor rood. De controle met 310 ms verschuiving blijft onder 0,10 in absolute waarde. Ook met CHEERS WITH is het nummer herkenbaar boven de onafhankelijke publieksmix. De fluit is apart teruggevonden in de 3–4 kHz-band waarin de geïsoleerde oorspronkelijke fluit 99,4% van zijn energie heeft. Dit is geen bitgelijke totale mix. Een eis van 0,9 voor de **hele** golfvorm van de geïsoleerde fluit of de gesproken FOUL/EXIT tegenover de volle wedstrijdmix wordt niet gehaald; de andere geluiden zijn niet uitgezet.
* **Regressie:** 113 gastscenario’s in 33 suites. Ook vier volledige omlopen van de selectiemuziek, de twee bevestigingen, de vier SDL-hostpoorten en de twee cartspelers (versus, samen en later instappen) opnieuw op de release uitgevoerd. [Meetstaat met opnamesporen, hashes en uitslagen](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-kaartmuziek-meting.json). ROM en opnamen blijven buiten Git.

**De beker is op deze release opnieuw uitgespeeld.** De oude selectiereplay had nog de juiste eerste twee uitslagen, maar niet meer de verwachte landenvlaggen in de HUD op het derde meetmoment. Het oude meetbestand is niet aangepast. De [nieuwe eenmuntreplay](../replays/kaartmuziek-beker-input.json.gz) speelt zeven wedstrijden en wint de finale met de VS tegen Griekenland (7–0). Alle zeven eindstanden zijn van de echte HUD gelezen. Het volledige eindscherm **YOU ARE SUPER HERO** is 71.680/71.680 actieve pixels gelijk aan World; de gesproken uitroep in de core-uitgang correleert over 1,35 s voor 0,9986 met de originele DAC (gain 1,005). Daarna volgen de aftiteling en de titel.

**Vervolg:** het destijds ontbrekende [spelerspaneel](spelerspaneel.md) is afzonderlijk teruggevonden, overgezet en gemeten bij gele én rode kaarten en gewone doelpunten. Deze vergelijking betreft betaalde wedstrijden; hij bewijst niet de geluidskeuzes in attractmodus of de muziek en coachreacties van andere scènes.

## Herhalen

Vanaf de repo-root met `PY` (Python met NumPy en Pillow), `MAME`, de eigen `ROMS`-directory en een nieuwe werkmap. Voor een verpakte MAME zo nodig de bijbehorende bibliotheken op `LD_LIBRARY_PATH`.

```sh
T=carts/2026; S="$PWD/$T/dev/tools"; W="$PWD/.bmsx/intcup94/herhaal-kaarten"
export SDL_AUDIODRIVER=dummy SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software QT_QPA_PLATFORM=offscreen
mkdir -p "$W"
npm run test:exec -- "$PY" "$S/capture_discipline.py" --wav --mame "$MAME" --rom-dir "$ROMS" --out "$W/factory"
npm run test:exec -- "$PY" "$S/capture_discipline.py" --wav --mame "$MAME" --rom-dir "$ROMS" --out "$W/cheers" \
  --cheers-with "$W/factory/intcup94/eeprom"
for cue in 65 66 03 4d 22; do
  d="$W/note$cue"; mkdir -p "$d"
  npm run test:exec -- env IC94_OUT="$d" IC94_COMMANDS="$cue" IC94_END_FRAME=1910 "$MAME" intcup94 \
    -rompath "$ROMS" -video none -sound sdl -wavwrite "$d/original.wav" -nothrottle -nosleep -frameskip 0 \
    -skip_gameinfo -noplugins -autoboot_delay 0 -autoboot_script "$S/probe_sound.lua" \
    -cfg_directory "$d" -nvram_directory "$d" -inipath "$d" -seconds_to_run 40 || exit 1
done
npm run test:exec -- "$PY" "$S/card_music_reference.py" "$ROMS/intcup94.zip" "$W/note65" "$W/note66" "$W/factory" "$W/cheers"

host=(dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software
      --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off)
for cheers in without with; do
  world=factory; [ "$cheers" = with ] && world=cheers
  "$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip" --mame "$MAME" --cheers "$cheers"
  npm run build:cart -- carts/2026 || exit 1
  for route in kaartmuziek kaartmuziek-kort; do
    d="$W/$cheers-$route"; mkdir -p "$d"
    gzip -dc "$T/dev/replays/$route-input.json.gz" >"$d/input.json"
    npm run test:exec -- env IC94_PCM="$d/output.raw" gdb -batch -x "$S/libretro_pcm.gdb" \
      --args "${host[@]}" --input-timeline "$d/input.json" || exit 1
    npm run test:exec -- env IC94_BUS="$d/commands.csv" gdb -batch -x "$S/menu_bus.gdb" \
      --args "${host[@]}" --input-timeline "$d/input.json" || exit 1
    ending=complete; [ "$route" = kaartmuziek-kort ] && ending=interrupted
    npm run test:exec -- "$PY" "$S/compare_card_music.py" "$W/$world" "$d/output.raw" "$d/commands.csv" \
      "$W/note03" "$W/note4d" "$W/note65" "$W/note66" "$W/note22" --red-ending "$ending" || exit 1
    npm run test:exec -- "$PY" "$S/discipline_pixels.py" "$ROMS/intcup94.zip" "$W/$world" "$d" || exit 1
  done
done
```

Voor de complete beker: gebruik de fabrieksbuild, pak `kaartmuziek-beker-input.json.gz` uit als hosttimeline en volg [de procedure voor de bekeruitgang](selectiemuziek.md). De nieuwe PCM-grenzen zijn `frame_72986.png` tot `frame_73224.png`; gebruik `cup_pixels.py --route kaartmuziek`; zie de [nieuwe meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-kaartmuziek-meting.json).
