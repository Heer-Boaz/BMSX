# Wat de World-kast aanstuurt, en wat de cart laat horen

**Instelling van de kast:** de tribunes uit deze proef horen bij `CHEERS: WITH`. De World-fabrieksstand laat specifieke commando’s weg, niet het hele publiek of alle geluid. Beide standen zijn nu [in dezelfde kaartwedstrijd vergeleken](kaartmuziek.md).

**Vervolg:** de destijds openstaande 53 draait nu in de cartridge. Zie [selectiemuziek, stereovergelijking en bekerreplay](selectiemuziek.md).

De eerste wedstrijd begon in de cart midden in de aankondiging. Zowel bij Start als in volgende rondes begint het veld nu bij de oorspronkelijke presentatie: 69 gameticks vóór de veldspelers. De klok voor een vervolg schuift nog steeds door; het spel zelf gebruikt geen vastgelegde route of opname.

| World 2.2O | Eigenaar op BMSX |
|---|---|
| Titel: taak `39e42`, `3a124`, eerste actor `3a9d0`. Gezien op kastticks `057c → 064f`, dus 211 ticks vanaf de titel. | `game/cabinet`: eenmalig **34**, instrument `TITTLE`. Dit is niet de keuzemuziek. `39ecc` slaat de andere titelsequence over voor de variantwoorden op `7fffa/7fffe` van deze ROM. De volledige geanimeerde entree en attractwedstrijd zijn niet overgezet. |
| `3ba6/3bb0`, `23cd2/23dea`, tabel `237fa` | `game/match`, `score`, `full_time`: tribunes, de oorspronkelijke aankondigingen **1ST GAME** tot en met de finale, **KICK OFF** (ook na een doelpunt), **GAME OVER**. Koud USA–Frankrijk: gameticks `090c` beide tribunes, `0934` eerste wedstrijd, `09ec` aftrap. |
| `7f7e..7fb2`, `175e4/1765c/176fc/17d32`, `123be`, `16e58/16fd2`, `1718a/17a6c`, stoplijst `3ffe` | `game/stands` en de betrokken wedstrijdtaken. Twee afzonderlijke tribunes tijdens het spelen. Bij een verandering van veldzone (magnitude van de bal-X, vijf zones) veranderen de bestaande stemmen van niveau, zonder dat ze opnieuw beginnen. Bij een onderbreking, redding en doelpunt starten de betreffende andere publieksprogramma's; bij het eindsignaal eindigen de vier veldkanalen. |
| `12d62..12d72`, EN-score `C29284` | `game/special_keeper`: alleen bij de **eerste** inslag van de meegesleurde Hyper-keeper in het net. Eén slag en vijf overlappende percussie-inzetten; dus niet zes kopieën van een opgenomen klap. |
| `C158b4/C158a6`, `C158cc`, `C1475e/C14884`, `C15940` | `dev/tools/en_score.py`: directory met **acht headerbytes**, relatieve trackpointers, eigen EN-mixerstrip en tempo. De delta geldt **na** het event; E6 draagt een lange rust. Dit corrigeert de eerdere verwijzing voor **91/92**: werkelijk `C27054/C270c8`, keys 46/48, velocity 125 en 93, niet de twee voorafgaande scores. |
| EN-index `C1b452`; KANSEI*1, *3, *5 en *9 in de sample-ROM | `sound_bank.py` en `stadium_sound.py`: golfvormen, woordadressen, fase, filter en lus uit het instrument; de vaste patchinstellingen zijn tegen afzonderlijke ES5505-inzetten gemeten. Bij *5 ligt de loopstart **vóór** het attackadres. De cart bewaart toch maar één periode. Niet alle publiekskanalen gebruiken vier laagdoorlaatpolen. |

De opbouw volgt MAME's [Taito Ensoniq-board](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_en.cpp) voor het bankadres en [ES5505-datapad](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp) voor fase, voorwaartse lus, filterpolen en logaritmische versterking. Er wordt geen gemengde muziek of spraak uit een MAME-WAV in de cart gestopt. `ic_voices` is een gemapt programma: hoogstens zes korte startopdrachten, één ROM-bron per unieke sample/pitch/filter en aparte gain en aanloop per stem. De vier publiekskanalen gebruiken vier vaste van de zestien APU-slots; de overige twaalf blijven voor effecten en stemmen. Geen audiodata in de Lua-heap, geen nieuwe Lua-tabel per inzet. De lange tribunestrips hebben ieder hun **eigen** APU-sampledeadlines; opnieuw aanslaan bij de volgende noot is iets anders dan de veel kortere instrumentlus.

**Nog open:** de originele selectiecompositie **53** (EN 03, na de munt, `1b4b4`), kaartmuziek **65/66** en overige muziek vereisen nog de muzikale patch-enveloppen, pitchbend, polyfonie en transport. Zet geen generiek lied onder het veld of het koude titelscherm. De uitklank van de percussielaag van **96** is niet identiek: `C04e2c` is de drumlaag, `C19824..C19886` de key-off met een ROM-snelheidstabel op `C089dc`. Ook de 86h-gainslew, de korte EN-startverschillen tussen strips en de volledige F3-eindmix zijn niet nagebouwd. Het gewone publiek, de stemmen en de titelklank zijn géén bewijs dat het volledige audiosysteem klaar is.

