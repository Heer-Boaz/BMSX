# Nulmeting op de fysieke SNES Mini — bestaande APU, 14 december 2026

**Geen vrijgave.** De compatibele 2026-release overschrijdt de werkelijke
periode al vóór de omschakeling. Ook twee andere carts missen bij de start
deadlines. Dit zijn afzonderlijke referentieruns, geen prestatiewinst, A/B
of volledige dekking van [§8](apu-synthesis-and-effects.md).
Ook [D20](apu-d20-qualification.md) mist nog elektrische kwalificatie.

## Meetvensters en apparaat

Eén fysieke SNES Mini, Linux 3.4.113.29-madmonkey ARMv7l, CPU's 0–3 online,
performance-governor, bij de venstergrenzen 1.200.000 kHz. Thermal zone 0:
44–45 °C (drie releases), 42–45 °C (diagnostiek), 48 °C (2026-release),
46–48 °C (pgdiag), 45–47 °C (pgscope).
Clover gestopt tijdens de proeven. Nieuwe processen, lege savedirs, ROM's
read-only gemapt vanaf tmpfs. Geen NAND-cold-cacheproef. Directe libretro-host
met fbdev 1280×720, threaded GLES2, CRT aan, ruis/dither/rewind uit.
ALSA pcmC0D0p, 48 kHz stereo, perioden 4 × 1024. Beeld en geluid aan.
Het getal 49,76 Hz bij het openen is **niet** de cartperiode van 2026:
de pacer in de gemeten calls meldt 16.965.300 ns. Voor de andere drie is
dit 20.096.000 ns (o.a. de koude runs). Geen QEMU- of desktopcijfers.

Releases zonder APU-probes. Eén run per rij. Koud = 150 gastticks met
lege input, eerste tick uitgesloten; dit meet niet het hele laden en booten.
Routes: eerste 100 gastticks uitgesloten. Iedere gemeten call voltooide één
gasttick. `retro_run` is de hostinterval inclusief einde presentatie,
`core` trekt alleen laatste blit en swap af. Tijd in ms:
**gemiddelde / p95 / p99 / max-frametime**. Gehele percentielen n betekenen
[n,n+1) uit het histogram. Extra decimalen waar alle betreffende tijden in
de >15 ms-trace staan (rang ceil(N×p), afgerond op µs). O = calls langer
dan de periode, M = gemiste einddeadlines, D = gedropte presentaties,
U = ALSA-underruns **in** het venster. Een korte call kan te laat eindigen.

| Input | Calls | retro_run | core | O | M | D | U |
|---|---:|---|---|---:|---:|---:|---:|
| 2025 koud | 149 | 3,928 / 4 / 11 / 17,304 | 3,656 / 4 / 11 / 16,987 | 0 | 0 | 0 | 0 |
| pietious koud | 149 | 3,588 / 17,000 / 21,554 / 26,499 | 3,340 / 16 / 21 / 25,967 | 5 | 9 | 0 | 0 |
| nemesis_s koud | 149 | 3,330 / 3 / 20,749 / 21,226 | 3,062 / 3 / 20 / 20,888 | 2 | 3 | 0 | 0 |
| 2026 koud | 149 | 7,377 / 7 / 11 / 17,106 | 7,107 / 7 / 11 / 16,806 | 1 | 2 | 0 | 0 |
| 2025 | 6100 | 4,057 / 5 / 6 / 9,438 | 3,773 / 5 / 5 / 9,165 | 0 | 0 | 0 | 0 |
| pietious | 2100 | 4,186 / 5 / 6 / 10,378 | 3,876 / 5 / 5 / 10,021 | 0 | 0 | 0 | 0 |
| nemesis_s | 2900 | 4,060 / 5 / 5 / 16,544 | 3,741 / 4 / 5 / 16,245 | 0 | 0 | 0 | 0 |
| 2026 selectie | 3401 | 18,562 / 22,498 / 27,614 / 31,073 | 18,457 / 22 / 27 / 30,704 | 2728 | 2776 | 2244 | 337 |
| 2026 goal | 5101 | 18,426 / 22,495 / 26,885 / 31,178 | 18,325 / 22 / 26 / 31,178 | 3760 | 4385 | 3411 | 387 |

