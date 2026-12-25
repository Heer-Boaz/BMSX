# SNES Mini deployment

## From a cart project

Install the optional `bmsx-snesmini` tarball as a dev dependency. Linux/WSL needs Bash,
tar and SSH. No BMSX checkout, compiler for ARM or local Hakchi collection is needed.
Exit any running game first. Use a ROM, its adjacent `system/` and a timeline
with a final capture. Pick a fresh output directory for each run.

```sh
npm run build
npx bmsx-snesmini-run --ssh root@169.254.13.37 --rom dist/mycart.rom \
  --input-timeline tests/demo.json --out .bmsx/mini/demo
```

This temporarily stops Clover, runs the packaged ARM host and core with the cart's
BIOS and an empty save directory, retrieves `run.log` and `screenshots/`, and restarts
Clover. It does not install a menu entry. Capture readbacks affect frame timings.
For permanent installation, use `npx bmsx-snesmini` instead of `npx tsx scripts/snesmini/deploy.ts`
below. Use `bmsx-snesmini-control` instead of `python3 scripts/snesmini/control.py`
for remote input (requires Python 3; keyboard mode also needs Tk).

## Producing the SDK in BMSX

```sh
npm run build:bios
make libretro-snesmini libretro-host-snesmini
npm run build:product -- --target snesmini
```

The last step packs those completed builds into `dist/release/bmsx-snesmini-0.0.0.tgz`.

## Permanent installation

Install completed carts, the accepted libretro core and the custom host
directly over SSH:

```sh
npx tsx scripts/snesmini/deploy.ts --profile <file> --ssh root@169.254.13.37
```

This does not require the Windows Hakchi application or its PC collection. The
Mini must already have the modified firmware, SSH access and Clover menu layout
used by this installer. Exit any running BMSX game before deploying. Changed
files are installed with checksums; existing saves and unrelated games remain
untouched, and the Clover menu is restarted after installation.

Add `--build` to build the core and host first; deployment never builds carts.
Build each game in its own project with `npm run build`, which exports
`dist/<cart>.rom`, its attachments under `dist/<cart>.d/` and its BIOS under
`dist/system/`. The deployment profile, `--profile <file>`, names the Clover
console, collection and menu folder and the games as those exported cartridges,
each with its menu title:

```json
{
	"console": "snes-eur",
	"collection": "SNES_EUR",
	"folder": "001",
	"games": [{ "rom": "../my-cart/dist/my-cart.rom", "title": "My cart" }]
}
```

A game's menu art is the `artwork/cover.png` attached to it. `--game <rom>`
installs one cartridge. `--runtime-only` installs the BIOS of this checkout:
games on the Mini that were built against another BIOS no longer boot until
they are installed again.

Optionally keep a PC Hakchi collection in sync too:

```sh
npx tsx scripts/snesmini/deploy.ts --profile <file> --ssh root@169.254.13.37 \
  --hakchi-dir /mnt/c/Users/boazp/apps/hakchi2
```

Only this optional PC publication requires Hakchi to be closed. To update just
the PC collection, use `--hakchi-dir <directory> --collection-only` without SSH.
A later Hakchi synchronization uses that PC collection, so update it explicitly
if it should retain changes made by direct SSH deployments.

## Remote input

The Mini can also be controlled over SSH. Deployment installs the small input
proxy alongside the host; no service runs while it is not in use. Controller
commands require the corresponding physical Clovercon to be connected.

```sh
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 button start
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 button left
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 button select start
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 button a --player 2
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 button reset
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 reset
python3 scripts/snesmini/control.py --ssh root@169.254.13.37 keyboard
```

`scripts/snesmini/keyboard.sh` starts the keyboard control in one step; it
takes the Mini's `user@address`, default `root@169.254.13.37`.

Buttons are named by the SNES controller labels: `a`, `b`, `x`, `y`, `l`, `r`,
`select`, `start`, `left`, `right`, `up`, `down` and `reset`. Give multiple
names to press them together; controller buttons are sent in one input report.
RESET can be combined with controller buttons, but uses a separate device and
SSH stream, so its timing relative to the controller is not exact. Player 1 is
the default.
The proxy combines the physical controller and remote buttons into a Linux
virtual input device. Each remote press and release is sent once; one source
releasing a button does not release it while the other still holds it. The
default press duration is 100 ms (`--duration-ms` changes it). On disconnect,
the virtual device is removed and the physical controller is reannounced to
Clover through udev, so its player binding is restored without a menu restart.
The custom host detects the virtual controller even if a BMSX game is already
running.

