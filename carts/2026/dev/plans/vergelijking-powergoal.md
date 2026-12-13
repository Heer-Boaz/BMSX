# International Cup ’94 wordt de cartridge

Doel: de World-versie **International Cup ’94, 2.2O (26 mei 1994)**, niet een
Power Goal-cart met andere namen of plaatjes. De bestaande speelbare
`carts/powergoal/`, de C-reconstructie, de assemblykaart en de extractors
blijven beschikbaar als referentie. De proef hieronder verandert geen van
beide spellen. Op dit vergelijkingsmeetpunt bestond er nog geen speelbare
`2026.rom`; zie inmiddels de [uitvoerbare aftrap en bouwinstructies](aftrap.md).

## Wat kan mee?

| Onderdeel | Wat de vergelijking aantoont | Besluit voor de port |
|---|---|---|
| Draaien naar een richting | ’94 `0xbdd2` ↔ PG `0x170b0`: dezelfde instructies na vervanging van de veld-offset (`+6` i.p.v. `+0x5e`). Alle 256 richtingen × 32 standen gelijk. De ’94-speler roept deze routine daadwerkelijk aan. | De berekening uit `game/field.lua:turn` overnemen; niet de PG-spelersrecord. |
| Toeval | ’94 `0x1fbc` ↔ PG `0x1fbe`: voor **alle 65.536 beginwoorden** hetzelfde resultaat én hetzelfde volgende woord in RAM. | `game/random.lua:advance` kan mee. Wie wanneer een getal trekt, is niet bewezen. |
| Richting en afstand | ’94 `0x7416` ↔ PG `0x4ea8`: beide brontabellen bytegelijk; beide resultaten gelijk op 144 vectoren, incl. nul en signed woordgrenzen. De andere PG-veldroutine `0x2bc1c` wijkt op 64 hiervan af. | De bestaande `keeper_polar` uit `game/geometry.lua` kiezen, niet de routine waarvan de naam het meest voor de hand ligt. Dit bewijst geen keeper-AI. |
| Grondprojectie | ’94 `0x6760` ↔ PG `0x4580`: met de **’94**-camerawoorden en grondtabel, zonder schudden, op 56 veldpunten dezelfde X, Y én schaal. Basiszoom `0x68ca` ↔ `0x4716` is bytegelijk. | Het grondpad van `game/projection.lua:project` is bruikbaar. Geen PG-camera, kantelafhankelijke zoom of bovenaanzicht overnemen. |
| Bal en besturing | Zelfde begrippen (bezit, richting, snelheid, hoogte), maar andere opslag én andere uitkomsten. Zie de balproef hieronder. | ’94-beweging en balstap rechtstreeks uit de ’94-routines porten. De PG-vergelijkingsmethode blijft bruikbaar. |
| Wedstrijd, presentatie en geluid | Beide originele spellen bereiken via bediening een doelpunt met daarop een coachreactie. Diverse oorspronkelijke geluidssamples zijn exact dezelfde, de zichtbare reacties niet. | F3-decoders en meetgereedschap behouden. Gebruik ’94-beelden, animatieprogramma’s, geluidscues en timing. AI, scheidsrechter, bijzondere schoten, herstarts en de volledige muziekaansturing zijn nog niet gelijkgesteld. |

Voor de eerste vier regels draait een **echte BMSX-gasttest** tegen de bestaande,
ongewijzigde Power Goal-BLua32-functies. Vier van vier tests geslaagd; de
verwachtingen komen uit de twee oorspronkelijke MC68020-programma’s, niet uit
een nieuwe Lua-nabootsing. Dit is bewijs voor vier berekeningen, geen schatting
van het percentage herbruikbare spelcode.

### Hoe ver komt de bestaande assemblykaart?

