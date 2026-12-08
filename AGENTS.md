# Repository agent instructions

## Source of truth

- The code is the source of truth for current behavior. Explicit user decisions
  and the current design contract define intended behavior; existing code or
  passing tests do not justify a conflicting design. The manuals in `docs/` may
  be outdated or wrong; do not treat them as a specification.
- Do not edit the manuals unless explicitly asked.
- Preserve the current master's cleaned manuals, publishing configuration and
  PDFs during recovery, including editorial deletions. Selecting an older code
  baseline does not authorize restoring older manual content. Keep implementation
  notes, measurements and progress reports in `plans/`, not in the manuals.

## Implementation rules

- Performance is mandatory: no unnecessary allocations, GC churn, repeated work
  or hot-path overhead. Budget for every supported target, including SNES Mini
  and low-end mobile hardware. A development host's limits are not target budgets.
- Split responsibilities across files and modules the way mature codebases do.
- Keep the TypeScript and C++ implementations in clear parity where possible:
  the same structure, names and behavior. For LuaJIT-derived changes, inspect
  both interpreter and generated-code paths in both languages. Apply the same
  mechanism where possible; explain concrete backend differences.
- Reuse existing helpers (start with `machine/ts/common/`) before adding one.
- No defensive checks, fallbacks, wrapper layers or `?? null` normalization
  without a proven need.
- The target architecture sets the boundary of a change. Never shrink, split or
  reorder work to get a quicker green test or visible progress.
- No interim patches: no shims, compatibility paths or temporary code that keeps
  a replaced model working. When a contract changes, change every owner and
  consumer and delete the old one in the same change.
- If a prerequisite is missing, stop and report it; do not build around it.
  Tests follow the target contract: rewrite or remove tests of the old one.

## LuaJIT as an implementation reference

- Before designing or changing tables, allocation, GC, the interpreter or the
  JIT, read the relevant implementation in `third_party/luajit/`, including its
  data structures and the helpers it calls. For a field lookup, follow the
  table layout, trace recording, optimization and lowering: the ARM emitter
  alone cannot explain why a lookup disappeared from a loop.
- In the design rationale, cite the files and functions you read. Explain what
  they prove, where they check it, which state they retain and when they call
  the runtime. Recollection or a prior summary is not a substitute.
- Start from that mechanism wherever the semantics match. For each material
  departure, name the specific BMSX requirement that necessitates it; existing
  BMSX code or a plan is not a justification.
- Run a focused comparison with the same relevant Lua input on both engines.
  Inspect the actual generated code and explain extra work, including helper
  bodies, call overhead and memory traffic. For ARM32 captures, use the
  [comparison harness](tests/benchmarks/luajit_compare/README.md).

## General design requirements

These requirements apply to every architecture and language decision, including
existing plans and implementation steps. A plan is not evidence that its design is
sound. A violation must be corrected at its owner before integration.

### Target machines, data ownership and cost

- Design for the supported target machines and supported data sizes. State the
  data owner, lifetime, availability and required access pattern, together with
  the memory, work and storage-access costs of the operation.
- Do not assume whole-input availability, duplicate data, materialize a whole
  structure, scan unrelated data or repeat derivable work unless that cost is
  necessary for the operation and demonstrably fits the target contract.
  Resource bounds must follow the required working set, not convenient host
  representations or the maximum size of an unrelated asset/container.
- Streaming, immutable storage and bounded incremental execution are ownership
  and access contracts. A consumer must not silently strengthen those contracts
  to require resident, writable or fully traversable data.
- Functional correctness on a development machine or a small fixture does not
  establish architectural validity. Verify cost and access bounds as well as
  behavior. Replace a conflicting design; adapters and later optimization do
  not justify retaining it.

### Language design and compiler responsibility

- Source constructs express program meaning, types and relevant effects. Keep
  the language predictable, compositional and idiomatic; preserve established
  language conventions unless a deliberate semantic requirement justifies a
  change.
- The compiler owns representation, storage, transport and every transition
  unambiguously determined by source semantics and available type/context
  information. Infer, insert, check or eliminate those operations at their
  actual consumer boundaries; do not expose compiler bookkeeping as required
  source syntax or library rituals.
- New syntax or a mandatory programmer action needs a real semantic choice that
  the compiler cannot determine. Implementation convenience, a current compiler
  limitation and an implementation stage are not sufficient reasons.
