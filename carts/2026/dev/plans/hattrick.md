# Drie en zes goals van dezelfde speler

**HAT-TRICK** en **DOUBLE HAT-TRICK** zijn twee verschillende gebeurtenissen in de World-ROM. Het is niet de backheel-stem “FINE PLAY” en ook niet iedere derde goal van de ploeg. De cart laat het gewone GOAL zien, publiceert het [spelerspaneel](spelerspaneel.md), schuift de bijbehorende letters over het veld, spreekt de aankondiging uit en laat dán de grote stand volgen.

**Een nieuwe mijlpaal maken.** In [announcements.lua](../../content/announcements.lua)
koppelt `milestones` een persoonlijk doelpuntenaantal aan een afbeelding, plaatsing,
afmetingen en stem. Een extra rij gebruikt dezelfde viering zonder een extra tak
in de renderer of de wedstrijdlogica. De [timeline](../../content/goal_presentation.lua)
bepaalt wanneer de spelerskaart, de stem en de stand volgen. De ploeg moet nog
steeds op het veld klaarstaan voordat de aftrapclip mag starten.

| Origineel | Directe vertaling en bewijs |
|---|---|
| `16fae..16fc6` | `game/score.award`: de byte `+18` van de maker verhogen, dan op precies 3 en 6 testen. Geen herhaling bij 9. Geen joystick- of teamtotaal. De normale eigen-doelpuntprocedure komt hier niet. |
| `17118..17144`, `172e6..1730c` | Na GOAL verschijnt eerst de kleine spelerskaart. De controller geeft opdracht `13` of `14`, met het teken van de scorende kant. Taak 31 moet die bevestigen vóór opdracht `12` (de grote stand). De bestaande actorviering gaat ondertussen door. |
| `233bc`, `236b8`, `236d6`, `23b70` | `score_art.py` zet de originele regels en posities per aankondiging in één sparse tegelcomposiet. De cart schuift de werkelijke tegels; er wordt geen screenshot afgespeeld. Bij zes goals bedekt de onderste regel een deel van de gouden/witte letters van de spelerskaart: de PF-aankondiging ligt vóór die FIX-tekst. |
| `23cd2 / 23dd2`, `23d64 / 23e66`, `1ac4` | `content/goal_presentation.lua` → `milestone_voice` → `game/goal_presentation.lua`, `sound_bank.py`: pas wanneer de letters midden op het veld staan, speelt cue `0e` of `4a`. In beide richtingen geeft de kast 82 ticks later KEY OFF. De eerste sample is dan klaar; de tweede nog niet. De langere uitspraak gebruikt een eindige articulatie: de originele EN-firmware ontvangt de noot en zijn vaste release in afzondering. Alleen de ES-volumestappen verlaten die bouwproef; de PCM komt uit de originele sample-ROM. Geen veronderstelde lineaire fade of opgenomen wedstrijdgeluid. |

**Kast en cart onafhankelijk.** In de capture is alleen het aantal eerdere persoonlijke goals vóór de increment op twee of vijf gezet. Voor Frankrijk ziet de originele trace: paneel/opdracht `145b`, PF-letters `145e`, stem `1486`, bevestiging en grote-scoreopdracht `14d8`, grote-scoreletters `14db`, opnieuw vrij `1555`. Voor de VS zijn de overeenkomstige eerste vier ticks `ec4/ec7/eef/f41`, met de tegengestelde schuifrichting. De gecontroleerde Franse gastproeven verifiëren ook de oorspronkelijke beweging, camerabaan, aftrap en het verwijderen van de naam op `1686`. De samples in halfbank 1 heten in de oorspronkelijke directory `HAT TRICK` (13) en `DOUBLE HAT` (29). Referentie voor pen- en ES-registergedrag: [MAME F3](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp) en [MAME ES5505](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp).

**Gewone releasecore, zonder state-injectie:**

