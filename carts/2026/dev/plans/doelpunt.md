# Een doelpunt in International Cup ’94

**Nieuwe uitvoering:** [knockdowns, het fluitsignaal en goals uit een pass](contact-en-pass.md).

De VS kunnen rechts scoren, Frankrijk links. De bal loopt na de doellijn door: het net beweegt, remt het schot en kaatst de bal terug. De stand verandert meteen, de wedstrijdklok stopt, beide coaches reageren op hun eigen ploeg en de grote stand schuift in en uit. Ook bij de eerste aftrap komen de aankondigingen, vlaggen, cijfers en klok uit de ’94-ROM. Bij deze eerdere meting begon Start na de presentatie nog een nieuwe 0–0. De [vervolgmeting van viering en hervatting](hervatting.md) beschrijft de huidige cart: daarin trapt de tegenpartij vanzelf af in dezelfde wedstrijd.

## Van originele instructie tot uitvoering

Bron is de MC68020 van International Cup ’94 (World 2.2O); getallen hieronder zijn hexadecimaal tenzij anders aangegeven. De [eerdere vergelijking met Power Goal](vergelijking-powergoal.md) blijft van toepassing. De bestaande F3-chipreconstructie en pendecoder zijn hergebruikt. Scoreprogramma’s, portretkeuze, portrettabellen, kleuren, tekst en netbeweging komen uit **deze** ROM, niet uit de Power Goal-C-referentie of uit beelden van een emulator.

| Oorspronkelijke code/tabellen | Eigenaar in de cart | Controle |
|---|---|---|
| `7dbe → 1ac92 → 16e28`, `16e78..16fb6` | `game/score.lua:award`: gekruist doel bepaalt de ploeg, laatste balbezitter het individuele doelpunt. Eigen doelpunt krijgt geen individuele toekenning of GOAL-letters. | Franse goal op `13b8`, stop 3, speler `410468`, variant 4. Ook gevallen rond eigen doelpunt en voorsprong bij 0:30 in `score_assert.lua`. |
| `7c82`, `7dd6..7eb4`, `2c6f2..2c898` | `actors/ball/ball.lua` blijft de bal integreren; `actors/goal_net.lua` doet de achter-/zij-/bovenkant, impuls en netanimatie ná de baltaak. `video/pitch.lua` projecteert het net tussen de acteurs. | 112 opeenvolgende volledige balpublicaties (inclusief fracties, snelheid, richting en verticale snelheid); 28 netcomposieten, spiegeling en positie. |
| `1f57e/1f5d0/1f67c`, `1eee0`, `3be6/3c34` | `game/score.lua`: gewone soloklok 1:30, één seconde per 55 actieve gameticks, afzonderlijke vlagfase; `video/scoreboard.lua`: vaste HUD en bewegende “1ST GAME” en “KICK OFF”. | Eerste speelbare tick `a40`, balverovering `b42`; bij de Franse goal staat de klok op 0:53 met deelteller 36, nog steeds zo bij `16c2` in de arcade. Afloop naar 0:00 getest; het fluitsignaal/einde van de wedstrijd niet. |
| `16fc0..17348`, `23ea0/23f92`, `22476/225b8/226c2/22714`, `38fa/1d3ba` | `game/goal_restart.lua` wacht op de huidige beweging van de maker. Daarna start `game/goal_presentation.lua` de viering met twee afzonderlijke coachkanalen. `dev/tools/score_art.py` en `cartridge_art.py` lezen PF-tegels, originele paletten en duurtabellen. Rechts wordt de hele rechthoek gespiegeld. | Op `13d7` commando C, op `13da` eerste zoomwoord. Op `13f9` VS actie 6 met frame 1D, Frankrijk actie 2 met frame 01. Beide programma’s plus zoom gedurende 165 ticks vergeleken. |
| `23914/23ab0`, grote cijfers `1db5c` | `content/goal_presentation.lua` en `video/scoreboard.lua` laten de werkelijke stand van de bijbehorende kant komen, stilstaan en doorschuiven. | GOAL weg op `145a`, portretten weg op `145c`, commando 12 op `145d`. 41 geobserveerde scroll-aanroepen. In de native softwarehost zijn zowel **1–0** als **0–1** gespeeld. |

De oorspronkelijke rechterroute is **koud opgestart** met fysieke munt-, Start-, selectie- en stuurinputs; geen RAM-writes. De differentiële gasttest start bij de gemeten baltoestand van het schot, niet bij een opgeslagen volgende positie of uitkomst. Ze draait vervolgens dezelfde `match.advance` als de cart. In de twee afzonderlijke native routes begint de cartridge zelf bij de opkomst; geen toestand of verwachte trace wordt ingelezen. Dit maakt de Franse differentiële vergelijking controleerbaar **zonder** te beweren dat de hele wedstrijd vanaf de aftrap al tick voor tick gelijk is.

