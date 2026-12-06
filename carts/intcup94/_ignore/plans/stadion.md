# Wat tekent International Cup ’94 rond het veld?

**World 2.2O**, niet Power Goal. Het doel is niet één sprite en het publiek is geen deel van de grastextuur. De verschillen zijn eerst bekeken met beide doelrichtingen, een gewone verre zijlijn en de ingezoomde doelpuntviering. Vervolgens zijn de afzonderlijke F3-lagen uit diezelfde uitvoeringen vergeleken met de cart. De originele ROM, RAM-dumps, beelden en afgeleide beeldresources staan niet in Git.

De latere vergelijking van kaarten, vrije trappen en hun camerastanden staat in [kaarten-en-vrije-trappen.md](kaarten-en-vrije-trappen.md).

## Van originele instructies naar beeld

| World 2.2O | Cart | Wat dit verandert |
|---|---|---|
| `e2c8/e2f4/e34e`, `e3ac..e5ce`, `379a2` | `video/stadium.lua` projecteert de twee doeleinden; `video/stadium_planes.lua` tekent de verbinding; `video/pitch.lua` mengt de lagen | Beide zijsprites krijgen hun eigen diepte tussen de spelers. Zes herhalingen van tegel `05ff` vormen samen de doorzichtige PF3-netlaag, gespiegeld aan de overkant. Elke schermlijn heeft eigen zoom en horizontale verschuiving; de rest van de gesigneerde deling op `e596` telt mee. De netlaag gaat in de gemeten wedstrijdbeelden vóór de gewone sprites en achter de HUD (PF3 `7006`, sprites `e444`). Het opspringende net bij een treffer is nog een afzonderlijke sprite; die krijgt geen speler-LOD. |
| `71fc/727e/72be`, `2c5ce/2c640/2c672`, `171fa` | `_ignore/tools/stadium_art.py`, `game/match.lua`, `game/score.lua`, `video/stadium_planes.lua` | De gewone toeschouwers, de gedrukte reclame boven de baan en de juichende tribune komen uit verschillende ROM-tabellen. De gewone teller loopt op zichtbare spelticks. Na een doelpunt neemt de eigen achtstandenanimatie het over. De laatste gepubliceerde stand blijft staan tot het spel een andere schrijft. De 18 losse reclamepanelen en de coaches op de bank blijven aparte sprites. |
| `68e4/69b0/6a26`, `6d1c/3620e` | `video/camera.lua`, `video/field.lua`, `_ignore/tools/pitch_art.py` | De veldlijnen volgen de zoom en verschuiving van de oorspronkelijke beeldlijnen, niet de vorige benadering in stroken van acht bronrijen. De twee ontbrekende tegelrijen atletiekbaan liggen nu tussen gras en reclame. Na de laatste grondlijn gaat de verre stadionwand verticaal verder. De strafschoppen gebruiken hun eigen veldbeschrijving. |
| `7fc8/807c/30f0`, `18f52/18f82` | `video/pitch.lua`, `video/penalties.lua`, `_ignore/tools/cartridge_art.py` | Drie balgroottes tijdens het gewone spel; de schaduw gebruikt de projectie op de grond en niet de positie van de bal in de lucht. Bij een strafschop tekent het origineel de schaduw alleen bij een bal boven de grond. |
| `181c6/181d8 → 85c8` | `game/goal_restart.lua`, `tests/restart_assert.lua` | De wedstrijdproef vond nog een niet-grafische fout: een ingedribbelde bal kon bij de volgende aftrap nog aan zijn vorige speler vastzitten. Het originele loslaten gebeurt nu vóór de bal weer in het spel komt. De echte 1–0-route eindigt met Frankrijk, veldspeler 0, aan de bal. |

Hardwarevergelijking: [MAME, Taito F3 video](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp), met name `get_pf_scroll`, `read_line_ram`, `scanline_draw` en de aparte spriteverwerking `f3_drawgfx`. De F3-latches beschrijven hoe MAME het beeld opbouwt; de inhoud en de volgorde van de animaties komen uit het ’94-programma. Geen van de beelden wordt als achtergrond van een wedstrijd afgespeeld.

## Wat de pixels bewijzen

