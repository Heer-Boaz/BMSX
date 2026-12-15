# Power Goal reconstruction — reproducible source bundle

## Resume

Read `CONTINUE-HERE.md`, `HANDOFF.json`, `docs/rebuild-from-rom.md`,
`docs/resume-evidence.md`, `docs/foul-controller.md`,
`docs/keeper-ready-jump.md` and `docs/next-m19-boundaries.md` first. The delivered
ZIP extracts directly to `powergoal-pilot`; it is not the old solid-transfer
format. No earlier chat, sandbox or old project package is required. The user
supplies the matching `pwrgoal.zip` ROM.

Run `python3 scripts/check_source_bundle.py` before editing an extracted package.
It requires the packager's `SOURCE_BUNDLE.json`; the active development tree
does not contain that staging-only file.
Rebuild needed assets/code analysis with:

```sh
python3 scripts/rebuild_from_rom.py --rom /path/to/pwrgoal.zip --install --target all
```

Use the existing environment when available; omit `--install` in that case.
`--plan` is read-only. `--target preview` and `--target analysis` permit focused
work. The pinned analysis installer targets Debian 13 x86_64/WSL and does not
need GitHub CLI. It does not download the ROM.

## Objective and evidence

Reconstruct the complete Power Goal 2.5O game as understandable portable C,
including original logic, all animations, graphics, music and sound. This is
the user's private, noncommercial pilot. Current results remain partial.

Use the supplied ROM and pinned MAME definitions as the concrete reference.
Preserve integer widths, signed/unsigned branches, overflow, ROM tables,
update order, live registers, callbacks, shared tails and actual yield/RTS
boundaries. Unknown fields/registers retain their evidence status. In
particular the historical M16 scorer inputs store D6=0x50 with
live_d6_known=false. M17 f570 now retains the original selected-entry ADDA
result; old M16 fixtures retain their old table-word adapter unchanged.
Native sequence/table fields are adapters, not unfiltered physical A3/A4.
The inactive old goal state does not establish incoming CPU registers for
the near action, keeper or match task. Near-action D7.high remains unknown;
its adapter exposes `d7_known_mask=0x0000ffff`. The match task's D7 is a
different live context. FE08's physical D6 becomes a full 32-bit program
cursor after FE3E; keep it separate from the host's low-word adapter.
The natural M18 scorer capture measures D6=0x50/A4=0x15b10 for that capture
only; it does not turn the historical M16/M17 unknown input into a known one.
The M19 match dispatcher557c proves D0.low=3 only (known mask0000ffff).
Allocator D4 and incoming match D7 remain independently unknown in the native
adapter. The natural CDF0 recording measures its own D7=0; do not transfer
that certainty to a different native task context.

Keep actual original MC68020 instructions, opcode bytes, original addresses,
code/data boundaries and direct C/block/table links. Distinguish automatic
disassembly, understood behavior, translated code, recorded execution tests
and current integrated behavior. An automatic function count is not a game
completion percentage. Composite frames, timed animation sequences and raw
tiles are different outputs; WAV auditions are not a full audio engine.

## Latest explicit delivery preference

The user requires one SMALL COMPLETE REPRODUCIBLE PROJECT, not gigabytes of
analysis history. Preserve code, essential exact seed/checkpoint bytes,
assembly links, evidence identities and automated extraction recipes. Do not
bundle/recompress/upload the full frame-dump history, generated tile/atlas/WAV
trees, Ghidra database or large repeated validation trace arrays. The ROM can
be supplied separately. Existing large data may remain in an active workspace;
do not make their presence a dependency for another conversation.

Use `tools/package_source.py`, whose allowlist and byte budgets prevent
accidental bulk packaging. Keep `evidence/inputs.json` as the explicit input
selection. Update the source bundle's continuation docs and compact evidence
when a coherent milestone is completed. The old full-workspace packaging
scripts are historical tooling, not the current delivery procedure.

## Validation

Use targeted original-instruction, integration and image checks for changed
logic and concrete risks. Do not routinely repeat a clean tool installation
or complete fresh-machine rebuild. No such test is implied by packaging.

`evidence/index.json` retains original report identities, scopes and source
bindings. Full historical raw reports/captures are intentionally absent.
Never replace them with shortened files at their old paths or describe an
archival attestation as a new passing equivalence test. The compact assembly
export mode is explicit (`--evidence-index`); it checks ROM/C mapping now and
labels recorded execution evidence separately. Changed source hashes must
remain visible. Use newly collected traces as new evidence, with their own
provenance, not as byte-identical replacements for older captures.

The full legacy validators may need omitted capture series or exact historical
sources/inputs. Read `docs/resume-evidence.md` first. The current native recorder
is scripts/capture_native_m19_boundaries.py; always use a NEW output directory.
Keep delivered M16/M17/M18/M19 checkpoint bytes unchanged. Both exact M18
prefixes are preserved. Current boundaries are 16cfe after 6836 complete neutral
updates, attempted 6837, victim 412cc8/component2; and 14c26 after 13131 complete
held8 updates, attempted 13132, human actor 4125c8/component1. Selector 2 at 14c26
chooses 15dc4 through the original PC-relative WORD table with D0.w*2; retain
the MAME/opcode-confirmed scale rather than incomplete Capstone operand text.

CDF0 is translated and independently compared as an isolated coroutine,
including a complete natural original MAME action. The native neutral scenario
has completed only its first CDF0 interval: the next victim body is unsupported
before the global match task resumes. Never claim complete native CDF0 or
force actor-ready/announcement gates to complete. Unknown D458/10e50 boundaries
remain explicit. Keeper 1c7e6 retains independent groundshadow, cached body
projection, optional overlay, contact branches and the counter 24 height14 read.

M19 adds 2873 CDF0 cases (2560 directed plus 313 corrected natural intervals,
counted once) and 2350 keeper-ready-jump cases. The 16 independent injected MAME
CDF0 intervals confirm the oracle and are not another natural run or added
again. The first natural recorder had a documented event-argument gap; preserve
its scope/frozen source and use the corrected compact capture for comparisons.
The M18 8858 near-action and 8295 FE08 cases retain their historical identity.
The selected total is 48 suites/648485 recorded cases; evidence/summary.json
is authoritative for the exact report choices. Do not turn a recorded
historical pass into a current rerun. Native, asset, client
and packaging checks retain separate scopes.

The rebuild runner preserves exact selected original reports. New regenerated
reports go under `build/rebuilt-evidence/`; import them explicitly if promoting
new evidence. Do not silently overwrite an old passed report with new bytes.