- Koud: pietious frames 59, 60, 61, 63, 64 boven periode, maximaal +6403,420 µs
  op 60. Nemesis S 55 en 56, maximaal +1129,751 µs op 56. 2026 frame 54
  +140,493 µs. Dit zijn hostframenummers, niet de tijdlijnindices.
- Selectie: vanaf hostframe 454, **alle** frames 500…2499 langer dan de
  periode. Piek op 2925 (+14107,369 µs); hoofdthread 20,395 ms,
  proces 32,075 ms, blit + swap 0,369 ms. Zonder die twee laatste stappen
  nog 2712 calls boven periode. 1157 presentaties.
- Goal: al boven periode bij de eerste gemeten call (153); alle frames
  500…999 te lang. Piek op 1086 (+14212,451 µs); hoofdthread 19,406 ms,
  proces 32,684 ms, geen blit/swap op die call. Zonder laatste presentatie
  nog 3695 calls boven periode. 1690 presentaties. De 15 underruns vóór
  het venster zijn niet meegeteld. De host trekt de beginstand al af;
  audio-stats na teardown zijn geen meetwaarde.
- De tijd zonder blit/swap omvat nog steeds gastcode, apparatuur, rendering
  en synchronisatie. Dit bewijst niet dat de APU de deadlines veroorzaakt.

## Welke route is dit?

De invoerbestanden zijn vooraf vastgelegd; de host weigert captures in een
guest-tick-venster en eist dat alle events vóór het eind vallen. Afzonderlijke
ongepacete beeldruns op het apparaat gebruikten dezelfde knoppen plus captures
op hostframes, niet dezelfde klok of gegarandeerd dezelfde eindtoestand.

- 2025: op 1700 verhaal, 3300 kerk, 4200 wekkerkeuze, 5500 school en 6180
  dinsdagmiddag. Het eerste gevecht zit in deze route, geen bewezen eindresultaat.
- pietious: op 750, 1500 en 2130 speelbare kamer met ladders. Geen bewezen
  shrine, boss of epiloog.
- nemesis_s: op 800…2400 vliegende vijanden, op 2800 en 2998 het begin van
  terrein. **Geen twee aangetoonde Moon-passages.**
- 2026 selectie: 500/1450 startscherm met credits, 2250 MEMBER SELECT,
  3400 wedstrijd. Goal: op 4050 score 0–1 en een spelerskaart met SCORE 1,
  4600 weer op het veld, 5198 een doelschop. Het zijn gemengde routes;
  niet het hele selectie- of goalvenster speelt dezelfde muziek.

## Bestaande APU: diagnostische build, gescheiden van het deadlineoordeel

Cumulatieve tellers rond de bestaande blokken. Begin en eind één keer gelezen
door de libretro-host, geen klok in de samplelus. De stemmen tellen alleen
werkelijk gemengde frames vóór einde of stop. Kanaalframes tellen de
bronkanalen afzonderlijk. PLAY is de start van een stem, niet noodzakelijk
een nieuwe cue. Ring = gepubliceerde, nog niet afgenomen APU-frames aan de
twee grenzen, niet de ALSA-buffer.

| Input | Sample-sequence | Stereo | Stemframes | Kanaalframes | BADP v1 | Filter | Opdrachten / PLAY | DMA-woorden | Ring |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| 2025 | 135610→5541635 | 5406025 | 5419255 | 5419255 | 5419255 | 0 | 19 / 11 | 0 | 1→1 |
| pietious | 135503→1996593 | 1861090 | 1824548 | 3649096 | 1824548 | 0 | 17 / 13 | 0 | 628→628 |
| nemesis_s | 134850→2704928 | 2570078 | 3093070 | 6186140 | 3093070 | 0 | 17 / 14 | 0 | 0→2 |
| 2026 selectie | 121535→2666060 | 2544525 | 25157700 | 49639571 | 25157700 | 0 | 2266 / 1538 | 0 | 467→467 |
| 2026 goal | 121535→3937949 | 3816414 | 15795481 | 27831017 | 15795481 | 0 | 1679 / 940 | 0 | 467→468 |

