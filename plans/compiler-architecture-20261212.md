# BLua32 compiler architecture review, 2026-12-12

The [subsequent Mini measurements and emitter experiment](compiler-target-20261212.md)
revise the choice of representation below.

Reviewed master at f916e3418. This is a design recommendation. The measurements
describe the current compiler. No replacement compiler has been benchmarked.

## Decision to revisit

The [host performance assessment](compiler-host-performance-20261212.md)
counted graph construction, dominators and remapping at 3%. That answers
how much those routines cost directly. It provides no upper bound on the
cost of choosing BLua32 operands before optimization. A graph of the same
A/B/C instructions would still require recovering values, recognizing call
windows and remapping registers across inlining.

I recommend replacing the compiler core from binding consumption through
frame layout. Keep the parsed source generation, language semantics, public
diagnostics and debug contracts, byte encoding rules, object format, linker
and machine. The most important change is when values acquire locations.

## Follow one call through the current compiler

Consider a fixed-result local assignment inside a loop, with an earlier
value still live and a statically identifiable callee.

1. In `toolchain/ts/lua/compiler.ts`, `compileCallExpression` already knows
   the target proto in some cases. It chooses a scratch suffix, places the
   receiver and arguments, encodes counts, emits CALL, attaches an optional
   proto index and copies results when necessary. These are virtual slots,
   but adjacency, clobber and open-result rules already apply.
2. `FunctionBuilder.finalizeCode` optimizes, allocates, encodes and builds
   locations. `getInstructionSet` forces finalization. `ProgramBuilder.addProto`
   keeps the instruction set alongside code and metadata and scans RETs
   for result cardinality. A caller can inline a body only once it is
   available. The program orders const modules with that constraint in mind.
3. In `compiler/optimizer/index.ts`, inlining proves closure identity when
   necessary, checks the callee against the caller's live and open slots,
   rewrites operands and jumps, and splices the flat arrays. The virtual
   frame preserves the callee's pre-allocation view. Earlier call sites
   may need reconsideration after the splice.
4. In `optimizer/ssa.ts`, `buildRegisterSsa` recovers reaching values and
   joins from register definitions. `applyGlobalOptimizations` rewrites
   instruction fields. A copy can follow a value only while its register
   still holds it. Loop motion and dead-store elimination receive instructions
   again. SSA supplies analysis facts but never owns the transformed program.
5. `optimizer/frame_slots.ts` discovers which assigned locations can share
   space. `execution_points.ts` maps virtual liveness back to physical
   limits and lexical ranges after encoding. Sharing a block solution saves
   work but leaves both consumers dependent on virtual register history.

The semantic front end has a separate issue. `buildCompilerSemanticFrontend`
reuses parsed chunks, builds file analyses and a workspace snapshot, then
the compiler requests file diagnostics. `compiler/constant_bindings.ts`
walks syntax again to classify writes, nested writers, outer references,
table escapes and forward definitions. These rules matter. Binding already
visits declarations and uses, but its product does not directly serve these
consumers. Sharing syntax does not by itself share binding work.

## Measurement

Pietious cart, bundled O3 on Node 22.23.1. Same esbuild entry, module
selection and fresh parsing as the host performance plan. V8 inspector CPU
profile over nine compiles after two warmups. Sum sample time deltas only
under compileCart → compileLuaChunkToProgram (5,123 ms). Excludes parsing
and samples attributed separately to GC or other stacks. Allocation is a
separate single warmed compile with 32 KiB sampling and both collected
object options enabled (754 MiB). Each sample belongs to one row. The
first three optimizer rows together cover optimizeInstructions.

| Owner | Sampled time | Allocation, MiB |
|---|---:|---:|
| Register SSA construction | 8.5% | 165 |
| Inlining | 3.9% | 38 |
| Remaining optimizer | 19.9% | 159 |
| Semantic frontend construction | 17.0% | 152 |
| Diagnostic collection | 6.8% | 13 |
| ConstantBindingFacts.facts | 8.9% | 1 |
| Module context | 1.9% | 2 |
| Frame allocation and slot maps | 6.5% | 40 |
| Bytecode encoding | 2.7% | 47 |
| Remaining compilation including emission and program assembly | 23.9% | 137 |

The largest named allocation site here is register SSA construction.
Constructing SSA directly also costs memory. The table cannot tell us how
much a replacement would save. Likewise, the frontend row includes required
language work. Removing the editor's snapshot API alone cannot save 17%.

## Which production model fits?