De 315 M19-records bevatten 419 verschillende machinecodebereiken van
minstens 16 bytes. Vier volledige bereiken komen letterlijk op een even
adres terug in het ’94-programma. Dat is een strenge zoekregel, **geen**
percentage herbruikbare logica: alleen al een andere veld-offset maakt een
verder identieke routine onvindbaar. De bewezen draairoutine hierboven is
daarvan een voorbeeld. De vier treffers en hun C-eigenaars staan in de
[meetpunten](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-meetpunten.json).

Twee treffers maken het onderscheid concreet:

- **Paletten:** de volledige 80-byte lus op ’94 `0x331e` is identiek aan PG
  `0x34a8`. De 32 helderheden erachter zijn dat niet. Met alle 65.536
  mogelijke kleurwoorden door beide originele lussen geven maar twee woorden
  dezelfde RGB-uitkomst. Zo geeft `0x1234` in ’94 **#142A32**, in PG
  **#344448**. De aanpak van de C-reconstructie
  `recovered_presentation.c:powergoal_palette_expand_word` is dus bruikbaar;
  de ’94-intensiteitstabel staat op `0x336e`, niet op PG-adres `0x34f8`.
- **Spelerreactie:** een dispatch van 16 bytes op ’94 `0xbf4c` ↔ PG
  `0x1693e` komt letterlijk terug. Hij roept via een tabel een andere routine
  aan. Zonder de ’94-tabel en die vervolgroute te onderzoeken is dit geen
  bewijs dat de hele slachtofferreactie of animatie dezelfde is.

## Van de knop tot de bal

Twee ’94-koude starts kregen dezelfde munt, start en selectieknoppen.
Alleen in de tweede run werd **P1 rechts** ingedrukt aan het eind van MAME-frame
2895 en losgelaten op 2955. De eerste afwijkende waarneming staat op 2897
(speltick `0x0a65`): zonder rechts bal-X `0xffcd`, richting 136, snelheid 0;
met rechts `0xffb4`, richting 128, snelheid 26. De CPU-trace koppelt deze
invoer aan speler `A2=0x40f568`, draai-ingang `0xbdd2`, retouradres
`0x9e96`. De richting- en bewegingskeuze `0xbcf4` leest de actieve-lage
invoer; diagonalen trekken een kwart van de snelheid af. Dit is niet het
Q14-vectorpad van PG. De twee spellen gebruiken wel 0x100 bytes per speler,
met keepers op de elfde plaats; dat maakt onderzoek naar taken makkelijker,
maar maakt de inhoud van die records niet uitwisselbaar.

De bal van ’94 staat op `0x410b68`. `0x82b0` berekent de horizontale
snelheidscomponenten; vanuit `0x7ca8` werkt `0x82f0` de positie bij met
behoud van de fractie van X, Y **en** Z tussen ticks. Bij PG (`0x413b48`,
`0x2ad4e`) is dit niet zo. De verticale versnelling van ’94 is
`−0x1e000`, of `−0x1a000` bij vlag `0x2000`; PG gebruikt in beide
gevallen `−0x1c000`. Met exact dezelfde start
`(0,3712,128), hoek=0x11, snelheid=32, vz=0x200000`:

| Na 16 echte machinestappen | Gewoon: X, Y, Z | Met vlag 0x2000: X, Y, Z |
|---|---|---|
| International Cup ’94 | 468, 3919, 385 | 468, 3919, 419 |
| Power Goal | 464, 3904, 396 | 464, 3904, 396 |

Apart zijn **22 opeenvolgende aanroepen** van `0x82f0` uit de bediende
’94-wedstrijd herhaald op de originele instructies. Voor/na komen alle
gemeten 32-bits positieregisters, balvlaggen en snelheidswoorden overeen
(ticks `0x0a60..0x0a75`, inclusief de eerste balbeweging). De run zonder
en met debugger heeft dezelfde volledige `frames.csv`. Ook de doellijn heeft
andere maten: de positieve doelvlaktest van ’94 begint bij X `0x1a00`
(`0x7d12`), niet bij de `0x1c00` van PG.

