# Van de kast naar het veld — International Cup ’94, World 2.2O

De cart begint op het World-titelscherm. **5** (of RB) werpt een munt in;
**1** (of Start) start voor één credit de wedstrijd USA–Frankrijk. Start
ingedrukt houden terwijl de munt valt is geen tweede druk. Na GAME OVER keert
de kast terug naar de titel. De intro, attractwedstrijden, land- en spelerkeuze
zijn daarmee niet gereconstrueerd.

## Van originele instructie tot speelbaar gedrag

| World 2.2O | Eigenaar in de cart | Controle |
|---|---|---|
| `39e42`, `3a030`, `3a648` / `1b4a2`, `1d874`, `1d8ce` | `game/cabinet`, `game/switches`, `video/title`; FIX-tekst, paletten en logo uit ROM | Koude MAME-kast, zonder invoer t/m frame 2160. Het heldere titelframe komt op **71.680/71.680** actieve pixels overeen in RGB555 (de 320×224 binnen BMSX 320×240). Daarna afzonderlijk de munt en het startpaneel getest. Geen pixelclaim voor het hele intro. |
| `3ee6 → 2ca6e`, `2cfac`, `2d1ae`, `185ea → 18752` | `game/penalties`: aftellen, stuiterende krachtmeter, vastzetten en richting op het moment van balcontact | `penalties_assert.lua` vergelijkt per poging kracht, richting, raakmoment, beslistick en tussenstand. |
| `18824`, `18b30`, `18d1a`, `18eba`, `2ccb0 → 3f12` | `game/penalty_keeper`, balvlucht, net en beslissende serie; `video/penalties` tekent de andere pitch, nemer, keeper, kracht en score | Twee MAME-wedstrijden met dezelfde **gecontroleerde 1–1 bij afloop**, daarna alleen kastinvoer. Zonder ingrijpen: 0–3 na zes pogingen. Met hoog schieten en zelf keepen: 2–0 na acht. De sudden-death-beslistabel is apart getest; geen claim van een volledig koud uitgespeelde sudden death. |
| `1898 → 7f948[cue]`, vervolgens `19e4` (type 2) | `dev/tools/sound_bank.py` en `game/sound.lua`; aanroep op het moment van de spelactie | Onafhankelijke vergelijking tussen MAME-DAC en het openbare PCM-blok van de native Libretro-core. |
| `a6a8 → a6ee → a6f6 / a700` | `game/attack`: hakpass geeft pass, speciaal effect en **FINE PLAY** | Koude wedstrijd, route `touch-far`: op veldtick `30f2` kwamen `19 / 30 / 07 / 1c` van retouradressen `8468 / a6fe / a708 / 7bf0`. Gelijktijdige stemmen blijven hoorbaar. Geen tekst toegevoegd. |
| `e7a2`, `e7c6`; `237fa → 23ce4` | `game/full_time`, `game/set_piece`, `game/penalties`: geaccepteerde continue spreekt **NICE FIGHT**; bij de betreffende hervatting spreekt de omroeper | In de betaalde shootout-vergelijking: `2cf4:08`, `2d80:22` (fluit), `2dd9` start PK-opschrift, `2e01:0b` (PENALTY KICK). Het opschrift en de stem beginnen niet op dezelfde tick. |

De penalty- en titelbeelden zijn opgebouwd uit de ROM, niet uit schermafdrukken.
De tien textuurpagina’s voor het gewone veld worden hergebruikt: de strafschoppen
gebruiken er zes; de betaalde startachtergrond gebruikt eerst twee stroken van
256×32 texels. Geen tweede resident speelveld.

## Wat je werkelijk hoort