**Opnieuw maken:** gebruik een **lege** privé-uitvoermap voor `prepare_cart.py <eigen intcup94.zip> --out <map>`; vervang de gegenereerde assetset, meng hem niet met oude `ic_sfx_*`-bestanden. Zet voor MAME `IC94_OUT` op een lege privédirectory, `IC94_COMMANDS=3c` (dan apart `6b`, `34`, `89`, `95`, `96`) en gebruik `probe_sound.lua` met `-wavwrite "$IC94_OUT/original.wav"`. `3c+6b` zet beide originele opdrachten in dezelfde ringpublicatie-tick. De Libretro-core neemt de twee tribunes gelijktijdig op; `compare_stands.py` vergelijkt die opname met de som van de twee **onafhankelijke** originele DAC-uitgangen. De meting en de actuele audio-replay staan bij dit document. Historische fysieke replays slaan niet automatisch op dezelfde hostframes na herstel van de veldintro.

## Wat er tijdens de volledige bekerproef misging

In ronde vier won een tegenstander de bal met een sliding en werd zelf getackeld **voordat zijn sliding afliep**. In de eerste bouw bleef na het daaropvolgende doelpunt één speler op de middenstip wachten. Zijn oude sliding was met de programmateller van de voltooide val hervat. Dat was geen traagheid: de hervatting kwam niet en de stock Libretro-core eindigde in de BIOS-monitor.

De World-ROM onderbreekt die taak op `7658/0af4`. Zowel de gewone val (`c646`) als de captainvariant (`c028`) eindigt via `c674/c684 → 9d9e`: **MOVEA.L A6,A7** verwerpt de oude taakstack, `9dc4/9dce` zet doelrichting en hoogte voor het veld terug. De cart doet dit nu bij de geraakte speler, niet met een nooduitgang op de doellijn. De gewone overname speelt **3A**; de twee valroutes spelen respectievelijk **1E** en **1B**. `tests/reaction_assert.lua:counter_slide` wint de bal tweemaal met echte slidingcontacten en meet de 120 ticks van de gewone val tot de terugkeer in het veld. Referenties: beide taskeinden in de **World**-ROM en MAME’s [68020 MOVEA/JMP/JSR](https://github.com/mamedev/mame/blob/master/src/devices/cpu/m68000/m68k_in.lst).

De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-stadiongeluid-meting.json) onderscheidt de gestuurde gasttests van vier koude, ongemodificeerde native uitvoeringen. In de bekerroute zijn de zeven eindstanden aan de vlaggen en cijfers van het **getoonde beeld** gecontroleerd: één munt, geen extra levens of geschreven scorewoorden. Het kampioensbeeld is 71.680/71.680 gelijke RGB555-pixels; de 1,35 s lange vergelijking van de originele stem **YOU ARE SUPER HERO** met de core-uitgang geeft 0,9986 correlatie. De Hyper-route is een aparte betaalde wedstrijd, niet een in de beker geplakt fragment.

## Bewijs opnieuw uitvoeren

De vier bestanden `dev/replays/stadium-audio-{title,field,hyper,cup}-input.json.gz` bevatten alleen knoppen en schermafdrukmomenten. Pak een bestand uit als `input.json` in een lege privédirectory; de WSL-host met de **release**-cartridge en -core berekent het spel opnieuw. Bijvoorbeeld voor de beker:

```sh
T=carts/2026
D="$PWD/.bmsx/intcup94/reproduce-audio-cup"
mkdir -p "$D"
gzip -dc "$T/dev/replays/stadium-audio-cup-input.json.gz" > "$D/input.json"
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software \
  IC94_PCM="$D/output.raw" IC94_PCM_START_CAPTURE=frame_67209.png IC94_PCM_STOP_CAPTURE=frame_67509.png \
  gdb -batch -x "$T/dev/tools/libretro_pcm.gdb" --args dist/bmsx_libretro_host.wsl \
  --core dist/libretro_bmsx.so dist/2026.rom --backend software --video sdl --hidden-window \
  --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off --input-timeline "$D/input.json"
```

`--no-audio` schakelt hier alleen de hostuitgang uit; de probe leest de S16-stereoblokken van de core vóór SDL. Gebruik de start- en stopframes uit de meetstaat voor de andere drie proeven. Vergelijk met `compare_audio.py <originele-probe> <output.raw> 0x96 --attack-clock es --after-attack .015 --duration .09 --from-second 4`. `es` gebruikt het moment van de ES-registerschrijfactie; `frame` is de onafhankelijke video-observatie van de oudere kampioensmeting. Gebruik voor het publiek `compare_stands.py <origineel-3c> <origineel-6b> <veld-output.raw> --near .72`. Daar worden de twee individuele bronnen enkel in het kalibratievenster gesynchroniseerd, niet opnieuw per meetvenster. `cup_pixels.py <originele-cup> <gast-cup_screen-captures> --route stadiongeluid --replay "$D/screenshots"` controleert zowel de eindprent als de zeven uitslagen.

**Concrete vervolgingangen.** Pak eerst **53** op: speel op de originele World-kast een munt in, volg de zeven EN-strips van seq 03, en vergelijk werkelijke instrumentinzetten, key-off, pitchbend en stereo met de APU tijdens de landkeuze. **65/66** horen bij kaarten; **96** heeft al de zes correcte inzetten maar nog niet de juiste drumuitklank. Visueel is ook de eerste veldentree nog niet gelijk: World zoomt uit vanaf de middenlijn terwijl de cart al de gewone speellens gebruikt en de veldspelers te vroeg toont. Captureer lenswoorden `411916/18/1a`, scroll `408144/40813c` en de inschakeling van de acteurs vóór `094e`; de gemeten tussenstanden staan in de meetstaat. Niet oplossen met een geïnterpoleerde camera of een ingespeeld filmpje.