`keyboard` opens a focus window for the physical PC keyboard. It requires
Python's Tk support, an X11/WSLg evdev keyboard and a connected Clovercon; it
does not stream video. Choose either mode in the window:

- **Gamepad:** arrows are the D-pad; Z/X are B/A, A/S are Y/X, D/C are L/R,
  Enter is Start, Backspace is Select and F5 is RESET. Click any displayed
  binding and press a key to change it. Bindings are saved on the PC in
  `${XDG_CONFIG_HOME:-~/.config}/bmsx/snesmini-keys.json`.
- **Keyboard:** supported physical keys, including F1–F15 and the numeric
  keypad, are sent to BMSX as keyboard keys; they do not also press gamepad
  buttons. This sends key positions, not composed text or input-method events.
  Scroll Lock remains the host's supervisor input.

Use **Ctrl+F1** to switch modes without clicking. Switching modes, closing the
window or switching focus releases held inputs. If SSH disconnects, the window
stays open; F9 reconnects while disconnected without replaying previous presses.
The PC window sends key transitions rather than repeatedly injecting presses.
Terminating the proxy uncatchably (for example with SIGKILL) prevents its normal
udev cleanup; reconnect and close the keyboard control normally, or unplug and
reconnect the physical controller.

`button reset` and the shorter `reset` command send the same two-key press and
release as the physical RESET switch. RESET alone defaults to 150 ms; when
combined with controller buttons it uses the selected controller interval.
It has the same effects, including ending a running game and potentially losing
unsaved progress.

## Clover suspend points

The Mini launcher passes Clover's
suspend-point paths to the host. After RESET, press Down in the Clover menu and
save the temporary point to a slot with Y. Select a saved point and press Start
to resume the game. The host stores a compressed libretro state, a screenshot,
the accumulated playtime and the rewind recording that led to the point; Clover
manages the slots.

Holding Select and Start together on one controller for 500 ms exits the game
through the same suspend-point path as RESET. A shorter press keeps the BMSX
host-menu shortcut. This replaces the long-press rewind shortcut for Clover
launches, where rewind opens from the host menu; standalone libretro hosts keep
their existing shortcuts.
The two original Clovercon controllers are exposed on separate player ports,
so buttons held on different players do not form a shortcut together.

The recording is the earliest state the core still held and the input since:
up to about 22 seconds. Clover's X Rewind on a point resumes at the start of
that recording with rewind open and plays it. Start takes over at the moment
shown; the east action button skips to the end and continues there. A point
made while recording was off or while rewind was open has no recording, and X
Rewind resumes it where it was made. State compatibility across different core,
BIOS or cartridge builds is not guaranteed.

Clover's demo, which starts when its menu has rested for about a minute, plays
the recording of a saved point without the rewind controls. It ends when the
recording has played or a button is pressed. A point without a recording has no
demo: the host exits at once and Clover returns to its menu.

## Core build defaults

The SNES Mini core uses the CPU interpreter and hybrid rendering.
GX drawing and scanout use the exact software renderer; GLES2 uploads that frame
and runs CRT postprocessing and presentation. Selecting GLES2 in the host
therefore still enables GPU CRT effects, not CPU CRT processing.

The separate emulation/render submission worker described below remains opt-in;
it is not required by hybrid rendering.

Other platform builds use hardware GLES2 drawing by default. Set
`BMSX_GLES2_SOFTWARE_GX=OFF` when comparing the hardware drawing modes below.

Rebuild the BIOS and cartridges with the current toolchain when updating the core:
the shared activation-stack call ABI requires matching program images. Deployment
with `--build` only rebuilds the native core and host in the BMSX checkout.

## Stopping Clover

A host started outside Clover's menu needs the display and the audio device, so
Clover is stopped first: `uistop`, and `uistart` afterwards, as `run.sh` and
`paced_runs.sh` do. Stop Clover in no other way. A Clover or ReedPlayer that is
killed does not save its state and comes back at its language screen with its
settings gone.

When something still holds `/dev/fb0` after `uistop`, start no host and kill
nothing; restart the Mini.

