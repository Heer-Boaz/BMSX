# Power Goal: first logic recovery

This pilot has analyzed the supplied **Taito Power Goal 2.5O** program, run it
in MAME, produced a partial disassembly and Ghidra pseudocode, and reconstructed
one input routine as readable C. These outputs have different evidence levels.

## What is actually verified

`logic/recovered_input.c` reconstructs the original routine at **0x0007ae**,
including its early-return tail at 0x0007a4. It samples four players, packs their
input bits and computes press/release transitions.

`scripts/validate_input.py` compiles this C with `-O2 -Wall -Wextra -Werror`,
executes the original ROM instructions in **Unicorn 2.1.4, MC68020 mode**, and
compares the output. The completed run passed **1,187 cases**: 163 directed
bit/branch cases and 1,024 reproducible randomized cases. It compared all 16
state bytes and the complete final work-RAM image. An executed-memory-write
hook separately checked every write's full byte span: **14,888 write events**
were confined to the four input-state ranges, with **zero unexpected writes**.
This also catches a temporary write that is later restored. The report is
`build/pwrgoal/logic/recovered-input-validation.json`.

That is a bounded differential validation, not a proof over all possible input
sequences. It assumes the five input-port bytes remain stable during one call.
It does not reproduce guest register clobbers, SR flags, bus timing or an entire
running game. Separately, MAME's actual trace confirms that the game executes
the routine during its main iteration.

### Recovered input state

| Player | State address | Stride |
|---|---:|---:|
| 1 | `0x413c48` | `0x80` bytes |
| 2 | `0x413cc8` | `0x80` bytes |
| 3 | `0x413d48` | `0x80` bytes |
| 4 | `0x413dc8` | — |

The first four bytes in each state are:

| Offset | Observed operation | Interpretation |
|---:|---|---|
| 0 | previous value of byte 1 | Previous sampled inputs |
| 1 | packed hardware bits | Current sampled inputs, active low |
| 2 | `current OR NOT previous` | Newly pressed mask, active low |
| 3 | `current AND NOT previous` | Released mask, active high |

The packed input byte places up/down/left/right in bits 0–3, buttons 1–3 in
bits 4–6, and start in bit 7. These names follow MAME's F3 input-port definition;
the pilot does not yet assign gameplay actions to the three button numbers.

A nonzero byte at `0x40810f` makes the original routine fill every state byte
for players 2–4 with `0xff`. The C preserves that exact behavior. Its gameplay
meaning has deliberately not been guessed.

## Program and execution evidence

The reconstructed populated program is 1 MiB, SHA-256:

```text
3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
```

MAME maps a 2 MiB ROM window, but the four program chips populate only the
first 1 MiB. The initial stack pointer is `0x00417ffc`; the reset entry is
`0x000000f2`.

**The vector prefix ends at 0x0000bf. Code starts at 0x0000c0.** Although the
CPU architecture reserves vector numbers through 255, this particular ROM
places executable code where unused higher vector slots would otherwise be.
Marking the whole first 1 KiB as vector data would destroy genuine handlers and
startup instructions in an analysis project. The scripts type only the first
48 slots and report unused/invalid targets without turning them into functions.

The initial static traversal has been supplemented with a bounded MAME trace
from attract-mode gameplay: **100,000 executed instructions, 2,367 distinct
PCs**. All of these PCs were decoded by Capstone. They seed instruction
decoding; observing a PC does not make it a function entry. The raw trace,
deduplicated PCs and trigger details are in `captures/gameplay-trace-001/`.

After that trace was incorporated, the exported disassembly contains **16,945
instruction candidates**, covering 59,520 byte positions, with 421 candidate
function entries and 51 unresolved path ends. These figures are not a
percentage of the game's code: ROM contains data, static continuations may be
wrong, and the trace covers one short execution window.

### Findings with direct ROM or runtime support

| Address | Observation | Evidence |
|---|---|---|
| `0x0000f2` | Startup masks interrupts, controls CPU cache, resets sound/video state and begins hardware initialization | Original bytes and MAME `reset.asm` |
| `0x0001d8` | Startup continuation after RAM test; its address is placed in A0 before jumping to the test | `LEA $1d8,A0` at 0x1ce; `JMP (A0)` at 0xe20 |
| `0x0005dc` | Interrupt-level-3 entry uses the flags at 0x408118/19 | Initial vector 27 and original instructions |
| `0x0005f8` | Interrupt-level-2 entry sets one flag, clears the other, saves registers and signals frame readiness | Initial vector 26 and original instructions |
| `0x000662` | Main iteration increments a counter, samples inputs and calls other update helpers | MAME breakpoint hit, A5=`0x410000`, SP=`0x4080fc` |
| `0x0007ae` | Four-player input sampling and transition masks | Original bytes, MAME trace and differential C test |
| `0x002684` | Text helper consumes bytes immediately after its caller and modifies the stacked return PC | Original bytes and independent MAME disassembly |

The main loop waits on byte `0x408116`, clears it, and calls 0x662. The IRQ
path sets the byte at 0x63e. This supports a frame-synchronization interpretation;
it does not establish a complete timing model of every F3 interrupt source.

The inline-text helper is a useful reverse-engineering detail. It reads a
NUL-terminated string via the caller's stacked return PC, writes character
words backwards through A0, and rounds the new return PC to an even address.
Ordinary call fallthrough would decode these strings as instructions. The
Capstone script recognizes this convention only if the helper's exact byte
signature matches; the Ghidra importer marks the resulting string ranges as
data. Twenty-three such strings were recognized in the current traversal.

