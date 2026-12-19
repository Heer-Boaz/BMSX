# Wereldbeker – zeven speelbare velden (World 2.2O)

**Latere verificatie:** [beide persoonlijke uitslagen, winstmuziek en de overgang naar de aftiteling](winstkaart.md).

**Nieuwe startsituatie:** voor de huidige selectie vóór de eerste aftrap, actuele eenmuntreplay en land-/beeldcontroles, zie [landkeuze](landkeuze.md). De onderstaande opname en open punten horen bij de toen onderzochte versie.


**Status:** de overwinning eindigt niet meer op het scoreblad. Eén credit kan zonder nieuwe inworp zes tegenstanders selecteren en zeven duels afwerken. Na de zevende winst verschijnt de originele vierregelige **YOU ARE SUPER HERO**-kaart, daarna de aftiteltekst en GAME OVER. Dit is **geen** claim dat de volledige arcade inclusief alle cinematografie, overtredingen, menu's en muziek is gereconstrueerd.

**Vervolg:** [Twee spelers en vier hostpoorten](twee-spelers.md) beschrijft de inmiddels speelbare coöp- en versusroute en wat er nog ontbreekt aan de landkeuze. Onderstaande meting betreft de éénspelerbeker.

| Origineel | Eigenaar in de cart | Controle |
|---|---|---|
| `1f868/2014a/20536` (World-roster), `201ee..203e8` | `game/cup.lua`: één RNG-woord bepaalt waar het rondlopen door de landentabel begint. Het eigen en de verslagen landen vallen af. Na een actieflank of time-out stopt de wijzer niet onmiddellijk: de reeks 4/8/8 en de laatste 1–4 stappen horen bij de uitkomst. | Alle zes handmatig gestopte selecties tegen dezelfde 68020-ingangstoestanden. Onafhankelijke timeout- en herkansingstest. |
| `3dd4/2f3a4/2f3ce/6e30` | `game/match.lua`: ronde, moeilijkheid, tegenstander, totale persoonlijke score en veldkleur. Een betaalde herkansing behoudt de ronde en tegenstander. Na winst vervangt uitsluitend het nieuwe duel de 22 spelers, bal en wedstrijdklok. | MAME via de fysieke knoppen na zes keer 1–0: VS tegen Frankrijk, Bulgarije, Duitsland, Mexico, Kameroen, Engeland en GOS; CPU-niveaus 3, 6, 9, 12, 15, 18 en 21. **Geen vast speelschema:** andere speltoestand/stopmomenten leveren andere opponenten. |
| `dc54/dca6, daaa/db9c/dc14, 2f246, 300a0, 2e806` | `team_data.py → game/teams.lua → player/keeper/formation/attack`: rol, twee verschillende aftrappen, looplanen, passkandidaten, basissterkte en CPU-niveau. Per veldspeler verwijzen twee adressen rechtstreeks naar zijn ROM-rij. De CPU-keepersnelheid krijgt de oorspronkelijke halve snelheidstoeslag. | USA/Frankrijk-veld-, redding-, duel- en hervattingstests blijven dezelfde oorspronkelijke uitkomsten eisen; de toernooitest speelt ook op elk volgend veld tot na balcontact en de eerste lopende seconde. |
| `13744/14190/22436/225b2, 1eafe, 6e58, 23726..237f8` | `team_colors.py, score_art.py, pitch_art.py, video/indexed.lua, scoreboard.lua`: echte tenues, keepers, beide banken, HUD-vlaggen, het eigen type doelpuntcoach, veldkleur en van 1ST GAME tot FINAL GAME. De match wisselt de betreffende paletsegmenten en de drie vlagfasen, niet alle spelafbeeldingen. | Zie de ronde-twee-opname van de debugcart. Kleuren blijven vijfbit; de paletten zijn geen afgeleiden van een screenshot. Niet ieder land/ieder tenue is afzonderlijk pixelvergeleken. |
| `1fb56/1fcd0, 20502/2062a, 20092/23646/23b70` | `cup_art.py, video/result_card.lua`: verschillende achtergrondstroken en spelers per ronde; de echte vlaggen, FIX-landcodes, 1P-rand en klok, en het originele kampioensbeeld. | Hele gestabiliseerde roulette én kampioensbeeld **71.680/71.680** pixels elk in 5-bit RGB tegen MAME. De acht zwarte randlijnen van 320×240 zijn geen deel van de 320×224 arcade-uitvoer. De intrede en uitzoom zijn hiermee niet pixelbewezen. |
| `20282/2031a/200b8` | `sound_bank.py, game/cup.lua, full_time.lua`: selectieklik 5F, bevestiging 2A en kampioenscue 49. | Nieuwe 2A/49 als aparte World-notecommando's aangeboden aan de originele audiocpu; ES5505-key-ons en ROM-instrumentgrenzen gecontroleerd (respectievelijk bankhelft/instrument 0/20 en 1/28). Geen mix, zelf ingesproken uitroep of verzonnen muziek. |
| `25c90/2617c/26608/27c46/27494/27220/272f8/3e5e` | `staff_roll.py`, `game/staff_roll.lua`, `game/ending_film.lua`, `content/credits.lua` en `video/staff_roll.lua`: RNG-keuze en beginlens van de drie films, de World-titel, het rijprogramma met namen en uitgavetekst, duur van de muziektaken en overslaan op een actieflank. | Twee cold boots van de originele kast, met en zonder overslaan. Voor film 3: `25c90=27c1, 27220=289f`; automatische uitgang op `3e72`, met spelerinvoer op `2994`. BMSX keert terug naar het titelscherm of, met een resterend krediet, naar het betaalde startscherm. |

