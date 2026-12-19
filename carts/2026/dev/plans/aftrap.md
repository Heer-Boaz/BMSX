# Speelbare aftrap: International Cup ’94 (2.2O)

De cart start op het veld bij **VS–Frankrijk**. De opstelling loopt in, P1 krijgt
de bal en de normale camera gaat volgen. Pijltjes/D-pad bewegen, **X / pad A**
schiet met een richting, **C / pad B** passt, **rechter Alt / Start** begint een
nieuwe aftrap. Na een doelpunt of uitbal wacht deze speelproef op Start. Dat
laatste is niet de oorspronkelijke coachscène, inworp of aftrap van de tegenpartij.

De BLua32-cart leest veldgegevens, spelersposities, hoeken, poses, klokken en
knoppen, geen MAME-opname. Bal en spelers zijn uitvoerbare logica, geen
videolaag of verwachte trace. Power Goal levert de woordrekenkunde, de
rationele tickklok, de F3-ROM-lader en de tegeldecoder. Er is **geen** Power
Goal-ROM nodig om de ’94-cart te bouwen of te spelen.

## Van originele instructie tot uitvoering

Alle adressen hieronder horen bij het 2.2O-hoofdprogramma. De eerdere
[vergelijking met Power Goal](vergelijking-powergoal.md) houdt haar eigen
meetstand. Er staat geen engine-, BIOS- of cartlib-pin in de cartridge.

| Oorspronkelijke ingang | Directe vertaling | Controle / grens |
|---|---|---|
| `dc54..dca4`, `9d2c..9d98`; opstellingen `e13c` en `dff2` | `game/player.lua`, `game/match.lua` | 22 veldrecords uit de ROM; spiegeling per ploeg, inloop naar middenstip. P1 start op (1600, 3688). De keepers gebruiken nog geen afzonderlijke AI. |
| `3be6..3c34`, `23d72`, `16b78` | Openingswacht in `game/match.lua` | Op deze route begint controle 242 gameticks na de entree. De twee presentatietaken zelf zijn nog niet geport. |
| `bcf4/bdd2`, `2038`, `733c/7416` | `game/player.lua`, `game/geometry.lua` | Actief-lage richtingen, woordstappen, acht hoekeenheden per draai, korte arctantabel. Steprichting en kijkrichting zijn verschillende waarden. |
| `7a10`, `81ea`, `83a6..845e`, `82b0..83a4` | `game/ball.lua`, `game/match.lua` | Na 54 stappen krijgt P1 voor het eerst bezit. De volledige X/Y-longs zijn dan `ffe7a79c/0e515e20`; één stap later `ffcd27c8/0e514bc0`. De fractie wordt bij een woordstore niet weggegooid. |
| `a66a → cf10/8520`, `a91a → 8460`, `c7fa` | `game/kick.lua` | Schot en pass hebben een eigen richting, snelheid en verticale baan. Poses draaien hun eigen ROM-programma (DBRA-houdtijden), niet de klok van de renderer. |
| `16bb4..16e24`, `7120/7192/71d0`, `6760/67d2/68ca` | `video/camera.lua` | De camera volgt de baldrager of de losse bal, met de positie en het bezit van de vorige tick. Richtingsvertraging, omkeergrens en projectie voor grond en hoogte zijn apart. Getest in het gewone wedstrijdperspectief, niet bij andere camerapresets. |
| `38dc`, `6c12/723a`, `2d20/2f7a`, `21b30`, `e2f4`, `da12` | `dev/tools/{pitch_art,cartridge_art}.py`, `video/{indexed,pitch,stadium}.lua` | Originele speelveldstrips, kits, poses, bal, reclameborden, doelpalen en 1P-markering. BMSX bouwt het schuine beeld op uit tegels en sprites. Geen claim van pixelgelijke F3-rasters, compleet doelnet, HUD of stadion. |
| `7cf6..7dcc`, `7eb4..7f2c` | `game/match.lua` | Doelmond, rand van de paal/lat en zij-/achterlijn. Integreert het **eerste** doel- of uitbalmoment; latere netbotsingen en hervattingen blijven open. |

De palet- en flipinterpretatie is gecontroleerd tegen het [F3-videopad in MAME](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3_v.cpp).
Er staan geen PNG's, WAV's, oorspronkelijke ROM-dumps of gecompileerde
cartridges in Git.

## Aftrap met dezelfde knoppen

Koud gestart in MAME 0.285. Rechts aan het eind van frame 2895; bij schot of
pass de betreffende knop op 2896 omlaag, op 2901 omhoog. Eerste zichtbare
besturingsstap: frame 2897, originele gametick `0xa65`. De gasttest start
bij de eigen opstelling en berekent ook de aanloop zelf.

| Route | Vergeleken opeenvolgende ticks | Bal | Camera |
|---|---:|---|---|
| Rechts dribbelen | 6 | `c7818f67` | `763d3abd` |
| Rechts + schot | 48 | `85565fc0` | `fc9911a2` |
| Rechts + pass | 48 | `f7463945` | `02b63448` |

De digests verwerken **elke** tick in vaste volgorde: balvlaggen, de drie
opgeslagen positiewoorden, snelheid, richting en de gehele verticale
snelheids-long; apart beide scrollwoorden. Het zijn geen beeldchecksums.
Afzonderlijke tests controleren ook de fractionele eerste aanraking en een
hoogteprojectie. De schotknop levert bij loslaten van de bal bijvoorbeeld
snelheid 63 en hoogte 32 na één stap; de pass 35 en 58. De BMSX-bedieningstest
die rechtdoor een doelpunt haalt toont een speelbare route, **niet** dat de
originele verdedigers die dribbel zouden toelaten.

## Werkset

