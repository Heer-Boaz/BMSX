# A7 runtime optimizations

## Authorized scope and basis

The user selected six follow-up optimizations after the completed A7 fast-path
work. This branch is `feature/a7-runtime-optimizations-20261202`, based on
`bd514f89e3e525e6f086e8bca2b209006684c260`. A fresh remote check confirmed
`master` at `37fe22e16d45fbcb97f7632d4bb6f7b9ddc5aa1b`. Publication is to the
feature branch; the user owns the merge to master.

This is implementation work, not permission to change the language or the
binary32 numerical results. Native square root, a new object representation,
new source types, AOT artifacts and a new guest time model are outside scope.

## Owners and acceptance

| Work | Implementation owner | Required outcome |
| --- | --- | --- |
| Default NaN mode | native_fields | Hardware canonicalization on supported ARM execution, with the host FP environment restored and existing arithmetic/copy/unary/bit-observation semantics preserved. No flush-to-zero change. |
| Program batches | root | A shared evaluator processes multiple instances of the same program; stable effect order and structural admission remain explicit. No per-frame regrouping or allocation. |
| History write sequences | native_fields | Repeated proven writes share their history admission; all actually modified pages remain recoverable, including cold exits and page crossings. |
| Native loops | native_registers | Loop-carried types and physical register locations are planned across backedges, without introducing unnecessary loop spills or repeated type admission. |
| Living activations | native_registers | Retired internal frame contents cease to be architectural; live debugger state, faults, coroutines, snapshots and standalone tracebacks remain correct at publication points. |
| Temporary object elimination | tables_interpreters | Escape and scalar-replacement analysis extends across control flow while retaining ordinary Lua identity, aliasing and observable effect semantics. No new source-language contract. |

## Shared design constraints

- Every proof is consumed by its actual execution owner. Do not duplicate
  runtime checks, data structures or compiler paths to make a local test pass.
- Preserve event order across batched instances. Repeated programs may share
  code while their state and bindings remain distinct. Any structural layout is
  maintained at existing mutation/admission boundaries, not rediscovered every
  update.
- History captures and live inspection see published state. Compiler-private
  temporaries and retired frames need not have identical storage across tiers.
  The debugger must still expose the live call chain and recoverable values.
- A collector/helper/call boundary invalidates a write or value proof whenever
  its effects require it. Snapshot page dirtiness cannot be approximated by
  marking an unrelated whole heap or maximum-sized buffer.
- Numeric optimization keeps the current binary32 result contract, including
  raw Float copies, unary sign changes and explicit bit conversions. Hardware
  FP control is scoped to the guest execution owner and restored on exit.
- Keep TS and C++ owners coherent. Runtime implementation choices do not create
  a separate release-only machine contract or an ABI compatibility mode.
- Use one current format and update all affected owners and tests together.
  Manuals are not edited. Progress and evidence belong in `plans/`.

## Validation and publication

Tests run only through the existing npm test routes and the actual 8 GiB gate.
The sandbox uses the already established private read-only cgroup namespace;
the memory limit is not raised. Coordinate the shared host/worker/ARM build
directories so simultaneous Ninja invocations cannot corrupt them.

Each owner validates semantic behavior and the work removed by the change.
Relevant evidence includes emitted ARM instructions, runtime allocations,
native/scalar outcomes, event order, live-frame inspection, fault state and
rewind/forward recovery. QEMU execution is not a physical A7 speed measurement.

Root records coherent Git checkpoints, publishes when authorized access works,
and verifies the complete remote tree after a fresh fetch. No force updates and
no changes to master. The final status distinguishes implementation, tests,
measurements, remaining limitations and actual publication.

## Progress

- Baseline and remote heads verified; implementation branch created.
- The three independent compiler/runtime owners and cartlib owner completed
  their implementation, owning validation and cross-owner review.
- First implementation checkpoint: input action-effect programs now share a
  generated evaluator across instances. Its generated body loops over a
  structurally retained contiguous program run; owner bindings, operand values,
  player/clock, release latches and command/event queues remain instance-owned.
- World tick lanes maintain run boundaries on admission/removal, retaining their
  existing dense order. No steady regrouping or new per-frame collections.
  Reused authored input tables are compared by their code-shaping facts at
  admission, so structural edits compile a new template and value-only edits
  still reuse code with new operands. Weak source keys bound template lifetime.
