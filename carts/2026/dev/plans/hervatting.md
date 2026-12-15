# Een doelpunt onderbreekt de wedstrijd, maar begint geen nieuwe

**Vervolgmeting:** [inworp, hoekschop en doeltrap](uitbal.md). De oude OUT/Start-grens hieronder beschrijft deze eerdere meetstand, niet de huidige cartridge.

Speel VS–Frankrijk. Na de goal vieren de spelers, reageert de bank en beweegt de camera terug naar de middencirkel. De ploeg die het doelpunt tegen kreeg neemt de aftrap; de klok loopt vanaf de oude tijd verder. Je hoeft niets in te drukken. De eerdere [doelmeting](doelpunt.md) blijft de vergelijking van net, klok, portretten en groot scorebord. Alleen bij een **uitbal** geeft deze versie nog `OUT   START: NEW MATCH`.

## Van de ’94-ROM naar een speelbare scène

Adressen in deze tabel horen bij International Cup ’94, World 2.2O. De Power Goal-C-referentie en gedeelde F3-extractie blijven beschikbaar; geen van de zeven vieringen is op basis van oppervlakkige overeenkomst uit Power Goal overgenomen.

| MC68020-code | Wie doet wat in BLua32? | Wat is vergeleken? |
|---|---|---|
| `16e78..16fb6 → 24ac6`, looproutines `240be/24106/24302` | `game/score.lua` kent de treffer toe. `rules/celebration.lua` kiest de variant. `goal_actors.lua` verdeelt de rollen. `actors/celebration/lead.lua` regisseert de maker. `celebration_motion.lua` berekent de routes met de oorspronkelijke woordstappen, bochten en afronding. Afstand nul, een gedeeltelijke laatste draai en een extra stap buiten beeld hebben elk hun eigen gedrag. | X, Y en richting van de maker op **iedere tick** van de viering, inclusief standen aan beide uiteinden van het veld. |
| `247b6/248ac/249f2`, `24dde/24e0a`, `24f2a`, `251c6..25426` | `content/celebrations.lua` bevat de pose- en rekwisiettimelines. Loopritme en spronghoogte volgen de beweging, niet een vaste scèneduur. Bij de glijvariant verschijnt de oorspronkelijke animatiecursor `24d92` daadwerkelijk als Q16-Y-stap. De rij wacht tot ook de laatste medespeler er is. | Uitgegeven pose tijdens het gemeten gebaar en de tick van terugkeer bij alle zeven reguliere varianten; niet alle mogelijke ontvangers/partnerkeuzen of iedere deelcomposiet zijn afzonderlijk vergeleken. |
| `173d4..174d0`, `1324c`, `dca6/dcf4`, `9d9e` | Verliezende veldspelers en keeper ronden hun huidige actie af; winnaars en verliezers keren via hun eigen taken terug. `goal_restart.lua` wacht op de veldspelers. | Posities van **twintig veldspelers** bij de nieuwe aftrap, met twee verschillende opstellingen. Eén Franse meting begint terwijl de Amerikaanse speler in slot 7 nog een vorige actie uitvoert. |
| `16b78/16c3e`, `68e4`, `2505c/24ffc → 25554` | `video/camera.lua` volgt de laatst gepubliceerde projectie; vóór bank en veld wordt de nieuwe projectie zichtbaar. Taak 7 beweegt het bestaande balrecord in 64 Q16-stappen richting midden en verandert de lens. | X/Y van de camera, kanteling en brandpuntsafstand tijdens de route; bal-X/Y en beide lenswaarden op elk van de 64 terugkeerstappen. |
| `21ca6`, `2220c/223f2`, `22aea..22d86` | `touchline.lua` en `goal_line.lua` draaien zitbank en zestien personen achter de doellijn, met hun eigen animatietoestand. Een zichtbare persoon kan de bal terugkaatsen. De camera bepaalt welke personen de gedeelde toevalsgenerator gebruiken. | Geordende (tick, persoon, composiet)-publicaties voor beide coaches en personeel langs de doellijn. In variant 1 zijn o.a. `412440/412480/412400` echte gebruikers van de generator. Geen extra willekeurige stap of wachttick om de verwachte aftrap te forceren. De botsingsanimatie met twee composieten is niet in deze zeven opnames afgedekt. |
| `17210/181c6/1725e/17a6c` | Geen nieuw matchobject: score, individuele doelpunten, klokfractie, spelers en bal blijven bestaan. De twee neutrale coachportretten en KICK OFF gaan vooraf aan de gewone balverovering, op de tick ná het fluitmoment. | Tick van middenstip, aankondiging, vrijgave en eerste bezit; eigenaar, balvlaggen, positie, koers, snelheid en verticale snelheid. |

### Welk bewijs is natuurlijk en welk gecontroleerd?

De twee gewone MAME-opnames beginnen bij het aanzetten van de kast: munt, Start, landkeuze en fysieke knoppen. De overige vijf gebruiken dezelfde Franse wedstrijd maar schrijven **één variantbyte** op `16fae`. Ze bewijzen het verloop ná selectie, niet dat die selectie bij die score of binnen die koude wedstrijd vanzelf zou voorkomen. Onderstaande getallen zijn **hexadecimale arcade-gameticks**, geen BMSX-video- of hostframes.

