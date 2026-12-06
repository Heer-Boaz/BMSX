# Twee spelers in International Cup ’94, vier poorten in de Custom Host

**Zo speel je:** iedere speler gebruikt een credit. Speler 2 kan ook na de aftrap instappen: druk op de eigen Start, kies een speler met het stuurkruis en bevestig met A of B. Kies daarna één van de twee vlaggen en bevestig opnieuw. Dezelfde ploeg betekent coöp tegen de computer; verschillende ploegen betekenen een onderlinge wedstrijd. De klok en de bal lopen door tijdens de keuze. Speler 2 mag ook als eerste starten.

| | Richting | Schot / sliding | Pass / duel | Munt | Start |
|---|---|---|---|---|---|
| Beide gamepads (ieder op de eigen poort) | D-pad | A | B | RB | Start |
| Toetsenbord, speler 1 | pijltjes | X | C | 5 | 1 |
| Toetsenbord, speler 2 | WASD | F | G | 6 | 2 |

De cart gebruikt twee van de vier hostpoorten. Er is geen vierpersoonsvariant van het spel toegevoegd. Bij een koude start gebruikt de cart nog de verkorte route naar de eerste wedstrijd: de grote arcade-landenkeuze vóór de aftrap is **niet** overgezet. De speler die instapt kiest in de wedstrijd uit acht spelers en de twee landen die daadwerkelijk op het veld staan. De twee nieuwe routes zijn op WSL gespeeld; niet elk meerpersoonstoernooi of elke uitslagscène is tegen de kast uitgespeeld.

## Wat de World-ROM beslist

De invoerproef [capture_multiplayer.lua](../tools/capture_multiplayer.lua) start de originele World 2.2O-kast in MAME en bedient de munt-, start-, richting- en actiecontacten. De gewone routes schrijven geen spelgeheugen. Alleen de eindfluitproeven verkorten de wedstrijd door één keer stand en klok te zetten; betalen en hervatten gaan ook daar via de schakelaars. DIP-woord bij de meting: `ff8d`.

| 68020 (hex) | Betekenis en eigenaar in de cart | Waarneming |
|---|---|---|
| `d4ea..d7ac, d92a, da12` | `game/controls.lua, relations.lua`: een kastpositie bezit een vaste aanvoerder (+08) en bedient een wisselende veldspeler (+18); de tweede joystick mag die speler niet overnemen. | Verschillende landen: op frame 3420 twee aanvoerders op verschillende ploegen. Zelfde land: twee aanvoerders op één ploeg, met twee verschillende bestuurde veldspelers. Zie de vier oorspronkelijke RAM-adressen per proef in het meetbestand. |
| `1e4ea..1e6d4, 1f514, 1f53e, 1f5a2` | `controls.lua, cabinet.lua, full_time.lua`: Start per poort, gedeelde credits, lidkeuze en twee vlaggen tijdens het spel. Een instapper voegt op de standaardkast 90 wedstrijdseconden toe. | Speler 2 is op frame 3120 afwezig; na Start op 3150 zijn op 3420 twee mensen thuis actief. Bij betaald verlengen van een 0–1-onderlinge wedstrijd met alleen Start 2 blijft op 3960 alleen speler 2 over, met dezelfde stand en 1:30. |
| `1e6fc..1e736, 1e7de, 13ad2, 13f50, 14190` | `team_colors.py, field_hud.py, video/indexed.lua`: dezelfde gekozen voetballer krijgt bij de tweede bezetting een andere kleur; het portret rechts is gespiegeld. | Zelfde lid op dezelfde ploeg: het binnenste portretvenster van iedere speler komt op de gewone WSL-host op **805/805 pixels** overeen met de originele kast, in vijfbit-RGB. Dit vergelijkt twee portretten, niet het hele veld. |
| `17024, 1af34, 2d368..2d45a` | `game/score.lua, discipline.lua, penalties.lua`: persoonlijke doelpunten/straffen en poortkeuze voor nemen en duiken. Een losgelaten bal onthoudt wie de pass of het schot gaf. | Gerichte cartproeven wisselen de bestuurde speler tussen schot en doelpunt en bedienen bij strafschoppen de nemer en keeper met afzonderlijke knoppen. |

**Werkruimte:** twee permanente inputcontexten, twee veldbestuurders en een gedeeld schakelaarwoord per sample. De portretbank bevat 512 bytes animatie-index plus 122.880 bytes geïndexeerde poses in gemapte ROM. Alleen bij een andere pose wordt 1.536 bytes voor die speler naar de bestaande HUD-pagina overgebracht. De land- en lidkleurstroken staan apart in `ic_colors` (57.460 bytes); er is geen atlas per combinatie en geen extra VRAM-pagina.

## De vier hostpoorten

