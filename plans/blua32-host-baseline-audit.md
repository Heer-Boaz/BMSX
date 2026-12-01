# BLua32 host baseline improvement audit

Date: 1 December 2026. Status: completed source audit supporting the chosen
host-runtime recovery; implementation is not started. The user has cancelled
the migration away from the Lua-aware CPU/host runtime.

**Scope refinement:** the [repository-wide recovery selection](blua32-recovery-selection.md)
checks the supplied 618-commit inventory, graphics/audio, IDE/hosts, tests, symbols
and developer tools. It adopts C as a coherent product baseline plus selected
applicable improvements. Later peripheral changes are filtered by cause, not
automatically retained. R1/R2 feature rebuilding is outside the recovery scope;
performance claims and the historical cycle comparison are qualified there.

## Decision

The selected host-runtime baseline is a credible foundation for a focused recovery. It contains independent compiler and native-execution defects, plus identifiable redundant work, that can be corrected without moving Tables, allocation and garbage collection into BIOS software. Several useful typed-JIT improvements exist in the intervening history even though the corresponding instruction families have since disappeared.

The user has selected an improved version of the baseline as the recovery architecture. This audit does not establish a Cortex-A7 frame time or prove that the historical room-switch problems are all resolved by the selected changes. The recovered architecture retains Lua-aware host services. The later strict RISC migration requirement has been withdrawn; it is not an outstanding objection or a phase to resume after recovery.

## Fixed comparison and scope

