# Fielder reception and the next playable tackle — 5 December 2026

Measured cartridge source: `c1221b542` on `cart/powergoal`. Engine from local master: `d69d06985`. Identifiers are provenance, not build dependencies. The release boots into the match without a capture, debugger or host gameplay script.

## Three cuts in the real game

Fresh MAME 0.285 runs of the supplied 2.5O program (SHA-256 `3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`). Read-only observations in attract mode; no RAM/register/input injection. Actor callbacks run on the original scheduler.

| Original → C → BLua32 | Compared observations |
|---|---|
| `2aa74/2ab96 → 168d6 → 16994 → 16a74 → 14ba8`; `recovered_contact.c` → `contact.lua`, `match.lua` | Trigger frame 1560; player `4124c8` receives at speed 17. One `6b`, ten draws and ten waits (3/4/3), then reset at `14bf4` with input `FFFFFFFF`. A continuous C run advances the independent ball task between waits. The guest computes the same per-interval actor/ball words, ages, pose/sound and reset; final digest `1602d14c`. |
| `16b66 → 16c16 → 17322 → 14ba8`; `recovered_player_reaction.c` → `reaction.lua`, `field.lua` | Natural backward hit. 33 fall, 18 lying, 35 get-up yields, then a terminal JMP, not an RTS. Landing `6d` on interval 21. Last guest motion/pose digest `b8dc7ab7`. |
| `32bd8 → 168d6 → 16ab2 → 16c16 → 17322 → 14ba8`; same C/BLua owners | Natural forward hit. The same 86 yields plus JMP, different movement/facing, different pose stream; final digest `02f5c1cb`. This original capture enters from contact action `32bd8`; the ordinary BMSX match also reaches the same victim routine through a defender’s slide. These are not claims of identical initiating plays. |

For both falls the comparison reads MAME's actual move/render-helper, table, pose, facing/XYZ and selected work words at each interval; the guest starts once, not from a fresh snapshot at each checkpoint. The original, C and guest are separate executions. For the two natural falls, C is supplied each **original** interval input (including asynchronous scheduler state); this is not a continuous whole-match C differential.

Five additional controlled reception inputs exercise heights 191/192/448/-1, facing byte wrap/adjacent table words, nonzero fractional vertical velocity and the direction+button bypass. Original MC68020 instructions and C match the full 128 KiB work RAM at each wait/reset, with external render/sound/scheduler calls observed at their boundaries. `2b924` on the captured 22-player field separately agrees on all work RAM; both team lists, actor relations and outgoing D1.w (`037d`) give guest digest `3ad0f355`. The external M19 contact validator passed **9,519/9,519** C-vs-instruction cases (254 original divide faults, zero unexpected stores), including its separate official/object tests; those are not 9,519 BMSX guest tests. The older standalone all-reaction validator lacked its historical `ai-lob-action-001` input; its full fixture battery is not claimed.