- Explicit conversions remain appropriate when they choose numeric meaning,
  loss of information or an unsafe operation. They are not a substitute for
  ordinary typed assignment, calls, returns, conditions or operand selection.
- Respect the recovered Lua type model, including its intentional dynamic values.
  For an explicit static guarantee, require evidence rather than silently
  weakening that guarantee. Ordinary baseline Lua code keeps its dynamic
  semantics without requiring a new signature/effect system.
- Do not require handwritten facts that the compiler can infer. Preserve argument
  presence, tuple cardinality, ordinary Lua result adjustment, truthiness and
  receiver evaluation independently of physical lanes. Nullable is not the same
  property as optional argument presence.
- Lua 5.5 is the language and standard-library reference for inherited Lua
  features. The vendored LuaJIT is an implementation reference, not the
  authority when its older Lua semantics differ. BLua32 extensions are explicit;
  this is not a claim that every Lua 5.5 feature is implemented.
  Record intentional extensions and unsupported features explicitly. Existing
  tests of a deviation describe existing behavior, not its design justification.
- Hardware and opcodes are reviewable, not constraints to work around for
  compatibility. Compare a source lowering with a dedicated instruction when it
  changes semantics or repeated work. During this review, record additional
  interpreter/JIT complexity required by Lua 5.5 in
  `plans/lua55-complexity-review.md`, distinguishing actual cost from proposals.
- Internal decisions consume existing semantic facts directly. Do not convert
  tags, identities or structured data to public text or a general container and
  then recognize or parse them again. Public formatting APIs keep their meaning;
  compiler recognition requires proven callee identity, not a familiar name.

### Execution owners and generated code

- The chosen target is the Lua-aware host-runtime architecture based on
  `c6ce4c19cade0466a6879e2d218d0e53e15b7e83`: heap state in guest RAM, Table,
  allocator and GC algorithms in TS/C++, and the matching Lua-aware CPU services,
  compiler, JIT, IDE and hosts.
- Keep elementary operations on appropriate compiler/executor/JIT paths. Do not
  expand them into guest algorithms merely to remove Lua-aware CPU services.
  Lua builtins may use BIOS code where that is their legitimate owner. Select
  direct operations, short sequences or shared helpers by semantic need and
  complete cost, not by an architectural purity requirement.
- Assess generated instructions, branches, calls, temporaries/spills, code size
  and cycles together. Count call setup and all callees. Inlining a long algorithm
  does not make it a short operation. Preserve numeric/error semantics and
  deterministic guest work accounting.
- Genuine multiword and variable-size algorithms may use typed shared software
  procedures. Compare specialization, bounded inlining and shared calls using
  both execution cost and code size. Do not duplicate whole algorithms at each
  use or rediscover facts already established by an earlier stage.
- JIT native helpers and caches are implementation choices, not new semantics.
  They preserve guest work tariffs, memory effects, faults, interrupts and
  continuations. A positive grant may admit a statically bounded execution
  group; its complete charge may overdraw the offer. The compiler's current
  source bound is an implementation limit, not a guest-visible stop promise.
  Publish and yield before starting another group without credit.
  Identical progress after each tiny grant is not a backend parity contract.
  Ordinary string primitives and table field accesses pay their fixed tariffs;
  do not meter bytes, operands, or field misses or suspend inside a primitive
  for credit. Table rehash is part of the issuing store, not a separately
  metered operation. Only a refused allocation can park a resolved table write.
  CALL, RET, VARARG and ITERN pay their fixed issue tariffs. Moving or
  nil-padding arguments/results and closing live captures have no slot tariff.
  `LOADNIL` likewise pays only its issue price. A nil has no Lua-observable
  payload; the hidden generic-for iteration position is not a nil.
  Bare RET only transfers results. Both compilers emit the existing closing
  JMP on lexical exits that can leave locals captured; unwind closes the
  discarded stack range. Do not attach this work to every call or return.
  CLOSURE pays its fixed issue tariff, not a fee per capture descriptor.
  Function records and their capture descriptors come from contiguous mapped
  ROM or ordinary RAM (including BIOS-loaded code), never from device reads.
  An invoked builtin still pays its own tariff.
  Internal collection, including allocation assists and emergency reclamation,
  costs no guest cycles. Pace host work independently; collecting must not
  spend an instruction grant or advance a device clock. Actual guest calls,
  device waits and allocation failure still have observable semantics.
  Guest tariffs are one fixed table, calibrated on the host work of each
  operation: its executed host instructions relative to `MOV` at 2 cycles,
  rounded. An operation whose work varies (a store that adds a key, an
  allocation, a builtin over a string or table) pays one larger fixed price
  for its typical work; it is still not metered. The table is the same in
  every backend and on every host. At run time, host throughput or wall-clock
  measurements must not change a tariff or select a different guest execution
  budget; recalibrating the table is a deliberate contract change with its
  measurement recorded in `plans/`. Account for native storage;
  admission precedes proportional allocation, and eviction preserves behavior.