| Role | Pinned revision | Meaning |
| --- | --- | --- |
| Baseline | [c6ce4c19cade0466a6879e2d218d0e53e15b7e83](https://github.com/Heer-Boaz/BMSX/commit/c6ce4c19cade0466a6879e2d218d0e53e15b7e83) | 26 November; Tables, allocator and GC algorithms still execute in TS/C++, with their state/storage in guest RAM. Includes the closed-upvalue second-mark barrier correction. |
| Comparison head | [c196feb0c1c72dd2510992a48fd7cd38585eea60](https://github.com/Heer-Boaz/BMSX/commit/c196feb0c1c72dd2510992a48fd7cd38585eea60) | Master as inspected; contains the later guest-runtime and compiler/JIT work, plus the design revision. |
| History | 618 commits reachable from head and absent from baseline | Complete message index and connected parent traversal; baseline is the comparison merge base. |

The five owners are compiler, native JIT, interpreter/CPU execution, runtime/BIOS/Table/GC, and metadata/memory. Findings below are improvement families, not a new sequence of migration stages.

Commit messages were used to locate candidate changes. Relevant historical patches and actual pinned source owners were compared to distinguish independent improvements, later architecture repairs, already-present behavior and superseded typed improvements. This is not a line-by-line certification of every patch in the 618-commit history. GitHub's compare response stops at 300 files, so it was not treated as an exhaustive changed-file inventory.

The baseline matches the selected architecture. This audit does not independently identify the exact binary previously run on the physical SNES Mini.

## Corrections that belong before optimization

| Correction | Baseline evidence and consequence | Selection |
| --- | --- | --- |
| Function-entry constants | `computeBlockConstantIn` can merge a loop backedge into block zero and treat values established during a loop as known function arguments. | Port [8cf7216fcd97](https://github.com/Heer-Boaz/BMSX/commit/8cf7216fcd97e41adf17be764a17c5da5797ad70). Keep entry inputs unknown. This is independent of BIOS or GC ownership. |
| Dominators and loop motion | `computeDominators` appends unreachable blocks before reversing postorder. Entry may cease to be first, allowing an invalid dominator cycle. The construction is duplicated in global optimization. | Port [57945b22121e](https://github.com/Heer-Boaz/BMSX/commit/57945b22121ef1e697fd04ef3246da06903921c5): one entry-reachable dominator analysis, shared by SSA and LICM; ignore unreachable loop predecessors. |
| Retired native frames | Both the C++ native-return continuation and emitted fast return can discard a frame completed entirely within a native grant without writing the ordinary retired RAM frame words. | Adapt [f6f01491b356](https://github.com/Heer-Boaz/BMSX/commit/f6f01491b3560b9ab253520b9457fffee14164ac), including both return paths. Preserve native continuation and exact charge accounting. This fixes RAM/checkpoint parity and may add necessary work. |

Source anchors: [baseline constant propagation](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/toolchain/ts/lua/compiler/optimizer/index.ts#L397); [baseline dominators](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/toolchain/ts/lua/compiler/optimizer/ssa.ts#L1093); [baseline native return](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/jit/runtime/return.cpp#L60). The first two corrections survive in the current compiler; the return correction must use the baseline's frame contract.

A separate small correctness fix, [1e4283127f92](https://github.com/Heer-Boaz/BMSX/commit/1e4283127f92dc16a1ca6f427f4e6f423adfc1b3), retires shared inspector identity tokens on explicit `invalidate('heap-replaced')`. Retain its old GcHeap-based signature. Normal baseline `restoreRuntimeState` already invokes `onRecordRetirement(null)`; this is not evidence that ordinary restore corrupts identities, nor a gameplay optimization.

## 1 Compiler and generated guest code

**Make existing static-module inlining available across dependency order.** The baseline compiles static bodies in canonical module order, so a caller can be compiled before its callee's body is available. [55e60b9d43b1](https://github.com/Heer-Boaz/BMSX/commit/55e60b9d43b1b0303a67eeb5ba99a9c58bfe2a8a) compiles bodies dependency-first at O3 while collecting and publishing runtime initializer requests separately in the original order. This can remove eligible calls without adopting the newer software ABI. Keep cycles stable and preserve initializer side effects. Sources: [old body loop](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/toolchain/ts/lua/compiler.ts#L6380) and [dependency-ordered bodies](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/toolchain/ts/lua/compiler.ts#L8302).

**Delay boolean materialization until a value is actually needed.** The baseline already emits direct comparison branches in condition contexts, but `compileAndExpression` and `compileOrExpression` materialize intermediate left-hand values. The relevant portion of [d96dc8b530af](https://github.com/Heer-Boaz/BMSX/commit/d96dc8b530af0cff51891d25d60192a8b57dc1b0) carries comparison/boolean exits as branches and joins values only at the consuming boundary. Adapt it to the old EQ/LT/LE/JMPIF forms. Ordinary Lua `and`/`or` still return actual operand values, and evaluation order and side effects must remain intact. Sources: [old logical lowering](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/toolchain/ts/lua/compiler.ts#L5619) and [compileLogicalExpression](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/toolchain/ts/lua/compiler.ts#L7328).

**Do not equate every later type fix with an old compiler defect.** The newer `call_inputs.ts`, `value_types.ts`, `word_tags`, software frame and root-planning machinery do not have equivalent owners in this baseline. Their useful principles are to preserve proven types, join executable callers and emit tags only when an actual consumer needs them. A known compiler type alone does not make a runtime tag lane disposable: a GC root or captured cell may still observe it. The concrete baseline tag-scan improvement is in the JIT selection below.

## 2 Native JIT for the typed baseline

| Improvement family | What transfers | Essential boundary |
| --- | --- | --- |
| Remove proved-redundant tag scans | [0320f7ca0860](https://github.com/Heer-Boaz/BMSX/commit/0320f7ca0860a1f391ca8f689b8bbfedf652250d): `STORE_WORDS` currently scans every tag. Skip that loop when local facts unconditionally prove the whole span Integer. | Keep publication of the payload range. Unknown, mixed or assumption-dependent spans retain the existing checks and ordered fault behavior. |
| Use operands already available | [3888c2d4c4b5](https://github.com/Heer-Boaz/BMSX/commit/3888c2d4c4b5a6001aee79a0ce7817fe73537585) and selected [03de29d2da1e](https://github.com/Heer-Boaz/BMSX/commit/03de29d2da1e6f5df06ab6b4118ec5b1b7000861): integer immediates, constant-shift simplification, resident Float operands, no self-copy, narrower scratch reservations. | Use the historical typed helpers. SLJIT still determines whether a literal fits an ARM immediate; not every constant guarantees fewer ARM instructions. |
| Keep common typed arithmetic native | [55e794a1d838](https://github.com/Heer-Boaz/BMSX/commit/55e794a1d838a377e755f04f531e96e566cef924), [03de29d2da1e](https://github.com/Heer-Boaz/BMSX/commit/03de29d2da1e6f5df06ab6b4118ec5b1b7000861) and selected [f7180bd7fe02](https://github.com/Heer-Boaz/BMSX/commit/f7180bd7fe02562019f2b6e2b4ea1ed3d3a0da2b): dynamic integer bitwise paths with cold conversion rejoin, integer floor-div/mod and power-of-two lowering, direct checked power helper. | Preserve zero-division faults, negative floor/mod semantics, INT_MIN / -1, aliases and conversions. General power still calls `luaPow`; it is not one machine instruction. |
| Reuse valid memory proofs | [eafed0a9633a](https://github.com/Heer-Boaz/BMSX/commit/eafed0a9633ab541e15e902934d0180bd4bfb1a9), required correction [8fee5a245ac2](https://github.com/Heer-Boaz/BMSX/commit/8fee5a245ac2348e1a97da74f25026f886e2c183) and extension [d9de41c8bc8f](https://github.com/Heer-Boaz/BMSX/commit/d9de41c8bc8f7c2d89362428b763cb4f5ea6d596); selected flag-test changes from [27376c1aa40c](https://github.com/Heer-Boaz/BMSX/commit/27376c1aa40cdfd607fe7dbff921293e3b215096) and paired-watch changes from [2d80c7a8bfbc](https://github.com/Heer-Boaz/BMSX/commit/2d80c7a8bfbcfbad6857cb26bbf7a1413fa92a17). | Carry the first-load correction with the alignment change. Check baseline byte displacements, alternative predecessors and overwritten bases. Old pairs can cross watch groups/pages; the current 8-byte-aligned simplification cannot be copied blindly. |
| Reduce global and single-slot traffic | [a702cd7e4754](https://github.com/Heer-Boaz/BMSX/commit/a702cd7e4754e660b404c8e7902b99abd48a76ff): retain bank/plane addresses and clear one Nil slot directly. | Preserve the old host-GC store barrier and both payload/tag writes. Avoid copying a later BIOS reference-store gate. |

These are concrete changes inside infrastructure the baseline already has. It already implements typed register caching, entry proofs and native region links; those features are not newly recovered gains. See [baseline tag/register caching](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/jit/sljit/register_cache.cpp#L83).

Several rows depend on historical typed-ISA patches. Their later deletion followed replacement of the typed instruction families, not an established defect revert. Comparing only the two endpoints would have lost these candidates.

## 3 Interpreter and CPU execution

**Reuse instruction-page and dispatch facts.** Group [219f91035677](https://github.com/Heer-Boaz/BMSX/commit/219f910356779b180c21339afe184cbeb9d2ff42), [f5074522a445](https://github.com/Heer-Boaz/BMSX/commit/f5074522a44557696ebf83bfda652ca57a944023), [4b3a9f8521d1](https://github.com/Heer-Boaz/BMSX/commit/4b3a9f8521d10cc6b40919fe98c0d864f6b20c09), [2f5d665c5b38](https://github.com/Heer-Boaz/BMSX/commit/2f5d665c5b38edd2d6292afacb9be5a7c5a25461), [e2b3fc4eecdf](https://github.com/Heer-Boaz/BMSX/commit/e2b3fc4eecdf7f9cb7fb09f94d1926ae5f4d12a1), [888e613c4cc5](https://github.com/Heer-Boaz/BMSX/commit/888e613c4cc5bf60db04ee9b4d20d8967b7308b0) and [05ceed182ea8](https://github.com/Heer-Boaz/BMSX/commit/05ceed182ea82bc120fc3df385caa04eb6cd0c00) as one coherent adaptation:

- Avoid cartridge selection when a cached unbanked page already matches.
- Reuse the current page for a fused successor in that page.
- On a fully backed cold skip, read the instruction width instead of decoding the complete instruction.
- Continue scalar dispatch without redundant frame publication/re-entry; publish execution-domain state when a real issuing fetch requires it.

The baseline repeats these operations in [decodedPageForFrame and skipNextInstruction](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/cpu.cpp#L718) and the fused dispatch paths. Keep the existing CallFrame architecture. Preserve bank changes, watched code, mapped-fetch effects, WIDE boundary faults and debug observation. The direct-dispatch patch's `canReuseFrame = false` on actual decode is part of the change, not optional cleanup. This affects interpreter/cold/deopt work; it does not establish a large hot-JIT speedup.

**Simplify shared memory operations.** [9334f103657c](https://github.com/Heer-Boaz/BMSX/commit/9334f103657c36264677b8fd4d4dfa8553d09762) decodes the I/O aperture once per relevant read/write instead of repeating classification. Preserve permission/alignment fault precedence and old signatures. [b141e007d56a](https://github.com/Heer-Boaz/BMSX/commit/b141e007d56a248199e5f639039f8748abcedeb7) writes loaded payload/tag lanes directly instead of constructing a Value and immediately unpacking it. Use the typed historical implementation, without introducing new tagged-memory instructions. C++ optimization may already remove part of the wrapper cost.

**Keep TS-only effects separate.** [755e02ce7316](https://github.com/Heer-Boaz/BMSX/commit/755e02ce7316499c735fa53c39858bf23c5fb416) confines fault-sequence checks to mapped bus reads; direct backed fetch cannot create that bus fault. [5175f40b5461](https://github.com/Heer-Boaz/BMSX/commit/5175f40b5461aa827cdefd4faebb855e333331e0) avoids range invalidation for a single slot when both relevant watch masks are empty. These can improve the TS core but are not native ARM speed claims.

## 4 Runtime, Tables, allocation and GC

**The strongest transferable GC principle is tags-first traversal.** The baseline [Table entry iterator](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/table.h#L150) reads Values before [generic GC visitors](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/gc_heap.cpp#L588) determine which are references. The R1 change [a764ad10daa1](https://github.com/Heer-Boaz/BMSX/commit/a764ad10daa1904660784e01639d1b2cbd35d811) introduced a [tag-first traversal](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/machine/bios/kernel/gc_table_trace.lua#L47): inspect the tag before loading a payload or calling the marker. Integer array keys are implicit and are not edges.

Adapt that traversal to the existing host TS/C++ collector. Preserve the baseline reference-tag set, Strings, weak-key/value behavior, roots/rescans, cursor suspension, mark-work accounting and collector quanta. Scalar slots still consume scan work. C++ may already inline/simplify some of the source-level work; actual ARM savings remain unmeasured.

**Three smaller Table improvements can travel with that work.** [50125100c309](https://github.com/Heer-Boaz/BMSX/commit/50125100c309866493c4ed6027bd19aa9ee2fdb7) delays reading a displaced key payload until an insertion slot exists. [0538940dc683](https://github.com/Heer-Boaz/BMSX/commit/0538940dc683db1d4b7668d53af9b8b0df1726b7) resolves a full array-only length directly after respecting the metamethod lookup and actual last-slot occupancy. [7ed17c18fa06](https://github.com/Heer-Boaz/BMSX/commit/7ed17c18fa066a8e848074f7f158af6269a5a97e) reuses iteration tags already read. These map to existing Table owners; they do not justify importing firmware temporary cells or new Value layouts.

**The migration does not supply a replacement allocator or a newly solved hash design.** The C allocator file has the same blob at both refs: `0f6fa59b50a14b818e35bd24561e3865528a5ab6`. The first Lua translation [6e1ab783b839](https://github.com/Heer-Boaz/BMSX/commit/6e1ab783b839c1bea190b0159b1271537dfd112c) translates that existing algorithm. Table free-slot reuse before growth, narrow collectable tombstone matching, length hints and __newindex-proof maintenance already exist in the baseline. The later [a52ae4f3234d](https://github.com/Heer-Boaz/BMSX/commit/a52ae4f3234d7147eb22aa9ac24319f27702c462) restores an existing condition in the firmware owner.

String bucket hashing also retains aligned interned identity in both [baseline hashCanonicalTableKey](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/ts/machine/cpu/value.ts#L102) and [current hash_canonical_table_key](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/machine/bios/kernel/table_reinsert.lua#L21). The original Table-hashing concern is therefore not demonstrated to be solved merely by collecting the migration commits.

Dedicated fixed-layout records and homogeneous arrays could avoid general Table hashes for known fields. They are substantial new features requiring compiler, allocation, GC/barriers, metadata and save/observer integration. They are not a small backport and are not included in the recovery selection.

## 5 Metadata, memory and compiler resource use

| Selection | Concrete change | What it improves |
| --- | --- | --- |
| Packed sets and change-driven analysis | Adapt [f1a232cb2ea7](https://github.com/Heer-Boaz/BMSX/commit/f1a232cb2ea7de9dec6fbf14b3898a214a7e877b): bitsets and worklists replace repeated whole-graph/byte-set scans; reuse CFG and owned maps. | Compiler analysis time and temporary memory. Preserve baseline def/use rules, particularly conditional ITERN definitions, and stable constant discovery. |
| Incremental SSA and shorter lifetimes | Adapt [fbc2d2abbe3e](https://github.com/Heer-Boaz/BMSX/commit/fbc2d2abbe3e9d0e32e022f3159a628bfddee371) and [f1a232cb2ea7](https://github.com/Heer-Boaz/BMSX/commit/f1a232cb2ea7de9dec6fbf14b3898a214a7e877b): one reaching-value vector with undo logs, iterative dominator traversal, direct use collection, reusable visitor state; drop source-flow snapshots before optimization. | Less overlapping compiler state and allocation. Keep old opcode semantics and record closure-write facts before releasing source state. The new software root planner is not required. |
| Compact encoded debug symbols | Adapt [3eaac380d175](https://github.com/Heer-Boaz/BMSX/commit/3eaac380d1758158a680270b8ce1dfd5afcca0d9): encode exact adjacent source-range/inline-chain runs and pooled varints directly into one measured buffer. | Encoded ROM/debug size and serialization allocation. Update TS/C++ readers together and rebuild generated ROMs. Decoding still reconstructs dense per-PC arrays; this is not their elimination. |
| Sparse native metadata and shared cold exits | Extract selected [726d0fb5505d](https://github.com/Heer-Boaz/BMSX/commit/726d0fb5505db027013ccecca16bcaf3442651d9) changes: sparse entry cells/link data, avoid dispatch arrays on source-only pages, share identical cold publication sequences. | Reserved JIT metadata and duplicated cold code. Preserve stable cell lifetime, invalidation and old typed/call/feedback semantics; dense pages can have different space/indirection tradeoffs. |

Sources: [old liveness](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/toolchain/ts/lua/compiler/optimizer/liveness.ts#L290), [packed liveness](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/toolchain/ts/lua/compiler/optimizer/liveness.ts#L296), [old per-block snapshots](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/toolchain/ts/lua/compiler/optimizer/ssa.ts#L1905), [incremental SSA](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/toolchain/ts/lua/compiler/optimizer/ssa.ts#L942), [exact symbol runs](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/toolchain/ts/rompack/blua32_symbols_codec.ts#L247).

### Preserve bounds when extracting JIT metadata changes

Do not cherry-pick [726d0fb5505d](https://github.com/Heer-Boaz/BMSX/commit/726d0fb5505db027013ccecca16bcaf3442651d9) wholesale. It combines compact metadata with changes in resource policy that remain in the comparison head:

- [Baseline tryInstall](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/jit/runtime/code_cache.cpp#L12) applies capacity/eviction to every emitted native region. [Current tryInstall](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/machine/cpp/machine/cpu/jit/runtime/code_cache.cpp#L12) runs that capacity check only when the source is not immutable; immutable ROM native code is exempt.
- [Baseline preparation](https://github.com/Heer-Boaz/BMSX/blob/c6ce4c19cade0466a6879e2d218d0e53e15b7e83/machine/cpp/machine/cpu/jit/compile_image.cpp#L35) clips long verified functions to a bounded region. [Current preparation](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/machine/cpp/machine/cpu/jit/compile_image.cpp#L34) uses the full verified function extent.

Retain the baseline emitted-code cap and bounded preparation while adapting the useful representation changes. This is not a claim that the old cap already accounts for every metadata or worker allocation.

## Exclusions that materially change the answer

- **New BIOS/ABI repairs:** CodeFunction gates, physical register-window/alias binding, guest allocator re-entry and continuation-root repairs address newer execution paths. Their reported reductions cannot be credited to the baseline. In particular [2c7f5fa4447e](https://github.com/Heer-Boaz/BMSX/commit/2c7f5fa4447ec4ae3852f950aa900550e8db6b4f) fixes a newer private-byte-watch path; baseline scalar stores already use exact code-word masks.
- **New compiler owners:** fixes to private-call Any widening or software tag/root windows are not demonstrated defects in the old typed compiler. Carry a principle only when an equivalent old consumer is identified.
- **Already-protected cases:** the later range-relocation regression [362789679a7d](https://github.com/Heer-Boaz/BMSX/commit/362789679a7d95ee822f11faae6d072a11db40af) concerns movable ranges; the baseline pins the relevant LOADNIL/range operands.
- **Linker-dependent changes:** removing forced WIDE words requires matching relocation/width contracts. Copying that part of the newer compiler alone is not safe.
- **Ported policy:** proportional GC pace credit and bounded tracing already exist in the baseline. Moving maintenance onto the guest clock changes timing ownership; it does not by itself establish a faster collector.
- **Artifacts and historical timing:** documentation, benchmark dumps and checkpoint reports are evidence about a change, not additional improvements to import. No historical timing is presented here as a result for the recovered baseline.

## Architecture assessment and practical completion

Canonical guest-RAM state and a language-independent CPU are separate goals. The baseline already has RAM-backed runtime state and explicit GC work/cursors. There are also concrete faults and inefficiencies within that design. The code comparison therefore gives no basis to dismiss the old architecture merely because world construction or room switching had problems.

Conversely, host execution does not guarantee a frame deadline. Hash distribution, Table growth, allocation volume, tracing work, cold/native preparation and memory working sets still matter. The selected changes cannot yet be said to resolve the original transition stalls. The deliberate active contract is the Lua-aware host-runtime recovery; the plan to remove those services has been cancelled.

The next implementation unit is one complete recovery from the pinned baseline: correctness repairs, selected matching compiler/JIT/runtime improvements, coordinated metadata consumers and the independently applicable product/tooling changes in the [recovery selection](blua32-recovery-selection.md). Restore the baseline's matching IDE, hosts and tests; do not retain migration-dependent peripheral adapters by default. Do not copy entire mixed commits or introduce temporary parallel representations. L1 and the remaining migration phases are cancelled, not paused prerequisites. Adoption of recovery does not itself claim any production change or validation result.

Validation should follow changed behavior: owning regressions grouped by the integrated changes, then an existing fixed gameplay/replay scenario covering construction, ordinary play and repeated room switching, with matching graphics/audio and host integration checks. Record completed work, actual guest-cycle deltas and host deadline observations together. Compare only provenance-matched workloads and cost models; without such a reference, report observations rather than an improvement ratio. Physical-Mini claims require an actual target run. The user rejected a preliminary historical-build campaign, so no A/B/C build matrix is required. Keep raw logs and large generated artifacts out of Git; a small result summary is sufficient. There is no need for a benchmark dossier per historical commit or an arbitrary compiler-time percentage gate during porting.

This audit ran no builds, tests or benchmarks and changed no production code. Expected benefits above are source-based selections, not measured speedups.
