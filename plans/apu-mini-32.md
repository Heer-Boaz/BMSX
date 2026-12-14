# Fysieke SNES Mini — 32 stemmen met beide effecten, 14 december 2026

**Niet binnen het budget.** Op `f81b20bb7` duurt de lichte scène mét 24 PCM16-stemmen,
acht BADP-stemmen op 1× en beide effecten gemiddeld 21,176 ms. Het budget is
16,9653 ms. Elke gemeten call in beide herhalingen overschrijdt de periode en
mist zijn einddeadline. De 32 stemmen blijven dus een open ontwerpbeslissing
vóór integratie. Geen limieten, klok, formaten, effecten of gain gewijzigd in de emulator.

## Release, inclusief beeld en geluid

Twee runs per instelling, steeds een vers proces en lege savedir. 400 gastticks
met lege invoer, eerste 100 niet meegeteld. A: rust, normaal, FX, zwaar zonder
FX, zwaar met FX; B: omgekeerd. Voor alle tien vensters exact dezelfde
gastticks 152→452 en cycli 92.836.345→265.214.651. Elke call voltooide één
gasttick. Onderstaand per venster **gemiddelde / p99 / max-frametime** van
`retro_run` in ms. O = boven periode, M = gemiste einddeadline, D = gedropte
presentaties, U = ALSA-underruns binnen het venster, vóór opwarming niet meegeteld.

| Belasting | Run | Gem. / p99 / max (ms) | O | M | D | U |
|---|---|---|---:|---:|---:|---:|
| Rust | A | 2,706 / [3,4) / 3,082 | 0 | 0 | 0 | 0 |
| Rust | B | 2,909 / [3,4) / 3,533 | 0 | 0 | 0 | 0 |
| Alleen FX A+B, invoer nul | A | 3,615 / [4,5) / 4,397 | 0 | 0 | 0 | 0 |
| Alleen FX A+B, invoer nul | B | 3,627 / [4,5) / 4,522 | 0 | 0 | 0 | 0 |
| 32, BADP 1×, FX A+B | A | 21,215 / 23,624 / 24,242 | 300 | 300 | 254 | 43 |
| 32, BADP 1×, FX A+B | B | 21,137 / 23,730 / 24,894 | 300 | 300 | 254 | 41 |
| 32, BADP 32×, FX uit | A | 25,935 / 28,376 / 28,690 | 300 | 300 | 248 | 61 |
| 32, BADP 32×, FX uit | B | 25,351 / 28,268 / 28,902 | 300 | 300 | 249 | 61 |
| 32, BADP 32×, FX A+B | A | 25,652 / 28,120 / 29,109 | 300 | 300 | 248 | 61 |
| 32, BADP 32×, FX A+B | B | 26,953 / 29,218 / 29,535 | 300 | 300 | 242 | 61 |

[Vensters met p95, core en proces-CPU](apu-mini-32-windows.tsv). Voor p95/p99
rang 285/297 uit de gesorteerde 300 tijden indien volledig aanwezig in de
>15ms-trace, anders het histograminterval in hele ms. De trace geeft
16.965.300 ns per periode; `-` betekent dat geen enkele call van dat venster in
de trace kwam. De 49,76 Hz bij het openen is niet de periode na cartinitialisatie.

De stap van rust naar 32 met FX op 1× kost gemiddeld **18,369 ms** extra per
gasttick voor de hele sessie binnen `retro_run`. Dit verschil is geen exclusieve
APU-timer: de overbelaste runs presenteren ook minder beelden. Zelfs na aftrek
van de laatste blit en swap kost 1× gemiddeld 21,152 en 21,074 ms. De stille
FX-proef kost gemiddeld 0,814 ms extra t.o.v. rust. Op 32× mist ook de variant
zonder draaiende FX alle deadlines. Die variant berekent nog wel de sends.
Geen toerekening van de hele achterstand aan de effecten.

