# Applicable repairs for the BLua32 host-runtime baseline

Source review completed on 1 December 2026. No recovery implementation, build,
test or benchmark result is claimed here. The active scope and completion rules
are in [the recovery plan](blua32-recovery-plan.md).

Baseline: [c6ce4c19cade](https://github.com/Heer-Boaz/BMSX/commit/c6ce4c19cade0466a6879e2d218d0e53e15b7e83) (C). The source review compared
its owners with relevant later patches through
[c196feb0c1c7](https://github.com/Heer-Boaz/BMSX/commit/c196feb0c1c72dd2510992a48fd7cd38585eea60). Commit references identify changes to
extract and adapt; they are not instructions to cherry-pick whole mixed commits.
The baseline is chosen for architectural coherence, not proven historical speed.

## 1. Correctness first

| Selection | Applicable defect and required result |
| --- | --- |
| [8cf7216fcd97](https://github.com/Heer-Boaz/BMSX/commit/8cf7216fcd97e41adf17be764a17c5da5797ad70) | Function-entry constant propagation can merge a loop backedge into block zero. Keep entry inputs unknown; carry the argument/backedge regression across optimization levels. Owner: `compiler/optimizer/index.ts`. |
| [57945b22121e](https://github.com/Heer-Boaz/BMSX/commit/57945b22121ef1e697fd04ef3246da06903921c5) | Dominator construction appends unreachable blocks before reversing postorder and can lose the entry-first invariant. Use one entry-reachable analysis shared by SSA/LICM; ignore dead predecessors. |
| [f6f01491b356](https://github.com/Heer-Boaz/BMSX/commit/f6f01491b3560b9ab253520b9457fffee14164ac) | C++ native-return and emitted fast-return paths can discard a frame completed wholly inside one native grant without writing its ordinary retired RAM record. Correct both while preserving exact charging and the baseline frame contract. |
| Compiler hunk in [864ebd6a41f1](https://github.com/Heer-Boaz/BMSX/commit/864ebd6a41f1cc562425cbd80cf2b51f8925d74b) | Baseline static-function identity uses `fn.symbolHandle`, containing parser-local span units. Use existing source correspondence/export linkage. Validate through the baseline live-rebuild owner; unrelated System recipe fields are not part of this selection. |
| [1e4283127f92](https://github.com/Heer-Boaz/BMSX/commit/1e4283127f92dc16a1ca6f427f4e6f423adfc1b3) | Explicit heap replacement must retire inspector identity tokens while ordinary pauses preserve identities. Adapt to the baseline heap lifecycle. Ordinary baseline restore already has a retirement callback; this is not a claim that every restore was corrupt. |

## 2. Compiler and generated code

- **Dependency-ordered static inlining — [55e60b9d43b1](https://github.com/Heer-Boaz/BMSX/commit/55e60b9d43b1b0303a67eeb5ba99a9c58bfe2a8a).**
  Compile eligible static bodies dependency-first at O3 so their definitions exist
  when callers are processed. Handle recursive groups deterministically and retain
  the original runtime initializer publication order and side effects.
- **Late boolean materialization — selected [d96dc8b530af](https://github.com/Heer-Boaz/BMSX/commit/d96dc8b530af0cff51891d25d60192a8b57dc1b0).**
  The baseline already has direct comparison branches in conditions, but materializes
  intermediate logical operands. Carry branch exits until a value is consumed,
  adapting to old EQ/LT/LE/JMPIF. Preserve `and`/`or` operand values, evaluation order
  and side effects; they are not universally boolean-valued expressions.
- **Packed sets and change-driven analysis — [f1a232cb2ea7](https://github.com/Heer-Boaz/BMSX/commit/f1a232cb2ea7de9dec6fbf14b3898a214a7e877b).**
  Use bitsets/worklists, direct SSA-use collection and reusable analysis state;
  avoid repeated whole-graph scans and release obsolete source-flow snapshots.
  Preserve baseline conditional ITERN definitions, stable constant discovery and
  closure-write facts needed after source analysis is released.
- **Incremental SSA and shorter lifetimes — [fbc2d2abbe3e](https://github.com/Heer-Boaz/BMSX/commit/fbc2d2abbe3e9d0e32e022f3159a628bfddee371).**
  Replace per-block reaching-value snapshots with one vector, undo logs and iterative
  dominator traversal. Keep only facts still needed by subsequent passes. Do not
  import unrelated software-root-planner machinery.

Known source types alone do not make tag lanes removable: roots and captured
cells can still observe them. Changes to newer call-input/type/root owners transfer
only when an equivalent baseline consumer and contract are identified.

## 3. Native JIT for the baseline typed ISA

| Family | References and exact boundary |
| --- | --- |
| Proved-redundant tag scans | [0320f7ca0860](https://github.com/Heer-Boaz/BMSX/commit/0320f7ca0860a1f391ca8f689b8bbfedf652250d): skip the `STORE_WORDS` tag loop only when local, unconditional facts prove every slot Integer (`assumption == 0`). Retain payload-range publication and the ordered fault path for unknown/mixed spans. |
| Reuse available operands | [3888c2d4c4b5](https://github.com/Heer-Boaz/BMSX/commit/3888c2d4c4b5a6001aee79a0ce7817fe73537585) and selected [03de29d2da1e](https://github.com/Heer-Boaz/BMSX/commit/03de29d2da1e6f5df06ab6b4118ec5b1b7000861): integer immediates, constant-shift simplification, resident Float operands, no self-copy and narrower scratch reservations. SLJIT still determines actual ARM immediate encoding. |
| Common arithmetic stays native | [55e794a1d838](https://github.com/Heer-Boaz/BMSX/commit/55e794a1d838a377e755f04f531e96e566cef924), selected [03de29d2da1e](https://github.com/Heer-Boaz/BMSX/commit/03de29d2da1e6f5df06ab6b4118ec5b1b7000861) and [f7180bd7fe02](https://github.com/Heer-Boaz/BMSX/commit/f7180bd7fe02562019f2b6e2b4ea1ed3d3a0da2b): integer bitwise paths with cold conversion rejoin, floor division/modulo and power-of-two lowering, appropriate checked power helper. Preserve zero-divide faults, signed floor/modulo, INT_MIN / -1, aliases and conversions. General power still uses a helper. |
| Reuse valid memory proofs | [eafed0a9633a](https://github.com/Heer-Boaz/BMSX/commit/eafed0a9633ab541e15e902934d0180bd4bfb1a9) **with** first-load correction [8fee5a245ac2](https://github.com/Heer-Boaz/BMSX/commit/8fee5a245ac2348e1a97da74f25026f886e2c183), extension [d9de41c8bc8f](https://github.com/Heer-Boaz/BMSX/commit/d9de41c8bc8f7c2d89362428b763cb4f5ea6d596), selected flag changes [27376c1aa40c](https://github.com/Heer-Boaz/BMSX/commit/27376c1aa40cdfd607fe7dbff921293e3b215096) and paired-watch changes [2d80c7a8bfbc](https://github.com/Heer-Boaz/BMSX/commit/2d80c7a8bfbcfbad6857cb26bbf7a1413fa92a17). Preserve independent entry guards, baseline byte displacements, alternative predecessors and overwritten bases. Old pairs can cross watch groups/pages; do not assume newer 8-byte alignment. |
| Global/single-slot traffic | [a702cd7e4754](https://github.com/Heer-Boaz/BMSX/commit/a702cd7e4754e660b404c8e7902b99abd48a76ff): retain bank/plane addresses and clear a single Nil slot directly. Keep the baseline host-GC barrier and both payload/tag writes. |
| Sparse metadata/shared cold exits | Extract only the applicable representation changes from [726d0fb5505d](https://github.com/Heer-Boaz/BMSX/commit/726d0fb5505db027013ccecca16bcaf3442651d9): sparse entries/link cells, no dispatch arrays for source-only pages, shared identical cold publication sequences. Keep stable cell lifetimes, invalidation and baseline typed/call/feedback semantics. |

The baseline already has typed register caching, native links and entry proofs.
Those are not newly added gains. Several relevant typed-ISA optimizations were
later removed with their instruction owners; inspect the referenced historical
patches instead of relying exclusively on an endpoint diff.

**Keep resource limits intact when selecting metadata changes.** C applies its
native-code capacity/eviction policy to every emitted region and clips long verified
functions to a bounded preparation region. The later `726d0fb55` implementation
exempts immutable source from the code cap and uses whole-function extents. Do not
copy those policy changes. Also account for metadata and in-flight allocations;
a code-size cap by itself is not a complete memory budget.

## 4. Interpreter and shared memory

Group these as one coherent dispatch/page adaptation:

- [219f91035677](https://github.com/Heer-Boaz/BMSX/commit/219f910356779b180c21339afe184cbeb9d2ff42)
- [f5074522a445](https://github.com/Heer-Boaz/BMSX/commit/f5074522a44557696ebf83bfda652ca57a944023)
- [4b3a9f8521d1](https://github.com/Heer-Boaz/BMSX/commit/4b3a9f8521d10cc6b40919fe98c0d864f6b20c09)
- [2f5d665c5b38](https://github.com/Heer-Boaz/BMSX/commit/2f5d665c5b38edd2d6292afacb9be5a7c5a25461)
- [e2b3fc4eecdf](https://github.com/Heer-Boaz/BMSX/commit/e2b3fc4eecdf7f9cb7fb09f94d1926ae5f4d12a1)
- [888e613c4cc5](https://github.com/Heer-Boaz/BMSX/commit/888e613c4cc5bf60db04ee9b4d20d8967b7308b0)
- [05ceed182ea8](https://github.com/Heer-Boaz/BMSX/commit/05ceed182ea82bc120fc3df385caa04eb6cd0c00)

Avoid redundant cartridge selection for an already matching unbanked page; reuse
a current-page fused successor; inspect width rather than fully decoding a cold
skip on backed memory; avoid redundant frame/domain publication during scalar
dispatch. Keep baseline CallFrames. Preserve bank changes, watched code, mapped
fetch effects, WIDE faults and debugger observation. `canReuseFrame = false` on
actual decode is part of the change. These improvements target interpreter/cold/
deopt work, not an asserted large hot-JIT gain.

[9334f103657c](https://github.com/Heer-Boaz/BMSX/commit/9334f103657c36264677b8fd4d4dfa8553d09762) decodes the I/O aperture once per
relevant access. Preserve permission/alignment fault priority and old signatures.
Selected [b141e007d56a](https://github.com/Heer-Boaz/BMSX/commit/b141e007d56a248199e5f639039f8748abcedeb7) publishes already-loaded
payload/tag lanes directly instead of constructing and unpacking a Value. Use the
typed implementation; the host compiler may already erase some wrapper cost.

TS-only selections are [755e02ce7316](https://github.com/Heer-Boaz/BMSX/commit/755e02ce7316499c735fa53c39858bf23c5fb416) (fault-sequence
checks only for mapped bus reads) and [5175f40b5461](https://github.com/Heer-Boaz/BMSX/commit/5175f40b5461aa827cdefd4faebb855e333331e0)
(skip a single-slot invalidation when both relevant watch masks are empty).
Do not present these as native ARM improvements.

## 5. Tables, GC and allocation

**Tag-first traversal:** adapt the Table traversal algorithm visible in
[a764ad10daa1](https://github.com/Heer-Boaz/BMSX/commit/a764ad10daa1904660784e01639d1b2cbd35d811) to the baseline TS/C++ collector.
Read the tag before loading a payload or visiting an edge; implicit Integer array
keys are not GC edges. Preserve baseline reference kinds, Strings, weak modes,
roots/rescans, cursor suspension, work charges and quanta. Scalar slots still
consume scan work. C++ may already simplify part of the source-level overhead;
actual ARM savings must not be assumed.

The matching small Table selections are:

- [50125100c309](https://github.com/Heer-Boaz/BMSX/commit/50125100c309866493c4ed6027bd19aa9ee2fdb7): delay displaced-key payload reads
  until an insertion slot exists.
- [0538940dc683](https://github.com/Heer-Boaz/BMSX/commit/0538940dc683db1d4b7668d53af9b8b0df1726b7): direct full-array-only length after
  respecting the metamethod lookup and actual last-slot occupancy; false is occupied.
- [7ed17c18fa06](https://github.com/Heer-Boaz/BMSX/commit/7ed17c18fa066a8e848074f7f158af6269a5a97e): reuse iteration tags already read.

The C allocator is the same algorithm in the compared sources; no replacement
allocator is selected. Free-slot reuse before growth, narrow collectable tombstone
matching, length hints and newindex-proof maintenance already exist in C.
String bucket hashing uses interned identity; ordinary lookup does not rehash all
string bytes. Neither allocator reinvention nor a new hash scheme is justified by
this audit. Keep C's coherent charging, resumption and bounded-work protocols.

## 6. Debug symbols, product and integration

Adapt [3eaac380d175](https://github.com/Heer-Boaz/BMSX/commit/3eaac380d1758158a680270b8ce1dfd5afcca0d9) to baseline metadata: exact
adjacent source-range/inline-chain runs, pooled varints and one measured output
buffer, with TS/C++ readers and regression cases together. Preserve PC gaps,
source identities, full addresses, signed sentinel words and source lookup.
Decoding still reconstructs dense per-PC maps; do not claim their memory is removed.
Use one current writer/reader contract and rebuild images. Keep a real production
debug-ROM capacity/source-lookup check using the actual recovered modules.

The independent browser, launch/tasks, inspector, rominspector and hardware-path
selections are specified in [the product table](blua32-recovery-plan.md#3-product-and-tooling-selections).
They are part of the same completed product. The core TS/C++ render, GX and audio
owners already match between C and the reviewed later endpoint. Browser Canvas2D
presentation is newer and needs its actual pixel test.

Live-rebuild String-slot pinning in [0a7ca67976ee](https://github.com/Heer-Boaz/BMSX/commit/0a7ca67976ee21217832b2f9b08c84fdebcbf4ce) is
not selected on current evidence: C already preserves removed live ROM-string
addresses and rebinds its constant pool on image replacement. BSS insertion work
in [ec3d086039f9](https://github.com/Heer-Boaz/BMSX/commit/ec3d086039f909e8325bfeade2556a70c509c192) extends a later live-growth feature;
C rejects changed static layouts before installation. It is not a demonstrated
baseline-corruption repair. Newer generated test-runner quoting likewise has no
matching baseline defect. Do not import absent owners merely to obtain their fixes.

## 7. Evidence and acceptance

The selections above are source-supported changes, not measured gains for a
completed recovery. Historical commit test totals are not current validation.
Retain matching regressions and execute owning tests through the bounded routes,
then the integrated product checks in the recovery plan. Do not create a benchmark
program for every historical commit or require several historical product builds
before starting. Report results against identified workloads, outputs and cost
models; target performance claims require actual target evidence.
