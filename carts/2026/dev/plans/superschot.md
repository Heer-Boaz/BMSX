# Super Shoot en Hyper Shoot — International Cup ’94, World 2.2O

**Spelen op de fabrieksinstelling:** start vanaf de titel met één munt (**5**, daarna **1**). Geef in de laatste **0:20 t/m 0:05** met een ploeggenoot een **lange pass** (richting + tweede actieknop, standaard **C**) naar de gekozen aanvoerder. De dichtstbijzijnde ploeggenoot bij het berekende landingspunt moet de aanvoerder zijn. Staat hij niet vrij, of al te diep in de aanval, dan blijft het een gewone pass. Hij zet de actie zelf in. Er is geen aparte supershootknop en geen extra munt nodig. De twee gewone uitvoeringen wisselen met de kastklok. Bij een **niet-nul gelijkspel** en de juiste tick (onderste vier bits nul) kan dezelfde pass de **Hyper Shoot** worden. Gewoon en Hyper verbruiken elk hun eigen kans.

**Wat beweegt er?** De bal richt bij de trap op het midden van het doel. Hij krijgt geen willekeurige zigzag: tot contact blijven heading, snelheid en hoogte vast. Bij Hyper draait een blauwe paletlaag om de bewegende balsprite; achter de vlucht verschijnen afzonderlijke effecten op het gras. Bij keepercontact sleurt die bal de keeper mee, het net rekt uit, het beeld schudt en er vliegen losse stukken uitrusting het veld op. De keeper stuitert terug en blijft zonder shirt liggen. Het doelpunt valt pas bij zijn tweede landing. Een gewone Super is iets anders: de keeper kan hem afweren of door de bal platgedrukt worden; een schot naast de keeper kan ook de doellijn rechtstreeks passeren.

## Herkomst van de spelregels

| World-code / data (hex) | Uitvoering in de cart | Bewijs |
|---|---|---|
| `a91a → 8460 → a9be → d1fe/d266` | `game/kick`, `game/special_shot.on_pass`: werkelijke pass, ranglijst, klok, score, ontvanger en twee onafhankelijke vlaggen | Originele fabriekstoestand, gecontroleerde veldopstelling: op tick **b6b** van speler **40f768** naar captain **40f568**, **0:20**, stand **0–0**. De originele code kiest variant 1, start de focus op **b6c** en trapt op **c48**. Releasecart: twee koude wedstrijden met uitsluitend fysieke knoppen (zie hieronder). |
| `106fe/10718, 108d0..10cb6`, strips `10954/10a22`, kostuumtabellen `10bc6/10bdc`; `23986..23ab0` | `special_shot.windup/advance`, `video/special_shot`, `video/scoreboard`: tijdtellers, bal naar de voet, camerahoogte, donker veld, eigen player/ball, bevriezing en twee onafhankelijk scrollende tekstregels | Bij MAME liggen er **194 / 220 / 233 veldticks** tussen keuze en trap bij varianten 0/1/2. De gasttest doorloopt bij alle drie de originele poses en vergelijkt de wachttijd en het moment van trappen. MAME versus releasecart: alle ondoorzichtige RGB555-pixels van SUPER (5.061), HYPER (4.739) en SHOOT (4.786 in beide gevallen) gelijk in de stilstaande regels. Geen vergelijking van het complete beeld: tenue, balpositie en tegenstander verschillen tussen deze wedstrijden. |
| `10b6a/10b7c → 8578 → 852a`, `7fa8..80aa`, `82b0`, `34d2 → 32f0` | `actors/ball/ball`, `components/field_effects`, `content/field_effects`, `video/pitch`, `video/indexed`: laatste aanraking, snelheid 64, echte vlucht, afstandsniveaus, roterende animatie, 31 kleuren en apart grondspoor | Koude release, software-Libretro: de bal verplaatst zich terwijl de eerder achtergelaten sprites blijven staan. Geen opgenomen vlucht, sprite-atlas met voorgekookte frames of shadervervanger. |
| `7a8a → 827e`, `11028/11498`, `12ec2..13022`, `12cb2..12ebe`, `10d08..10efe` | `actors/goalkeeper/power_shots`, `actors/goalkeeper/saves`, `actors/goal_net`, `game/goal_restart`: halfopen raakvak, pareren, platdrukken, netcontact, twee stuiten, blijvende pose en daarna de gewone aftrap | Originele Super-keeper op **1487**, goal **14fe**. Gecontroleerde Hyper: raak op **14a8**, achterkant net **14c6**, goal **1525**. Op de native Hyper-replay zie je bij frame **4887** contact, bij **4905** het net, bij **4956** de keeper zonder shirt en bij **4978** de gewijzigde stand. |
| `10af0, 10b6a/7c, 239e8, 12ed2, 10d1a`; EN-scores bij `c20000` | `dev/tools/sound_bank.py` en `game/sound`: ES5505-instrumenten uit ROM, aparte APU-stemmen. `91/92` zijn tweesporige scores met eigen velocity en een echo, niet één opgenomen of gemengde WAV. | Originele ES-stemafstand **124,309 / 124,304 ms**; genoteerde rust 24 pulsen, nominaal 125 ms. In de release-DAC zijn beide uitroepen en beide lanceergeluiden afzonderlijk teruggevonden. Details en samplevensters in de [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-superschot-meting.json). |