| Oorspronkelijke keuze | Scène | Terug naar midden | Bal geplaatst | KICK OFF | Spel vrij |
|---|---:|---:|---:|---:|---:|
| VS scoort, rij (7), natuurlijk | e40 | 1049 | 1085 | 116c | 11e8 |
| Frankrijk scoort, zijlijn (4), natuurlijk | 13d7 | 1671 | 16c2 | 1735 | 17b1 |
| Late voorsprong (1), gecontroleerd | 13d7 | 14ef | 152b | 1645 | 16c1 |
| Glijviering (2), gecontroleerd | 13d7 | 162d | 1669 | 16d0 | 174c |
| Solo (3), gecontroleerd | 13d7 | 160d | 1649 | 16b9 | 1735 |
| Springend duo (5), gecontroleerd | 13d7 | 16a5 | 16e1 | 178a | 1806 |
| Lopend duo (6), gecontroleerd | 13d7 | 16a7 | 16e3 | 178c | 1808 |

Na 1–0 krijgt de Franse speler in slot 0 de bal op `11e9`: vlaggen `c001`, (27,3669), richting 248, snelheid 26, verticale snelheid 684032. De klok staat op **1:27**. Na 0–1 krijgt de Amerikaan in slot 0 de bal op `17b2`: `8000`, (−30,3727), richting 112, dezelfde snelheden en **0:53**. De gasttest voert vanaf de invoerregisters dezelfde wedstrijdtaak uit als de cart; de verwachte digests zijn geen cartresources. De native scenario's starten zonder geïnjecteerde registers, maken hun eigen doelpunten en spelen na beide aftrappen verder. Ze reproduceren niet het hele arcade-inputverloop.

## Een viering aanpassen

Kies de variant in `rules/celebration.lua`. Combineer looproute, eindgebaar, ondersteuning en cameravoering in `content/goal_routines.lua`. De keuze verandert de toekenning van het doelpunt niet. Bewerk in `content/celebrations.lua` de paren **{duur in veldticks, pose-offset}**. De basis per kijkrichting staat in `content/footballer_poses.lua`. Bij het kwartet houdt de maker de eerste pose al vast op de ontmoetingsplek. Zijn clip slaat daarom de eerste regel over. Bij de sprong stopt de rekwisietclip zodra de speler landt.

`game/goal_restart.lua` geeft elke speler zijn beurt in veldvolgorde. De speler-FSM in `actors/celebration/director.lua` geeft bij aankomst of clipeinde diezelfde beurt door. De groep wacht op werkelijke aankomst, niet op een schatting in een timeline. De knielende maker van een eigen doelpunt geeft de groep na 420 ticks vrij. De wedstrijd wacht voor de aftrap ook op de terugkeer van de andere spelers.

Controleer bij wijzigingen `tests/celebration_assert.lua` en de bekerreplay. De test voor een eigen doelpunt begint met een ingestelde balsituatie en toetst de reactie tot aan de spelhervatting; het is geen extra MAME-opname. De bekerreplay vergelijkt ook de afzonderlijke beeldlagen per speler. Een staande pose gebruikt extra lagen die niet onder een groepspose mogen blijven staan.

## Opslag, uitvoering en regressies

De twee spelhelften delen één rij van zestien personen. De cart bewaart hun toestand per wedstrijd, hergebruikt de zichtlijst en test eerst de begrenzing van de hele rij. Elke speler hergebruikt zijn route en na de eerste viering ook zijn rolgegevens. Er is één handmatig gestuurde vieringstimeline per deelnemer die een clip speelt. De lenstabel en de extra originele poses staan in de ROM; het spel houdt geen hele atlas in RAM. De privé-extractie levert 3.739 composieten, 25.189 unieke 16×16-pentegels, 43.450 componentcellen en 67 paletrijen op. Twee onafhankelijke extracties zijn byte voor byte vergeleken. De expliciete VRAM-toewijzingen (inclusief twee 320×240-framebuffers en de bestaande tegelcache) bedragen 1.282.944 bytes, exclusief uitlijnruimte en overige BIOS-toewijzingen. Dit is geen meting van piek-RAM.

Bij de native wedstrijd gaf de kern een databusfout. Een opgenomen blok kan over twee pagina’s lopen. De publicatie van het CALL-feedbackslot gebruikte het offset van de afsluitende CALL op de **invoerpagina**, niet op de pagina van de CALL. Daardoor veranderde een nieuwe callee de onmiddellijke operand van een ander gedecodeerd commando. `CPU::publishNativeCompilation` koppelt de feedback nu aan de pagina en PC van de uitgevoerde CALL; er is geen extra check of instructie in de gegenereerde aanroep. Het native regressiegeval voert na de callee-wissel ook het andere commando opnieuw uit: rood met de eerdere publicatiecode, groen met de correctie. Dezelfde ongewijzigde wedstrijd-ROM gaf met de eerdere core vier keer een busfout en liep met de correctie vier keer door. Het TS-pad heeft geen overeenkomstige beschrijving die de immediate op een andere pagina kan overschrijven.