- The runtime heap is private storage above the ordinary RAM bus boundary.
  Guest code has no interface for inspecting or editing raw heap or collector
  state. No addresses, layout, byte contents, GC phase or collection schedule
  are promised by such an access. This does not open the RAM bus aperture or
  weaken Lua reachability, weak references, or the machine's memory limits.
  A surviving closure keeps its captured variable, not the defining coroutine
  or unrelated locals. Private capture-cell identity and lifetime are not promises.
  Compare published values, identity/aliasing, reachable state and guest-visible
  effects instead of whole-heap bytes.
  Public RAM, device effects and numeric bits stay exact. `next`/ordinary
  `pairs` do not promise an iteration order; order-sensitive code owns an
  explicit sequence. Rewind and save/load restore the captured implementation state;
  this does not require two backends to have identical allocation storage.

### Active design status

- Follow `plans/blua32-recovery-plan.md`, the selected fixes in
  `plans/blua32-host-baseline-audit.md`, and `plans/blua32-recovery-status.md`
  for the chosen recovery and actual progress. The reusable execution prompt is
  `plans/blua32-recovery-prompt.md`.
- Use C as a coherent product baseline and filter later changes by applicability.
  Later IDE/host/test adaptations are not a mandatory port list. Use the baseline
  feature set plus the explicitly selected independent improvements; new language
  or runtime features are outside this recovery. Keep consumers consistent with
  the selected production model.
- The architecture decision is effective now. Production remains on its current
  implementation until the complete recovery is validated and integrated; do
  not confuse adoption of the plan with a completed code change.
- Keep one current format with coordinated producers and consumers. No runtime
  ABI versioning, backwards compatibility paths, dual-runtime switches or
  transitional wrappers. Rebuild derived artifacts after a contract change.

## Git and handoff

- Preserve other people's working changes. Develop the complete recovery in an
  isolated C-based worktree; prepare its reviewed target tree as a forward commit
  on an integration branch based on the then-current master, preserving history
  and unrelated new work. Do not force-reset master or blindly merge a C-based
  branch into later master.
- Commit coherent checkpoints regularly, including before long test runs or
  handoffs. Push checkpoints when authorized write access is available.
  Record basis, owner, incomplete work and checks actually run.
  A checkpoint is not a completed recovery delivery. Do not publish partial
  owner/consumer transitions as completed recovery.
- Publishing to `origin/master` is not required to complete the recovery. Do not
  assume remote write access or block implementation, validation or local delivery
  on it. Report the local branch/commit and actual publication status separately.
- For any publication, use expected-head/non-force updates and verify with a fresh
  fetch and comparison of the complete remote tree to the reviewed local result.

## Tests

- Run tests only through `npm test -- <suite or test files>` (`npm test` lists
  the suites) or `npm run test:exec -- <command>`; on Windows use
  `scripts/test-windows.ps1`. These enforce the memory limit. Do not bypass them
  or raise the limit; a memory-limit failure is a failing test.
- Run the tests that own the changed contract; use full suites only for
  integration validation. Say which tests ran.
- Tests verify observable behavior, not labels, wording or pixel positions. Do
  not add production state or APIs only for tests.
- Differential tests choose their work and funding before execution, and compare
  explicit completion, fault or effect observations. Do not advance one backend
  to the other's reported debit/PC or rewrite processor budgets to manufacture
  parity. Test grant granularity and own snapshot/replay independently.

## Architecture gates

- Treat handover plans as hypotheses; verify them against the code.
- A behavior-preserving move is forbidden when the moved code itself conflicts
  with the target architecture.
- Guest-value classification must follow the guest/runtime representation.
  Host object identity, string-kind probes, and shape casts are not valid
  substitutes for a machine representation.
- Typechecks and unit tests prove neither architectural ownership nor hot-path
  performance.
- If the owner or representation is wrong, stop. Do not extract, wrap, rename,
  or relocate the bad code.
