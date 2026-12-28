# Wat de SNES Mini ons leerde over emulatorprestaties

**Laat de gast tegen de grenzen van de geëmuleerde machine aanlopen, niet tegen
die van de emulator.** Maak daarvoor de host sneller, niet de spellen lichter.

## Vier spellen, vier keer winst

Op de fysieke SNES Mini kostten dezelfde vier spelfragmenten samen **51,9% minder
hosttijd**. Alle 2.400 frames verschenen op het scherm. Het aantal gemiste
deadlines daalde van negen naar nul.

| Spel | Resolutie | Gemiddeld (ms) | Versnelling | P99 (ms) | Maximum (ms) | Gemiste deadlines |
|---|---:|---:|---:|---:|---:|---:|
| 2023 | 320×240 | 9,09 → 4,95 | **1,84×** | 11 → 8 | 22,22 → 11,58 | 6 → 0 |
| 2025 | 320×240 | 5,02 → 1,79 | **2,80×** | 16 → 3 | 23,13 → 7,56 | 3 → 0 |
| Nemesis S | 256×192 | 2,92 → 1,47 | **1,99×** | 7 → 2 | 13,46 → 8,97 | 0 → 0 |
| Pietious | 256×192 | 3,26 → 1,55 | **2,11×** | 7 → 2 | 19,45 → 8,35 | 0 → 0 |

De winst zit in de tijd die de host nodig heeft, niet in een hogere spelsnelheid.
Bij 2023 liep de audiobuffer zowel vóór als na de wijzigingen één keer leeg.

## Meer pixels, minder werk?

Starwake had op **640×512p bij 60 Hz** ruim vier keer zoveel schermpixels als
2023 op 320×240. Toch kostte een frame gemiddeld **4,46 ms** tegen **4,95 ms**
voor 2023. Met alle CRT-effecten aan ging Starwake van 92 naar **600 van 600**
schermwissels. Ook 640×448i en 640×422i haalden 600 van 600.

Per frame wist Starwake het hele scherm, beweegt het 96 sterren, verwerkt het
24 vijanden en verstuurt het 8 KiB via DMA. Muziek, decompressie en levelstreaming
ontbreken. **Ontwerp gerust voor 640×512p, maar meet de zwaarste spelscène.**

## Vijf lessen voor de volgende optimalisatie

1. **Vervang de architectuur die het werk veroorzaakt.** De grote stap was
   de oude pixellussen vervangen door blokken van acht pixels. Alleen NEON
   toevoegen aan die lussen liet het meeste werk staan.
2. **Tel ook de bytes die je verplaatst.** Voor terugspoelen leggen we de
   CPU-toestand en VRAM parallel vast. Bij volledig hardwarematig tekenen
   bewaart de GLES2-renderer de beelden op de GPU en kopieert hij alleen
   gewijzigde gebieden. De hele VRAM teruglezen kostte zelfs na optimalisatie
   nog 30 ms bij 1024×1024, bijna twee frames op 60 Hz.
3. **Beoordeel een samenhangende wijziging als geheel.** Eerst werden alle
   twaalf 8-bit-spriteproeven trager. Toen de ARM-kern paletkleuren ging
   ophalen terwijl NEON pixels verwerkte, werden ze alle twaalf sneller:
   mediaan 12,3% minder CPU-tijd dan vóór die optimalisatieronde.
4. **Neem het mechanisme over, niet alleen de snelle functie.** De mengroutine
   van [PCSX-ReARMed](https://github.com/notaz/pcsx_rearmed/tree/019418ebe9cd1488d41774f290bee93f5346e9c4/plugins/gpu_neon/psx_gpu)
   dankt haar snelheid ook aan de blokindeling, textuurcache
   en volgorde van bewerkingen. Bestudeer die samenhang ook bij de CPU, JIT
   en garbage collector. Zie [referentie-implementaties](machine/tips.md).
5. **Meet op het doelapparaat, tot en met het scherm.** QEMU telde al minder
   instructies toen de sprites op de Cortex-A7 nog trager waren. En een
   correct GPU-beeld verscheen vier keer op het scherm: een los testpatroon
   wees de geschaalde RGB565-uitvoer van de displaycontroller aan.

## Meetbasis

28 december 2026 · [Wijzigingen](https://github.com/Heer-Boaz/BMSX/compare/cecc5c9cb...d09db6058)
· [Meetprocedure](scripts/snesmini/README.md#measuring-games)

Per geval één meting van 600 frames na opwarming, met dezelfde ROM, BIOS en
invoer, ARM/NEON voor GX, Mali voor presentatie en alle zeven CRT-effecten aan.
De tijden meten `retro_run`; P99 gebruikt hele milliseconden. Schermwissels
zijn apart geteld bij de verticale blanking. Beide cores gebruikten de nieuwe
host met twee beeldpagina’s: voor de oorspronkelijke vier was bij 640×512
onvoldoende aaneengesloten geheugen beschikbaar.

## Terugspoelen: hoeveel geheugen verandert er?

**Vol RAM is niet hetzelfde als RAM dat elke seconde verandert.** De
[recorder](https://github.com/Heer-Boaz/BMSX/commit/7f3e8ade5) deelt ongewijzigde
pagina’s van 1 KiB. In een aparte geheugenproef op de Mini waren alle 7 MiB
gevuld. Veranderde er per opname maar 1 KiB, dan pasten alle 32 herstelpunten
in het budget van 80 MiB. Bij 4 MiB nieuwe inhoud per opname bleven er 16 over,
bij 7 MiB nog 10. De oudste punten vervallen eerst.

Elke gastseconde één herstelpunt in plaats van elke 7,5 seconden kostte in
deze scènes gemiddeld **0,14–0,15 ms extra per frame**. Beide versies namen op.
Met dezelfde host, BIOS, ROMs en invoer en alle CRT-effecten aan maten we
per versie en spel één keer 1.200 frames na opwarming:

| Spel | Gemiddeld (ms) | P99 (ms) | Maximum (ms) |
|---|---:|---:|---:|
| 2023 | 4,969 → 5,123 | 7 → 12 | 11,232 → 14,514 |
| Starwake 640×512p | 3,455 → 3,608 | 4 → 9 | 9,217 → 9,902 |
| Nemesis S | 1,567 → 1,706 | 3 → 8 | 8,729 → 12,999 |

De nieuwe recorder haalde **3.600 van 3.600 presentaties** zonder gemiste
deadlines. Bij 2023 en Starwake liep de audiobuffer tijdens het opwarmen
elk één keer leeg, daarna niet meer. In 2023 konden we 31,7 seconden terug op
de Mini en 63,1 seconden in Chromium met WebGPU. De opgenomen invoer maakt
ook de frames tussen herstelpunten bereikbaar.
