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

The GX read port now stores a live VRAM cursor. This changes the state layout
to `BMS3`. Remove older BMSX suspend points in Clover before upgrading: they
cannot resume or play as demos. The runtime installer does not delete saves.

Holding Select and Start together on one controller for 500 ms exits the game
through the same suspend-point path as RESET. A shorter press keeps the BMSX
host-menu shortcut. This replaces the long-press rewind shortcut for Clover
launches, where rewind opens from the host menu; standalone libretro hosts keep
their existing shortcuts.
The two original Clovercon controllers are exposed on separate player ports,
so buttons held on different players do not form a shortcut together.

The recording contains the earliest state the core still holds and all input
since then. The default Mini core keeps up to 32 checkpoints, one per second
of guest time. That normally gives 31–32 seconds of history. Unchanged 1 KiB
pages are shared. If the memory banks fill their 80 MiB budget, the oldest
checkpoints expire first. You can still resume on any recorded frame.

Clover's X Rewind on a point plays the recording from the start with the
rewind controls open. Press Start to take over at the frame shown, or the
east action button to skip to the end and continue there. A point
made while recording was off or while rewind was open has no recording, and X
Rewind resumes it where it was made. State compatibility across different core,
BIOS or cartridge builds is not guaranteed.

Clover's demo, which starts when its menu has rested for about a minute, plays
the recording of a saved point without the rewind controls. It ends when the
recording has played or a button is pressed. A point without a recording has no
demo: the host exits at once and Clover returns to its menu.

## Core build defaults

The Mini uses the CPU interpreter and hybrid GX rendering. The ARM renderer
draws into the machine's VRAM and writes the selected PCRTC field directly to
one of two ION-backed EGLImages. Linear single-circuit scanout uses RGB565;
composition and quantization use expanded ARGB8888. GLES2 samples that image
for presentation, CRT and overlays. A held field can be sampled again without
a new upload. The CPU waits for the last GPU reader only when reusing the image.

The custom host selects this path with `--backend gles2`. Other GLES2 builds
default to hardware drawing. To build that renderer for the Mini instead,
set `BMSX_GLES2_SOFTWARE_GX=OFF` when configuring the core.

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
prints `timing_summary.py`. Use the same input, warmup, audio, CRT options and
device conditions for each build. Time each combination once. Capture images
in a separate run: screenshots synchronize GPU readback.

### Comparing two builds

```sh
scripts/snesmini/paced_runs.sh --ssh root@169.254.13.37 --set DIR --out OUT --guest-ticks 2023:2900
```

With `--guest-ticks`, FRAMES counts guest frames. The timeline's last frame
must lie below it. Each call ends at VBlank so that guest work and drawing
hardly overlap. Use that mode to compare work per guest tick. Omit it to
measure normal play with the emulation and drawing overlapped.

Read the full `retro_run` average, p99, p99.9 and maximum alongside over-budget
runs and missed deadlines. The percentiles are 1 ms buckets. The core times
exclude the final blit and swap, not all GPU waits. The host reports frames
submitted and dropped; the Mini also times completed display flips after
warmup. The flip rate uses the intervals between the first and last timed
flips at each size, including repeated refreshes. With a preloaded PMU counter
the summary also includes instructions, cycles and cache refills per frame.

## Display

Two ARGB8888 pages in the reserved contiguous display pool alternate between
Mali and the sunxi display controller. At 640×512 they take 2 × 1280 KiB. This
is separate from the CPU/GPU scanout images above. RGB565 works as a texture
but the Mini's scaled disp2 layer fetches it with the wrong pixel layout.

The display thread waits for the GPU fence, queues the new page and releases
the old page at vertical blank. The renderer waits only on actual reuse.
`page_wait` measures that wait; `fence_wait` measures the display thread's
wait. The cumulative `shown` and wait statistics include warmup. For rates
near the fixed 60 Hz output the host locks the start of work to the display
phase. It starts with a 2 ms lead and increases it after late flips, up to a
quarter of a refresh. It carries the fractional difference for 59.94 Hz instead of changing
the guest clock. A late flip can cost a presentation, never a guest tick.

The host hands the display back to the console framebuffer on exit. A host
killed with `kill -9` cannot: Clover's menu then appears scaled and cut off.
Reboot the Mini or run and quit a BMSX game normally to restore it.

## GLES2 hardware drawing

The renderer keeps shared VRAM and two disjoint resident draw regions in
RGB5_A1. A1 is the mask bit. Texture reads resolve only the dirty cells they
need. GP0 transfers, including overlapping copies and mask tests, execute in
command order. Three 1 MiB upload textures rotate between submissions. The
4096 × 4096 viewport requirement is for raster coordinates, not an allocation
of that size. The Mini uses its tested hardware blend equations; shader reads
implement operations the fixed blend unit cannot express.

Scanout, GPUREAD and rewind checkpoints read the current owners. A linear
display inside one draw region can sample it directly. The image stays pinned
for HOLD; a subsequent full overwrite exchanges images without a copy. Partial
writes preserve the untouched pixels. Rewind blits changed regions directly
from their owners into GPU-resident checkpoints.

Guest reads and full state exports pack pairs of
GX words into RGBA8 and update the machine's VRAM mirror. On the Mini the
render target itself is a mapped ION buffer. After the EGL fence the CPU
invalidates its cache over the written range. These host resources do not
increase the guest's VRAM capacity.

## Threaded GLES2 submission

`bmsx_gles2_threaded` is on by default. Change it with the custom host's
`--core-option bmsx_gles2_threaded on|off` at startup. The frontend keeps the
GL context and handles input, callbacks, menu and rewind. The emulation worker
publishes sealed intervals in one GP0 arena (4096 commands, 0x80000 words)
through a queue of 16 descriptors. Submission at 128 commands or a boundary
does not copy the commands or their payloads. GP0(C0) stops dispatch at the
read port until the preceding commands have executed and the words are ready.

In normal play the worker publishes the display at VBlank and continues up to
seven eighths of the next guest frame. There is no extra input, audio or
display frame queued.

For a checkpoint, the worker queues the VRAM copy after the sealed display
and before later draws and reads. Once the CPU and device state is captured,
emulation can continue while the frontend finishes the VRAM copy. The archive
thread compares and stores pages after both parts are complete.
