# Native loops and living activations: implementation evidence

## Scope and owner

This is the native-register owner evidence for
`feature/a7-runtime-optimizations-20261202`, based on `bd514f89`.
The production changes are in published checkpoint `e569bc1`; final test updates also
check changed loop invariants at their public admission boundary and compare
runtime diagnostics under the living-activation contract.
The feature has one runtime and one live-frame contract in development and
release builds. Final integration and publication are recorded in
`plans/a7-runtime-optimizations.md`.

## Complete loop proofs and physical register locations

The old type propagation imported facts from earlier blocks only. A loop
header emitted before its predecessor could therefore lack the facts available
on its backedge. The old register-map planning also fixed the root header's
map to an empty cache before seeing an incoming edge, forcing values through
the architectural register bank on each iteration.

The implementation changes these owners together:

- `jit/ir/type_propagation.cpp` computes entry-type candidates over all native
  CFG edges before changing an instruction. Candidate discovery is followed
  by validation against every predecessor; an absent or conflicting proof
  widens the candidate. A final specialization pass rewrites the existing IR
  once. Consumed-proof dependencies are followed across cycles so unused
  imports require no public or internal type check.
- `jit/ir/liveness.cpp` includes regions with backedges but no forward edges.
  A root selfloop now has the same live-in analysis as other loops.
- `jit/sljit/edges.cpp::planLoopEntries` chooses the live loop-header map
  before emitting any block. Known Float values use the existing FPR bank;
  other payloads use the available integer locations. R1/R2 and the Float
  transfer temporary remain available to the edge mover. Limited capacity is
  assigned by next use, without introducing another runtime cache.
- Public entries still admit their register capacity and consumed type facts
  before loading the planned map. Internal proven edges transfer directly
  into that map. Unproved edges and genuine call/publication boundaries retain
  their necessary checks and publication.

All paths above are under `machine/cpp/machine/cpu/`. Analysis storage belongs
to the existing compiler workspace and is proportional to participating
blocks, live slot facts and proof dependencies. Each candidate can be inserted
and widened once in the discovery phase; validation only removes facts. There
is no second region-sized IR: analysis copies one operation at a time for the
existing transfer logic. Regions retain their four-page/1,024-instruction
admission bound from `jit/limits.h`. The physical maps use fixed-size arrays
bounded by the existing host register banks. This does not claim that every
loop fits in registers or that all checks disappear from arbitrary loops.

### Feedback when a public loop admission declines

Hoisting a numeric proof to the header can place its failed admission before a
constant or field-read prefix. The actual scalar arithmetic operation still
owns numeric observations. The existing grant-owned replay now distinguishes
its one-time entry bypass from the remaining observation scope. When a
previously stable numeric sample loses stability, the cold
`jit/runtime/feedback.cpp::widenCompiledArithmetic` withdraws actual compiled
users and pending worker snapshots of that source instruction. The subsequent
generic compilation remains usable across later Integer/Float changes.

The existing confidence aging is retained. The source-user scan occurs on
this cold contradiction path, not at every native iteration or table exit.

### Emitted Thumb2 loop evidence

The final Cortex-A7-targeted probe passed under QEMU. The actual generated
regions were disassembled; offsets below are bytes within each allocation.

| Probe | Region bytes | Resident arithmetic | Steady backedge |
| --- | ---: | --- | --- |
| Root selfloop | 192 | `0x3a: adds r6, r6, r7`; `0x3c: vadd.f32 s16, s16, s18` | `0x66` branches directly to `0x3a`. |
| Typed preheader and loop | 458 | `0x60: adds r6, r6, r7`; `0x62: vadd.f32 s16, s16, s18` | `0x8c` branches directly to `0x60`. |

The root's public tag checks and payload imports are at `0x16` through `0x38`,
before the loop body. The second probe also retains an independently callable
public loop entry at `0x8e`; it performs admission/imports and joins the same
body at `0x60`.