* Eén credit, zeven gewonnen wedstrijden, zes hattrickaankondigingen; de landen, 0:00 en de eindstanden (waaronder **10–0**) zijn uit het videobeeld gecontroleerd. De kampioensfoto is 71.680/71.680 pixels gelijk aan World; de gesproken SUPER HERO-zin correleert 0,9993 over 1,35 s.
* Een afzonderlijke betaalde **tweespelerwedstrijd** bereikt ook de dubbele. Vóór de letters in beeld schuiven staat er **USA No. 3 – M.HECT – SCORE: 6 – FOUL: 0** (teamstand 11–0). Voor de gewone aankondiging zijn 6.872/6.872 dekkende beeldpunten vergeleken, voor de dubbele 12.856/12.856, rechtstreeks tegen World. Geen claim over de onafhankelijk bewegende grasmat of spelers.
* In de normale stereomix lopen de tribunes door. Voor de stemvergelijking is dezelfde input ook afgespeeld met uitsluitend de twee omroepvolumes op nul in een **private meetkopie**: geen gameplay- of klokwijziging. De schermen zijn identiek; het verschil tussen de publieke audiocallbacks is exact gelijk links/rechts. Dit verschil correleert **0,9975** voor HAT en **0,9996** voor DOUBLE met de oorspronkelijke DAC. Op dezelfde uitlijning correleert de uitklank van DOUBLE nog 0,9989; zonder de originele release blijft daar ongeveer vijfmaal te veel signaal over. De hele wedstrijdmix is nadrukkelijk **niet** identiek: de overeenkomst daarin is 0,8194 en 0,7473. De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-hattrick-meting.json) bevat vensters, beelden, gain, negatieve controle en bronstanden.
* Twee volledige extracties leverden 92 identieke bestanden op. Ten opzichte van de spelerspaneelbuild is de cart 47.180 bytes groter: onder meer twee extra unieke 16×16-tegels, 128 plaatsingen en de twee uitspraken; geen extra VRAM-pagina.
* 120 gasttests in 35 suites; FOUL, YELLOW CARD, RED CARD, EXIT en FREE KICK opnieuw op de release tegen World vergeleken. Ook de vier SDL-hostpoorten en de twee deelnemende cartspelers opnieuw gedraaid. De laatste 1.938 release-presentaties rond de dubbele op WSL (software, ongepaced, zonder capture) bleven alle binnen de frameperiode; geen fysieke Mini-meting.

### Zelf herhalen

Gebruik de privé-ROM en de buildomgeving uit [kaartmuziek](kaartmuziek.md). `W` is een lege privédirectory; `S=carts/2026/dev/tools`. Een volledige extractie gebruikt de huidige `--mame`; geen vastgezette BMSX-versie. De twee meegeleverde gzips onder `dev/replays` bevatten **alleen** fysieke schakelaarflanken en screenshotverzoeken.

```sh
for route in goal us-goal; do
  for prior in 2 5; do
    npm run test:exec -- "$PY" "$S/capture_player_info.py" --mame "$MAME" --rom-dir "$ROMS" \
      --route "$route" --previous-goals "$prior" --wav --out "$W/$route-$prior" || exit 1
  done
done
# Speel hattrick-beker-input en dubbele-hattrick-twee-spelers-input ieder in zijn
# eigen map af met de standaard softwarehost uit kaartmuziek.md (géén mute).
npm run test:exec -- "$PY" "$S/milestone_pixels.py" "$ROMS/intcup94.zip" "$W/us-goal-2" "$W/beker/screenshots/frame_09770.png"
npm run test:exec -- "$PY" "$S/milestone_pixels.py" "$ROMS/intcup94.zip" "$W/us-goal-5" "$W/versus/screenshots/frame_15804.png"
npm run test:exec -- "$PY" "$S/milestone_audio.py" control dist/2026.rom "$W/stil.rom"
```

Neem de publieke stereo-PCM op met `libretro_pcm.gdb`. HAT: start-/stopcapture **09716 / 09880**; DOUBLE: **15758 / 15938**; SUPER HERO: **81153 / 81391**. Herhaal voor HAT en DOUBLE met de meetkopie, niet voor het beeldbewijs. Maak met `probe_sound.lua` een afzonderlijke originele DAC-opname per cue (zie kaartmuziek): `IC94_COMMANDS=0e`, `IC94_COMMANDS=4a`, en nogmaals `4a` met `IC94_NOTE_GATE=82`; gebruik `IC94_END_FRAME=790`. Controleer met `milestone_audio.py compare 0x0e <note0e> <paid.raw> <control.raw>` en `compare 0x4a <gated> <paid.raw> <control.raw> --ungated <note4a>`. Voor de bekeruitslagen gebruik je `cup_pixels.py --route hattrick`.

Vervolg: [doelpuntomroeper en beide fanfares](doelgeluid.md). De drie commando’s `7d/7e/7f` uit deze eerdere overdracht blijken stemmen, niet de muziek. Het verslag scheidt hun echte startmomenten van die van `54/79`.