- [LuaJIT parser](https://github.com/LuaJIT/LuaJIT/blob/v2.1/src/lj_parse.c)
  uses expression descriptors, stack-disciplined register reservation and
  function finalization. See also the vendored bcreg_reserve, bcreg_free,
  expr_toreg and fs_finish. Direct emission is a sound design when the
  bytecode compiler can finish its work there.
- [Luau compiler](https://github.com/luau-lang/luau/blob/master/Compiler/src/Compiler.cpp)
  attempts eligible inlining from the source call and function before
  committing to an ordinary CALL. This is a credible simpler alternative
  if BLua32 deliberately limits global optimization. It would leave our
  register SSA reconstruction intact if adopted only for inlining.
- [Go compiler](https://github.com/golang/go/blob/master/src/cmd/compile/README.md)
  performs inlining on high-level IR, then uses generic SSA and target
  lowering before register allocation. The useful precedent is that
  transformation decisions precede the constraints they would have to undo.

BLua32 currently wants cross-function inlining, constant propagation through
joins, loop motion, slot sharing and precise source locations. For that set
of goals, use a persistent value representation per active function. Avoid
a second full copy of the syntax tree or a permanent whole-program SSA graph.

## Proposed ownership and deletion boundaries

1. **Binding.** Keep one source generation and one lexical resolver. Give
   declarations and functions stable identities within the generation.
   While resolving uses, record declaration owner, read/write kind, capture
   direction and use context. Recognize forward groups with block sequencing.
   Derive escape and nested-write facts from those resolved uses. Store body
   summaries relative to the owning generation so incremental reuse still
   handles changes to outer bindings. The compiler and IDE consume the same
   semantic facts. Build search and presentation indexes only for consumers
   that need them. Delete the independent ConstantBindingFacts syntax walk
   once its decisions and diagnostic locations agree.
2. **Program and functions.** Declare module symbols, function IDs, capture
   descriptors and proven return shapes independently of emitted bytes.
   Resolve dependencies including recursive groups. Unknown result arity
   stays open. Preserve runtime initializer order and required effects.
   Distinguish a known code target from an actual closure environment.
   Bound retention by unresolved callers and recursion groups. Remove the
   dependency on finalized proto instruction sets for inline eligibility.
3. **Function IR.** Lower bound syntax to basic blocks with explicit
   terminators, value IDs and joins for mutable locals. Build joins as
   predecessors become known, including backward jumps and loop exits.
   Keep compact operand lists and source origins. Model captured mutable
   locals as addressable cells with explicit lifetime and close operations.
   Preserve fixed and open tuples, result adjustment, evaluation order,
   implicit self and varargs. Keep observable operations ordered, including
   potentially faulting arithmetic, memory and device access, calls and
   exits. A scalar copy changes a value binding without demanding a MOV.
4. **Optimization.** Inline by substituting values, environments and return
   edges at a call. Preserve origin chains. Use bounded growth and recursive
   group rules. Keep operations, joins and use information through constant
   propagation, branch pruning, copy elimination, loop motion and dead
   value removal. Replace register SSA reconstruction and the opcode-by-opcode
   inline remapper. O0 through O3 share semantics and lowering, with optional
   transformations selected by level. Measure the O0 cost explicitly.
5. **Machine lowering.** Select operations, constants and addressing forms,
   lower joins with edge copies, coalesce compatible values and assign
   constrained locations. Enforce the BLua32 frame limit, contiguous call,
   iterator and return windows, open tails, pinned captures, closing jumps,
   skips and branch distances. Account for encoder scratch and wide forms.
   Estimate pressure before inlining and verify final layout. A legal program
   must not fail compilation because an optional expansion exhausted slots.
   Retire the earlier temporary frame and its later compaction pass together.
6. **Emission and tooling.** Emit bytes and relocations once. Project
   statement points, inline chains, available locals and snapshot limits
   from final locations and word offsets. Retain lexical shadowing even when
   a value is unavailable. Keep compiler identities out of machine state.
   Both rompack and IDE rebuilds use this pipeline. The linker still owns
   installation. No guest ISA change is required by this proposal.

## How to decide whether to adopt it

Use the current compiler as an external baseline at f916e3418. Do not ship
two compiler paths. The first design test should take real Pietious
functions through binding, calls, joins, captures, optimization, placement
and encoding. Include a loop with a known callee, a closure that mutates
an outer local and an open-result call. Inspect the emitted code and debug
locations. An IR-only microbenchmark cannot establish viability.

Before replacement, compare bundled fresh-input BIOS, Pietious and Nemesis S
at O0 and O3. Track time, allocation, GC, peak and retained heap, instruction
and ROM sizes, frame high-water marks and scaling on the existing long
function probes. Compare guest work and outcomes under matched inputs.
Require an end-to-end benefit beyond normal timing noise and account for
any cost moved into binding, SSA construction, lowering or the editor.

Verify semantic diagnostics, module initialization and recursive groups,
nil padding and extra argument effects, captured writes and close paths,
fault order, debug stepping, inline locals and shadowing. Exercise both
rompack and IDE rebuilds, then replay on TS and C++ interpreter and generated
execution paths. Compare observable completion, effects and faults even
when instruction layout changes. Treat byte-identical output as useful
evidence for representation-only changes. No guest speedup or runtime
parity conclusion follows from this host profile.
