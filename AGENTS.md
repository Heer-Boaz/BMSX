# Repository agent instructions

## Source of truth

- The code is the source of truth for current behavior. Explicit user decisions
  and the current design contract define intended behavior; existing code or
  passing tests do not justify a conflicting design. The manuals in `docs/` may
  be outdated or wrong; do not treat them as a specification.
- Do not edit the manuals unless explicitly asked.

## Implementation rules

- Performance is mandatory: no unnecessary allocations, GC churn, repeated work
  or hot-path overhead. Budget for every supported target, including SNES Mini
  and low-end mobile hardware. A development host's limits are not target budgets.
- Split responsibilities across files and modules the way mature codebases do.
- Keep the TypeScript and C++ implementations in clear parity where possible:
  the same structure, names and behavior.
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

## General design requirements

These requirements apply to every architecture and language decision, including
existing plans and migration steps. A plan is not evidence that its design is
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
  limitation and a migration stage are not sufficient reasons.
- Explicit conversions remain appropriate when they choose numeric meaning,
  loss of information or an unsafe operation. They are not a substitute for
  ordinary typed assignment, calls, returns, conditions or operand selection.
- Respect the recovered Lua type model, including its intentional dynamic values.
  For an explicit static guarantee, require evidence rather than silently
  weakening that guarantee. Do not impose the cancelled L1 signature/effect
  system as a prerequisite for ordinary baseline Lua code.
- Do not require handwritten facts that the compiler can infer. Preserve argument
  presence, tuple cardinality, ordinary Lua result adjustment, truthiness and
  receiver evaluation independently of physical lanes. Nullable is not the same
  property as optional argument presence.
- Public names inherited from Lua follow the selected Lua semantic profile.
  Record intentional extensions and unsupported features explicitly. Existing
  tests of a deviation are migration evidence, not its design justification.
- Internal decisions consume existing semantic facts directly. Do not convert
  tags, identities or structured data to public text or a general container and
  then recognize or parse them again. Public formatting APIs keep their meaning;
  compiler recognition requires proven callee identity, not a familiar name.

### Execution owners and generated code

- The chosen target is the Lua-aware host-runtime architecture based on
  `c6ce4c19cade0466a6879e2d218d0e53e15b7e83`: heap state in guest RAM, Table,
  allocator and GC algorithms in TS/C++, and the matching Lua-aware CPU services,
  compiler, JIT, IDE and hosts. The migration away from that architecture to a
  guest BIOS runtime and a strictly language-independent RISC CPU is cancelled.
- Keep elementary operations on appropriate compiler/executor/JIT paths. Do not
  expand them into guest algorithms merely to remove Lua-aware CPU services.
  Lua builtins may use BIOS code where that is their legitimate owner. Select
  direct operations, short sequences or shared helpers by semantic need and
  complete cost, not by an architectural purity requirement.
- Assess generated instructions, branches, calls, temporaries/spills, code size
  and cycles together. Count call setup and all callees. Inlining a long algorithm
  does not make it a short operation. Preserve numeric/error semantics and
  deterministic guest work accounting; no historical A1 gate is a prerequisite
  for the selected recovery.
- Genuine multiword and variable-size algorithms may use typed shared software
  procedures. Compare specialization, bounded inlining and shared calls using
  both execution cost and code size. Do not duplicate whole algorithms at each
  use or rediscover facts already established by an earlier stage.
- JIT native helpers and caches are implementation choices, not new semantics.
  They must preserve machine-visible cycles, memory access, faults, interrupts
  and continuations. Account for all persistent and temporary native storage;
  admission precedes proportional allocation, and eviction preserves behavior.

### Active design status

- The user has cancelled the migration plan, including D1's future A1/A2/L1
  sequence and the remaining R/C/I/M/G/Z migration phases. They are not paused
  work awaiting resumption. Follow `plans/blua32-recovery-selection.md`, the
  selected fixes in `plans/blua32-host-baseline-audit.md`, and
  `plans/blua32-redesign-status.md` for the chosen recovery and actual progress.
- Use C as a coherent product baseline and filter later changes by applicability.
  Later IDE/host/test adaptations are not a mandatory port list. R1/R2 feature
  rebuilding is excluded from recovery; preserve its history without importing
  unsupported consumers. Old plans, contracts, inventories and L1 checkpoints are
  historical evidence, not active prerequisites.
- The architecture decision is effective now. Production remains on its current
  R2 implementation until the complete recovery is validated and integrated; do
  not confuse adoption of the plan with a completed code change.
- Keep one current format with coordinated producers and consumers. No runtime
  ABI versioning, backwards compatibility paths, dual-runtime switches or
  transitional wrappers. Rebuild derived artifacts after a contract change.

## Git and handoff

- Preserve other people's working changes. Develop the complete recovery in an
  isolated C-based worktree; integrate its reviewed target tree as a forward
  change on the then-current master, preserving history and unrelated new work.
  Do not force-reset master or blindly merge a C-based branch over the migration.
- Commit and push coherent checkpoints regularly, including before long test
  runs or handoffs. Record basis, owner, incomplete work and checks actually run.
  Checkpoint branches are not accepted master deliveries. Do not publish partial
  owner/consumer transitions as completed recovery.
- Use expected-head/non-force updates and verify publication with a fresh fetch
  and comparison of the complete remote tree to the reviewed local result.

## Tests

- Run tests only through `npm test -- <test files>`, the existing
  `npm run test:*` scripts or `npm run test:exec -- <command>`; on Windows use
  `scripts/test-windows.ps1`. These enforce the memory limit. Do not bypass them
  or raise the limit; a memory-limit failure is a failing test.
- Run the tests that own the changed contract; use full suites only for
  integration validation. Say which tests ran.
- Tests verify observable behavior, not labels, wording or pixel positions. Do
  not add production state or APIs only for tests.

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