Negentien vaste World-geluiden: twee dribbelgeluiden, sliding, pass, schot,
bal aannemen, keepershanden, fluit, net, bijzonder effect, gejuich en munt,
plus **FINE PLAY, NICE FIGHT, THROW IN, CORNER KICK, PENALTY KICK, GOAL KICK
en TIME UP**. De namen in de originele instrumentdirectory zijn ondubbelzinnig:
halfbank 1, record 6 = `FINE PLAY`, 7 = `NICE FIGHT`, 13 = het afzonderlijke
`HAT TRICK`. Dat laatste is geen identificatie van een zin “NICE TRICK”.
De instrumentdirectory en de Q9-samplegrenzen komen uit de
originele sample-ROMs. De meting in `effects.csv` legt de vaste ES5505-instelling
bij het starten van ieder van die instrumenten vast. De extractor controleert
het instrumentrecord en berekent de klank met de originele fase, vier filters
en logaritmische niveaus; hij leest geen opname van een wedstrijd.
De geluidsbron blijft BADP in gemapte cart-ROM (**308.026 bytes** samen voor
de 19 bronnen, plus 76 bytes cue/niveau). De cart verdeelt deze eindige noten
over 16 APU-stemmen. Geen kopie van de samplebanken in main-RAM, en geen
allocatie per trap of lettergreep. Dit is niet de originele algemene
stemtoewijzing voor alle muziek en effecten.

| Fysieke native route | Originele cue | Start van vergeleken venster in het native geluid | Correlatie met MAME |
|---|---|---:|---:|
| kickoff | 5f munt / 22 fluit / 1a schot | 1,241 / 5,003 / 6,269 s | 0,9792 / 0,9926 / 0,9974 |
| throw_in | 09 THROW IN | 8,559 s | 0,9992 |
| corner / goal_kick | 0a CORNER KICK / 0c GOAL KICK | 10,897 / 10,676 s | 0,9946 / 0,9986 |
| continue | 0d TIME UP / 08 NICE FIGHT | 146,937 / 156,684 s | 0,9996 / 0,9990 |
| shootout | 0b PENALTY KICK | 155,177 s | 0,9997 |
| dezelfde continue, tijdens het hervatte spel | 07 FINE PLAY | 170,246 s | 0,9568 |

Telkens een kwart seconde van het echte 48-kHz linker DAC-kanaal. Voor 07:
de passage vanaf 0,85 s in de oorspronkelijke noot. Aan het begin (0,05 s)
spelen ook het paseffect en balcontact: daar is de correlatie **0,7764**,
precies 38.400 samples eerder. Dit zijn dus geen percentages van een
bitgelijke volledige zin. De callbackmeting staat los van de SDL-uitvoer:
ook op de normale SDL-diskroute zijn munt, fluit en THROW IN teruggevonden.
Geen meting van nul underruns, een browser of een SNES Mini.

## Reproduceren met een eigen set

Stel `ROMS` in op de map met de World-ROM en `MAME` op de MAME-binary.
Gebruik Python met Pillow en NumPy. De cart en BIOS worden normaal **samen**
gebouwd. Onderstaande paden voor ROM, audio, beelden en werkbestanden zijn privé.

```sh
S="$PWD/carts/2026/dev/tools"; T=carts/2026/tests
O="$PWD/.bmsx/intcup94/eigen-titel-pk-audio"; mkdir -p "$O"
python3 "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
for test in "$T"/*_assert.lua; do
  n=$(basename "$test" _assert.lua)
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "$test" \
    --capture-dir "$O/guest-$n" 2026 || exit 1
done
npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" --route title --out "$O/title"
npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" --route touch-far --trace-sound --out "$O/match"
for style in idle played; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route right --shootout "$style" --trace-sound --out "$O/pk-$style" || exit 1
done
for id in 07 08; do
  d="$O/note-$id"; mkdir -p "$d"
  npm run test:exec -- env SDL_AUDIODRIVER=dummy SDL_VIDEODRIVER=dummy IC94_OUT="$d" IC94_COMMANDS="$id" \
    "$MAME" intcup94 -rompath "$ROMS" -video none -sound sdl -wavwrite "$d/original.wav" \
    -nothrottle -nosleep -frameskip 0 -skip_gameinfo -noplugins -autoboot_delay 0 \
    -autoboot_script "$S/probe_sound.lua" -inipath "$d" -cfg_directory "$d" -nvram_directory "$d" || exit 1
done
mkdir -p "$O/dac"; cp "$T/continue_frames.json" "$O/dac/input.json"
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software IC94_PCM="$O/dac/stereo.raw" \
  gdb -batch -x "$S/libretro_pcm.gdb" --args dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so \
  dist/2026.rom --backend software --video sdl --hidden-window --system-dir dist/system \
  --no-audio --rewind off --crt-postprocessing off --dither off --input-timeline "$O/dac/input.json"
npm run test:exec -- python3 "$S/compare_audio.py" "$O/note-08" "$O/dac/stereo.raw" 0x08
npm run test:exec -- python3 "$S/compare_audio.py" "$O/note-07" "$O/dac/stereo.raw" 0x07 --after-attack .85
```