## Wat je ziet en hoort

- **Schuin veld vanaf de aftrap.** In de twee originele wedstrijden zijn de
  camerawoorden (tilt, hoogte, brandpunt) respectievelijk
  `(0x80,0x78,0x158)` en `(0x68,0x58,0x100)`. Voor voorwerpen in de lucht
  (’94 `0x67d2` / PG `0x45fa`) zijn bij gelijk ingestelde camera alle 168
  schermposities gelijk maar slechts 39 schalen. Bij het veldmidden en Z=128
  geven beide Y=113, maar schaal 141788 voor ’94 versus 144636 voor PG.
  Het platte beeld in de huidige Power Goal-cart komt uit `video/pitch.lua`,
  dat X en Y afzonderlijk lineair afbeeldt. Het is geen instelling van de host.
- **Dezelfde score, andere coaches.** Beide ROMs spelen vanaf reset door tot
  **0–1**, zonder afgedwongen doelpunt. Bij ’94 gaat de doelvlag omhoog op
  frame 9377; op frame 9497 verschijnen de coaches in blauwe pakken in twee vakken
  onder de grote GOAL-tekst. Bij PG zijn de anders getekende coaches zichtbaar
  op frame 3385, 420 frames na diens doelvlag op 2965. Dit zijn geselecteerde
  beelden van dezelfde gebeurtenis, niet gelijke tijdstippen, teams of een
  meting van hoe vaak coaches verschijnen. De finale **YOU ARE SUPER HERO**
  is nog niet vanuit deze runs bereikt.
- **Geluid.** In de ’94-ROM zitten **84 van de 166 volledige bronfragmenten**
  uit de bestaande PG-geluidscatalogus, woord voor woord gelijk; geen
  overeenkomst op alleen een aanloop of een bestandsnaam. In de gemeten
  wedstrijdstukken startte de ES5505 **24 verschillende identieke**
  golfvormen in *beide* spellen, waarvan 3 ook bij beide binnen 240 frames
  na het doelpunt. In ’94 waren 273 van 440 waargenomen starts exacte
  catalogustreffers (26 verschillende); bij PG waren er 590 starts.
  Dit bewijst gedeelde samples, niet dezelfde geluidscommando’s, toonhoogte,
  spreker, loops, stemtoewijzing of muziek.
