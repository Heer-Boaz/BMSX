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
- Use the same implementation techniques in TypeScript and C++ by default.
  Match file layout, ownership, names, data structures, algorithms and control
  flow. Inspect both interpreter and generated-code paths in both languages.
  Diverge only where a concrete backend constraint requires it. Explain the
  constraint and why the shared approach does not work there. Keep observable
  behavior identical.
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

## Architectural reflection

- Existing code is evidence of behavior, not a design template.
- Before modifying a subsystem, consider how it would be designed
  from scratch using the current architecture and available facilities.
- Identify responsibilities already provided by the framework,
  including implicit reimplementations under domain-specific names.
- Prefer eliminating responsibilities over reorganizing them.
- Do not introduce conditional infrastructure, specialized execution
  paths or resource optimizations without a demonstrated need.
- After implementation, review the resulting subsystem as a whole,
  including inherited complexity outside the immediate diff.
- Explicitly challenge your own solution: what can be removed,
  simplified or expressed more directly?
- Passing tests establish behavioral correctness, not design quality.

## Reference implementation adoption

When the user explicitly requests adoption of an existing implementation,
start from its code and adapt it to BMSX. Within the requested scope, this
takes precedence over general preferences for simplicity, reuse, minimal
changes and avoiding specialized paths.

- Preserve the reference's algorithms, data structures, control flow and
  specialization decisions, including which work happens at build time
  rather than at runtime.
- Change BMSX representations, interfaces and subsystems as needed. Existing
  implementation choices are not constraints.
- Temporary performance regressions are acceptable during adoption. Investigate
  them, but do not abandon the requested design solely because an intermediate
  result is slower. This does not authorize compatibility paths.
- Before claiming adoption is complete, compare the resulting code directly
  with the reference. For every deviation, identify the concrete BMSX
  requirement that makes it necessary and explain why.

## LuaJIT as an implementation reference

Before designing or changing tables, allocation, GC, the interpreter or the
JIT, read the relevant implementation in `third_party/luajit/`, including its
data structures and the helpers it calls. For a field lookup, follow the
table layout, trace recording, optimization and lowering: the ARM emitter
alone cannot explain why a lookup disappeared from a loop.
For ARM32 captures, use the
[comparison harness](tests/benchmarks/luajit_compare/README.md) to validate
performance and correctness against LuaJIT.

## General design requirements

These requirements apply to every architecture and language decision, including
existing plans and implementation steps. A plan is not evidence that its design is
sound. A violation must be corrected at its owner before integration.

### Target machines, data ownership and cost

- Design for the supported target machines and supported data sizes.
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