De GDB-proef leest alleen de publieke stereoblokken, vóór de hostwachtrij:
`--no-audio` schakelt hier de SDL-sink uit, niet de APU of de callback. Voer
dezelfde MAME-proef met `IC94_CONTROL=1` uit om de koude achtergrond zonder
commando vast te leggen.

## Geteste stand

De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-titel-strafschoppen-geluid.json) registreert de
geteste bronnen en uitvoerbestanden, niet een voorgeschreven engineversie.
Alle **69 gastcontroles** in 20 suites slaagden. De 15 fysieke
Libretro-tijdlijnen zijn vanaf de nieuwe koude kast met munt en Start gedraaid.
De Amerikaanse goal en de Franse doeltrap gebruiken opnieuw geverifieerde
schoten: de native beelden tonen daadwerkelijk 1–0, de coachreacties en een
Franse aftrap, respectievelijk GOAL KICK en de Franse keeper die uittrapt.
Een verschuiving van alle oude knopmomenten met een vaste tijd was hiervoor
niet voldoende.

**Ook zonder ingestelde beginstand is de strafschoppenserie bereikbaar.**
In `shootout_frames.json` start de release met een lege kast. Dezelfde
Amerikaanse aanval levert 1–0 op, Frankrijk maakt gelijk, en het spel
sluit de reguliere tijd zelf af op 1–1. Met één extra munt en Start kiest
1P de PK GAME. De originele stem is gemeten, de speler scoort de eerste
strafschop met richting en schotknop en verdedigt daarna tegen Frankrijk.
Na verlies van de serie verschijnt opnieuw het continue-aanbod; zonder munt
keert de titel terug. Dit is een fysieke BMSX-route, geen bewering dat het
hele reguliere wedstrijdverloop gelijk was aan een originele MAME-wedstrijd.
Alle zeven genoemde omroepstemmen zijn op deze en de andere native routes
aan de geluidsuitgang gevonden. De routes en de PCM-opnamen zijn geen benchmark.

## Waar verder

1. **Muziek en samengestelde omroep.** De betaalde start geeft opdracht `53`:
   type 0, sequens 03, volume 67 (alle getallen hex). In de eerste vijf seconden
   noteerde de echte geluidsprocessor **250** nieuwe ES5505-noten. De
   World-sequensen `95 / 89 / 88` (aftrap, eerste wedstrijd, GAME OVER) spelen
   al elk twee inzetten met acht videoframes verschil en een ander niveau.
   Volg de muziekprocessor vanaf de `81 / 86`-pakketten naar tempo, noten,
   instrument, stem, loop en envelope. Niet vervangen door één stille trigger,
   één droog sample, een eigen melodie of een opgenomen muziekmix.
2. **Kaarten.** Zonder fixture geeft de oorspronkelijke route `--route wide-shot --trace-sound` achtereenvolgens de overtreding (banner 06), geel (07) en
   vrije trap (03), met stemcommando’s 03 op tick `aa8`, 05 op `b26`, 04 op
   `c59`. Volg de beslisser vóór de banner, inclusief slachtoffer en
   kaartenteller; de cart kent geel/rood nog niet toe. Deze proef toont geen rood.
3. De overige bellers van 07 (o.a. `a870 / ab5a / ac3e`), overige
   coachreacties, verdere shootoutanimaties, landen, rondes en eindscherm
   blijven open. Zie het [eerdere eindsignaal](eindsignaal.md) voor de
   afzonderlijke wedstrijdresultaten en grenzen.

Referentie voor de hardwaregrens: MAME
[F3 ROM en scherm](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp),
[F3 playfield en FIX](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp),
[Taito Ensoniq-board](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_en.cpp)
en [ES5505 fase, filters en volume](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp).
De genoemde spelsituaties en programmagegevens zijn onderzocht in de ’94-ROM,
niet afgeleid uit de naam van een Power Goal-sample.

Vervolg: [zeven velden, tegenstanderkeuze en het kampioensbeeld](wereldbeker.md).