## Welke proeven spelen echt voetbal?

* **De volledige beker, zonder ingrepen:** de gewone releasecart start vanaf een lege kast op de WSL-Libretro-host. De [invoeropname](../replays/world-cup-input.json.gz) bevat uitsluitend 4.102 schakelaarflanken en 18 verzoeken om een beeld te bewaren. Eén munt, één start, geen ingebouwde testspeler, savestates, versnelling van de spelklok of voortijdige eindsignalen. Nederland werd in de finale met 2–0 verslagen. Daarna volgen het kampioensbeeld, de niet-overgeslagen aftiteling, GAME OVER en het titelscherm.
* De invoer is opgenomen met een externe speler die de actuele bal en geselecteerde speler las en alleen de joystick bediende. De gepubliceerde proef speelt die knoppen **open-loop** opnieuw af op de ongewijzigde Libretro-core: tijdens deze run kijkt of stuurt geen debugger mee. `cup_pixels.py` leest de twee landvlaggen, de cijfers en 0:00 uit elk van de zeven native eindbeelden, onafhankelijk van de beschrijvingen in de invoer. Op de kampioenskaart komt het **hele** actieve native scherm overeen met MAME.
* **Gecontroleerde vergelijkingen:** `cup_play_assert.lua` speelt onafhankelijk met alleen schakelaars tot de tweede wedstrijd (3–0). `cup_assert.lua` en `cup_screen_assert.lua` testen gericht het stoppen van de roulette en beide uitgangen na de finale. Net als bij de oorspronkelijke MAME-vergelijking worden in de verkorte route klok en score bij de aftrap gezet; voor de eerste beeldvergelijking ook het gemeten RNG-ingangswoord. Geen test schrijft een volgende scène, ronde of geselecteerd land.
* 74 BLua32-cartscenario’s en, naast de volledige native beker, 15 gewone WSL-Libretro-replays voor onder meer beide doelrichtingen, doeltrap, inworp, continue en strafschoppen. De volledige beker gebruikt **geen** doelpunt- of eindfluitfixture en geen strafschoppen; de betaalde shootout is afzonderlijk gespeeld. Geen Mini- of browsertiming gemeten.

| Ronde | Tegenstander in de invoeropname | Eindstand VS |
|---:|---|---:|
| 1 | Frankrijk (FRA) | 3–0 |
| 2 | Oostenrijk (AUT) | 4–0 |
| 3 | Bulgarije (BUL) | 1–0 |
| 4 | GOS (CIS) | 1–0 |
| 5 | Kameroen (CMR) | 3–0 |
| 6 | Colombia (COL) | 5–0 |
| 7 | Nederland (HOL) | 2–0 |

