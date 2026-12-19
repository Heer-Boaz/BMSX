# De eerste aftrap begint bij MEMBER SELECT

**Vervolg:** de destijds openstaande 53 draait nu in de cartridge. Zie [selectiemuziek, stereovergelijking en bekerreplay](selectiemuziek.md).

Op de World-kast kies je eerst je voetballer en dan je land. **A of B bevestigt** op beide schermen. Op het toetsenbord: speler 1 gebruikt **5 → 1**, de pijlen en **X/C**; speler 2 **6 → 2**, WASD en **F/G**. Op een controller zijn het **RB → Start**, de richtingen en **A/B**. Elke start kost één munt. Je kunt in de openingszoom of tijdens de lidkeuze nog een tweede speler aanmelden. Daarna wacht een nieuwe speler tot de wedstrijd om in te stappen.

Er staan **acht voetballers en dertig landen** op deze kast. De interne tabel heeft veertig land-ID’s; de vijf rijen van zes op het keuzescherm komen uit de World-regiotabel van de eigen ROM. De rij met voetballers loopt links/rechts rond. De landenlijst stopt bij zijn randen. Twee verschillende landen spelen tegen elkaar. Twee keer hetzelfde land betekent samen op één ploeg tegen de computer, ook als je allebei dezelfde voetballer kiest. De tweede keuze van hetzelfde lid krijgt een andere kleur. De cart geeft de gekozen spelers, landen, kleuren, toevalsstand en doorlopende veldklok rechtstreeks aan de eerste wedstrijd; er is geen vaste VS–Frankrijk-start meer.

## Van originele instructies naar de cart

| World MC68020 (hex) | Overgezet gedrag | Eigenaar |
|---|---|---|
| `8730/8774, 1d8ce, 1bf62..1bf94` | Loting van de eerste attract, betaalde starts per kastpositie, gedeelde aftelling | `game/cabinet.lua`, `game/cup.lua`, `game/selection.lua` |
| `1b600..1b676, 1b794, 1bc68..1bd06, 1b87e..1b96e` | Originele tegels, gecentreerde in- en uitzoom, verticale wissel tussen de twee speelvelden; grote portretten blijven bij de wissel staan | `dev/tools/selection_art.py`, `video/selection.lua` |
| `1c05e..1c21e, 1c782/1c7a2/1c7c2, 1c97c/1c98c` | Cursor, dubbel gekozen lid, kleine en grote portretten, posities en wachttijden van de bevestigingsanimaties | `game/selection.lua`, `video/indexed.lua` |
| `1c288, 1c312..1c53c, 1c688, 1c6e2, 1cc2e..1ccca` | Landencursors, rand, naam, donkerder wordende bevestigde vlag en live tenue per positie; tijd verstreken kiest voor je | `game/selection.lua`, `video/selection.lua` |
| `1d450/1d46e, 1b7ee..1b856, 1f868..1f8ee` | De twee sterrentaken verbruiken dezelfde toevalswoorden als de latere loting. Een computerploeg mag niet dezelfde of een ontbrekende tabelingang zijn | `game/selection.lua`, `game/cup.lua`, `game/match.lua` |

De [F3-videobron van MAME](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp) onderscheidt speelveldtegels, FIX en sprite-objecten; de [F3-driver](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp) beschrijft de kastschakelaars. Welke beelden, timers en ploegen deze kast kiest komt uit het **World 2.2O-programma** en de uitvoering daarvan, niet uit Power Goal of MAME's hardwaremodel alleen. Er zitten geen MAME-opnamen in het spel.

## Wat daadwerkelijk is vergeleken

* De [MAME-proef](../tools/capture_selection.lua) schrijft **alleen schakelaars**. De [BLua32-proef](../../tests/selection_assert.lua) doorloopt dezelfde acht invoerroutes. De volgende landen en toevalswoorden op de grens met de eerste wedstrijd stemmen overeen:

  | Invoer | Eerste wedstrijd | RNG |
  |---|---|---|
  | Eén munt, standaardkeuze | VS–Frankrijk | `908e` |
  | Eén munt, Nederland kiezen | Nederland–Frankrijk | `908e` |
  | Twee betaalde starts, tegelijk of tweede Start in de zoom | VS–GOS (CIS) | `6ef9` |
  | Speler 2 sluit aan in MEMBER SELECT; speler 1 kiest lid 2 | Griekenland–GOS | `6ef9` |
  | Beiden lid 0 en VS | VS–Oostenrijk | `da5d` |
  | Alleen speler 2 start | Nederland–GOS | `de84` |
  | Alleen speler 1 start; geen enkele bevestiging | VS–Nederland | `de84` |