De Libretro-core meldt vier RetroPads; de Custom Host koppelt ze alle vier aan. Bij SDL blijft een apparaat bij zijn poort op basis van zijn instance-ID, niet zijn veranderlijke lijstindex. Bij evdev krijgen de twee genummerde Clover-aansluitingen bij gezamenlijke detectie eerst hun eigen plaatsen; overige joypads krijgen een vrije poort. Een losgekoppelde controller maakt alleen die poort vrij. Het toetsenbord claimt geen gamepadpoort. Er verandert niets aan de vier ruwe ICU-slots of aan het muisprotocol. Implementatiereferenties: [SDL: openen en verwijderen van controllers](https://github.com/libsdl-org/SDL/blob/SDL2/test/testgamecontroller.c), [RetroArch: udev-joypads](https://github.com/libretro/RetroArch/blob/master/input/drivers_joypad/udev_joypad.c) en [MAME: de F3-kastschakelaars](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp).

* **Cart:** 102 geslaagde scenario’s in 30 bestanden, waarvan acht nieuwe. Onder meer gelijktijdige starts, instappen aan beide kanten, coöp zonder dezelfde veldspeler te besturen, doelpunttoeschrijving, verlengen, strafschoppen en twee afzonderlijke toetsensets.
* **Host en core:** de SDL-test start met één virtuele pad, steekt er drie bij, drukt op vier verschillende knoppen, verwijdert de tweede, vervangt hem en verliest en herwint vensterfocus. De evdev-test voedt afzonderlijke gebeurtenisstromen en controleert onder meer twee Clover- en twee gelijknamige USB-pads en het toetsenbord. De afzonderlijke core-invoertest is eveneens geslaagd.
* **Van pad tot beeld:** gewone releasecart + WSL-host/core, zowel versus als coöp. [De externe driver](../tools/two_sdl_pads.c) bedient uitsluitend virtuele SDL-schakelaars. P3 en P4 houden tijdens het bewegen van P1 en P2 eigen knoppen ingedrukt. De hosttijdlijn vraagt alleen screenshots aan; niets schrijft of leest wedstrijdstate.
* **Mini:** ARMhf-host gebouwd, dynamische afhankelijkheden tegen de doel-rootfs gecontroleerd en de CLI met de ARM-lader gestart. Geen speelsessie met vier fysieke controllers of meting van de frametijd op een echte Mini.

[Meetbestand: bronstanden, artefacten, originele veldrecords en beeldproeven](2026-12-06-twee-spelers-meting.json). Commits identificeren metingen, geen vereiste engineversie.

## Opnieuw uitvoeren

Vanaf de repo-root met de eigen ROM, een werkende MAME-omgeving en Python met Pillow. Gebruik een nieuwe uitvoermap per koude MAME-start en per WSL-route.

```sh
T=carts/intcup94; S="$PWD/$T/_ignore/tools"; O="$PWD/.bmsx/intcup94/eigen-twee"
mkdir -p "$O/f3" "$O/coop" "$O/versus"
python3 "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:toolchain:cart -- intcup94
npm run build:toolchain:cart -- intcup94 --debug
npm run build:product:node-headless-tooling -- --debug
npm run build:product:libretro-wsl
npm run build:libretro-host-wsl:debug
for n in two_ports two_keyboard; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
    --test "$T/tests/${n}_assert.lua" --capture-dir "$O/$n" intcup94 || exit 1
done
cmake --build build-libretro-host-wsl --target bmsx_libretro_host_input_devices_tests bmsx_libretro_host_sdl_ports_tests
npm run test:exec -- ctest --test-dir build-libretro-host-wsl -R '^bmsx_libretro_host_(input_devices|sdl_ports)_tests$' --output-on-failure

npm run test:exec -- env IC94_MULTI_ROUTE=joincoop SDL_VIDEODRIVER=dummy \
  bash -c 'cd "$1"; shift; exec "$@"' _ "$O/f3" "$MAME" intcup94 -rompath "$ROMS" \
  -video none -sound none -nothrottle -nosleep -frameskip 0 -skip_gameinfo -noplugins \
  -autoboot_delay 0 -autoboot_script "$S/capture_multiplayer.lua" -cfg_directory . \
  -nvram_directory . -inipath . -snapshot_directory . -seconds_to_run 105
cc -O2 -shared -fPIC -o "$O/two_sdl_pads.so" "$S/two_sdl_pads.c" $(pkg-config --cflags --libs sdl2) -ldl
for r in coop versus; do
  printf '[{"frame":520,"capture":true},{"frame":675,"capture":true},{"frame":805,"capture":true}]\n' > "$O/$r/input.json"
  (unset IC94_COOP; if [ "$r" = coop ]; then export IC94_COOP=1; fi
   npm run test:exec -- env LD_PRELOAD="$O/two_sdl_pads.so" SDL_VIDEODRIVER=dummy \
     SDL_RENDER_DRIVER=software SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS=1 \
     dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/intcup94.rom --backend software \
     --video sdl --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off \
     --input-timeline "$O/$r/input.json") || exit 1
done
```