## Ghidra output and its limits

The importer was **actually run with Ghidra 12.2 and JDK 25**, rather than only
checked against API documentation. The completed run considered 650 function
candidates and produced pseudocode for 645; 5 candidates failed decompilation.
The outputs are under `build/pwrgoal/logic/ghidra/`:

- `pwrgoal-ghidra.c`: raw Ghidra C-like pseudocode.
- `functions.csv`: candidate addresses, sizes, completion flags and messages.
- `decompiler-report.json`: explicit counts and scope.
- `headless.log` / `script.log`: actual run evidence and decoder warnings.

The saved Ghidra project is `build/ghidra-project/PowerGoal.gpr` with its paired
`PowerGoal.rep` directory. Keep both when moving the project.

**Decompiler success does not mean correct source recovery.** The output still
contains unresolved jumps, register-calling-convention problems and some
incorrect boundaries/data candidates. It is not standalone compilable C and
must not be described as a completed port or verified football engine. The
input routine above is a separate manual reconstruction with separate tests.

## Reproduce the analysis

The core binary inventory requires only Python. Capstone and Unicorn are the
optional analysis dependencies listed in `requirements-analysis.txt`.

```bash
python3 -m pip install -r requirements-analysis.txt
python3 scripts/validate_input.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/pwrgoal/logic/recovered-input-validation.json
python3 -m unittest discover -s tests -p test_analysis.py -v
```

To regenerate trace-seeded disassembly directly through the Python API:

```python
from pathlib import Path
from powergoal.analysis import analyze_program
from powergoal.disasm import disassemble_program, read_mame_trace

program = Path("build/pwrgoal/regions/maincpu.bin").read_bytes()
output = Path("build/pwrgoal/logic")
pcs = read_mame_trace(Path("captures/gameplay-trace-001/executed-pcs.txt"))
analyze_program(program, output)
disassemble_program(program, output, observed_pcs=pcs)
(output / "observed-pcs.txt").write_text("".join(f"{pc:06x}\n" for pc in sorted(pcs)))
```

For Ghidra, use a fresh raw-binary import at address zero with language
`68000:BE:32:MC68020` and compiler `default`. Decline initial automatic analysis
in the GUI and run `PowerGoalImport.java`, or use the following headless command
from the project root. Ghidra 12.2 requires JDK 25. Set `JAVA_HOME` appropriately.

```bash
mkdir -p build/ghidra-project build/pwrgoal/logic/ghidra
"$GHIDRA_HOME/support/analyzeHeadless" build/ghidra-project PowerGoal \
  -import build/pwrgoal/regions/maincpu.bin \
  -processor 68000:BE:32:MC68020 -cspec default \
  -loader BinaryLoader -loader-baseAddr 0 -noanalysis \
  -scriptPath ghidra \
  -postScript PowerGoalImport.java build/pwrgoal/logic/ghidra build/pwrgoal/logic
```

For a deliberate regeneration of the same imported program, add `-overwrite`.
The script configures the map and data first, then explicitly invokes analysis.
Its bootstrap directory supplies candidate call entries, verified inline-string
ranges and observed PCs. Calls to the verified inline-text helper have their
fallthrough overridden to the address after the string; those continuations
are decoded without making them separate functions. The script never creates
a function merely because its address appears in the executed-PC list.
Ghidra's ordinary analysis may still create
additional heuristic function candidates.

## Next recovery targets

The player pool and ball structure have now been identified. Actor movement,
ball integration and the eleven-position prediction are reconstructed in
`logic/recovered_movement.c` and documented in [gameplay.md](gameplay.md).
The first running-animation update is in `logic/recovered_animation.c`, with
recovered composite records and keeper tables described in
[animations.md](animations.md). These manually reconstructed routines have
their own original-instruction comparisons; the automatic Ghidra export above
remains unverified pseudocode.

The next integration target connects the controller, ball possession, a normal
kick impulse and contact/collision handling to those verified routines. The
controlled match scenarios are in [scenarios.md](scenarios.md). Further work
then covers additional actor states, football AI, rules, supershots and the
remaining animation/audio paths. See [next-steps.md](next-steps.md) for the
current sequence and [../RECONSTRUCTION.md](../RECONSTRUCTION.md) for the whole
game's completion criteria.

## Primary sources

- Frozen MAME source in `reference/mame/taito_f3.cpp`: `ROM_START(pwrgoal)`,
  `taito_f3_state::f3_map` and F3 input-port definitions. Upstream:
  <https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp>
- Official Ghidra processor definitions:
  <https://github.com/NationalSecurityAgency/ghidra/blob/master/Ghidra/Processors/68000/data/languages/68000.ldefs>
- Official Ghidra script API:
  <https://ghidra.re/ghidra_docs/api/ghidra/app/script/GhidraScript.html>
- Official Ghidra memory API (including byte-mapped aliases):
  <https://ghidra.re/ghidra_docs/api/ghidra/program/model/mem/Memory.html>
- Ghidra's shipped `support/analyzeHeadlessREADME.html`, verified locally.
- Capstone API: <https://www.capstone-engine.org/lang_python.html>
- Unicorn engine: <https://github.com/unicorn-engine/unicorn>

Game-specific addresses and findings are derived from the supplied ROM and
the included MAME traces, not from claims about other F3 decompilation projects.