`capture_match.py --stadium` leest PF-geheugen, lijnlatches, besturingswoorden en paletten op een koud gestarte kast, zonder speltoestand te schrijven. `stadium_screen_assert.lua` zet de gemeten camera en animatie-ingang als fixture; de cart tekent het veld zelf. De twee wedstrijden hebben niet noodzakelijk dezelfde spelersposities of HUD-inhoud. Daarom bemonstert `stadium_pixels.py` eerst de oorspronkelijke F3-laag en vergelijkt **alleen** niet-transparante pixels waarvan de echte MAME-schermafdruk de kleur van die laag toont. Exact = dezelfde RGB555-kleur op dezelfde plaats; binnen 1 px = die kleur ergens in het omringende 3×3-blok. Dit is geen vergelijking van twee volledige wedstrijdbeelden.

| Route / MAME-frame | Zichtbare laag | Exact | Binnen 1 px | Vergeleken |
|---|---|---:|---:|---:|
| right / 3904 | linkernet | 1.453 | 1.492 | 1.492 |
| wide-shot / 3863 | rechternet | 633 | 650 | 650 |
| touch-far / 3548 | gewone toeschouwers | 1.426 | 1.879 | 1.917 |
| idem | gedrukte tribunerand | 2.583 | 2.908 | 3.055 |
| idem | veld en baan | 43.203 | 53.142 | 54.138 |
| touch-far / 4241 | juichende toeschouwers | 19.747 | 22.141 | 22.632 |
| idem | gedrukte tribunerand | 9.069 | 9.835 | 9.859 |
| idem | veld en baan | 9.954 | 11.922 | 12.224 |

De echte F3- en GP0-rasterisatie zijn niet overal pixelgelijk, ook niet langs een schuine witte veldlijn. De twee netmetingen omvatten samen 2.142 zichtbare pixels; 2.086 zijn exact en voor alle 2.142 ligt de overeenkomstige kleur maximaal één pixel weg. De prestaties van dit filter zeggen niets over andere camerastanden, de onzichtbare netdelen of alle andere sprites.

## Breder beeldonderzoek

* **Gecontroleerd:** heldere World-titel, scorebord (beide vlaggen, cijfers, 0:00), keeper en bal, de spelersbanken langs de lijn, landenroulette en het stilstaande *YOU ARE SUPER HERO*-beeld. De heldere titel (MAME-frame 2160), de gestabiliseerde roulette en de kampioenskaart halen elk 71.680/71.680 actieve pixels in RGB555 op hun vergelijkingsframe. Alleen voor de kampioenskaart is dat hier ook rechtstreeks op de volledige native bekeropname gemeten. In de betaalde strafschoppenserie zijn de afzonderlijke stand, krachtmeter, spelers- en keepersbeurt en de eerste rake trap op de echte release-uitvoer bekeken. Dat bewijst niet de pixels van ieder strafschot of iedere coach.
* **Zichtbaar onvolledig:** in het originele aftitelframe staan spelers in formatie en valt er confetti op een van boven gefilmd veld. In de cart zijn de letters er, maar ontbreken die acteurs en de confetti; de camerastand van deze scène klopt evenmin. Start voor de reconstructie bij `25c90` (filmkeuze), `25f28` (spelers), `2617c/26608/27c46` (de drie films). Niet oplossen met een vaste middencirkel of een opgeslagen afbeelding.
* **Nog niet volledig gereconstrueerd:** attractintro en demonstratiewedstrijd, betaalde speler- en landkeuze vóór de eerste aftrap, en de bijbehorende opkomst. De kaart-/overtredingsscènes, overige bijzondere schoten en alle contextafhankelijke coachreacties zijn evenmin volledig afgedekt. De bestaande coachbeelden, doelpuntvieringen en PK-route zijn dus niet hetzelfde als bewijs voor iedere variant.
* **Niet gemeten hier:** alle combinaties van land, spelersactie en camerastand, tweespeler en de volledige audio-/muziekmix. Browser en SNES Mini maakten geen deel uit van de beeldmeting.

## Werkgebied en echte uitvoer