De [F3-video-implementatie van MAME](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp) onderscheidt spriteopbouw, palet en regel-scroll van de speelvelden. De World-code hierboven bepaalt *welke* daarvan de actie gebruikt. Voor de sample-interpolatie en vier filterpolen is de [ES5505-implementatie](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp) de referentie. Power Goal levert het bestaande offline gereedschap voor F3 en ES5505; zijn adreskaart of AI bewijst geen spelregel van ’94.

## Zelf reproduceren

Alles onder `dev` blijft buiten de cartbron. De twee kleine invoerbestanden bevatten alleen toetsranden en verzoeken om een afbeelding te maken, geen RAM, savestate, ROM of geluid. Beide beginnen bij een koude titel met één munt. **Super:** VS–Frankrijk **0–0** bij **0:12**, variant 0 scoort direct. **Hyper:** VS–Frankrijk **1–1** bij **0:20**, via de keeper naar **2–1**. Er is geen ingekorte klok. In deze versie leverden dezelfde invoerbestanden vóór en na integratie met master identieke beelden en DAC-bytes.

Vanaf de repo-root met de eigen ROM, MAME, project-Python (NumPy/Pillow) en een lege werkmap:

```sh
T=carts/2026; S=$T/dev/tools; mkdir -p "$O/super" "$O/hyper"
"$PY" "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:bios && npm run build:cart -- carts/2026
npm run build:product:libretro-wsl && npm run build:libretro-host-wsl:debug
H=(dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software
   --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off)
for shot in super hyper; do
  gzip -dc "$T/dev/replays/$shot-shoot-input.json.gz" > "$O/$shot/input.json"
  npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software "${H[@]}" --input-timeline "$O/$shot/input.json"
done
# Captures of the original machine: start with a factory EEPROM, not an operator save with SPECIAL MENU already enabled.
export QT_QPA_PLATFORM=offscreen SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy
npm run test:exec -- "$PY" "$S/capture_discipline.py" --mame "$MAME" --rom-dir "$ROMS" --out "$O/factory"
F=(--mame "$MAME" --rom-dir "$ROMS" --factory-nvram "$O/factory/intcup94/eeprom")
npm run test:exec -- "$PY" "$S/capture_super.py" "${F[@]}" --factory-pass --out "$O/factory-pass"
npm run test:exec -- "$PY" "$S/capture_super.py" "${F[@]}" --out "$O/f3-super"
npm run test:exec -- "$PY" "$S/capture_super.py" "${F[@]}" --force-variant 1 --out "$O/f3-overhead"
npm run test:exec -- "$PY" "$S/capture_super.py" "${F[@]}" --force-variant 2 --out "$O/f3-hyper"
for shot in super hyper; do
  npm run test:exec -- "$PY" "$S/special_pixels.py" "$ROMS/intcup94.zip" "$shot" "$O/f3-$shot" "$O/$shot"
done
```

De niet-geforceerde arcaderoute bedient het **WITH**-menu met de echte derde knop; de ROM boekt zelf de vier eenheden af. Bij `--force-variant` wijzigt uitsluitend variantbyte `411b3b` ná die pass, niet de animatie, keeper of uitkomst. De afzonderlijke `--factory-pass`-proef houdt **WITHOUT** en zet uitsluitend passer/bal, ontvangerpositie en 0:20 rond een werkelijk gegeven pass: zie `factory_pass.debug`. Geen van die debuggerwrites wordt in de BMSX-replays gebruikt.

Alle **62** gegenereerde mediabestanden zijn vanuit de eigen ROM opnieuw opgebouwd naar een lege map en byte voor byte vergeleken.

**Kosten:** de complete sprite- en PF-bank telt 34.532 unieke tegels, 4.702 gevulde display-lijsten en 62.007 celverwijzingen; 9.175.028 bytes **gemapte ROM**, niet resident in main-RAM. De bestaande vier sprite-cachepagina’s (samen 256 KiB VRAM) blijven even groot. De strip- en tenuegegevens kosten 152 ROM-bytes; de 31 paletfasen 1.984 ROM-bytes, met één rij van 64 bytes per veranderde gepresenteerde fase. Hoogstens 11 herbruikbare effectrecords, geen nieuwe tabel per sprite per tick. Voor de twee uitroepen is er per cue één PCM-bron met twee APU-startposities. Hosttijden staan in de meetstaat; geen SNES Mini- of mobiel resultaat.

**Open:** het koopmenu en de aanvullende WITH-acties zijn niet speelbaar in de cart. Het meersporige net-impactcommando `96`, de veldzone-/publiekaansturing `6d..76`, titel- en wedstrijdmuziek zijn niet als volledige originele mix gereconstrueerd. Houd bij het volgende audiowerk de originele EN-track- en stembesturing aan; gebruik de geïsoleerde DAC-metingen als uitkomst, niet als bronbestand. De tests bewijzen de bovenstaande World-routes, niet alle speltoestanden of backendvarianten.

Vervolgmeting van EN-scores, publieksmix en de Hyper-inslag: [stadiongeluid](stadiongeluid.md).