The slot design also cross-checked [DOOM’s P_SetMobjState](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/p_mobj.c#L49-L78) and [P_RunThinkers](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/p_tick.c) for the distinction between an immediate continuation and advancing a thinker tick. They are implementation comparisons, not evidence for the 68020’s behavior.

## Ordinary BMSX play and cost

- Release: **860,671 bytes**, SHA-256 `a55a6d1cd3f86f656d8ff841d689177145043c73d7a143db1fda7dc55527975c`. Matching freshly built release BIOS: **314,002 bytes**, `66b19eff214e1b02414b6788cc041093ad642bd039ddf10e897f88c3cb05a8aa`. Rebuilding all 15 private media files and `rom_data.lua` reproduced their hashes.
- **22/22 across five guest suites**, both CLI and an independent Studio build/Scenario Lab. Studio's authoring runtime also paused and stepped from video tick 55 to 58. The new physical integration case observes the possession, actual defender/victim, airborne height, landing, getting up and ordinary play from an unmodified kickoff. Existing physical pass and score/kickoff cases still pass.
- Ordinary releases, not test runners: six neutral duel captures and eight opening attack captures all match in RGB between TS, WSL libretro software and WSL SDL/GLES2. Same controller inputs as before the port: at presentation 236 the shot is still approaching the line; at **246** the screen reads **P1 GOAL / 01–00**, and at 325 play has resumed. The three full-period/rematch captures match TS and libretro software: **CPU WINS / 00–01 / 0:00** at 8200; **KICK OFF / 00–00 / 1:30** at 8210 following Start. These are regression results for this playable match, not a byte-comparison of two arcade matches.
- Opening timeline including boot: **9,288,626 instructions / 59,899,175 estimated base cycles** on TS debug. On this host a paced WSL SDL/GLES2 opening with normal audio, 64 warmup and 313 measured frames took 3.518 ms average, p99 histogram bucket 7 ms, **max 30.301 ms**, 1 over period / 1 missed deadline, 313 presented / 0 dropped. SDL output reported 26,504 underrun sample frames; uninterrupted audio, original mixing, and performance on Mini/mobile are **not** established.
- The match owns 22 actor records. Current and projected-ball rankings retain four actor slots per team each and share eight scratch distances; there is no per-tick roster allocation. 567 ROM graphic IDs pack into 535 unique indexed poses. Seven 65,536-byte ROM texture pages transfer once via DMA; 8 rows of 64 RGB555 colors are separate. Cart VRAM reservations: 458,752 texture + 1,024 CLUT + 307,200 two buffers = **766,976 bytes**, apart from BIOS resources. Command-list BSS is 6,144 bytes; these are owned storage sizes, not a peak heap or RSS measurement. Thirteen sourced PCM waves including reception/hit/landing, not the sound CPU or its music.
- Still open: the complete goalkeeper and outfield decision trees, indirect tackles and fouls, other producer/selector bits, set pieces, original presentation/audio and the tournament. The M19-only `16cfe` proof does not establish a live producer for that reaction.

## Reproduce

From the repository root, prepare the licensed local ROM, a built C reference and analysis Python as described in [status](../powergoal-status.md). Set `MAME` to an installed MAME executable and `ROMS` to the directory containing the user's `pwrgoal.zip`. For the two legacy capture drivers, also make that zip available in the ignored `$ref/roms/`. Capture directories must be new.

```sh
set -e
ref="$PWD/carts/powergoal/_ignore/reference"; tools="$PWD/carts/powergoal/_ignore/tools"
out="$PWD/.bmsx/powergoal"; py="$out/tools/bin/python"
npm run test:exec -- "$py" "$ref/scripts/probe_contact.py" --mame "$MAME" --rom-dir "$ROMS" --out "$out/contact-mame"
npm run test:exec -- "$py" "$tools/capture_receive.py" --mame "$MAME" --rom-dir "$ROMS" --out "$out/mame-reception"
npm run test:exec -- "$py" "$ref/scripts/capture_player_reaction.py" --mame "$MAME" --entry 0x16b66 --out "$out/mame-hit"
npm run test:exec -- "$py" "$ref/scripts/capture_contact_action.py" --mame "$MAME" --kind victim --out "$out/mame-tackle-victim"
npm run test:exec -- "$py" "$tools/receive_oracle.py" "$out"
# M19 expects the natural collection under this name in its captures argument.
mkdir -p "$out/contact-captures"; ln -s "$out/contact-mame" "$out/contact-captures/contact-collect-001"
ln -s "$out/contact-captures" "$ref/roms/probes"
npm run test:exec -- "$py" "$ref/scripts/validate_contact.py" --captures "$ref/roms/probes" --output "$out/receive-c-oracle.json"
npm run test:exec -- "$py" "$tools/prepare_cart.py"
npm run build:toolchain:bios
npm run build:toolchain:cart -- powergoal
npm run build:toolchain:bios -- --debug
npm run build:toolchain:cart -- powergoal --debug
npm run build:product:node-headless-tooling -- --debug
player=dist/host_headless_tooling.debug.js
for suite in boot contact match reaction possession; do
  npm run test:exec -- node "$player" --debug --test "carts/powergoal/tests/${suite}_assert.lua" powergoal
done
for route in reception match regulation; do
  npm run test:exec -- node "$player" --no-debug --ttl 300 --input-timeline "carts/powergoal/tests/${route}_frames.json" --capture-dir "$out/replay-$route" powergoal
done
```

For normal interactive WSL play, use `npm run run:libretro-host:wsl:sdl -- ./dist/powergoal.rom` with **no** input timeline. Private source ROMs, original RAM traces and rebuilt media stay local.