Per gasttick in µs, behalve kolom 3 (µs per 1000 geproduceerde stereoframes).
APU = render + commandoservice + voltooide transferblokken. De tijd in
de BADP-stemlus omvat bronuitlezing, decodering, taps, interpolatie,
gain, fase en mix; geen geïsoleerde decodeertijd. Master = begrenzing
en ringpublicatie. Mixrest = render minus alle stemlussen en master.
Resampling en afgifte (callback) apart. Rest = tijd in dezelfde hostcalls
minus APU, resampling en afgifte; bevat o.a. gastcode, overige MMIO,
scheduling, IRQ, GX, presentatie, wacht- en profilerkosten. Geen som van
geneste timers, geen aftrek tussen builds.

| Input | APU | APU/1000 | BADP-stem | Master | Mixrest | Commando | Resample | Afgifte | Rest |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2025 | 291,996 | 329,480 | 210,966 | 57,737 | 23,001 | 0,293 | 91,323 | 29,293 | 3585,607 |
| pietious | 371,825 | 419,557 | 287,389 | 60,261 | 23,835 | 0,341 | 95,824 | 48,564 | 3720,304 |
| nemesis_s | 426,450 | 481,194 | 343,514 | 58,696 | 23,909 | 0,331 | 94,885 | 43,400 | 3590,317 |
| 2026 selectie | 2114,239 | 2825,881 | 1971,693 | 56,248 | 70,414 | 15,883 | 80,447 | 29,497 | 16504,879 |
| 2026 goal | 931,480 | 1245,012 | 822,228 | 55,224 | 47,346 | 6,681 | 80,155 | 30,317 | 17391,620 |

De begin- en eindticks en schedulercycli komen per route overeen met de
release. Bij selectie draait de oude BADP-mixer gemiddeld 9,89 stemmen
(19,51 bronkanalen) per stereoframe; bij goal 4,14 (7,29).
De gemeten APU-blokken zijn respectievelijk 11,3% en 5,1% van de tijd
binnen de diagnostische calls. Het grootste gemeten **audio**blok is de
BADP-stemlus. Bij goal is de overige tijd in diezelfde calls gemiddeld al
426 µs langer dan de periode. Dat is een kostenverdeling, geen voorspelling
van de snelheid met een ander geluidsontwerp.

Procesmetingen in de APU-diagnostiek. Ongeveer om de vijf seconden
vanaf processtart /proc (niet exact de timinggrenzen), inclusief code en
ROM-mappings. RSS en PSS in KiB; HWM = hoogste uitgelezen VmHWM, geen
garantie voor de laatste vijf seconden. Faults zijn cumulatieve standen.
Wand = som van de getimede calls / verstreken tijd inclusief tussenpozen;
CPU = som van de proces-CPU binnen die calls (alle threads), in seconden.

| Input | Metingen | RSS | HWM | PSS | minor | major | Wand | CPU |
|---|---:|---|---:|---|---|---|---|---:|
| 2025 | 25 | 29760–31220 | 31220 | 29324–30932 | 9778–10188 | 0 | 24,389 / 122,568 | 26,314 |
| pietious | 9 | 30024–31556 | 31556 | 29636–31404 | 9888–10330 | 0 | 8,897 / 42,187 | 10,692 |
| nemesis_s | 12 | 29680–32004 | 32004 | 29385–31933 | 9941–10580 | 3→3 | 12,050 / 58,262 | 13,162 |
| 2026 selectie | 14 | 29912–34612 | 34612 | 29516–34236 | 9770–10960 | 0 | 63,698 / 68,357 | 72,846 |
| 2026 goal | 20 | 30488–38408 | 38408 | 30404–38184 | 10088–12033 | 0 | 94,030 / 97,638 | 116,277 |