De zes gegenereerde bestanden zijn samen 1.934.902 bytes. De originele
composieten gebruiken 4.624 verschillende 16×16 pentegels: de cart houdt
de tegels in ROM, niet in de Lua-heap. Alleen als een zichtbare tegel niet in de cache zit, wordt hij geüpload
(256 bytes); vier 8-bitpagina's begrenzen die cache op
256 KiB. Een nog niet ingediende draw wordt ingediend vóór overschrijven
van zijn tegel. Het veld beslaat tien statische pagina's (640 KiB), de twee
320×240×16-bit framebuffers samen 300 KiB. Verder onder meer 2.432 bytes
veld-/kitpaletten, 12 KiB commandowoorden en 8 KiB cachetags/gebruiksmarkeringen.
Dit zijn concrete werksets, **niet** de totale bezetting van BIOS, VRAM-allocator
of heap. De renderer herberekent de geprojecteerde banden alleen als de
camera in de diepte beweegt en tekent alleen hun zichtbare kolommen.

## Zelf bouwen en testen

Vanuit de BMSX-repository, met Python 3 en de eigen `intcup94.zip`:

```sh
S=carts/2026/dev/tools
python3 "$S/prepare_cart.py" /pad/naar/intcup94.zip
npm run build:bios
npm run build:cart -- carts/2026
# dist/2026.rom en dist/system/bmsx-bios.rom

npm run build:bios -- --debug
npm run build:cart -- carts/2026 --debug
npm run build:product -- --target node-headless-tooling --debug
npm run build:product -- --target node-headless-player --debug
H=dist/host_headless_tooling.debug.js
for t in kickoff_assert flight_assert boot_assert restart_assert; do
  npm run test:exec -- node "$H" --debug --test "carts/2026/tests/$t.lua" 2026 || exit 1
done
npm run test:exec -- node dist/host_headless.debug.js --input-timeline carts/2026/tests/kickoff_frames.json \
  --capture-dir .bmsx/intcup94/veldbeelden 2026
```

Oorspronkelijke invoer/verwachtingen opnieuw opbouwen (nieuwe map per opname;
`MAME` is de executable, `ROMS` de map met het eigen archief):

```sh
O="$PWD/.bmsx/intcup94/nieuwe-meting"
for route in right shoot pass; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" \
    --rom-dir "$ROMS" --route "$route" --out "$O/$route" || exit 1
done
npm run test:exec -- python3 "$S/kickoff_digests.py" "$O"
# Voeg --trace-kickoff toe aan een aparte opname voor IC_BALL, IC_P1,
# IC_FRA_XY en IC_SOUND. De Qt-debugger observeert alleen.
```

Native: kopieer `tests/kickoff_frames.json` of `tests/stoppage_frames.json`
naar een private meetmap; de WSL-host schrijft `screenshots/` ernaast.
Bijvoorbeeld na de normale libretro- en hostbuild:

```sh
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy \
  dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom \
  --backend software --video sdl --hidden-window --system-dir dist/system \
  --no-audio --rewind off --crt-postprocessing off --dither off \
  --input-timeline "$O/input.json" --max-frames 1200
```

## Vervolg op deze meting

De hieronder beschreven eerste drie ingangen horen bij deze aftrapmeting.
**De eerste Franse onderschepping is inmiddels geport en gemeten**; zie
[onderschepping.md](onderschepping.md) voor de actuele stand, het
126-ticksbewijs, de speelbare omloop naar doel en de volgende spelroute.

### Ingangen na de oorspronkelijke aftrapmeting

1. **Franse onderschepping**, niet een verzonnen generieke AI: de eerste
   Franse veldspeler (`410068`) zet op tick `a57` zijn eerste stap via
   `2feaa → 2e5a0 → bc98`; de write is zichtbaar bij `bc9e`.
   Na zes gelijke dribbelticks reageert de originele P1 anders op de
   aankomende verdediger en wisselt het balbezit. Volg met de bestaande
   `right --trace-kickoff`-route eerst de keuze van de achtervolger en
   zijn doelvector, dan het contact en de overname. Vergelijk met de al
   aanwezige Power Goal-routines, niet alleen met hun namen.
2. **Geluid:** de door de CPU aangevraagde ’94-commando's zijn nu ook vanaf
   fysieke knoppen geïdentificeerd. Op tick `a66` gaat een pass bij `8464`
   als **19h** naar `1884`, een schot bij `8524` als **1ah**. In afzonderlijke
   koude opnamen start op frame 2898 ES5505-stem 10 in bank 4 met respectievelijk
   frequentiewoord 670 en 710 en verschillende samplevensters. Dit zijn
   ingangen voor de audiopoort, nog **geen** werkende BMSX-audio. Volg de
   ’94-geluids-CPU/filters/volumes, niet een opname van een gemixte wedstrijd.
3. Breid verder uit via keeper, scheidsrechter, score, oorspronkelijke
   doel-/coachscènes en hervattingen. De andere ploegen, muziek, stemmen,
   supershots, selecties, volledige toernooiloop en het finale-eindscherm
   blijven onderdeel van het einddoel. Niets hiervan is af door deze aftrap.

[Meetstaat van deze bouw](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-aftrap-meting.json): 10/10 ’94-gasttests,
4/4 bestaande Power Goal-vergelijkingstests en afzonderlijke software-Libretro-
uitvoering van schot, doelpunt en Start. In de gemeten WSL-run duurden 205
`retro_run`-aanroepen gemiddeld 0,529 ms, p99 in millisecondebak 1 en maximaal
1,719 ms. SDL dummy, ongepaceerd, zonder finale blit, swap of audio; dit is
géén SNES Mini-, browser- of fysieke frametijdmeting.