Dit is een stationaire belasting met een effen scherm, geen spel, geen gemeten
2026-arrangement en geen bewijs van een veilige lagere stemlimiet. Alle stemmen
hebben filter, interpolatie, dry en beide sends. Alleen de snelheid van BADP
wisselt tussen 1× en de decodergrens van 32×. PCM speelt steeds op verschillende
snelheden. De [oude cartmetingen](apu-mini-baseline.md) gebruikten andere
belasting: trek die tijden niet af om een regressie te bepalen.

## Controle van de belasting

Afzonderlijke ARM-build met `BMSX_DIAGNOSTIC_APU=ON`, 160 ticks waarvan de eerste
100 uitgesloten. Zowel 1× als 32×: sampleteller 120880→165770, dus 44.890
stereoframes; 1.436.480 stemframes, alle gefilterd, waarvan 359.120 BADP.
Dat is 32 stemmen waarvan acht BADP op **elk** frame. Geen opdrachten of
transferwoorden in het venster. De gastrapportage na ON gaf actief masker −1,
STATUS 386 (READY en beide rijen leeg), DROP_COUNT 0 en geprogrammeerde
runbits 3. De FX-woorden, inclusief runbits, gaan met ON in dezelfde groep.
De preflight op de lokale C++-kern leverde niet-stille stereo voor de drie
stemproeven en stilte voor de twee proeven zonder stemmen.

De diagnostiek leest de klok per stem en per sample. Die runs duurden gemiddeld
41,436 en 46,161 ms en zijn **niet** gebruikt voor de deadlinebeslissing of
voor een schatting van de exclusieve kosten in release.

## Opstelling en herhaling

Fysieke Mini, Linux 3.4.113.29-madmonkey ARMv7l, cores 0–3 online, governor
performance, alle venstergrenzen 1.200.000 kHz en 44–45 °C. Clover tijdelijk
gestopt, na afloop weer actief; tijdelijke meetmap op tmpfs verwijderd.
Dezelfde gepinde ARMhf-builder en SDK als de [nulmeting](apu-mini-baseline.md),
Release met LTO voor Cortex-A7. Beide cores en de host door
`scripts/snesmini/check_abi.py` tegen de opgehaalde devicebibliotheken.
Op het apparaat alle SHA-256's gecontroleerd. fbdev 1280×720, threaded
GLES2, CRT aan, ruis/dither/rewind uit, ALSA pcmC0D0p op 48 kHz stereo
met 4 × 1024 frames. Opdracht in de afgeschermde meetmap via
`npm run test:exec` en SSH:

```sh
./bmsx_libretro_host "$variant.rom" --core "./$core.so" --system-dir ./system \
  --save-dir "./$name" --backend gles2 --video fb --crt-postprocessing on \
  --crt-noise off --dither off --core-option bmsx_gles2_threaded on \
  --rewind off --input-timeline empty.json --paced-timeline --guest-ticks "$ticks" \
  --timing-warmup 100 --timing-report --max-frames $((ticks+1000))
```

```text
21d2445194f650fed22cb9395e5d58509efe08b39325933e3ae66a6897451ccf  dry.rom
ef00e0f204595daf2760ac31559c360c568578b273788808c23a997e3c3a44e2  fx.rom
62bf1767864b711e9c86673eae2ce3b837cfa2828a7a7a35178d9276ad37de31  idle.rom
703d729b02696215f6bec9fec8838df20dd795db040056b488d45afd024c2e75  mix.rom
159ce9b1555096750866101a6d2ebe147561f6a9ba8dd04a22af5a4968858431  peak.rom
64752b63073112b13bd9d564fdaf1eb9b6636285153a7b1d7492cc509c6063d7  diag.so
d497d0d4987e4d633306ca29a7633687b135118a728617d1162bd715a20ed28b  release.so
ef50c4a4c09c8e6daa4c5ed5f61b7196303ff0ff32b32bbe057a0fdf2912c16b  system/bmsx-bios.rom
d3ae7ae27f43734ad3103c6ccb40fb92c37171007e5b08e91fe973c18561133f  bmsx_libretro_host
37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570  empty.json
```

### Losse meetcart, niet in de testsuite