De native portretten bij 1–0 (frames 11/0F) en 0–1 (1F/01) zijn rechtstreeks met de bronpennen vergeleken: alle 6.400 ondoorzichtige BGR555-pixels van elk van de vier portretten kloppen in de gekozen stilstaande beelden. Dat is geen pixelvergelijking van het volledige speelveld of de hele overgang. Onder meer de oorspronkelijke paneelranden/-overgangen en de spelerportretten in de bovenste HUD zijn nog geen volledige reproductie. Voor de F3-laag gebruikt de extractie de chipindeling uit [de MAME-driver](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp); zie voor de afzonderlijke X/Y-zoom per lijn [de F3-video-implementatie](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp). In BMSX gebruikt de GOAL-rechthoek begrensde schermcoördinaten en gehele texture-UV’s; de zoomwoorden zijn bewezen, niet iedere resamplingpixel.

## Kosten en herhalen

Stand, klok en flagrames staan samen met het zoomvlak op één geïndexeerde pagina van 256×192 bytes. Per huidig cijfer/vlag volstaat één rechthoek. De twee portretten gebruiken de bestaande cache van 1.024 tegels; niet de hele atlas wordt in RAM/VRAM geladen. De expliciete VRAM-toewijzingen (twee framebuffers, veld + veldpalet, tegelcache, HUD-pagina en 61 paletrijen) tellen op tot **1.282.176 bytes**, exclusief uitlijngaten en andere BIOS-resources. Dat is geen meting van piek-RAM of prestatie op een SNES Mini. De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-doelpunt-meting.json) bevat de exacte bestandsmetingen, testnamen, hosttijden en opnamevingerafdrukken. De bronstanden daarin zijn alleen voor deze meting.

Met een eigen ROM, beschikbare MAME en de gewone BMSX-build:

```sh
S=carts/2026/dev/tools
O="$PWD/.bmsx/intcup94/nieuwe-doelmeting"  # nieuwe, private uitvoermap
python3 "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- 2026
npm run build:cart -- 2026 --debug
npm run test:exec -- python3 "$S/capture_match.py" \
  --mame "$MAME" --rom-dir "$ROMS" --route right --trace-goal --out "$O"
python3 "$S/score_digests.py" "$O"
for s in score restart boot kickoff attack duel opposition flight reaction regroup keeper service distribution; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
    --test "carts/2026/tests/${s}_assert.lua" 2026 || exit 1
done
# Met de bestaande debug-Power Goal-cart en zijn lokale afgeleide media:
npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
  --test tests/carts/powergoal/intcup94_reuse_assert.lua powergoal
```

Herhaal de [native aanroep zoals bij de onderschepping](onderschepping.md) met `stoppage_frames.json` (VS scoort), `opposition_frames.json` (Frankrijk scoort), `kickoff_frames.json`, `duel_frames.json`, `throw_frames.json`, `punt_frames.json`, `france_punt_frames.json`. Gebruik voor de gemeten hosttijden 285 opwarmframes. Voer de portretcontrole uit op de eerste twee routes met Pillow beschikbaar:

```sh
npm run test:exec -- python3 "$S/score_pixels.py" "$ROMS/intcup94.zip" "$USA/screenshots/frame_00557.png" 0x11 0x0f
npm run test:exec -- python3 "$S/score_pixels.py" "$ROMS/intcup94.zip" "$FRA/screenshots/frame_01390.png" 0x1f 0x01
```

## Hier hervatten: de spelers terug naar de middencirkel

1. Gebruik dezelfde koude opname en `goal_trace.debug`. Volg de scorende speler `410468` vanaf `24ac6`; variant 4 neemt `24b84/24c20 → 24106`. Doelcoördinaten worden op ticks `13d7,1483,148f,161f` uitgegeven; hij bereikt de pose via `2498c` en eindigt op `1671`. Reproduceer de afgelegde weg en animaties, niet slechts de wachttijd. `25380` coördineert ploeggenoten in rollen 0/3/6/9. Volg ook de verliezende veldspelers (`173d4`, `13640`) en de doelcamera vóór de aftrap.
2. De opstellingskeuze `250ae → dca6` hangt af van wie de aftrap krijgt. Niet `match.new()` gebruiken: stand, tijd, doelpunten van spelers en veldtoestand blijven bestaan. In de referentie staat de bal midden op tick `16b0`; `181c6` op `16c2` haalt de goalvlag eraf. Op `1735` komt het negatieve KICK OFF-commando (ook de neutrale coachportretten komen terug). `17a6c` geeft pas op `17b1` vrij. Op `17b2` heeft de VS de bal (`40f568`, vlaggen `8000`), op `17ea` Frankrijk (`410068`, `c001`). Controleer dan ook de andere kant met een eigen Amerikaanse goal, in plaats van alleen dit ene geval te spiegelen.
3. Het eerste algemene verloopverschil na `b42`, buitenballen en spelhervattingen, resterende AI/acties, tijdsignaal, tegenstanders/toernooi, overige beelden (inclusief **YOU ARE SUPER HERO**), effecten, stemmen en muziek blijven in de opdracht. Gebruik [de keepervergelijkingen](uitworp.md) als regressiedekking. Er staan geen originele ROMs, dumps of afgeleide afbeeldingen in deze wijziging.
