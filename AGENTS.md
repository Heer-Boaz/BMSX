# Repository agent instructions

## Source of truth

- The code is the source of truth. The manuals in `docs/` may be outdated or
  wrong; do not treat them as a specification.
- Do not edit the manuals unless explicitly asked.

## Implementation rules

- Performance is mandatory: no unnecessary allocations, GC churn, repeated work
  or hot-path overhead. Budget for low-end mobile hardware (iPhone 10-12 class).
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
- Context inference must have complete evidence. Missing type information is a
  diagnostic, not permission to invent a dynamic Value, universal effect set or
  permissive compatibility path.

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