Tijdelijk project `carts/apu_probe`. Manifest `res/manifest/manifest.rommanifest`:
`title: APU stress` en onder `hardware:` één item `- type: rom`.
`res/data/planes.bin` bestaat uit 32 vlakken van 16 KiB, gevolgd door 16
nulbytes voor uitlijning. Voor slotnummers deelbaar door vier: herhaal 64 maal
(127 bytes 0x33, 127 bytes 0xbb, 0x19, 0x91). Voor de overige slots: herhaal
64 maal de oplopende bytes 0…255. In onderstaande `cart.lua` vervang
`@mask, @fx, @rate` respectievelijk door:

| Bestand | Masker | FX | STEP BADP |
|---|---:|---:|---:|
| idle | 0 | 0 | 65536 |
| fx | 0 | 3 | 65536 |
| mix | -1 | 3 | 65536 |
| dry | -1 | 0 | 2097152 |
| peak | -1 | 3 | 2097152 |

Per variant `npm run test:exec -- npm run build:cart -- apu_probe --force`,
bewaar het resultaat onder de aangegeven naam. De PCRTC-woorden komen uit
het 320×240-arcadeprofiel van `cart/intcup94` op `5beb56839`.

```lua
module<entry>
local gx<const> = require('cartlib/gx/gpu')
local display<const> = require('cartlib/gx/display')
local irq_module<const> = require('cartlib/irq')
local assets<const> = require('bmsx/assets')
local apu<const> = require('cartlib/apu')
local port<const>: *word = 0x08000120
local gp1<const>: *word = 0x08010240
local timing<const>: *word = 0x080103ac
local mask<const>: *word = 0x08000008
local delta<const> = apu.delta
local active<const> = @mask
local fx<const> = @fx
local rate<const> = @rate

display.reset_320x240()
-- 320x240 arcade timing of cart/intcup94 (5beb56839).
*gp1 = 0x08000001
timing[0] = 0x40834943
timing[1] = 7
timing[4] = 0x1fc83030
timing[5] = 0x0007f5c2
timing[6] = 0x002c8cbc
timing[7] = 0
timing[9] = 0x00a90005
timing[8] = 0x0210140c
timing[0] = 0x40804943

local base<const> = (assets.bin_planes_addr + 15) & -16
for slot = 0, 31 do
    local d<const> = slot << 5
    local address<const> = base + (slot << 14)
    apu.music(port[56] + 8, 16)
    if (slot & 3) == 0 then
        apu.source(d, address, 0xc8000000, 128)
        delta(d + 1, 32768)
        delta(d + 4, 32768)
        delta(d + 6, rate)
    else
        apu.source(d, address, 0xca000000, 32)
        delta(d + 1, 8192)
        delta(d + 4, 8192)
        delta(d + 6, 32768 + 2 * slot * 1337)
    end
    delta(d + 9, 128)
    delta(d + 10, 0x30004000)
    delta(d + 11, 0x20001800)
    delta(d + 13, 32768)
    delta(d + 14, 0x10002000)
    delta(d + 15, 0xf0000800)
    delta(d + 16, 0x0400)
    delta(d + 19, 44100)
    delta(d + 21, 2048)
end

apu.music(port[56] + 64, 18)
delta(0x4000, 0x08000800)
delta(0x4001, 0x20002000)
delta(0x4002, 0x20002000)
delta(0x4003, 0x10002000)
delta(0x4004, 0x18001000)
delta(0x4005, 720 << 10)
delta(0x4006, 850 << 10)
delta(0x4007, 0x60000001)
delta(0x4008, 1327 | (1559 << 16))
delta(0x4009, 1789 | (1999 << 16))
delta(0x400a, 149 | (211 << 16))
delta(0x400b, 0x28002800)
delta(0x400c, 0x24002400)
delta(0x400d, 0x18001800)
delta(0x400e, 0x20002000)
delta(0x400f, 0x10003000)
delta(0x4010, fx)
delta(0x8000, active)
while port[56] <= port[0] + 2 do end
print('apu-probe', port[13], port[8], port[26], fx, rate)
local frames = 0
irq_module.register(4, function() frames = frames + 1 end)
*mask = 4
while true do
    repeat halt_until_irq until frames ~= 0
    frames = frames - 1
    gx.clear_color(0, 320 | (240 << 16), 0xff181830)
end
```