Neither steady loop path reloads or stores guest payloads/tags, repeats the
public tag checks, or calls an arithmetic helper. Integer values remain in
integer registers and Float values remain in VFP registers. The existing top
publication and budget admission metadata operations are still present on the
backedge; cold exits still publish the live cache. The different region sizes
include different preheader/public-entry/cold-exit code and are not an
equivalent-program speed comparison.

The inspected disassemblies are `runtime-arm-evidence/root-loop.asm` and
`runtime-arm-evidence/preheader-loop.asm` in the validation workspace, produced
by `tests/cpp/a7_fast_path_probe.cpp`.

## Only live activations own architectural frame controls

`jit/sljit/return_gate.cpp` no longer constructs a departed pending frame's
14 control fields just before discarding it. It also omits the final Pc/Top
write into a departing already-materialized frame. The semantic native return
owner in `jit/runtime/return.cpp` follows the same contract.

Result selection, overlap-safe copying, Nil padding, open-result width,
receiving top/depth and the surviving caller remain owned by the return path.
`jit/runtime/closure_call.cpp::publishActivation` still materializes every
**live** pending activation when a fault, blocked operation or other published
boundary exposes the chain. Closing upvalues and publishing live roots remain
necessary. No debugger-only runtime or separate release stack was added.

`thread.h` and `machine/ts/machine/cpu/thread.ts` state the same ownership rule:
the live depth prefix owns frame controls; retained inactive control bytes have
no semantic value. TS already writes controls for live entries and needed no
new lazy-frame representation. Native/scalar memory parity now excludes only
the inactive suffix of identically described Thread frame blocks, while still
comparing their layout/depth, all live controls and other heap bytes.

## Verification run by this owner

Every command used `npm run test:exec` with the actual 8 GiB gate, through the
private read-only cgroup namespace. Builds used at most two Ninja jobs.

| Configuration | Result | Coverage |
| --- | --- | --- |
| Host native, worker off | **20/20 CTest tests passed**, 1.36 s | Native IR/block, table writes, compiled link/calls/context/table/memory, and the 12 exact-grant/division-budget groups. |
| Host native, worker on | **3/3 CTest tests passed**, 0.43 s | Native compiler worker, native image code and compiled links, including pending-source publication and feedback withdrawal. |
| Complete host integration, worker off | **121/121 CTest tests passed**, 20.45 s | The complete configured machine, native compiler, runtime, device, diagnostics and host suite after the final gate/dispatch rebuild. |

New cases cover root selfloops; typed preheaders and copied backedges;
unknown/conflicting incoming types; mixed Integer/Float carried state under
register pressure; Integer wrap and untouched raw Float payloads; a later
fault with the completed live prefix; changed public-entry types; and numeric
feedback widening after a prefix. A changed loop invariant now explicitly
checks zero body mutations and zero body charge when header admission declines.

Existing nested CALL/MMIO block, capture/restore, return and later-fault
fixtures keep testing the published live chain. Retired-frame equality checks
were replaced by living caller/result checks; inactive controls are also
poisoned in a native nested-call fixture. Nothing requires internal JIT and
scalar dispatch to use the same exit label for an equivalent exhausted grant:
the root-loop regression checks the actual published values, PC, top and cost.

The full host run exposed four remaining fixture consumers of the changed
contracts. Backend diagnostics now verifies live heap controls, every
non-heap RAM byte and all CPU/device/scheduler state without requiring retired
controls to match. The gate owner's fixtures now handle the external bus
boundary and additional completion range explicitly. All four passed targeted
retesting before the final 121-test run; no production fix was needed for
these failures.

Run logs in the validation workspace are `runtime-loop-host-ctest.log`,
`runtime-loop-worker-ctest.log` and `a7-runtime-host-ctest-final.log`.
The initial integration result is retained in
`a7-runtime-host-ctest-initial.log`. Root owns the final ARM integration and
publication. QEMU correctness and emitted instruction counts do not establish
a physical Cortex-A7 speedup percentage.
