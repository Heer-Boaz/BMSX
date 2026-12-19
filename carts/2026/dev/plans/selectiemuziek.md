# De muziek na de munt: World 53

**Vervolg:** [World 65/66: de eigen muziek bij geel en bij het uitlopen na rood](kaartmuziek.md). Daar staat ook de nieuwe stemverdeling tijdens een kaart.

International Cup ’94 speelt de **originele partituur** op de betaalde startpagina, tijdens MEMBER SELECT en tijdens TEAM SELECT. Een tweede munt of Start begint het stuk niet opnieuw. Bij de exitzoom klinkt de muziek uit; pas bij de veldentree worden de veertien muziekstemmen vrijgegeven. De koude titel houdt zijn eigen klank. Er is geen lied of spelopname in de cartridge gezet.

| World-bron | Vertaling | Onafhankelijke controle |
|---|---|---|
| `1b4a2/1b4aa → 1884`; descriptor `07fe6b: 00 03 67` | `game/cabinet.lua`: betaald beginnen, niet opnieuw bij bevestigen. | Fysieke munt op de F3: in frame 1066 verschijnen de werkelijke ringpakketten `81 03` en `86 03 67`. |
| EN `C158b4/C158a6` (conductor en lanes); `C1475e/C14884` (delta **na** event); `C148b2..C148e0` (velocity én tien gatebits); B0-pitchwiel | `en_score.py` / `selection_music.py`: 96 pulsen per kwartnoot, 166 BPM, conductor van 3.072 pulsen. 418 zelfstandige toetsen per omloop, over zeven strips. | Vier omlopen met normale kastinputs: alle **2.520** ES-inzetten naar instrument uitgesplitst; geen extra of ontbrekende inzet. |
| EN patch/layer-dispatch `C16f80..C17964`, drumroute `C192ee`, hardware-key-on `C1781a` | `en_instrument.lua` / `es_instrument.c`: per losse toets oorspronkelijke samplebank, één of twee oscillatoren per toets, FC, omgekeerde/heen-en-weerlussen, vier filterpolen, links/rechtsvolume en loslaten. | Dezelfde zeven presets zijn op de **ongewijzigde** World-uitvoering teruggevonden op hun ES-aanvaladres. De twee pitchwielstrips schakelen hun oscillatoren werkelijk uit binnen het gebruikte releasevenster (maximaal 95 extra scorepulsen gemeten). |
| ES-kanaaladres → [F3-geluidsbord](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_en.cpp) → [ES5510-pump](https://github.com/mamedev/mame/blob/master/src/devices/sound/esqpump.cpp) | `en_mix_impulse.lua` en `en_board_mix.py`: meet de stereorespons op één **synthetisch sample**, positief en negatief, voor elk van de acht fysieke ingangen. Pas die respons per instrument toe. [ES5505-filters, fase en luseinden](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp). | De droge implementatie haalde maar **16–19%** van het oorspronkelijke verschil tussen L en R, ondanks een bijna juist totaalniveau. Na de bordmix is dat **100–105%** in dezelfde vijf vensters. |
| `1b8c2 → 97`: `89 03 67 00 33 00`; `1b96a → 1a58`: stop 53 | `game/selection_music.lua`: stuur de gain van bestaande **en nieuwe** stemmen met de originele mastercurve; stop daarna alleen de muziek. | Kast: fade in frame 3963, STOP in 4057. Core: 14 STOPs bij veldentree; de twee effectstemmen worden niet afgesneden. |

**Wat de bouwer en de gast elk doen.** Alleen bij het maken van de privéassets: start de EN-firmware, parkeer de spel-CPU, vervang de partituur door precies één testtoets en lees de oscillatorbesturing. De samples komen uit de eigen ROM. De aparte impulsproef laat alleen een kunstmatige impuls door de geladen effectenprocessor gaan; er komt geen muziek, spelbeeld of DAC-opname van een scène in de bouw terecht. De normale BMSX-bouwer codeert de 128 herbruikbare toetsvarianten in één willekeurig adresseerbare stereo-BADP-bank in **instrumentvolgorde**, niet in afspeelvolgorde.

In de gast stuurt de APU-sampleklok de inzetten en de herhaling. De startpositie en de eindgrens van elke stem zijn hardware-registers. De korte stilte vóór iedere toets laat BLua32 de inzet vóór zijn deadline programmeren; de eerstvolgende VBlank hoeft de aanslag niet af te hakken. De veertien fysieke slots kunnen bij de lusgrens van rol wisselen zonder de vorige uitklank af te kappen. Bij volle bezetting kiest de bouwer een reeds **losgelaten** toets op basis van zijn resterende piekniveau; hij steelt geen ingedrukte toets. Twee slots blijven beschikbaar voor munt en selectiepiep. Op het veld blijft de oude verdeling gelden: twaalf effectstemmen en vier tribunes.

**Ruimte en uitvoering.** 1.986.661 bytes gemapte BADP (1.909.953 stereo-sampleframes bij 29.761 Hz); 2.716 bytes voor de partituur, instrumentgrenzen, slots en fade. Geen PCM in guest-RAM, geen DMA tijdens het afspelen. Eén brondescriptor en drie vaste tabellen van veertien slots; geen nieuwe Lua-tabel per noot of per herhaling. Op de WSL-softwarecore: 2.260 betaalde menuframes, gemiddeld **0,738 ms**, p99 in de 1-ms-bak, maximum **1,451 ms**, nul boven het framebudget. Zonder pacing, vensterswap of realtime audio-uitgang; niet gemeten op een SNES Mini.

**Resultaat.** Zie de [meetstaat met hashes, klokken, uitvoer en uitslagen](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-selectiemuziek-meting.json). Eén synchronisatiepunt op de **munt**, geen rek of hersynchronisatie op het lied. In vijf gescheiden vensters tot 43 seconden na de eerste inzet ligt de spectrale correlatie tussen 0,839 en 0,896; het niveau per kanaal is 0,949–1,019× dat van MAME. De bewust 370 ms verschoven controle blijft onder 0,15. Dit zijn géén bitgelijke PCM-samples. De stock core stuurt in een gewone selectieroute **1.784** stereo-inzetten in de juiste volgorde: vier volledige omlopen plus 112 toetsen. Lid- en landbevestiging zijn óók in de hoorbare mix aangetoond (correlatie 0,9846 en 0,9934 met de originele 2A; een tweede native run zonder de twee bevestigingen is de controle).

Alle **112 cartscenario’s** zijn geslaagd. Twee SDL-spelers bereiken zowel tegenovergestelde landen als dezelfde ploeg; ook de derde en vierde virtuele pad blijven aangesloten op de ongewijzigde Custom Host. Het ledenbord, het vlaggenbord en beide veldportretten zijn opnieuw vergeleken. Een [gewone eenmuntreplay](../replays/selectiemuziek-beker-input.json.gz) speelt alle **zeven** wedstrijden, toont het originele kampioensbeeld (71.680/71.680 RGB555-pixels), laat de gesproken **YOU ARE SUPER HERO** horen en gaat door naar aftiteling en titel. De elf schermverzoeken zijn geen schrijfacties in het spel. De eerdere landkeuzereplay blijft bewaard als historische invoer; fysieke framegetallen zijn geen compatibiliteitsbelofte tussen twee builds.

**Nog open.** De port is geen cyclusgetrouwe tweede EN-CPU. De World-processor verdeelt gelijktijdige aanslagen over echte instructietijd (in deze meting maximaal 30,88 ms later dan de partituur); de APU volgt het muziekrooster. De bemonsterde lineaire effectenrespons is geen live, continu gemoduleerd ES5510-programma en de 14-stemmige uitklanktoewijzing is niet die van de 32 originele oscillatoren. De selectieproef bewijst **niet** de overige nummers. Volgende ingang: speel op de World-kast een gele en een rode kaart uit; volg daar de start/stop, instrumenten en overgangen van **65/66** en vergelijk met de echte veldcontroller, niet met een losse opname als achtergrond. Ook de eerder genoteerde ontbrekende details van 96 en de veldentree blijven open.

## Opnieuw uitvoeren

`PY` is de Python-omgeving met NumPy en Pillow. Geef `MAME` als uitvoerbaar bestand in PATH of als absoluut pad op; de assetbouwer heeft ook een host-C-compiler nodig. Deze gereedschappen zijn **niet** nodig om de gemaakte ROM af te spelen. BMSX, BIOS en cartlib blijven de actuele repository volgen.

```sh
T=carts/2026; S="$PWD/$T/dev/tools"; W="$PWD/.bmsx/intcup94/herhaal-muziek"
mkdir -p "$W"/{world,cue2a,play,control,cup}
"$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip" --mame "$MAME"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug

export SDL_AUDIODRIVER=dummy SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software QT_QPA_PLATFORM=offscreen
for test in world cue2a; do
  (export IC94_OUT="$W/$test"
   if [ "$test" = world ]; then export IC94_PAID=1; else unset IC94_PAID; export IC94_COMMANDS=2a; fi
   npm run test:exec -- "$MAME" intcup94 -rompath "$ROMS" -video none -sound sdl -wavwrite "$IC94_OUT/original.wav" \
     -nothrottle -nosleep -frameskip 0 -skip_gameinfo -noplugins -autoboot_delay 0 -autoboot_script "$S/probe_sound.lua" \
     -cfg_directory "$IC94_OUT" -nvram_directory "$IC94_OUT" -inipath "$IC94_OUT" -seconds_to_run 80) || exit 1
done
npm run test:exec -- "$PY" "$S/source_music_onsets.py" "$ROMS/intcup94.zip" "$W/world"
gzip -dc "$T/dev/replays/selectiemuziek-input.json.gz" >"$W/play/input.json"
"$PY" -c 'import json,sys; print(json.dumps([r for r in json.load(open(sys.argv[1])) if r.get("event",{}).get("code") not in ("KeyX","KeyC")]))' \
  "$W/play/input.json" >"$W/control/input.json"
host=(dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software --video sdl
      --hidden-window --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off)
for route in play control; do
  npm run test:exec -- env IC94_PCM="$W/$route/output.raw" gdb -batch -x "$S/libretro_pcm.gdb" \
    --args "${host[@]}" --input-timeline "$W/$route/input.json" || exit 1
done
npm run test:exec -- env IC94_BUS="$W/play/commands.csv" gdb -batch -x "$S/menu_bus.gdb" \
  --args "${host[@]}" --input-timeline "$W/play/input.json"
npm run test:exec -- "$PY" "$S/compare_selection_music.py" "$W/world" "$W/play/output.raw" "$W/control/output.raw" \
  "$W/play/commands.csv" "$W/cue2a"
gzip -dc "$T/dev/replays/selectiemuziek-beker-input.json.gz" >"$W/cup/input.json"
npm run test:exec -- env IC94_PCM="$W/cup/output.raw" IC94_PCM_START_CAPTURE=frame_70089.png \
  IC94_PCM_STOP_CAPTURE=frame_70327.png gdb -batch -x "$S/libretro_pcm.gdb" \
  --args "${host[@]}" --input-timeline "$W/cup/input.json"
```

De zeven eindfluiten en prent zijn reproduceerbaar met `cup_pixels.py` uit [de landkeuzeproef](landkeuze.md): gebruik `--route selectiemuziek`, bij `--replay` de nieuwe `cup/screenshots`. Voor de stem gebruikt `compare_audio.py` de afzonderlijke oorspronkelijke 49-probe, `--attack-clock frame --after-attack .05 --duration 1.35`. De korte MAME- en GDB-opnamen blijven privé.