## Opnieuw uitvoeren

De particuliere, geaudite World-ROM blijft buiten Git. Geen engine-, BIOS- of cartlib-pin. Bij deze meting: engine uit master `b729143f1`, geteste cartbron `559c31ed6`, M68020-programma SHA-256 `8402eccf75b7596be9e1e9bd267fb955db8bb5cac569a352b864ad8e9d7ea97f`, releasecart `11a4238fd55d140344ec1132fa6addacdbe1592ca7ce5cbb278a2eb0960f56f6`. Deze identificaties dienen uitsluitend om de proef te herleiden. [Meetbestand met checksums en opnamepunten](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-wereldbeker-meting.json). De MAME-runner verwacht een werkende MAME-omgeving (op deze WSL-host de al gebruikte MAME-librarymap in `LD_LIBRARY_PATH` en headless SDL/Qt). Gebruik voor de extractie en beeldvergelijking Python met Pillow (bijvoorbeeld de bestaande onderzoeksomgeving); het spel zelf gebruikt geen van deze Python-voorzieningen.

```sh
S=carts/2026/dev/tools; T=carts/2026/tests; O="$PWD/.bmsx/intcup94/eigen-beker"
PY=${PYTHON:-python3}
mkdir -p "$O/replay"
"$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
for test in "$T"/*_assert.lua; do
  n=$(basename "$test" _assert.lua)
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "$test" \
      --capture-dir "$O/guest-$n" 2026 || exit 1
done
npm run test:exec -- "$PY" "$S/capture_cup.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/mame"
npm run test:exec -- "$PY" "$S/capture_cup.py" --mame "$MAME" --rom-dir "$ROMS" --skip-credits --out "$O/mame-skip"
gzip -dc carts/2026/dev/replays/world-cup-input.json.gz > "$O/replay/input.json"
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software \
  dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software \
  --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off \
  --crt-postprocessing off --dither off --input-timeline "$O/replay/input.json"
npm run test:exec -- "$PY" "$S/cup_pixels.py" "$O/mame" "$O/guest-cup_screen" \
  --replay "$O/replay/screenshots"
```

**Kosten en referenties:** 2.712 bytes voor de directory en gedeelde formaties, 261 bytes land-/sterktetabellen en 870 bytes aftitelopdrachten in gemapte ROM. Vlaggen voor alle landen: 92.160 bytes in ROM; alleen de twee actieve landen (4.608 bytes) bezetten hun bestaande HUD-ruimte. Patroonpagina's blijven gedeeld; kleurwissels schrijven geen atlas opnieuw. `ic_colors` bevat 71.100 ROM-bytes aan uploads en gedeelde segmenten. Het VRAM-werkgebied bevat nog steeds 10 mogelijke veldpagina's, één HUD-pagina en 4 sprite-cachepagina's, geen nieuwe volledige framebuffers. Vooraf bestudeerd: [MAME F3's FIX/PF- en sprite-eigenaren](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp) en [Google Research Football: Team::InitPlayers / Mirror](https://github.com/google-research/football/blob/master/third_party/gfootball_engine/src/onthepitch/team.cpp) voor eigendom van opstelling/spelers. De spelregels komen uit de World-ROM, niet uit die tweede referentie.

**Nog af te maken:** de echte betaalde lid- en landkeuze vóór de eerste aftrap (`1b600, 1b794/1b7d2 → 1f868`; nu de gedocumenteerde VS/Frankrijk-start), meerspeler, overtredingen/kaarten, overige speciale acties en geluids-/muzieksequenties. De drie eindfilms missen nog afzonderlijke spelers-/confettichoreografie, camera- en rastereffecten; de aftiteling is géén volledige pixelreconstructie van die films. De complete éénspelersroute is op WSL-Libretro bewezen; doelhardwarekosten, multiplayer en de nog ontbrekende arcaderoutes zijn dat niet.

**Latere bewijsstand voor het einde:** [de drie World-eindfilms](eindfilms.md) beschrijft de werkende cast, camera, confetti en beeld-/muziekuitgang, de betaalde releaseproef en de nog afwijkende tekeningeffecten. De open punten in de bovenstaande oorspronkelijke meting zijn historisch.