- Cartlib owning checks: 11/11 input/World checks, followed by 14/14 batching and
  Studio runtime-projection checks (including detach/reattach). All used the
  actual 8 GiB gate. A 64-instance, 16-update guest benchmark measured 312,216
  batched cycles versus 443,576 individual-evaluator cycles, evaluator entries
  1 versus 64 per update, and zero steady guest heap allocation. These are
  interpreter guest work charges, not physical Cortex-A7 timings.
- Second implementation checkpoint: the toolchain now tracks private Table
  allocation identities through the CFG and promotes fixed fields into ordinary
  compiler registers, including branch joins, loop-carried values and already
  inlined callees. Existing SSA resolves the resulting scalar phis and copies.
  Escaped identities, overlapping live allocation generations, weakly observable
  reference lifetimes, call-window crossings and dynamic result tails retain
  real objects when their proof is insufficient.
- Owning scalar tests: 8/8 new cases and the final compiler suite with its native
  runner (62 passed, none skipped); toolchain typecheck passed.
  At 128 iterations, the five measured O0→O3 reservation counts were 320→0,
  2→0, 257→0, 256→0 and 256→0. All five O3 kernels allocate zero bytes and keep
  stable stack capacity on interpreter and JS. A weak-reference lifetime case
  was reproduced failing before the reference-observation proof and now passes.
- Third implementation checkpoint: native Default NaN environment ownership,
  history write-sequence proofs, whole-CFG loop types, preplanned loop-header
  registers, living-activation controls and cold arithmetic-feedback widening
  are implemented together. General bus descriptors return through the FP
  epilogue before dispatching host/device callbacks once; inline RAM and
  end-silent DeviceLocal operations retain their native path.
- Native host owning checks: 20/20 passed. New loop cases cover selfloops,
  mixed Integer/Float carried state under register pressure, cyclic copies,
  late faults, independent public entries and feedback widening after a prefix.
  Existing nested CALL/MMIO block, capture/restore, return and fault fixtures
  verify the published living chain. Dead frame-control bytes are excluded
  from raw-memory comparisons; all live controls remain compared.
- Root integration: full TypeScript machine suite 1,775 passed, with
  29 optional native checks subsequently covered by the 91/91 runner-enabled
  selection; stack/runtime
  inspection 29/29 passed; machine/toolchain/ROM-packer/IDE typechecks passed.
  Independent review also added helper-identity template invalidation and an
  external __len weak-reference observation regression; their owning gates pass.
- Final complete host CTest: 121/121 passed. Cortex-A7 QEMU integration:
  23/23 passed, including the actual host-callback FP boundary, cross-image
  transfer, diagnostics and native perf-map consumers. Worker-enabled owning
  checks: 3/3 passed. State/history/GC selection: 121/121 passed. Runtime replay,
  TS/C++ host rewind and libretro pause/rewind conformance all passed against a
  freshly built O3 BIOS. The final ARM probes also passed and were disassembled.
- The Float probe shrank from 238 to 172 bytes. Repeated proved field writes
  need 78 fewer bytes of history tracking than independent definitions. Root
  and preheader loop probes retain Integer and Float values over their steady
  backedges without guest payload/tag spills or repeated tag checks. These are
  emitted-work measurements, not physical hardware timing claims.
- All six selected owners are implemented and validated. Closing checkpoint
  `3a39727ce2aaad4997c4677c7f4d33cb51a035df` was pushed to the feature branch;
  a fresh fetch verified complete tree `0b06127f79e65dd8efdecf9150e12c4a11e5749f`.
  Evidence is split into the compiler, native, loops and integration reports.
- Scope remains explicit: program batching currently applies to the actual
  input action-effect evaluator, not arbitrary BT/FSM programs. Scalar
  replacement covers proved private objects through CFG joins and loops;
  escaping/observably weak objects and unsupported call-window crossings
  retain ordinary allocation. Living stack inspection remains available at
  publication points in the same runtime used for release execution.
- User-requested follow-up: examine ownership of tick registration and batching
  outside World/Space only after these six optimizations are completed,
  committed and pushed. That condition is fulfilled. The separate follow-up
  and UE5 research are recorded in `a7-component-work-ownership.md`.