Referenties bij de implementatie: [MAME: F3-video](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp) voor lijn- en spriteprojectie, [ScummVM: Actor::actorWalkStep](https://github.com/scummvm/scummvm/blob/master/engines/scumm/actor.cpp) als vergelijking voor beweging over meerdere ticks. De exacte stappen komen uit de ’94-programmacode. Voor CALL zijn ook `third_party/luajit/src/lj_record.c:lj_record_ins/rec_call_setup/rec_call_specialize` gelezen: de recorder consumeert de huidige instructie en callee en bewaakt de callee in het spoor. De [LuaJIT-recorder](https://github.com/LuaJIT/LuaJIT/blob/v2.1/src/lj_record.c) heeft niet het BMSX-publicatiemodel met gedecodeerde gastpagina's. Dezelfde Lua-loop met een wissel van builtin naar Lua-closure is uitgevoerd in LuaJIT (incl. IR/native disassembly) en de BMSX-gast. De directe native regressie is nodig om de fout in de BMSX-publicatie te raken.

De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-hervatting-meting.json) bevat ruwe bestandsvingerafdrukken, afgeleide vergelijkingen, gasttests en de metingen per native route. Met gemeten software-Libretro op WSL, zonder audio/pacing: p99-buckets 0–2 ms; hoogste retro_run 2,361 ms in deze reeks, nul over-budgetframes. Dezelfde Amerikaanse route is ook rechtstreeks met de afgeleverde bestanden via WSLg/Wayland gespeeld, met pacing, SDL-softwareweergave en verborgen venster. Na het opwarmen: 899/899 frames gepresenteerd, p99-bucket 4 ms, maximum 5,900 ms, geen budgetoverschrijdingen, gemiste deadlines of weggevallen beelden. Alle tien schermbeelden waren byte-identiek aan de ongepacete route. Dit meet geen Windows-DLL, browser, audio of SNES Mini. Bronstanden in de meetstaat dienen alleen voor herleidbaarheid.

## Herhalen uit de eigen ROM

```sh
S=carts/2026/dev/tools
O="$PWD/.bmsx/intcup94/mijn-hervatting"
mkdir -p "$O"
python3 "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- 2026
npm run build:cart -- 2026 --debug
for route in flank-shot right; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route "$route" --trace-restart --out "$O/$route" || exit 1
done
for k in 1 2 3 5 6; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route right --trace-restart --celebration-variant "$k" --out "$O/variant-$k" || exit 1
done
python3 "$S/restart_digests.py" "$O"/{flank-shot,right,variant-*}
for s in celebration restart score boot kickoff attack duel opposition flight reaction regroup keeper service distribution; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "carts/2026/tests/${s}_assert.lua" 2026 || exit 1
done
npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test tests/carts/powergoal/intcup94_reuse_assert.lua powergoal
npm run test:exec -- ctest --test-dir build-libretro-wsl -R '^bmsx_cpu_compiled_calls_tests$' --output-on-failure
```

Speel voor de native vergelijking de zeven gewone inputbestanden onder `carts/2026/tests/*_frames.json`, met een gebouwde Libretro-core en de [hostinstructies](onderschepping.md). Gebruik een eigen uitvoermap per route, warm 285 frames op en laat de run doorlopen tot na de laatste capture. Vergelijk de portretten rechtstreeks met de originele ROM-pennen; op alle vier beelden kloppen beide vlakken van elk 6.400 ondoorzichtige BGR555-pixels:

```sh
# USA en FRA verwijzen naar de outputmappen van de native doelpuntroutes.
for args in "$USA/screenshots/frame_00556.png 0x11 0x0f" "$FRA/screenshots/frame_01106.png 0x1f 0x01" \
            "$USA/screenshots/frame_00988.png 0x10 0" "$FRA/screenshots/frame_01780.png 0x10 0"; do
  read -r frame left right <<< "$args"
  npm run test:exec -- python3 "$S/score_pixels.py" "$ROMS/intcup94.zip" "$frame" "$left" "$right" || exit 1
done
```

Dit is niet hetzelfde als een pixelvergelijking van het volledige veld, camerabeeld of iedere overgang. Alle chipinhoud en afbeeldingen blijven lokaal.

## Volgende speelbare stap

Pak de **gewone uitbal** als eerste: stuur vanaf de aftrap over de zijlijn, leg de balvlag en laatste aanraking vast, volg de veldcontroller tot ingooier, medespelers, camera en eerste geldige aanraking. Vergelijk ook een over de achterlijn geschoten bal van beide ploegen; niet elke uitbal is een inworp. De cart herkent de lijn al, maar roept hiervoor nog geen originele hervatting aan. Werk daarna door aan het eerste algemene AI-verloopverschil na `b42`, de nog niet koud bewezen eigen-doelpunt-/partnerpaden, verdere spelersacties, tijdsignaal, tegenstanders en toernooi, oorspronkelijke overige beelden (inclusief **YOU ARE SUPER HERO**), effecten, stemmen en muziek. Geluidsaanvragen in de figuurtaken zijn geen hoorbare weergave.
