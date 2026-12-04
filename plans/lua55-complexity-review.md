# Temporary decision log: Lua 5.5 costs in BLua32

Language reference: [Lua 5.5](https://www.lua.org/manual/5.5/manual.html).
Implementation references: PUC Lua 5.5.1 and the unmodified LuaJIT tree pinned in
`third_party/luajit.upstream`. This is a working file for the eventual cost/benefit
decision, not the manual, a compatibility matrix, or a claim of full conformance.
Distinguish guest work, native fast-path work, cold paths and proposals.

## Implemented

- **Table-library string arguments, including separators.** Lua accepts strings
  and numbers, not data formatted by arbitrary `tostring` or `__concat` calls.
  One BIOS-only boot primitive (`CheckString`, both CPU dispatchers) consumes
  the actual tag. A string returns its existing ID; only a number is formatted,
  charged by byte length and interned; other tags take the existing argument
  error. The firmware calls it once per element and once per non-nil separator.
  This replaces `'' .. value` at each leaf and removes nil substitution. No
  per-frame field, save-state field, optimizer pass, new opcode or native
  fast-path branch. Cost: one boot name/slot and shared builtin call, not a
  measured speedup. The pre-existing balanced join still builds intermediate
  strings; this is not a claim that it is as cheap as PUC's single buffer.
  At review, compare against a single buffered library procedure including
  calls, allocation, `__index` effects and variable-work suspension.
- **Table indices and list mutations.** Literal integer indices; nonintegral
  arguments fault rather than silently rounding. The shared BIOS check uses
  the existing exact numeric conversion and tries the BIOS numeric-string
  conversion only on a miss. No interpreter/JIT branch added to arithmetic.
  PUC 5.5.1 `ltablib.c:tconcat,tunpack` both call `aux_getn` before selecting
  the explicit end. This can call `__len`; the earlier suggestion to always skip
  length with explicit bounds is not the 5.5.1 implementation. Indexed
  reads remain ordinary reads, not raw reads. LuaJIT `src/lib_base.c:unpack`,
  `src/lib_table.c:table_concat`, `src/lj_lib.c:lj_lib_checkint` and
  `src/lj_buf.c:lj_buf_puttab` instead use optional length, numeric truncation
  and raw integer lookup. Those differences are not BLua32 features.
  `table.insert/remove` validate the public position before any shift or erase.
  `print` returning no results removes a BIOS result; no executor change.

- **Parsing weak-table modes (GC only).** LuaJIT `src/lj_gc.c:gc_traverse_tab`
  scans the mode bytes for k/v. PUC 5.5.1 `lgc.c:getmode` searches for both
  letters up to the first NUL. The old exact one-/two-byte check retained
  objects under `"very"`. TS/C++ `GcHeap::probeTableMode` now scan only the
  String found in the raw metatable lookup, stopping at NUL, both letters, or
  the end. No record per table/string, copying, interning or interpreter/JIT
  branch. Unlike the two reference collectors, a BMSX grant must not admit an
  unbounded scan: at most four bytes per charged work word, even on ROM.
  On suspension the existing metatable probe retains the immutable string ID,
  aligned offset and two mode bits instead of a hash node and remaining nodes;
  no additional checkpoint field. The cursor belongs to the single outstanding
  GC trace, before string sweeping. The cost to reconsider is repeated scanning
  of long shared modes during marking/clearing, not an instruction on every
  table access. A cache on **all** strings would tax unrelated strings.
  Cross-runtime probes cover 8192 neutral bytes, letters at opposite ends,
  non-string modes and ordinary weak keys/values; no timing claim.

- **Integer selectors.** In both BMSX dispatchers the old lower clamp made
  `select(0,"x")` and `select(-3,10,20)` return values. Once a negative
  index is made relative to the argument count, reject a result below 1.
  A positive index beyond the end still produces zero results. PUC
  `lbaselib.c:luaB_select` and LuaJIT `lib_base.c:select` do the range
  check here. The C++ native builtin leaf already shares this operation and
  declines to the ordinary fault path. The range check is per call; suffix
  copying and its tariff are unchanged. No new opcode or storage is needed.
  A discarded result does not suppress argument errors.

## Open — no implementation cost incurred yet

- **Numeric for (ISA decision).** Same bounded source: count iterations in
  `for i=first,limit,step do n=n+1; if n==4 then break end end`.
  PUC 5.5.1 rejects step zero; LuaJIT accepts it. For
  `(2147483647,2147483647,1)` both execute once. BMSX O3 TS interpreter,
  TS generated and C++ native-enabled runtime accept zero and execute four
  iterations on the integer boundary (the safety break, not a promised cap).
  All return three for `(5,1,-2)`. Upstream 5.5.1 rebuilt with its own
  `LUA_32BITS` configuration confirms the result is not a 64-bit artifact:
  both `(math.maxinteger,math.maxinteger,1)` and
  `(math.mininteger,math.mininteger,-1)` execute exactly once, and zero faults.
  In the emitted **guest bytecode**, BMSX surrounds the body with three
  static LT sites, conditional/ordinary jumps and an ADD/JMP back edge;
  PUC emits FORPREP/FORLOOP and LuaJIT FORI/FORL. These are bytecode
  observations, not counts of ARM instructions, cycles or wall time.
  See `compiler.ts:compileForNumeric` and the separate firmware emitter in
  `machine/bios/compiler/compiler.lua`. PUC `lvm.c:forprep,forlimit` checks
  step/type once, retains an unsigned remaining count for integer loops, and
  does not add past the final iteration. LuaJIT `lj_bc.h`, `vm_arm.dasc`
  and `lj_record.c:rec_for_loop` retain index/stop/step, record direction
  and guard overflow; LuaJIT is not the oracle for the 5.5 zero-step error.
  The current instruction word spends all 64 primary opcode values. Review
  the encoding/replaceable specialized operations rather than adding a second
  ISA version. One concrete candidate: `K0` and `K1` generate the same
  native `NativeLiteral` IR as `KSMI 0/1` in `jit/ir/translate.cpp`.
  Measure the impact of replacing them (including WIDE encodings and firmware)
  rather than treating those slots as untouchable. No loop opcode has been
  installed. Compare a coordinated loop instruction pair against compiler lowering;
  include ROM/BIOS compiler, both executors, generated code, fault attribution,
  captures, stepping, and guest tariffs. Do not patch general ADD or LT to
  implement a loop-specific rule.
- **Ordinary concat and comparisons.** The missing method call/error path is
  not solved by the table-library change. Compare multi-operand right
  association, yielded method calls, snapshot roots, and optimization invalidation
  against ordinary dispatch, separately from primitive fast paths. This also
  affects `tostring`, `print` and `string.format("%s", value)`. With global
  `tostring` rebound to return `"changed"`, PUC 5.5.1 and this LuaJIT format
  12 as `"12"`; the BMSX formatter fixture still expects `"changed"`.
  PUC `lstrlib.c:str_format` uses `luaL_tolstring`, not a global lookup.
  Do not simply change that string in the fixture while the production
  formatter and the BIOS `tostring` still use the wrong operation.
- **Weak keys.** In Lua 5.5 they are ephemerons, not LuaJIT's unconditional
  strong value traversal. Before changing the collector measure and account
  for convergence and incremental suspension, independently of parsing mode
  strings. Do not charge a full repeated scan to a single bounded GC step.

  Minimal decision case (force a full collection from the host at the marked
  point on BMSX): `local t=setmetatable({}, {__mode='k'}); local function f()
  local k={}; t[k]={k} end; f(); collectgarbage('collect'); return next(t)==nil`.
  Lua 5.5: true; the previous stress assertion demanded that the value should
  keep its own otherwise-dead key. The regular stress suite now uses a real
  external root; that is **not** evidence that ephemeron cycles already work.

- **String-to-integer argument coercion.** `select("2",10,20)` still faults
  on BMSX but returns 20 on PUC 5.5.1 and LuaJIT. This is separate from the
  corrected numeric range and result placement. PUC calls `luaL_checkinteger`;
  LuaJIT `lj_ffrecord.c:recff_select` can specialize count and constant suffixes.
  BMSX already has a numeral parser in firmware. Decide its shared owner
  rather than writing another parser just for this native builtin. The cost
  to evaluate is cold coercion; numeric suffix copies should need no extra frame.
- **RNG profile decision.** BMSX's one-word generator and time source must be
  assessed separately from Lua result arity. The
  existing `math.randomseed` returns one nil; 5.5.1 returns the two seeds
  and `math.random(0)` returns a full-width random integer. PUC
  `lmathlib.c:math_random,math_randomseed,setseed` uses xoshiro256** and
  rejection to project ranges. BMSX `bios/math.lua:random_number,randomseed`
  uses a single multiply-high projection, which need not be exactly uniform
  for non-power-of-two widths. No new RNG, compatibility mode or interpreter
  cost has been assumed. Decide what, if anything, is an explicit BLua32
  extension; keep rewind and repeatability tests independent of seed storage.