De [venstertabel](apu-mini-windows.tsv) bevat ook de ruwe grenzen,
proces-CPU, blit/swap en GX-counters. Daarin zijn p95/p99 ongewijzigd
de **ondergrenzen** uit de hosthistogrammen; total_elapsed_ms is alleen
de GX-uploadmeting. Scanout, upload en CPU kunnen overlappen. Niet
nogmaals bij de totale tijd optellen.

## Is de cart zelf duur bij het aansturen van geluid?

Extra meting op de fysieke Mini met dezelfde release-ROM. In een lokale
diagnostische bronkopie, niet in de runtime van de branch, gebruikte ik
de bestaande `CPU::setInstructionObserver` voor het cartridge-domein.
Referentie voor functiegrenzen: [Lua call/return-hooks](https://github.com/lua/lua/blob/master/ldo.c).
Bij de eerste APU-profiellezing na warmup de punten geïnstalleerd; per
functie `CLOCK_THREAD_CPUTIME_ID` op eerste woord en vóór RET, bij tweede
profiellezing som, piek en aantal complete paren. Alleen de gemeten thread;
geen wandtijd of CPU op de renderworker. Inclusief callees, apparaatwerk en
eventuele interrupts tussen die twee punten. Niet optellen, ook niet bij
de APU-tijden. Observatie kan de uitvoering duurder maken en de eerste
codevoorbereiding herhalen. Geen conclusie over prestatiewinst.

De release bevat geen symbolen. Vergelijk met de **andere** debug-layout
via `scripts/rominspector/rominspector.ts --blua32-asm` met dezelfde BIOS,
niet door de debug-PC over te nemen. Unieke instructiereeks per functie
na weglaten van broncommentaar, numerieke pool- en globaalindices en
absolute sprongdoelen; bij read_switches ook het verplaatste tabeladres.
Hier zijn de release-PC's met RET als woordindex t.o.v. de ingang.
De koppeling aan een bronnaam is disassembly-analyse, geen symbool in de
release. `gameplay_tick` is de update van de sessie-FSM, geen totaal van
alle cartcode. `pitch.draw` verzorgt ook de titel en keuzeschermen.

Cellen: **voltooide aanroepen / µs thread-CPU per gasttick / hoogste µs
per voltooide aanroep**. Een aanroep kan meerdere gastticks en hostcalls
beslaan: de piek is geen aparte frametijd.

| Functie | PC hex | RET | Selectie | Goal |
|---|---|---|---:|---:|
| play_audio | 1279b0a8 | 18 | 3401 / 130,729 / 1701,625 | 5101 / 97,265 / 1846,750 |
| music_update | 12797c44 | 2, 138, 190 | 3401 / 53,229 / 920,374 | 6067 / 23,193 / 931,917 |
| music_start | 12797aa8 | 83 | 1 / 0,018 / 60,875 | 2 / 0,018 / 50,167 |
| music_stop | 12797c08 | 14 | 1 / 0,070 / 239,666 | 3 / 0,068 / 244,875 |
| stands_update | 1279c73c | 57 | 593 / 2,028 / 74,458 | 4108 / 10,899 / 135,584 |
| stands_zone | 1279c824 | 47 | 282 / 1,395 / 100,750 | 2564 / 7,855 / 108,167 |
| sound_play | 1279b890 | 4, 57 | 22 / 0,799 / 198,708 | 148 / 3,310 / 222,708 |
| apu_play | 12765b6c | 70 | 1538 / 32,414 / 229,169 | 940 / 14,071 / 204,208 |
| gameplay_tick | 1279b0f4 | 12 | 3401 / 344,110 / 10997,250 | 5101 / 1647,686 / 11075,627 |
| read_switches | 1279b00c | 38 | 3401 / 287,372 / 680,125 | 5101 / 365,758 / 1730,960 |
| pitch_draw | 127a13ac | 56, 122, 178, 203, 234, 253, 269, 1418 | 3182 / 8333,358 / 247070,240 | 4578 / 8456,522 / 333790,581 |

Geen extra of ongepaarde grenzen. Dezelfde guest-tick- en cyclusgrenzen,
sample-sequences, stemframes, aantallen opdrachten en PLAYs als met alleen
APU-diagnostiek. In de goal-route 966 extra aanroepen van music_update
bovenop de 5101 normale; `game/session.lua` bedient tijdens de doelpuntviering
ook de omroeper. Geen verificatie van de inhoud van elk audiowoord.

**Bevinding.** De gemeten Lua-muziekaansturing verklaart niet het grote
gemiddelde tekort. `session.play_audio` omvat het opvragen van de sampletijd
en de updates van de muziekspelers. Het kostte inclusief die aanroepen
0,131 en 0,097 ms thread-CPU per gasttick. De cart vraagt wel veel gelijktijdige
BADP-weergave; die kosten liggen vooral in de emulator. De grootste gemeten
cartinterval ligt rond `video/pitch.lua:draw` (8,33 en 8,46 ms per gasttick).
De zeer lange afzonderlijke intervallen kunnen meerdere hostcalls omvatten,
dus **niet** 247 of 334 ms uitsluitend tekenwerk per frame. Voor de volgende
kostenmeting: splits de titel-/selectietak en veldtak op de Mini, onderscheid
de cart die GX-opdrachten aanmaakt van gastonderbrekingen, synchronisatie
en het uitvoeren van die opdrachten. De huidige proef wijst niet uit welke
van die onderdelen inefficiënt is. Geen aanpassing aan de cart gedaan.

## Herhaalrecept en versies

Drie carts met BIOS en **release** van dfbd53ae0bbdbeb3ea301f34fd2708d4b57fae06.
2026 met zijn eigen ROM, BIOS én runtime uit BMSX-powergoal
cbed5ff6b94a75286f09dfcaeb8f666fdd7f416a (alleen lezen). Geen overzetting
van cartlib. Voor diagnostiek de wijzigingen aan hosts en machine uit
727ca0ccf, voor 2026 alleen op een aparte bronkopie in BMSX-apu.
Geen TS-tegenhanger van de libretro-hostmeting; geen ander gastgedrag,
andere interpreter, JIT, ROM of audiorepresentatie ingevoerd.
Referenties vóór implementatie:
[MAME ES550x](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp)
voor blokverwerking en [RetroArch](https://github.com/libretro/RetroArch/blob/master/runloop.c)
voor de scheiding van call en pacing.

- `npm ci`, `npm run test:exec -- make snesmini-sysroot`,
  `npm run test:exec -- npx tsx scripts/render/generate_host_system_atlas.ts`,
  `npm run test:exec -- bash -ec 'npm run build:bios -- --force; for g in 2025 pietious nemesis_s; do npm run build:cart -- "$g" --force; done'`.
  2026 en zijn BIOS komen uit de bijbehorende dist, niet opnieuw verpakt.
- Via `npm run test:exec` de gepinde Docker-builder (8 GiB, zes buildcores)
  met bron op /src:ro, eigen .snesmini/build en ccache,
  `make libretro-host-snesmini-build-inner libretro-snesmini-build-inner`.
  Release, GCC 10.2.1, Cortex-A7 ARMhf NEON-VFPv4, -O3, LTO;
  `dispatch.cpp` apart -marm -fno-lto --param=max-goto-duplication-insns=24.
  Beide compile_commands gecontroleerd: interpreterdispatch, geen native-block-
  of JIT-build. In de ARM-disassembly en de ELF-symbolen staan CPU::runLoop
  (false/true) op 000eaa8c/000fe558 resp. 000eaeac/000fe978 voor 2026.
  Diagnostische core: dezelfde configuratie plus `-DBMSX_DIAGNOSTIC_APU=ON`.
  Linkerwaarschuwingen over lokale .dynsym-items in SDK-libGLESv2;
  `scripts/snesmini/check_abi.py` slaagde tegen de echte device-libraries.
- JSON: Python `json.dumps(rows,separators=(',',':'))+'\n'`. Koud: lege lijst.
  2025: `[dict(frame=f+d,event=dict(type="button",deviceId="keyboard:0",code="KeyX",down=d==0)) for f in range(60,6181,20) for d in [0,3]]`.
  Voor de rest: behoud alle objecten met `event` in dezelfde volgorde,
  verwijder alleen het veld `capture`. Voor pietious en nemesis_s:
  `tests/carts/<cart>/<cart>_demo.json`. Voor 2026:
  `carts/2026/dev/replays/{selectiemuziek,doelgeluid-cup,aftiteling-beker}-input.json.gz`.
  Opnieuw gegenereerd en bytegewijs vergeleken.
- Input → laatste event / vooraf gekozen gastticks: 2025 6183/6200,
  pietious 2131/2200, nemesis_s 983/3000, selectie 2765/3501,
  goal 5197/5201. Staff eindigt op input 78621, alleen gehasht.
  Hostopdracht op het apparaat, via `npm run test:exec` en SSH,
  N en W zoals boven, nieuwe map per run:

```sh
./bmsx_libretro_host "$cart.rom" --core ./libretro_bmsx.so \
  --system-dir ./system --save-dir "./$run" --backend gles2 --video fb \
  --crt-postprocessing on --crt-noise off --dither off \
  --core-option bmsx_gles2_threaded on --rewind off \
  --input-timeline "$input.json" --paced-timeline --guest-ticks "$N" \
  --timing-warmup "$W" --timing-report --max-frames "$((N+1000))"
```

**SHA-256.** mini = drie releases, diag = hun diagnostiek;
pg = 2026-release, pgdiag = APU-diagnostiek, pgscope = extra
gastobservatie. De binaries en inputs zijn op het apparaat met
`sha256sum -c` gecontroleerd. De firmwarehash betreft het ontsleutelde
basisvolume, niet een hash van alle overlaybestanden. Laatste regel =
SDK-stempel en Docker-image-ID. Debug-ROM alleen voor bronherkenning.

```text
[mini]
db0176dc986cb69593cf1b45945eecf694eb694dbdeb90632d5942698448ef75  2025.rom
ea4134dc1b50a30437606edefa37ee9bcfe8e5f3c1c18a1b79f720e64f5b8f91  nemesis_s.rom
e053fcfbf2ffee4965484f3995ee12b56c753843924f92cb1a67a3b7c106ceed  pietious.rom
91892d67f34bc35745d279151fbcc199014115db98b6d0185857935f986d91de  system/bmsx-bios.rom
c3530670a30bf41b0672c492dcb8aa79e396dc60637ff4dc73e9b999855d991b  2025.json
37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570  empty.json
aa41845700cca2e09d5f08c1ea35fde4e980a544b1090d52fc8621279dc79272  nemesis_s.json
15ae111966645c2c148c3f5aa62d08fc06f6c8c1719376935884deb4018157b1  pietious.json
1b97c877eee50f275eb3496e86f205c2150b4ddb1498ac5c2c152841f609daef  libretro_bmsx.so
01fc577640adaa34a0b9227eaf638ebaef14912f26534fb046050d0edf6b8cd1  bmsx_libretro_host
[diag]
abb2128209103fc4952215b31aa44f37d31d3314e44d01176c014301614d4736  libretro_bmsx.so
d3ae7ae27f43734ad3103c6ccb40fb92c37171007e5b08e91fe973c18561133f  bmsx_libretro_host
[pg]
a6c04f50dc652a6744d3a6cc6a7d5ec07f13e184df983a4bb2cd390d089576bb  2026.rom
5b6f46251fe03ff40f521dbe85c21e931c0d0f9a2879c16354b1d7679b99cec6  system/bmsx-bios.rom
37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570  empty.json
20b88af856506dcbd376b03e2181f5f199dcac7f2eb80430f136a9bd7d004845  goal.json
a754632a312d81c81d7206529949ba7f18624daa4234a2f481bf47b172f41673  selection.json
f33e53656fe1a2e46f888eb9619a9ad1b0f93799b078a617d490a9bbce9f8942  staff.json
17f1c272642328aac7d5b66cd2858fea457061f7394d3fa4dda58a49d3faaba3  libretro_bmsx.so
059d21b9e918e678af6bac2668ef4e56aa1fe92022973129854951ee78e3d377  bmsx_libretro_host
[pgdiag]
7df761573e8d97b75235cf408b6e6acc3437a8f7f95227b2490238a6869d95db  libretro_bmsx.so
b8b5379ac927d30cc2c23cc95dc972e1e44f8208f17562f859f663430df49e40  bmsx_libretro_host
[pgscope]
23c83d54df7e64fae68cfa425942b7b3d846b526233f5a554c792f912c5cd603  libretro_bmsx.so
b8b5379ac927d30cc2c23cc95dc972e1e44f8208f17562f859f663430df49e40  bmsx_libretro_host
[Mini]
1519a85cbaa0984c97f6237e8d2659ef694e5dfad0ceefa54af9fbc999f72fed  /dev/mapper/root-crypt
24e0e3c4c0571fb6b0bd4b3c4ec123fb844c23f9ed54a413c47e308c0eed4da8  /lib/libc.so.6
6d04f1af688d5aac6e48a82c893d8b22b64046db7d513e194bad4e9f702d06e3  /usr/lib/libMali.so
c886db69373a816824c8174416b0481297b61b20858cc383332fdcab3846da76  /lib/ld-linux-armhf.so.3
[gereedschap]
f3a09b5fcb59edc3f416981924efc030ce1838f6779918beb6baf08a50804fe7  /home/boaz/BMSX-powergoal/dist/2026.debug.rom
f1c37b26b96dc64c6abcadce0185bf28b49f4367bd817fe252b596695fa3927b  .snesmini/build/core/compile_commands.json
5e7aa62f6abdabdc3b54c1da7d0ad0d3536f98859bf94b5dd05bd4a0ab4d90a4  .snesmini/diag/core/compile_commands.json
2e8fc033319adade91a6c61e619c9009973e861407107c4fadc014450e17abda sha256:dc0acd1a0591bd14edd662118cc675a6cf85852c366e87cd7cf642623197fd7a
```

## Gecontroleerde tests

`npm test -- tests/machine/apu.test.ts` met de twee bijbehorende native
runners: beide 22/22. Via `npm run test:exec`, CMake Release met
BMSX_BUILD_TESTS en BMSX_BUILD_LIBRETRO_HOST aan, GLES2 uit:
CTest audio_controller (incl. resampler) en libretro_host frame_timing,
guest_timing, cpu_timing, execution_profile, audio_queue en audio_output
met BMSX_DIAGNOSTIC_APU aan én uit: beide 7/7. Deze tests bewijzen niet
dat de productroutes of toekomstige audio-uitvoer gelijk zijn.

## Wat nog niet bewezen is

- Geen volledig startup-profiel, state-/rewindbytes, gast-RAM-piek,
  doorlopend bufferverloop, per-cue-PCM, volledige IRQ-, gast- en
  profilerkosten of volledige threadverdeling. Geen oorzakelijke koppeling van
  een individuele underrun aan een commando. Geen staff-run, volledige
  routecollectie, maximumbezetting of aparte codec-stress. De diagnostische
  vergelijking is **niet** de vijf afwisselende product-A/B's.
- D20-pintrace beschikbaar, maar geen volledige originele EN-oscillator-
  en bustrace. De aanwezige startgegevens uit probe_sound.lua bewijzen
  geen gelijktijdige piek en releases. De referentie-emulator stond niet
  in het pad. Voor de volgende stap zijn de originele toegestane referentie
  en volledige tijdgebonden trace nodig, inclusief wijzigingen en stops.
- Geen vermindering van stemmen, effecten of presentatie gevraagd of
  toegepast. Eerst de gemeten bron van de 2026-overschrijdingen isoleren
  en de nulmeting completeren. Geen nieuwe chip, media, ABI of save-state
  vóór de twee beslisvoorwaarden sluiten.