A game started from Clover's menu needs none of this. Its launcher only starts
the host, as a child of Clover's supervisor like any Clover game: the menu has
left the display by then, and the supervisor brings it back at the same game
with the new suspend point. A launcher that stops Clover itself loses the point
made after X Rewind and brings back a Clover that `uistop` cannot stop.

## Measuring games

`build_set.sh` builds a Release core, host, BIOS and carts from one checkout
(a worktree too: pass the main checkout's SDK sysroot with `--sysroot`) into one
directory, with an input timeline per game. `paced_runs.sh` runs each game from
such a set at real speed with its input, between the checks of `measure.sh`, and
prints `timing_summary.py` (avg, p99, p99.9, max, and PMU counts per frame when a
counter is preloaded). Read the tails first. Tails from a freshly booted Mini and
from a Mini after a long session cannot be compared.

### Comparing two builds

Add `--guest-ticks`, and run each set at least twice, alternating them:

```sh
scripts/snesmini/paced_runs.sh --ssh root@169.254.13.37 --set DIR --out OUT --guest-ticks 2023:2900
```

FRAMES then counts guest frames, and the timeline's last frame must lie below it.

Without `--guest-ticks` the average also depends on how long a build's startup
takes. A host call grants the guest exactly one frame period, so the distance
from the guest's VBlank to the end of the host call is fixed once the cart has
set its video mode, and stays the same for the whole run. That phase decides how
much of the guest's work, on the worker thread, overlaps the drawing on the
frontend thread. The work itself hardly changes; the time until both are done does.
A startup that sets the video mode one host call later also spends one more call at
the BIOS's 49.76 Hz, which moves the phase by 18% of a frame at once.

Measured with gamecart-2023 on 2026-12-25 (average core_without_present; phase in
percent of a guest frame; 1500 frames, or 1490 with `--guest-ticks`):

| Build | Phase | Without | With `--guest-ticks` |
| --- | --- | --- | --- |
| master | 11% | 7.14 ms | 7.906, 7.901 ms |
| master, phase moved by 3 ms | 29% | 6.72 ms | |
| master, phase moved by 6 to 15 ms | 47 to 100% | 7.79 to 7.83 ms | |
| master + a 3000-iteration loop at startup | 27% | 6.72 ms | 7.908, 7.901 ms |
| `data-object-init` | not measured | 7.19 to 7.23 ms (2900 frames) | 7.916, 7.909 ms |

`--guest-ticks` ends every host call at the VBlank, so every build runs at phase 0.
There most of the overlap is gone: the average is higher than in play and is only
meant for comparing. For the frame times a player gets, tails included, measure
without it, and do not read a difference in the average between two builds as
their work. The frame times of a build without it hold for its own phase only.

## Display

The host renders each frame into a buffer the display engine scans out and
scales, and gives the display back to the console framebuffer when it exits.
A host killed with `kill -9` cannot: Clover's menu then shows scaled and cut
off. Rebooting the Mini restores it, and so does any BMSX game that is started
and quit normally: the host takes the console's layout from fb0 itself.

## Integrated GLES2 draw-target comparison

In hardware-drawing builds (`BMSX_GLES2_SOFTWARE_GX=OFF`), the libretro core reads
`BMSX_GLES2_TARGETS` once when creating its GLES2 backend. This setting has no
effect on the hybrid renderer. Hardware GX drawing requires a GLES2 viewport
limit of at least 3072 × 3072; this is not a framebuffer allocation:

| Value | Drawing storage | Destination blending |
| --- | --- | --- |
| `full` | Full nibble VRAM texture | Exact shader arithmetic |
| `nibbles` (SNES Mini hardware-drawing default) | Two disjoint cached nibble regions | Exact shader arithmetic |
| `rgb5` | Two disjoint cached RGB5_A1 regions | Exact shader arithmetic |
| `rgb5-mali` | Two disjoint cached RGB5_A1 regions | Mali-400 hardware blend profile; mask-check uses the exact shader |

Other platform builds default to `full`. The `rgb5-mali` profile is available
only in the SNES Mini build. Its blend
constants are specific to the tested Mini driver, not a portable GLES2 guarantee.
Semi-transparent textures use separate opaque and blended texel passes, while
overlapping primitives retain command order.

All cached modes retain exact nibble storage for shared VRAM. Texture-source
reads, copies and CPU readbacks materialize overlapping dirty regions; writes
invalidate them. Scanout reads cached pixels directly, and snapshots materialize
every dirty region. No cartridge, DMA timing or save-state format is changed.
Cached modes pack the admitted command interval's raw upload payloads into
three temporary host-side textures (1 MiB each, 3 MiB combined). All used pages
are uploaded before any transfer or drawing command in that interval executes;
intervening draws no longer cause an upload source to be rewritten. Transfers
still update VRAM in command order. Single-command pages upload directly from
command storage; shared pages use the existing packing scratch. A fixed 32 KiB
command-span table selects each payload's page and offset. These are host staging
resources, not guest VRAM capacity or measured total renderer memory. The textures
rotate between intervals, but reusing a texture can still stall if the GPU has
not finished the previous interval. Shared VRAM
textures and drawing caches use additional host memory; the cartridge-visible
capacity remains the one specified in the [GPU manual](../../docs/book1/gpu.md).
The full-target route retains one staging texture.

For controlled comparisons, set the variable before launching the custom host,
and replay the same input timeline in a fresh process for each value. Keep CRT
options, audio, pacing and warmup identical. Run timing separately from capture:
screenshots synchronize GPU readback and distort frame times. These integrated
modes remain available independently of the synthetic experiment below; an
unfavorable result on one workload does not remove another representation.

## Threaded GLES2 submission

The `bmsx_gles2_threaded` core option (the custom host's
`--core-option bmsx_gles2_threaded on|off`) enables the C++ libretro emulation
worker. It defaults to on on SNES Mini and off elsewhere. The frontend
thread keeps its GL context, input polling, audio/video callbacks, menu and rewind.
The worker publishes completed GX command prefixes into two bounded, owned raw-word
buffers while the frontend submits earlier work. An ordered Present packet owns
the selected tail commands, latched scanout, history-commit mode and resource-usage
values; scanout, CRT and live overlays consume it without borrowing the Runtime.
Selection still follows the fully admitted current cycle grant: no next-frame
input, extra guest grant, audio queue or one-frame display latency is introduced.
This is intra-frame submission overlap, not a continuous cross-frame pipeline.
Readback and supervisor boundaries wait for the ordered publications; every frame
returns machine ownership before capture,
restore or context teardown. The TypeScript execution route is unchanged.

For the 2 MiB VRAM model, the command buffers plus snapshot/readback transport
scratch use approximately 7.28 MiB of additional host RAM, excluding the worker
stack and renderer resources. Guest VRAM capacity and device timing do not change.

## Independent GLES2 VRAM experiment

The opt-in `bmsx_gles2_vram_experiment` CMake target probes RGBA4 nibble storage,
RGB5_A1, normalized RGBA8 and shifted RGBA8. It does not change or deploy a core:

```sh
cmake --build build-cpp-tests --parallel 6 --target bmsx_gles2_vram_experiment
npm run test:exec -- env EGL_PLATFORM=surfaceless LIBGL_ALWAYS_SOFTWARE=1 \
  build-cpp-tests/bmsx_gles2_vram_experiment --measure
```

An ARM build uses the same target in the existing SNES Mini cross-build tree.
Run that executable with `--fb` on the Mini while Clover is stopped, and always
restore Clover afterward. `--measure` adds timings; omit it for correctness only.

The probe queries actual attachment channel widths and checks all 65,536 words,
CLUT4/8 reconstruction, raw copies, masked writes and per-texel transparency
against the software word operations. Hardware-blend cases include every
32-by-32 channel pair, both mask bits, force-mask, opaque/semi-transparent texels,
and retained multi-step results. RGBA8 additionally tests all 256 physical
destination values against every five-bit foreground value. Candidate mismatch
counts are results, not successful correctness tests or a renderer selection.

Timings use completed offscreen work, five warmups and 24 samples. The sync
probe copies the same 128-by-128 region ten times at both target sizes. Synthetic
2D/3D probes submit 256/1,536 triangles over 320-by-240 pixels, include a readout
pass and compare final words against the nibble-shader run. The hybrid path
splits opaque and semi-transparent texels within disjoint layers and retains
shader destination reads for mask-check. This is not a stencil implementation.
These probes exclude BMSX command setup, exact Q12 interpolation, DMA, PCRTC
composition and CRT; their timings are not cartridge FPS or a complete backend
benchmark. GL frame completion is included; readback/verification is not timed.
