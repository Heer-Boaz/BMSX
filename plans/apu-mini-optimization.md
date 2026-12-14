# Blokmixer — fysieke Mini en geïsoleerde kosten, 14 december 2026

**`cb6fe9135`, geen verandering van stemmen, effecten, registercontract of CPU-timing.** De volgende cijfers vervangen de [eerste fysieke 32-stemmenmeting](apu-mini-32.md) als beoordeling van de huidige code. Uitgangspunt: gemiddeld maximaal 4 ms **boven rust** per gasttick, zowel op 1× als op 32×. Dit is strenger dan de deadline van 16,9653 ms van de scène.

## SNES Mini

Zelfde Mini, host, releaseconfiguratie en [belasting](apu-mini-32.md#opstelling-en-herhaling) als voor de optimalisatie. 24 PCM16- en acht BADP-stemmen; filter, dry en beide sends op alle stemmen. Alleen de BADP-snelheid wisselt. Threaded GLES2 via fbdev met CRT aan, ruis/dither/rewind uit; ALSA 48 kHz stereo 4 × 1024. Vier cores online, performance-governor, 1,2 GHz en 42–45 °C bij de venstergrenzen. Tijdelijke bestanden op tmpfs, per run nieuw proces en lege savedir. Geen diagnostische timers in de release.

Releasekern SHA-256 `60141dd00835064686cf32f1e2ca670e2b68719ead84ac1bef9504a789c245f7`. Naast de vijf ongewijzigde meet-ROM's is er één extra instelling: `reverb` is `peak` met runbits 2 in plaats van 3, dus alleen B. Voor alle zes: 400 gastticks, eerste 100 niet geteld, venster 152→452 en 92.836.345→265.214.651 cycli. A in volgorde rust, stemmen op 1× met FX, alleen FX, dry, alleen B met stemmen, beide met stemmen op 32×; B in omgekeerde volgorde.

Per cel **gemiddelde / p99 / max-frametime** van retro_run in ms. [Alle vensters](apu-mini-optimization-windows.tsv) bevatten ook p95, core, CPU-tijd en tellers. Percentielen uit de >15 ms-trace wanneer de rang daarin valt, anders het hele histograminterval. Geen trace betekent geen period_ns-veld (`-`), niet dat er geen deadline gold.

| Belasting | A | B | Gem. boven rust |
|---|---|---|---:|
| Rust | 2,716 / [3,4) / 3,037 | 2,786 / [3,4) / 3,572 | 0,000 |
| Alleen FX A+B | 3,351 / [3,4) / 3,741 | 3,354 / [3,4) / 3,881 | 0,602 |
| 32, 1×, FX A+B | 5,199 / [5,6) / 5,828 | 5,191 / [5,6) / 5,635 | 2,444 |
| 32, 32×, FX uit | 6,543 / [6,7) / 6,931 | 7,134 / [7,8) / 7,691 | 4,088 |
| 32, 32×, alleen B | 6,902 / [7,8) / 7,655 | 6,904 / [7,8) / 7,393 | 4,152 |
| 32, 32×, FX A+B | 7,188 / [7,8) / 8,119 | 7,182 / [7,8) / 8,039 | 4,434 |

Alle 3600 calls voltooiden één gasttick. Nul boven periode, nul gemiste einddeadlines, nul gedropte presentaties en nul ALSA-underruns in de meetvensters. Met beide effecten ging het gemiddelde bij 1× van 21,176 naar 5,195 ms en bij 32× van 26,303 naar 7,185 ms. Deze vroegere, overbelaste runs presenteerden minder beelden. Het verschil met rust is geen exclusieve APU-timer.

- 1× boven eigen rust: 2,483 en 2,405 ms. **Gemiddeld 2,444 ms, doel gehaald.**
- 32× boven eigen rust: 4,472 en 4,396 ms. **Gemiddeld 4,434 ms, doel met 0,434 ms gemist.** Dit is een andere build dan de tussentijdse meting van 4,169 ms met gewijzigde IRQ-timing.
- Alleen galm B in plaats van A+B bespaarde bij 32× 0,286 en 0,278 ms. **Met alleen B blijft 4,152 ms boven rust over.** Dit schakelt alleen het vertragingsnetwerk A uit. Beide sends worden nog berekend. Een ander registercontract met slechts één bus is niet gemeten. In B was zelfs dry duurder dan alleen galm; twee vensters geven geen betrouwbare marginale prijs voor elk effect.
- De proef heeft een effen beeld. Er is geen bewijs dat een volledige wedstrijd met deze mix op de Mini past. Noch de stemlimiet noch het aantal effectbussen is verlaagd.

## Bestaande carts op de Mini

[Oude APU](apu-mini-baseline.md) tegenover de nieuwe, met dezelfde invoerbestanden en gasttickvensters, maar herbouwde BIOS en carts. Periode 20,096 ms. Koud: 149 calls na één opwarmtick. Routes: 2100 en 2900 calls na 100 opwarmticks. O = boven periode, M = gemiste einddeadline. De absolute cycli sinds inschakelen verschillen tussen de ROM-generaties. Dit is een vergelijking van de sessies, geen geïsoleerde APU-timer.

| Venster | Oud: gem. / p99 / max | Nieuw: gem. / p99 / max | O / M oud → nieuw |
|---|---|---|---|
| cold-pietious | 3,588 / 21,554 / 26,499 | 3,568 / 22,938 / 23,282 | 5 / 9 → 2 / 7 |
| cold-nemesis_s | 3,330 / 20,749 / 21,226 | 3,342 / 20,292 / 20,351 | 2 / 3 → 2 / 2 |
| route-pietious | 4,186 / [6,7) / 10,378 | 5,400 / [7,8) / 12,373 | 0 / 0 → 0 / 0 |
| route-nemesis_s | 4,060 / [5,6) / 16,544 | 5,383 / [7,8) / 16,705 | 0 / 0 → 0 / 0 |

Geen verloren presentaties of ALSA-underruns in deze vier vensters. De routes haalden alle deadlines, maar **pietious kost gemiddeld 1,214 ms meer en nemesis_s 1,323 ms meer** dan met de oude APU. De starts missen nog deadlines. Er is per spel één route gemeten, geen volledige speldoorloop.

Met dezelfde nieuwe ROM's maar samengevoegde APU-servicemomenten waren de routegemiddelden 4,182 en 4,155 ms. De timingcorrectie kost dus in deze twee metingen respectievelijk 1,218 en 1,228 ms. Dat is een aanwijzing voor vervolgonderzoek naar de scheduler, niet een reden de gewijzigde CPU-timing terug te zetten. Zie de afwijkende 2025-uitvoer hieronder.

## Waarom de kosten daalden

De volgorde volgt PCSX-ReARMed [do_channels en do_samples_adpcm](https://github.com/libretro/pcsx_rearmed/blob/739260736b4d6ab22921ffd2391762476199c434/plugins/dfsound/spu.c#L627) en [mix_chan_rvb](https://github.com/libretro/pcsx_rearmed/blob/739260736b4d6ab22921ffd2391762476199c434/plugins/dfsound/arm_utils.S#L68): per kanaal een begrensde reeks bronwaarden, filter, stereomix en sends, daarna de gedeelde effecten. Niet de PSX-codec, klok of afronding. Zie ook het gebruik van kanaalbuffers in [SoundBox](https://github.com/mbitsnbites/soundbox/blob/master/player-small.js).

- Beide kernen verwerken maximaal 128 frames per blok. Een commando, alarm, overdracht, verandering van de stem, lusnaad, omkering of mogelijke alias tussen delay-RAM en bron begrenst het blok of vereist de afzonderlijke sampleflank. De DAC en FX-writes blijven één flank in de wacht. De processor behoudt zijn servicemomenten. Bij geactiveerde steminterrupts die iedere sample service vragen, kunnen de mixerblokken dus één frame lang zijn. De zware proef programmeert die interrupts niet.
- De stapindex adresseert direct een rij van de bestaande BADP-tabel. Hele bytes worden achter elkaar gelezen; aan de grenzen werken losse nibbles. Ook bij 32× volgt verzadiging na **elke** nibble. Geen PCM-cache, tweede tabel of extra ROM.
- Native: per blok één mono- en drie interleaved stereobuffers, samen 3,5 of 6,5 KiB op de stack. Met som van de absolute piekniveaus < 65536 en ieder niveau < 8192 passen de droge som en de producten van de sends in i32. Dan mengt ARM vier samples per NEON-stap. Grotere waarden krijgen de volledige i64-berekening. De grenzen kiezen alleen de rekenbreedte.
- TS: dezelfde begrenzing en volgorde, vooraf toegewezen buffers, brede exacte gehele sommen in Float64Array. Math.imul op de smalle producten, gehele carries in de 33-bits filteroptelling. Geen NEON-intrinsics in JS.

## ARM32-instructies, niet tijd

Release-libretro in QEMU ARM Cortex-A7 met de [telplug-in](../tests/benchmarks/luajit_compare/luajit/count_plugin.c). Eenmalige meetfrontend uit [libretro_smoke.c](../tests/platform/snesmini/libretro_smoke.c), softwarebeeld, 152 aanloopcalls, één gemarkeerd venster van drie retro_run-calls. 2244 stereoframes × 32 = 71.808 stemframes. Uitvoeringen per programma-adres toegewezen aan de APU-symbolen in het gedeelde object, inclusief effecten en publicatie, niet de hele emulator of externe rekenroutines. Dit zijn geen cycli, cachemetingen of Mini-tijden.

| BADP | Voor | Na | Instructies/stemframe voor → na | Lees- / schrijfevents na |
|---|---:|---:|---:|---:|
| 1× | 54.158.338 | 6.864.449 | 754,2 → 95,6 | 1.293.435 / 687.356 |
| 32× | 71.380.425 | 11.302.349 | 994,0 → 157,4 | 2.252.445 / 691.136 |

In de oude 1×-lus vielen na uitsplitsing van de inlinecode 15,10 miljoen instructies onder shiftRightSigned, 14,86 miljoen onder renderVoice, 6,63 miljoen onder advanceCursor en 5,74 miljoen onder sampleVoice. De signed shift alleen al deed een deling én restbepaling waar C++20 een rekenkundige verschuiving geeft. De 1×-tussenstanden waren 38,93 miljoen na de numerieke wijziging, 15,59 miljoen na blokverwerking en 8,18 miljoen met de smalle stereomix. Niet alle winst kwam van SIMD.

Na optimalisatie kost readVoice inclusief filter 3.579.760 / 7.938.680 instructies (1× / 32×), `renderBlock<int>` zelf inclusief mix 1.468.302 / 1.469.446 en renderEffects 1.290.300 / 1.290.300. Van de 4.437.900 extra instructies bij 32× zitten er 4.358.920 in readVoice.

## Directe mixervergelijking op x86-64

Intel Core Ultra 7 265KF, WSL, CPU 3, Node 22.23.1 met esbuild tegenover C++ Release. Geen libretro, resampling, gast-CPU of video in dit venster. Eenmalige proef buiten de suite, hetzelfde plane-bestand en dezelfde 32 stemmen, filters en FX als de Mini-proef. Start in sustain op fase 0,5. Per proces per snelheid zes vensters van 60 × 748 frames met uitlezen van de ring. Drie processen per implementatie; mediaan van de laatste vier vensters uit elk proces samen. In µs per 748 frames:

| BADP | TS vóór | TS na | C++ na | TS versnelling |
|---|---:|---:|---:|---:|
| 1× | 4137,31 | 273,98 | 131,71 | 15,1× |
| 32× | 4685,80 | 532,05 | 397,46 | 8,8× |

De PCM-bytes zijn gelijk, de snelheid niet. TS kost nog 2,08× respectievelijk 1,34× de native tijd. Dit is geen meting in een browser of op mobiel.

## Correctheid

- Directe proef: beide snelheden vergeleken met de oorspronkelijke TS-mixer en de nieuwe C++-mixer. Ook voor de vijf oorspronkelijke meet-ROM's is de libretro-uitvoer vóór en na optimalisatie per platform bytegelijk (ARM/QEMU 24 calls en x86-64 240 calls na de aanloop).
- De twee complete x86-64-routes met de herbouwde carts zijn vóór en na de optimalisatie bytegelijk, inclusief boot: 2.172.476 stereoframes voor pietious en 2.944.945 voor nemesis_s. Geen luisteroordeel.
- Korte regressies voor blokken tegenover losse flanken, brede niveaus, decoderstand, filterfeedback, commando's, alarm en END-publicatie. Geen belasting- of muziekruns in de testsuite.
- De headless TS-uitvoer is ook per stereoframe vergeleken met eerdere opnamen: pietious room_music_transition (202.695), nemesis_s pause (178.226), 2025 menu_audio (484.095) en combat_round (657.726). Allemaal gelijk. Een eerdere optimalisatie die APU-servicemomenten samenvoegde bij actieve IRQ's week in combat_round vanaf frame 173.686 af. Met dezelfde blokmixer en oorspronkelijke CPU-servicemomenten verdween het verschil; met losse mixerflanken maar samengevoegde service bleef het bestaan. Daarom geen wijzigingen aan de CPU-grants.
- 89 tests via `npm test -- tests/machine/apu.test.ts tests/machine/gte.test.ts tests/machine/runtime_timing.test.ts tests/machine/runtime_save_state_codec.test.ts tests/rompacker/adpcm.test.ts tests/machine/rom_data.test.ts`; ook `npm test -- runtime-replay`, de native audio_controller- (ook met diagnostiek) en gx_gte-tests, typecheck en de Mini-ABI-controle slaagden. De parity- en architectuuraudits blijven rood met dezelfde lijsten als vóór deze optimalisatie (146 en 13). Geen vrijstelling toegevoegd.