* De [SDL-proef](../tools/two_sdl_pads.c) draait op de ongewijzigde WSL-host en releasecore. Drie routes: tegengestelde landen, samen op één ploeg, en instappen tijdens het spel. P3 en P4 bedienen onafhankelijk hun knoppen terwijl P1 en P2 lopen. De [beeldvergelijking](../tools/selection_pixels.py) vergelijkt met MAME, zonder verschuifmarge of transparantiemasker: **12.288/12.288** pixels van de volledige rij met acht voetballers en **23.040/23.040** van het volledige vlaggenbord, inclusief cursor en landafkorting. De twee portretvensters op het veld zijn elk **805/805** gelijk, zowel in versus als coöp. Dit is geen pixelclaim voor de apart scrollende achtergrond.
* **111 cartscenario’s in 32 bestanden** zijn geslaagd, inclusief beide toetsenborden van munt tot veld. Een [gewone eenmuntreplay](../replays/landkeuze-beker-input.json.gz) speelt met uitsluitend vooraf vastgelegde knoppen alle **zeven** wedstrijden. Geen ingreep in klok, score of toeval, geen extra munt. De VS kwamen tegen Engeland terug van 0–1 en wonnen de finale tegen Spanje met 3–0. Daarna volgen *YOU ARE SUPER HERO*, de aftiteling en het titelscherm. De opname bevat 4.256 schakelaarflanken en tien opnameverzoeken; de MAME- en veldproeven met ingekorte wedstrijden zijn andere proeven. [Bronstanden, checksums en eindstanden](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-landkeuze-meting.json).
* **Kosten:** 188 bytes gemapte selectiedata; de portret- en vlagtegels gebruiken de bestaande cache. De 22 nieuwe selectiekleur- en verdonkeringsrijen vragen samen 2.816 bytes VRAM. Geen schermgrote tussenbuffer, extra texturepagina of complete atlas per land. Tegenover de voorgaande cart zijn dit 398 nieuwe unieke 16×16 pentegels (101.888 bytes) en 579 extra celverwijzingen (2.316 bytes) in de gemapte atlas. De twee posities hebben ieder hoogstens twee gelijktijdige bevestigingsvonken. Op de x86-64 WSL-softwarecore kostten 870 frames van de koude route na 200 opwarmframes gemiddeld **0,680 ms** per `retro_run`; p99 in de 1-ms-bak, maximum **1,415 ms**, nul boven de frameperiode. Zonder audio-uitvoer, pacing, echte vensterswap of Mini-hardware; dit bewijst geen tijd op een echt apparaat.

**Welke frame is vergeleken?** De test legt het eerstvolgende gepresenteerde beeld vast, niet het beeld op het moment van aanvragen. Bij de bekerroulette was de klok 352 bij aanvraag en 350 na presentatie. Tegen de originele kast op **350** zijn 71.680/71.680 pixels gelijk; ook de kampioenskaart op de volledige native replay haalt 71.680/71.680. De eindstanden hierboven zijn met de vlaggen en cijfers van elk van de zeven opgenomen eindfluiten gecontroleerd.

**Open:** `1b4aa` geeft muziekcommando **53** op het betaalde beginscherm; de cart heeft deze muziek nog niet. De bevestiging **2A** klinkt wél: bij de lidkeuze en de landkeuze is in de ongewijzigde Libretro-audiocallback een frase van 200 ms teruggevonden met respectievelijk correlatie **0,9953** en **0,9944** tegen de geïsoleerde originele DAC-uitvoer. Beide metingen gebruiken het linkerkanaal vanaf 50 ms na de ES-inzet; dit is geen vergelijking van de ontbrekende achtergrondmuziek. Er is geen verzonnen vervanging of opname als achtergrondmuziek ingezet. De volgende audiostap is de zeven instrumentstrips van seq 03 met key-off, pitchbend en stereo te vergelijken: zie [stadiongeluid](stadiongeluid.md). De F3 zet paletbanken na elkaar aan en verwerkt zoom per rasterlijn; niet elk tussenbeeld van de overgang is pixel voor pixel bewezen. Bij automatisch verlopen aftellingen kloppen land en RNG, maar de exacte tick van de veldentree is nog niet voor alle routes gelijkgemaakt. De attractwedstrijd zelf wordt niet door alleen de initiële loting gereconstrueerd.