- **Graphics.** Geen volledige PG-ROM-chip heeft dezelfde inhoud als een
  ’94-chip. Toch zijn er 917 volledig identieke, niet-lege 16×16-spritetegels
  (44.549 verschillende in ’94; 81.331 in PG). Bij de veld-/achtergrondtegels
  is er 1 identiek (7.660 versus 16.335). Dit vergelijkt alle zes
  penbits zonder spiegeling of palet: het meet geen visuele gelijkenis en
  vertelt op zichzelf niet welke tegels een coach vormen.
  De vaak genoemde zes complete spritechips en twee samplechips worden
  gedeeld door [Super Cup Finals](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3.cpp#L1452-L1486)
  en [International Cup ’94](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3.cpp#L1755-L1787),
  niet door [Power Goal](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3.cpp#L2484-L2524).

## Hervatten: de eerste echte ’94-aftrap

1. Volg vanaf de ’94-aftrap de initialisatie van het spelersrecord, P1-bezit
   en de taakvolgorde tot `0x9e92 → 0xbcf4/0xbdd2` en `0x7ca8 → 0x82f0`.
   Vertaal dit direct naar BLua32 in `carts/2026/`; gebruik de bewezen
   richtingsberekening. Initialiseer het spel zelf: de RAM-dump, video en
   verwachte trajecten dienen alleen ter vergelijking buiten de cartridge.
2. Sluit meteen de ’94-veldprojectie, poses en zoom op die besturing aan.
   Neem als eerste speelproef dezelfde aftrap met en zonder P1 rechts: moet
   **zelf** dezelfde verschillende balpaden berekenen en tonen in schuin
   perspectief. Volg dan passen, schieten, vangen, een doelpunt, coach en
   hervatting tot een bedienbare wedstrijd. Niet eerst een top-down PG-kopie.
3. Breng voor iedere volgende route het ’94-instructieadres, gegevens en
   zichtbaar/hoorbaar effect in kaart. Het volledige toernooi, selecties,
   AI, acties, speciale schoten, coaches, eindscherm, stemmen en muziek
   blijven onderdeel van het einddoel. Veranderingen aan BMSX blijven we
   volgen; de genoemde Git-standen zijn meetpunten, geen afhankelijkheden.

## Herhalen

[Meetpunten en checksums](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-meetpunten.json). Gemeten op de
`cart/intcup94`-werklijn vanuit Power Goal-controlepunt `6350d0272` met
BMSX-master `96d6eafe8`. De twee archieven zijn lokaal gecontroleerd op
grootte, CRC en SHA-1 van alle geladen chips (17/17 en 20/20). De Git-tree
bevat scripts, getallen en hashes, geen van de twee ROMs of schermcaptures.

Onderstaande opdrachten werken vanuit de repository, met MAME 0.285
(`qt`-debugger voor de trace), Python met Unicorn 2.1.4 en de twee eigen
ROM-archieven. `MAME`, `PY` en `ROMS` verwijzen naar de lokale installatie.
De vergelijking gebruikt ook twee lokale onderzoeksbestanden van Power Goal
(niet in Git): de audiocatalogus en de functielijst. De driver staat in Git.
De opname-tool maakt iedere genoemde map nieuw zodat er geen oude EEPROM,
configuratie of momentopname wordt hergebruikt.

```sh
S=carts/2026/dev/tools
REF=carts/powergoal/dev/reference
uv pip install --python "$PY" -e tools/arcade -e tools/taito_football
O="$PWD/.bmsx/intcup94/herhaling"  # nieuwe, private uitvoerlocatie
mkdir -p "$O"
npm run test:exec -- "$MAME" -rompath "$ROMS" -verifyroms intcup94
for route in idle right; do
  npm run test:exec -- "$PY" "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --game intcup94 --route "$route" --out "$O/$route"
done
npm run test:exec -- "$PY" "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
  --game intcup94 --route right --trace-kickoff --out "$O/debug"
npm run test:exec -- "$PY" "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
  --game pwrgoal --route idle --out "$O/pg"
cmp "$O/right/frames.csv" "$O/debug/frames.csv"
npm run test:exec -- "$PY" -m taito_football.compare_media \
  --driver "$REF/reference/mame/taito_f3.cpp" --audio-catalog "$REF/data/rebuild/audio-assets.json" \
  --intcup94 "$ROMS/intcup94.zip" \
  --pwrgoal "$ROMS/pwrgoal.zip" --capture "$O/idle" --pg-capture "$O/pg" \
  --program-dir "$O/programs" --out "$O/media.json"
npm run test:exec -- "$PY" -m taito_football.compare_logic \
  --functions "$REF/evidence/functions.json" --program-dir "$O/programs" \
  --kickoff-ram "$O/idle/02800-workram.bin" --kickoff-log "$O/debug/debug.log" \
  --out "$O/logic.json"
```

Met de bestaande gegenereerde Power Goal-resources, actuele BIOS en toolchain:

```sh
npm run build:bios -- --debug
npm run build:cart -- powergoal --debug
npm run build:product:node-headless-tooling -- --debug
npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
  --test tests/carts/powergoal/intcup94_reuse_assert.lua powergoal
```

De vier testgevallen voeren de gastcode uit in de TypeScript-headlesshost.
Er is in deze vergelijking geen ’94-cartridge op Studio, libretro of een
SNES Mini getest.