`ic_stadium`: **236.128 bytes** gemapte ROM (96 indexbytes, 256 paletbytes, 15 gewone en 40 feestbanden van 4.096 bytes, 8.192 bytes gedrukte reclame, 2.304 bytes voor de nettextuur). De GP0-U-coördinaat krijgt drie extra bits door alleen díe kleine tegel horizontaal uit te vouwen. Een vaste VRAM-pagina van 128×256 woorden, 128×112 woorden en 128 paletwoorden kosten **94.464 bytes**. Gewone zichtbare banden worden één keer geüpload. De feestanimatie gebruikt vijf vervangbare slots: per nieuwe pose hoogstens 20 KiB banddata, niet een heel stadion. De atletiekbaan past in de bestaande veldpagina’s. Geen extra framebuffer. De zichtbare veldstralen en hun herbruikbare GP0-pakketten reserveren respectievelijk 2.688 en 26.880 bytes BSS; een stilstaande camera met dezelfde lens en veldkleur hergebruikt de commandolijst.

De [nieuwe invoeropname](../replays/stadium-cup-input.json.gz) speelt de releasecart vanaf een koude kast op WSL-Libretro: één munt, één start, zeven overwinningen, geen savestate of klok-/scorewijzigingen. De zeven eindsignalen zijn door de originele HUD-glyphs en vlaggen in de **uitvoerbeelden** herkend. Na de 6–0 tegen Bolivia: de kampioenskaart, aftiteling, GAME OVER en daadwerkelijk opnieuw het zichtbare titelscherm. De invoer is opgenomen met een externe speler die de wedstrijd leest en de knoppen bedient; tijdens het afspelen ligt de gehele invoer vast. Oude opnamen blijven bij hun oorspronkelijke meting horen, niet als belofte dat elke fysieke invoer op elk later bouwsel dezelfde wedstrijd speelt.

75 BLua32-scenario’s geslaagd. Op de x86-64 softwarecore in WSL zijn ook de eerste 2.400 hostframes van de beker getimed, waarvan de eerste 285 als opwarming. Voor de overige 2.115: gemiddeld 0,635 ms per `retro_run`, p99 in de 1-ms-histogrambak, maximum 1,293 ms, geen tijd boven de frameperiode. Zonder audio-uitvoer, CRT, echt venster of pacing; dit is **geen** meting van Mini, browser, beeldschermlatentie of gemiste deadlines op het apparaat.

## Hervatten / herhalen

[Meetbestand](2026-12-06-stadion-meting.json): bronstand, uitvoerchecksums, beide eindstanden en opnamenummers. Dit zijn meetgegevens; de cart neemt de actuele BIOS en cartlib uit de repository. Begin met een nieuwe uitvoermap. `PY` is Python met Pillow en NumPy; `ROMS` wijst naar de map met de eigen World-set en `MAME` naar de werkende MAME-binary. Gebruik de gebruikelijke librarymap en headless SDL/Qt-omgeving als MAME die op de host nodig heeft.

```sh
S=carts/intcup94/_ignore/tools; T=carts/intcup94/tests
O="$PWD/.bmsx/intcup94/beeldproef"; mkdir -p "$O/replay"
"$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:toolchain:cart -- intcup94
npm run build:toolchain:cart -- intcup94 --debug
for route in right wide-shot touch-far; do
  npm run test:exec -- "$PY" "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route "$route" --stadium --out "$O/mame/$route" || exit 1
done
for test in "$T"/*_assert.lua; do
  n=$(basename "$test" _assert.lua)
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "$test" \
    --capture-dir "$O/guest-$n" intcup94 || exit 1
done
npm run test:exec -- "$PY" "$S/stadium_pixels.py" "$ROMS/intcup94.zip" "$O/mame" "$O/guest-stadium_screen"
npm run test:exec -- "$PY" "$S/capture_cup.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/arcade-cup"
gzip -dc carts/intcup94/_ignore/replays/stadium-cup-input.json.gz > "$O/replay/input.json"
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software \
  dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/intcup94.rom --backend software \
  --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off \
  --crt-postprocessing off --dither off --input-timeline "$O/replay/input.json"
npm run test:exec -- "$PY" "$S/cup_pixels.py" "$O/arcade-cup" "$O/guest-cup_screen" \
  --measurement carts/intcup94/_ignore/plans/2026-12-06-stadion-meting.json --replay "$O/replay/screenshots"
```