Voor de audioproef: gebruik [de bestaande PCM-opnameprocedure](stadiongeluid.md) met alleen commando `2a` in MAME en de nieuwe eenmuntreplay op de host. Neem de eerste 1.150 hostframes op met `libretro_pcm.gdb`. Geef `compare_audio.py` de vensters 6–14 en 15–24 seconden en `--attack-clock es --after-attack .05 --duration .2`.

## Zelf herhalen

`PY` is Python met Pillow en NumPy, `ROMS` de privémap en `MAME` de werkende MAME-binary. Gebruik voor alle MAME-routes een nieuwe lege map en de gebruikelijke SDL/Qt-omgeving. De bronstanden in de meetstaat zijn geen bouwafhankelijkheden.

```sh
S="$PWD/carts/2026/dev/tools"; P="$PWD/carts/2026/dev/plans"
O="$PWD/.bmsx/intcup94/landkeuze-herhaling"
mkdir -p "$O/replay"
"$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug

for t in carts/2026/tests/*_assert.lua; do
  n=$(basename "$t" _assert.lua)
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "$t" \
    --capture-dir "$O/guest-$n" 2026 || exit 1
done
for r in solo chosen versus coop early late right timeout; do
  mkdir -p "$O/src/$r"
  npm run test:exec -- env IC94_SELECT="$r" bash -c 'cd "$1"; shift; exec "$@"' _ "$O/src/$r" \
    "$MAME" intcup94 -rompath "$ROMS" -video none -sound none -nothrottle -nosleep -frameskip 0 \
    -skip_gameinfo -noplugins -autoboot_delay 0 -autoboot_script "$S/capture_selection.lua" \
    -cfg_directory . -nvram_directory . -inipath . -snapshot_directory . -seconds_to_run 70 || exit 1
done

cc -O2 -shared -fPIC -o "$O/pads.so" "$S/two_sdl_pads.c" $(pkg-config --cflags --libs sdl2) -ldl
for r in versus coop late; do
  mkdir -p "$O/sdl-$r"
  printf '[{"frame":440,"capture":true},{"frame":870,"capture":true},{"frame":990,"capture":true},{"frame":1450,"capture":true},{"frame":1660,"capture":true},{"frame":2040,"capture":true}]\n' > "$O/sdl-$r/input.json"
  (unset IC94_COOP IC94_FIELD_JOIN
   case "$r" in coop) export IC94_COOP=1;; late) export IC94_FIELD_JOIN=1;; esac
   npm run test:exec -- env LD_PRELOAD="$O/pads.so" SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software \
    SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS=1 dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so \
    dist/2026.rom --backend software --video sdl --system-dir dist/system --no-audio --rewind off \
    --crt-postprocessing off --dither off --input-timeline "$O/sdl-$r/input.json") || exit 1
done
npm run test:exec -- "$PY" "$S/selection_pixels.py" "$O/src" "$O"

gzip -dc carts/2026/dev/replays/landkeuze-beker-input.json.gz > "$O/replay/input.json"
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software \
  dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software \
  --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off --crt-postprocessing off \
  --dither off --input-timeline "$O/replay/input.json"
npm run test:exec -- "$PY" "$S/capture_cup.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/f3-cup" --roulette-timeout
# Neem de waarde bij 'Roulette timer after presentation' uit de gastproef, niet de aanvraagtick.
WHEEL_TIMER=350  # waarde bij deze meting
npm run test:exec -- "$PY" "$S/cup_pixels.py" "$O/f3-cup" "$O/guest-cup_screen" \
  --roulette-tick "$WHEEL_TIMER" --replay "$O/replay/screenshots" --route landkeuze
```
