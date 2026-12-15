# Temporary decision log: Lua 5.5 costs in BLua32

Language reference: [Lua 5.5](https://www.lua.org/manual/5.5/manual.html).
Implementation references: PUC Lua 5.5.1 and the unmodified LuaJIT tree pinned in
`third_party/luajit.upstream`. This is a working file for the eventual cost/benefit
decision, not the manual, a compatibility matrix, or a claim of full conformance.
Distinguish guest work, native fast-path work, cold paths and proposals.

## Implemented

- **Coroutine wrap.** Like LuaJIT `coroutine_resume_wrap`, wrap returns
  the yielded or final tuple without constructing a status result. Its
  return mode occupies a bit in the existing transfer word. Only a
  failed wrapped thread enters BIOS `__ff_coroutine_wrap_err` to run
  Lua 5.5 close methods and retire frame scopes. An invalid resume
  raises directly without closing a live thread.

- **Library math calls.** The ARM interpreter uses LuaJIT's math_extern
  and fff_resd convention. For Lua 5.5 `lmathlib.c:math_atan` a non-nil
  second argument selects atan2. `math_log` with a base uses log2 or
  log10 for 2 or 10, otherwise a division of binary32 results. Unlike
  the BIOS series and trigonometry code, these calls have a fixed
  builtin charge. The input promotion and final rounding are BLua32
  costs, not Lua 5.5 requirements. The separate turn-word generator
  `math/sin` is not part of this library.

- **frexp and ldexp.** Standard entries in Lua 5.5 `lmathlib.c`,
  outside `LUA_COMPAT_MATHLIB`. As in LuaJIT, ARM calls libm with a
  stack word for the frexp exponent, or an integer argument for ldexp.
  The ordinary library path checks non-integer arguments for exact
  conversion. Both reuse existing result placement; no new opcodes.

- **Integer fmod and modf.** LuaJIT calls libm for both. PUC Lua
  `lmathlib.c:math_fmod,math_modf` distinguishes integer arguments and
  retags the integral result. On A32 fmod shares SDIV/MLS with MOD but
  omits the sign adjustment. modf takes an integer shortcut or converts
  the integral output of modff, with a positive zero for an exact split.
  Two builtin entries replace the BIOS functions; no new opcodes.

- **Proper tail calls and scope exit.** Both compilers use LuaJIT's
  CALLT and UCLO split. A fixed or open argument window replaces the
  current Lua activation, including its vararg displacement, without a new
  link or save-state field. As in PUC Lua 5.5 `retstat`, an in-scope
  to-be-closed variable, including the fourth generic-for value, rules
  out this transformation. Closing a captured variable alone requires
  UCLO before CALLT. A potential builtin target costs one additional
  RETURN word for a non-Lua receiver or a changed RAM call site. A Lua
  callee and an ordinary fast-function transfer bypass this word.

- **Fourth generic-for result / generated scope exit (implemented).** PUC Lua
  5.5 `luaF_newtbcupval` ignores nil/false; only a real value needs closing
  registration. `ISNEXT`, which starts every generic for, tests that tag: on
  ARM32 a byte tag load, compare and branch; the JavaScript backend checks the
  same tag, and both leave a real value to the interpreter. UCLO checks the
  existing thread open-head and protected-depth record, not a second shadow
  stack. A possible close leaves via the owning activation; it closes captures
  and runs the existing pending-close/metamethod machinery, including faults.
  These cold calls are real costs, not work charged on every empty iteration.
  LuaJIT's recorder rejects BC_UCLO and has no Lua 5.5 iterator closing value:
  its rejection is not the BLua32 opcode contract. No added guest tariff.
  [Matched control and workload evidence](pietious-native-exit-census.md).

- **Numeric for (generated public entry).** An observed loop keeps its
  LuaJIT-style direction/range proof. With no observation, two direct numeric
  paths suffice for normalized Integer/F32 controls; integer overflow and
  unordered float comparisons are branch outcomes, not interpreter resumes.
  Mixed/string argument conversion and zero-step errors at FORPREP reuse the
  existing Lua-aware normalization. No per-iteration conversion or new tariff.

- **Table-library string arguments, including separators.** Lua accepts strings
  and numbers, not data formatted by arbitrary `tostring` or `__concat` calls.
  One BIOS-only boot primitive (`CheckString`, both CPU dispatchers) consumes
  the actual tag. A string returns its existing ID; only a number is formatted,
  interned at the fixed primitive tariff; other tags take the existing argument
  error. The firmware calls it once per element and once per non-nil separator.
  This replaces `'' .. value` at each leaf and removes nil substitution. No
  per-frame field, save-state field, optimizer pass, new opcode or native
  fast-path branch. Cost: one boot name/slot and shared builtin call, not a
  measured speedup. The pre-existing balanced join still builds intermediate
  strings; this is not a claim that it is as cheap as PUC's single buffer.
  At review, compare against a single buffered library procedure including
  calls, allocation and ordinary indexing (including a virtual list supplied by `__index`).
  Element order in the result is not a trace of intermediate reads.
- **Table indices and list mutations.** Literal integer indices; nonintegral
  arguments fault rather than silently rounding. The shared BIOS check uses
  the existing exact numeric conversion and tries the BIOS numeric-string
  conversion only on a miss. No interpreter/JIT branch added to arithmetic.
  PUC 5.5.1 `ltablib.c:tconcat,tunpack` both call `aux_getn` before selecting
  the explicit end. This can call `__len`; the earlier suggestion to always skip
  length with explicit bounds is not the 5.5.1 implementation. The
  manual specifies the length as a default, not the time at which PUC checks it. Indexed
  reads remain ordinary reads, not raw reads. LuaJIT `src/lib_base.c:unpack`,
  `src/lib_table.c:table_concat`, `src/lj_lib.c:lj_lib_checkint` and
  `src/lj_buf.c:lj_buf_puttab` instead use optional length, numeric truncation
  and raw integer lookup. Those differences are not BLua32 features.
  `table.insert/remove` validate the public position before any shift or erase.
  `print` returning no results removes a BIOS result; no executor change.

- **Weak-table modes: correction to A4.** [Lua 5.5 §2.5.4](https://www.lua.org/manual/5.5/manual.html#2.5.4)
  defines `k`, `v` and `kv`. [PUC 5.5.1 `lgc.c:getmode`](https://www.lua.org/source/5.5/lgc.c.html#getmode)
  uses `gfasttm` and searches for the two letters with `strchr`; the pinned
  [LuaJIT `lj_gc.c:gc_traverse_tab`](../third_party/luajit/src/lj_gc.c)
  uses a raw metatable access via `lj_meta_fastg` and ORs the flags while
  reading bytes up to NUL. Both accept more inputs than the specification.
  Requiring their result for `"very"`, nonstrings or an 8,193-byte mode
  was a BMSX test mistake, **not** a Lua 5.5 requirement.
  TS/C++ inspect at most two bytes of the actual String during marking.
  There is no new error, spelling whitelist, atom table, per-String cache or
  promise about an invalid field. Real hash collisions can outlast a host
  work slice; scanning a legal mode cannot. See [the paired run below](#weak-mode-spellings-versus-collector-work).

- **Integer selectors.** In both BMSX dispatchers the old lower clamp made
  `select(0,"x")` and `select(-3,10,20)` return values. Once a negative
  index is made relative to the argument count, reject a result below 1.
  A positive index beyond the end still produces zero results. PUC
  `lbaselib.c:luaB_select` and LuaJIT `lib_base.c:select` do the range
  check here. The C++ native builtin leaf already shares this operation and
  declines to the ordinary fault path. The range check is per call; suffix
  copying remains necessary, with no separate transport tariff (see below). No new opcode or storage is needed.
  A discarded result does not suppress argument errors.

- **The math generator is PUC Lua 5.5 xoshiro256\*\*, not a BLua32 LCG.**
  `lmathlib.c:nextrand,setseed,I2d,project` are the reference, with
  32-bit Lua integers and binary32 floats. BIOS owns 32 bytes (formerly
  four), already covered by RAM rewind. The no-argument seed uses emulated
  milliseconds and a word from the old stream, not host entropy. The
  returned seed pair can reproduce the stream. A CPU software primitive
  advances the four lanes as one bounded operation and invalidates one
  32-byte RAM range before return. No allocator, BigInt, new opcode,
  device, per-frame field or codec field. A draw costs four primitive
  cycles; seeding sixteen rounds costs 64, in addition to guest dispatch.
  Integer interval rejection stays in BIOS: every retry consumes another
  draw and can yield; no unbounded host loop in a positive grant.
  In the C++ x86-64 binary the result scrambler uses word-sized LEA and
  rotate operations; the separate seed warmup is not in the hot dispatcher.
  The TS implementation uses paired words, computing the high half of the
  final multiply only for real-valued draws. LuaJIT `lib_math.c:math_random`,
  `lj_prng.c:lj_prng_u64d`, `lj_ffrecord.c:recff_math_random` differ:
  the trace of the same die loop calls the stateful Tausworthe procedure
  and scales a double; that distribution is not the selected one.
  BLua still pays a BIOS call and variable projection for bounded draws.
  The independent stream oracle is the unchanged public fixture run with
  PUC 5.5.1 LUA_32BITS, including rejection, full-word draws and float bits.
  Library integer coercion shares FORPREP's numeral scanner. Only actual
  strings enter it, without any object formatting or `__len`. The decimal/hex parsers
  are not duplicated in the interpreter/JIT.

- **Ordinary comparisons, raw equality and the branch result of a method.**
  Lua 5.5 `lvm.c:luaV_equalobj,luaV_lessthan,luaV_lessequal,luaV_finishOp`
  and `ltm.c:callbinTM` distinguish identity, raw primitives, lookup on
  left then right, type errors and the truthiness of the first return.
  Unlike LuaJIT `lj_meta.c:lj_meta_equal,lj_meta_comp`, the selected profile
  doesn't require matching methods on both sides or synthesize LE from LT.
  LuaJIT `mmcall` places a branch continuation at the call; `lj_record.c`
  records typed operands, not a generic formatted comparison. BMSX reuses
  the two result-placement words already present in activations, protected
  calls and coroutine transfers. A predicate destination consumes the first
  result (or false for no results), never a guest temporary: no extra frame,
  stack slot, codec field or new opcode. It checks the destination on return,
  including the status of a protected or coroutine call. Three interned
  fixed names per CPU, lookup only on a method-capable path. BLua32
  currently exposes metatables on tables, not a user-settable primitive
  metatable registry. Ordinary raw equality and all primitive ordering stay synchronous; no byte
  cursor or credit pointer is needed for string ordering.
  The native generic EQ helper has no credit pointer or string scan; distinct
  tables check their actual metatable words. A method/type miss leaves before
  issuing the comparison and does not repeat completed instructions.
  On x86-64, a recorded String array load followed by EQ with a string literal
  guards the array/tag at the load then compares its identity word with an
  immediate, with no second tag load or helper. With two fixed String operands
  the comparison itself disappears (grant debit and selected exit remain).
  The corresponding LuaJIT trace of the alternating silver/gold loop has a
  guarded str ALOAD and identity EQ, with no separate generic call. These are
  instruction observations, not a throughput or ARM claim.
  A further cost to reassess is method lookup on repeated comparisons between
  distinct metatable-bearing tables; there is no new cache invalidation scheme.
  Repeated assignments of new method closures also exposed a compiler bug:
  a field path is a name, not a unique function. Compiler proto allocation
  now disambiguates repeated names, without adding work to runtime CALL.

- **Time and numeral arguments on this pass.** Failed integer conversion in
  the civil-time library no longer tries to order a nonnumeric value against
  the two endpoints merely to choose error text. `os.difftime` checks each
  argument once with the shared integer reader and returns a Float, including
  for two small integers. Keep the 32-bit calendar range and exact subtraction
  before float conversion. No executor or JIT change for those library calls.

- **Presentation is independent of concatenation.** PUC 5.5.1
  `lauxlib.c:luaL_tolstring`, `lbaselib.c:luaB_print` and
  `lstrlib.c:str_format,checkformat,addliteral,addquoted` distinguish
  presentation (including a raw `__tostring` lookup) from a literal or an
  operator. LuaJIT `lib_base.c:tostring` and `lj_strfmt.c:lj_strfmt_obj`
  also avoid running CAT to format arbitrary objects. BMSX retains two fixed
  keys per CPU, `__tostring` and `__name`, and adds two boot primitives
  (presentation and scalar literal). No new opcode, frame, continuation,
  per-string cache or save-state field. Existing strings are returned by
  identity. Primitive formatting and identity spelling have bounded sizes;
  a long user-defined type name is joined by ordinary, metered guest code.
  An actual method is called only if present; the first result must be a
  string or a number. The default reference spelling is implementation-specific.
  `print` and `%s` use the same local operation even after reassignment of
  global `tostring`. `%q` rejects references without invoking their methods;
  finite binary32 literals encode the significand and exponent exactly,
  including the sign of zero. Quoting copies ordinary byte runs rather than
  repeatedly copying the whole accumulated prefix. Decimal formatting handles
  ties to even; the width/precision parser consumes at most two digits each,
  not a C printf star argument or unbounded guest integer. A formatting result
  still incurs normal string allocation and collection costs. The 229 decimal
  vectors agree with PUC built with LUA_32BITS. This is not a claim that all
  format conversions are implemented (`%a`, `%A` and `%p` remain open).
  The public fixture also uncovered two LENs redeclaring a JavaScript local
  in one compiled region. Unknown operands keep the type/exit test scoped
  to the operation; a known String now emits only a byte-length read and
  integer result, and a known Table only the metatable guard and length.
  No new guard, type inference pass or interpreter operation.
  Reading the emitted source literal exposed separate firmware/toolchain lexer
  bugs. Both accept physical escaped newlines as one line feed (PUC
  `llex.c:read_string,inclinenumber`; LuaJIT `lj_lex.c:lex_string`). Both now
  keep the correctly rounded Float infinity for an overflowing decimal/hex
  numeral, instead of rejecting an already-valid conversion. Malformed tokens
  still fail. These are lexer costs only, not extra JIT guards.

- **Ordinary concat is not presentation or table joining.** PUC 5.5.1
  `lvm.c:luaV_concat,luaV_finishOp`; LuaJIT `lj_meta.c:lj_meta_cat`,
  `vm_arm.dasc:cont_cat`, `lj_buf.c:lj_buf_str`, `lj_str.c:lj_str_new`.
  Fold the rightmost string/number run in source order into one reusable
  buffer and intern once. An empty neighbour in binary string concat returns
  the original ID. No Lua conversion or formatting of other tags. On a
  nonprimitive pair, look for `__concat` on the left then on the right, or
  fault. Its first result can be any value. Both compilers preserve parentheses:
  `(a .. b) .. f()` must call the first method *before* evaluating `f()`.
  The optimizer may neither drop an unused dynamic concat nor assume it truthy.
  The firmware parser now accepts this same operator in guest `load` chunks.
  No opcode added.

  A method is a real guest call, unlike copying bytes. LuaJIT's continuation
  uses the stack window and immutable bytecode. BLua32 can issue WIDE from
  writable instruction storage, so the existing result-placement words retain
  destination, unread window and instruction width; no enlarged activation or
  private operand bank. LuaJIT's `cont_cat` reads the caller's CAT at PC[-1],
  stores the first result in a consumed slot and re-enters CAT only for a
  remaining prefix. BLua32 delivers it on the **actual method return**, after
  popping the guest callee or switching back from its coroutine. For a binary
  operator this is ordinary single-result placement. For a remaining prefix,
  two scratch words bridge frame unwinding; successive synchronous builtin
  returns iterate rather than nesting host calls. The scratch never lives
  across a grant: no instruction-dispatch poll, save-state field, operand
  text or unfinished primitive. If Lua actually yields inside the method,
  the real call frame keeps its result placement for rewind. Costs to
  reconsider: the metamethod key, lookup and return routing on that slow path.
  The general lack of `__call` on nonfunction call targets is not solved here.

- **Machine decision: price ordinary string primitives by operation, not
  bytes or operand count.** CONCAT/CONCATN and string comparisons use the
  fixed opcode tariff; the byte-string builtins use their builtin tier. No
  midpoint stop, operand budget, partial hash, per-byte debt, GC operand-root
  bank or partially filled string in save states. Copy/compare still touch
  the actual input; scratch is reused and bounded by the maximum representable
  result. Sizing, substring selection and bounds loads remain meaningful:
  the native `string.byte` header load feeds the index test, just as
  `lj_ffrecord.c:recff_string_range` checks the range. Actual method calls,
  faults, independently triggered GC and physical memory operations retain
  their own semantics and costs. Long primitives can now take longer *host*
  time before the next instruction boundary, without buying more guest time.

  On a hit of the old two-piece binary intern key, assembling first may copy
  bytes that the old lookup compared in place. In exchange the pool has a
  single candidate span and one equality check after hash/length, on RAM and
  ROM; only borrowed slices need an allocation root. LuaJIT uses the same
  contiguous-candidate contract, not BLua32's physical addresses or guest
  tariffs. A timeline path probe (`parent .. '/' .. child` plus ordering)
  produced 735 on native-enabled BMSX, LuaJIT and LUA_32BITS PUC. On x86-64
  LuaJIT recorded TOSTR / BUFPUT / BUFSTR and folded the constant prefix.
  BMSX emitted a CONCATN exit to the shared operation; generic ordering made
  a two-argument helper call without spilling/reloading credit. This is
  less bookkeeping, **not** evidence of equivalent trace specialization or
  faster frames. No speed or ARM measurement for this change.

- **Machine decision: no table field miss tariff.** String/integer/dynamic
  field instructions pay their base tariff on a hit, nil, insertion or
  metatable forwarding; actual method calls, allocation and GC remain separate.
  LuaJIT `vm_arm.dasc:BC_TGETS,BC_TSETS` follows a hash chain and checks nil
  for metamethod dispatch, not to bill the miss. `lj_tab.c:lj_tab_getstr` and
  `lj_meta.c:lj_meta_tget,lj_meta_tset` supply the runtime paths;
  `lj_record.c:rec_idx_key,lj_record_idx` record a slot/key and a typed load
  when justified; `lj_opt_mem.c:lj_opt_fwd_hload` forwards matching loads.
  `lj_asm_arm.h:asm_hrefk,asm_ahuvload` lower the surviving slot/key and value
  guards. LuaJIT does not define fantasy-console cycle prices. For BMSX
  lookup no longer returns a second outcome for timing. Without `__newindex`
  the writer owns the only lookup; if a string-key method is possible, only
  the previous tag decides whether the method applies. Native record
  construction charges the SETFIELD base per field, without looking up the
  old value to price the store.

  On the same `record_construction.lua` workload, 32-bit PUC, vendored
  LuaJIT and native-enabled BMSX returned **94455**. LuaJIT's x86-64 trace
  contains TDUP and HREFK/HSTORE for the constructor. BMSX published two
  loop regions (75 guest instructions, 8,446 host code bytes); its field
  fast path still checks the receiver shape and guarded slot key. In the
  compiled C++ slow path, `resolveStringAssignment` branches past the
  hash walk when `newIndexMetatable` returns zero. This removes a look-up
  for billing, not the guards for a correct store. No frame-time comparison.

- **Fixed builtin costs and the BLua32 table-copy extension.** A guest
  builtin already carries its ID. Both executors and the native leaf gate
  now use that ID directly and one shared byte per ID for the tariff.
  Remove the per-CPU descriptor initialization, the duplicated ID, and the
  two per-argument/result price fields (all forty pairs were zero; the test
  was asserting their object shape). See the fixed transport tariff below.
  LuaJIT `lj_ff.h` and `lj_ffrecord.c:recdef_lookup` likewise use an ID to
  select the recorder; LuaJIT does not specify a guest price.

  `table.copy` pays its existing tier of 2, not an additional
  `arrayCapacity + 2 * hashSlots`. There is no second read of the copied
  table's header just to compute that number. The copy itself still
  allocates and copies the backing; internal GC does not add to the guest tariff.
  LuaJIT `lj_tab.c:lj_tab_dup`, `vm_arm.dasc:BC_TDUP`,
  `lj_record.c:BC_TDUP` and `lj_asm.c:asm_tdup` duplicate **templates**;
  they do not specify a public shallow copy. BLua32 copies live entries,
  including table-valued entries and identity keys, *after* allocation
  has had a chance to clear weak entries. Capacity, bucket assignment,
  identical collector work and metatable-cache bytes are not copy results.

  A 64-iteration Lua workload copied a two-field record, wrote a different
  value to the copy and called `string.byte`. BMSX (native enabled, actual
  BIOS bindings), PUC32 and LuaJIT returned 7776. The references were
  supplied a shallow raw-entries copy because neither has this BMSX builtin;
  that comparison checks **values**, not equal implementation cost. The
  BMSX x86-64 native leaf dispatcher indexes the single 40-byte constant
  table, not a mutable per-CPU descriptor. In a statically recognized
  `string.byte` the base tariff is still a compile-time immediate.

- **Table growth is one operation. No new Lua 5.5 interpreter/JIT
  complexity.** A positive offer can retire a resolved store including its
  rehash. No grant, reset, debugger or save-state code needs to represent
  half a tag move, a counted bucket or the pending result of a rehashing
  `rawset`. Size-dependent *host* work still exists: count array tags and
  live hash entries on an actual rehash, initialize the new tags/links and
  reinsert the live mappings. A hash-only insert can thus repartition a
  sparse array; the former algorithm sometimes avoided that scan.

  [Pinned `lj_tab.c`](../third_party/luajit/src/lj_tab.c):
  `lj_tab_newkey` first tries the home and free nodes. Only on exhaustion
  does `rehashtab` call `countarray`, `counthash` and `bestasize`, counting
  the new key as well, then `lj_tab_resize` moves the array tail and live
  hash entries synchronously. BMSX now needs 32 temporary counters only
  while counting (native stack; shared reusable scratch in JS), not a live
  counter in every hash above 64 nodes or another 32 words from 1,024
  nodes. That removes 4 or 132 requested bytes per such backing, and the
  traffic to maintain them on inserts/removals/weak clearing. The first
  BLua32 array slot is key 1. Its nil payload is unspecified: initialize
  its tag, not four extra bytes. The table owner uses the admitted planes;
  history still tracks changed tags, payloads and links.

  **Machine-specific:** the WIDE field reservation is a hint, not a reason
  to fail a write. Try the minimum capacity without recounting. An unchanged
  hash can remain in place when only the array grows; the bounded RAM arena
  need not fit a second copy. Acquire required backing before moving any
  live entries. Like `lj_alloc.c:lj_alloc_realloc`, a moved backing is
  allocated, copied and freed in one call. A real scheduled allocation
  refusal keeps the receiver, operands and issuing PC rooted, **not** a
  resize cursor. Direct recovery, GC barriers/final remark, device
  deadlines and logical/physical admission retain their separate contracts.

  **Generated execution:** `vm_arm.dasc:BC_TSETS` calls the table owner on
  a new key. In `lj_record.c:rec_idx_key,lj_record_idx` an existing entry
  can use a guarded AREF/HREF/HREFK; a new reference can emit NEWREF.
  `lj_opt_mem.c:lj_opt_fwd_hload` accounts for aliasing/rehashed refs.
  `lj_asm.c:asm_newref` prepares a snapshot and calls `lj_tab_newkey` with
  the table and key; it does not compile the rehash loop into each store.
  BMSX similarly retains direct guarded hits and goes through the issuing
  store on an allocating miss (`jit/runtime/dispatch.cpp`). The table
  owner does the count, allocation and reinsertion; the opcode loop no
  longer polls a second pending operation.

  **Update (2026-12-06):** the WIDE reservation and split table slots
  described above are historical. The [returning NEWREF implementation
  and ARM32 comparison](table-newref.md) replace the issuing-store exit on
  a recorded insertion. A missing-key nil assignment does not allocate;
  this needs one value-tag guard only when the compiler cannot prove it.
  Table memory is now charged at the complete TValue/node sizes. The
  following figures describe the earlier tariff change, not this change.

  Same ROM before/after, x86-64 native enabled, 8 warm-ups. For the input
  below, PUC 5.5.1 (`LUA_32BITS`), vendored LuaJIT and BMSX all returned
  **1,441,600**. BMSX debited **224,947 → 148,467 guest cycles**; removing
  storage-work charges changes machine time, not the proof of host speed.
  The four captured BMSX regions occupied **7,526 → 6,725 code bytes**.
  In the sum loop at guest PC `0x4ae0` the latter dump guards the integer
  index and directly loads array extent, element tag and payload; it no
  longer contains the former generic key dispatch at that read. The
  recorded operand/exit shapes differ: this is not 801 bytes of resize
  instructions eliminated from a loop. LuaJIT actually **aborted** the
  traces for these mixed sparse/dense accesses (`LJ_TRERR_NYITMIX`), so
  there is no corresponding completed LuaJIT trace to compare there.

  ```lua
  return function()
    local r = {}
    for i=1,1200 do r[-i]=i; r[i]=i*3 end
    for i=2,1200,2 do r[-i]=nil; r[i]=false end
    for i=1201,1300 do r[i]=7; r[-i]=9 end
    local sum=0
    for i=1,1300 do sum=sum+(r[i] or 0)+(r[-i] or 0) end
    return sum
  end
  ```

  Control: the unchanged [record construction fixture](../tests/benchmarks/luajit_compare/fixtures/record_construction.lua)
  returned **94,455** on all three engines. With the same 8 warm-ups and
  offer on BMSX, its **124,083 guest cycles and 8,446 code bytes did not
  change**. With the fixture's standard 16 warm-ups the pinned LuaJIT dump
  includes fixed-key HREFK stores and a real `NEWREF → call lj_tab_newkey`.
  No wall-time, ARM throughput or game FPS result is inferred.

- **CALL / RET / VARARG / ITERN: one issue price, not a price per slot.**
  No new Lua 5.5 runtime machinery. Keep the actual amount supplied and the
  amount the caller requested: zero results, one nil, discarded results and
  nil padding are observable. The fixed issue prices and the tariff for an
  invoked builtin are BMSX decisions; LuaJIT has no fantasy-console clock.
  No transport debt, cursor or extra return phase. Scope exit, exception
  return and unwind still close live captures, without counting cells for
  billing. Allocation failure and real device waits are distinct; GC uses host time, not guest credit.

  [LuaJIT ARM VM](../third_party/luajit/src/vm_arm.dasc): `BC_CALL[M]`
  sets base/argument extent; `BC_VARG` copies the selected extras and nil-fills
  missing fixed results. `BC_RET` copies results **forward** into the caller,
  trims or pads according to the call site. [Recorder](../third_party/luajit/src/lj_record.c):
  `rec_call_setup, lj_record_call, rec_varg, lj_record_ret` carry the call
  frame and slot references, not a second counter for pricing. PUC 5.5.1
  `ldo.c:moveresults,genmoveresults` likewise use result counts for placement.
  [LuaJIT upvalues](../third_party/luajit/src/lj_func.c): `lj_func_closeuv`
  walks the actual open chain at the leaving stack level. BMSX uses the
  owning frame's thread/slot; the write barrier and the GC's separately
  suspended cursor remain. BMSX keeps two value planes in private RAM and
  admits real stack growth before writing. Its native pending and published
  Lua frames return downward to the CALL slot; a fabricated private result
  base and its reverse-copy loop are not a second calling convention.

  Same inputs on PUC 5.5.1 (`LUA_32BITS`), vendored LuaJIT and BMSX:
  **279040** for a loop forwarding variadic nil/false, missing and discarded
  arguments/results; **1008355** for [actor update calls](../tests/benchmarks/luajit_compare/fixtures/actor_update_calls.lua).
  Before/after on the same ROMs, x86-64 native, 8 warm-ups, 20M-cycle
  offers: **187929 → 174104** and **2034911 → 2030814** guest cycles.
  The shared fixed-call entry shrank **469 → 460 bytes**; the native return
  routine **1114 → 967**. Its two generated return paths no longer save the
  selected width on the host stack and subtract it from credit. Native
  region bytes were 951 → 948 and 21424 → 21424 respectively, separate from
  these shared routines. LuaJIT's 243-byte transport loop trace eliminated
  the calls/slot copies into SSA; BMSX still uses the shared call/return
  paths. These are code sizes and guest tariffs, not host-time or FPS gains.

  Transport comparison input (no BIOS-specific names):

  ```lua
  local function relay(a,b,c,...) return a,b,c,... end
  local function receive(a,b,c,d,e) return a,b or 3,c or 5,d or 7,e or 11 end
  return function()
   local sum = 0
   for i=1,512 do
    local a,b,c,d,e,f = receive(relay(i,nil,4,nil,false))
    local v,x,y,z = relay(i,nil)
    receive(i)
    sum=sum+a+b+c+d+e+v+(x or 1)+(y or 2)+(z or 3)+(f or 1)
   end
   return sum
  end
  ```

- **CLOSURE: share the variable; do not meter its descriptors.** Sharing
  the variable needs no Lua 5.5-specific machinery. In [LuaJIT's `func_finduv`](../third_party/luajit/src/lj_func.c)
  the search retains the link in the descending open-slot chain. A hit returns
  that cell; a miss inserts a new cell at that link. `lj_func_newL_gc`
  uses the parent's existing reference for a non-local capture. See
  [`GCupval` and `GCfuncL`](../third_party/luajit/src/lj_obj.h) and
  [PUC 5.5.1 `luaF_findupval`](https://www.lua.org/source/5.5/lfunc.c.html#luaF_findupval).
  The [ARM VM's `BC_FNEW`](../third_party/luajit/src/vm_arm.dasc) calls the
  constructor; the [recorder](../third_party/luajit/src/lj_record.c) stops at
  FNEW. Captured reads/writes are separate: `rec_upvalue` uses known stack
  slots or emits UREF/ULOAD/USTORE; [`asm_uref`](../third_party/luajit/src/lj_asm_arm.h)
  lowers the open/closed reference and its guard.

  TS and C++ search each local once on the ordinary path, inserting on a miss. On
  the old native runtime, a factory starting with 7 and binding the **same**
  local twice returned **7** after the child wrote 47 through its first
  capture and read its second. The identical BLua32 ROM now returns **47**
  after the factory frame is gone. This tests a shared variable, not cell
  addresses. Native and JS generated closure exits use the same constructor
  as their respective interpreter; neither needs a new guard or continuation.

  **What is actually required?** Success must bind the right shared variables;
  failure need not preserve an unreturned closure. Neither outcome promises
  private cell addresses. Like `lj_func_newL_gc`, both cores now take ordinary
  allocator/GC checks when allocating the closure, search/insert on a local
  miss and put the references straight in the final array. No host scratch
  proportional to the capture count, second copy, ordinary assist per new
  cell, or per-descriptor continuation. Records and descriptors must be
  backed by ROM/RAM; an invalid mapping does not call an MMIO handler.
  [BIOS linker](../machine/bios/compiler/linker.lua) emits actual RAM words
  for [`load`](../machine/bios/compiler/load.lua); it never needed a device
  to describe a lexical variable. Later CALLs keep the binding they captured.
  Instruction fetch already rejects device addresses before the read handler;
  ordinary data loads and stores still reach the device.

  One allocation-policy difference matters here. LuaJIT keeps
  `fn->l.nupvalues` zero until it finishes the loop. [Its allocator](../third_party/luajit/src/lj_gc.c)
  (`lj_mem_newgco`, `lj_mem_realloc`) reports failure without a GC retry
  there. BMSX keeps its fixed-arena policy: do not report OOM
  if reclaiming garbage makes the refused allocation fit. Only on refusal can
  collection run inside the binding loop. Its temporary root is the unfinished
  closure; unused reference slots start empty, as in
  [PUC `luaF_newLclosure`](https://www.lua.org/source/5.5/lfunc.c.html#luaF_newLclosure)
  with [emergency allocation retry](https://www.lua.org/source/5.5/lmem.c.html#tryagain).
  This costs one clear of the final reference array, not a second array.
  The retry and the clear are **not** Lua language requirements. The small
  pressure fixture leaves room for a closure and one cell; a second local
  requires reclaiming an unreachable table. The returned child still reads
  47 through the other binding to the same variable.

  [LuaJIT `gc_traverse_func`](../third_party/luajit/src/lj_gc.c) follows the
  actual upvalue references. BMSX now also marks closure edges directly.
  The thread no longer marks those cells through a private frame chain (see
  below). The inspector's address resolver is not the collector's datapath.

  Same Lua on 32-bit PUC 5.5.1, the pinned LuaJIT and BMSX (TS interpreter,
  generated JS and native-enabled C++): make
  `x=i, y=2`, return sibling functions which add `3,1` to those variables
  and read their sum; sum both results for `i=1..128`. All returned
  **18,048**. Same ROM, x86-64, eight warmups: **29,336 → 28,824 guest
  cycles** (128 × two closures × two descriptors). Both TS executors also
  charged 28,824. The three native regions
  remained **1,905 bytes**. The 134-byte factory region at PC `0x4a00`
  stores the two locals and jumps through exits for construction; the list
  search and allocation live in the runtime, not in generated assembly.
  LuaJIT's trace dump actually stops at FNEW here; the child's 155-byte
  trace uses closed-upvalue guards and loads/stores. This is a tariff change
  and less search work on a miss, not a measured host or game speedup.

- **No guest clock for the collector.** This is a BMSX clock decision, not a
  change to Lua. Allocation, an unsuccessful store and a caught OOM pay the
  issuing guest instruction(s), regardless of the GC's internal work. No
  cycles per scanned word, no sizing an assist to the leftover guest grant,
  no sum of full-collection work for an instruction to deduct. Host
  maintenance of a parked operation still leaves clocks stopped until the
  operation retires. Strong/weak reachability and real resource failure are
  observable; raw heap addresses, phase and the timing of weak clearing are
  not a guest API. The collector stores a phase byte, as in
  [`gc_onestep`](../third_party/luajit/src/lj_gc.c), not a device selector:
  no mask/table lookup in the host or AND-by-7 in the generated global barrier.

  Comparison at 16,384 iterations of the sibling-closure factory above,
  same O3 ROM, native x86-64, 20,000,000 offered, eight warmups. 32-bit
  PUC 5.5.1, the pinned LuaJIT, both TS executors and native returned
  **268,648,448**. The pre-change native warmups varied from **3,687,267 to
  4,054,488** guest cycles and the measured invocation cost **4,054,506**;
  now every native invocation costs **3,686,424** (both TS executors agree).
  The 134/480/1,291-byte native regions still total **1,905 bytes**. The
  factory region still stores locals and jumps through runtime exits;
  LuaJIT aborts recording at FNEW here. In the host binary the ordinary
  constructor no longer calls the mapped data bus or grows a vector. A new
  cell still takes a logical limit check and an actual arena allocation;
  only its cold refusal branch calls the collector. No host-time, FPS or
  ARM32 speedup is inferred.

- **A closure owns its variable, not its coroutine.** A suspended coroutine
  yields two closures over the same local table. If the coroutine is then
  reachable only through a weak value, both closures must still see and
  replace that table, without keeping the coroutine or unrelated locals
  alive. With a host-forced collection the same ROM faulted on the old native
  core; its marker followed the open cell straight back to the thread. The fixed cores, pinned LuaJIT and 32-bit
  PUC 5.5.1 all return true (the reference runs replace the host stop with
  `collectgarbage("collect")`). A second test writes a new table through the
  open variable during marking. Omitting only its atomic reread makes the
  guest return false. Neither test prescribes when a cart gets a collection.

  [LuaJIT `func_finduv` / `lj_func_closeuv`](../third_party/luajit/src/lj_func.c)
  use one descending list of stack slots per thread, reuse a matching cell
  (even if dead but not yet swept), and close only the prefix leaving scope.
  [`gc_mark`, `gc_mark_uv`, `gc_sweep`](../third_party/luajit/src/lj_gc.c)
  mark the referenced value, reread marked open values at atomic, and sweep
  a thread's open chain. [`lj_state_freethread`](../third_party/luajit/src/lj_state.c)
  closes surviving cells before releasing its stack. There is no strong
  reverse edge from the captured variable to the thread.

  BMSX also orders open cells by their position in the thread. They now
  point directly to the live value; stack resize updates those references
  (see [direct capture locations](#direct-capture-locations-in-both-interpreters)).
  Tracing a reachable thread uses the head (highest slot)
  and its current top, not a walk/mark of every frame's open list. For the
  final reread we follow [PUC `remarkupvals`](https://www.lua.org/source/5.5/lgc.c.html#remarkupvals)
  and [`newupval` / `luaF_unlinkupval`](https://www.lua.org/source/5.5/lfunc.c.html#newupval):
  a weak list of threads with open cells, and a link back to each cell's
  incoming list word. A reachable thread's stack is already revisited.
  Why not copy LuaJIT's global doubly-linked list of all open cells and its
  full inner sweep per thread? Here a large open set must not make one host
  sweep step unbounded. The existing newest-first object list visits each
  cell before the older owner stack can be released. It can unlink a dead
  cell, or close a surviving one of a dead thread, in constant work per
  cell. Only a refused new-cell allocation can collect inside the lookup;
  on that path only, find the insertion point again, since either neighbour
  may have been collected. No resume point in guest code and no guest tariff.

  Cost: frame control **56 → 52 bytes**. The thread uses two formerly unused
  words in its existing 80 bytes; the incoming link uses an unused prefix
  word, not a bigger cell. There is one collector list head and two saved
  words for its bounded atomic traversal, in place of two per-frame-scan
  cursor words. Closing a cell no longer clears its unused owner/next words.
  There is no new barrier on ordinary register or open-upvalue writes.

  **Previous checkpoint: implicit return (superseded below).** The first
  successful local binding set a bit in the defining frame. This let a
  noncapturing fixed callee return without closing an argument slot borrowed
  from its caller. The test read 22 through the borrower, then 41 after the
  caller changed its still-open variable. That result matters; the frame bit
  and an implicit close at ordinary RET do not.

  Same 16,384-iteration comparison as above: **268,648,448** on all five
  engines, still **3,686,424** BMSX guest cycles, same three native regions
  (**1,905 bytes**). In the shared x86-64 return routine the already-loaded
  completion flags also select the capture exit (mask `0x41`); the separate
  frame-head load and branch disappeared, **967 → 957 bytes**. Closure
  creation still calls the runtime and pays for the actual list search and
  insertion; no new native upvalue access guards. No host speed, FPS, or
  ARM32 result is inferred.

### Closing at the lexical exit, not at every return

- [Pinned LuaJIT `lj_parse.c`](../third_party/luajit/src/lj_parse.c):
  `fscope_uvmark` marks the defining block; `fscope_end` and `gola_close`
  close the exiting prefix, including jumps out of nested scopes.
  `parse_return` and `fs_fixup_ret` place UCLO before returns, including
  earlier returns reachable by a backwards jump. In [`vm_arm.dasc`](../third_party/luajit/src/vm_arm.dasc)
  BC_UCLO checks the thread head before calling [`lj_func_closeuv`](../third_party/luajit/src/lj_func.c);
  ordinary BC_RET does not. [PUC 5.5 `luaK_finish`](https://www.lua.org/source/5.5/lcode.c.html#luaK_finish)
  instead marks the return instruction when a close is needed. It is the
  observable lifetime that Lua specifies, not either opcode choice.
- The closing jump is now `UCLO A`, closing slots from `A` including
  register zero. Both source compilers use it. The ROM compiler selects
  returns after optimization from emitted child descriptors, including
  indirect RAM closures; it patches old return sites without moving branch
  targets. The BIOS binder marks each captured scope (including a numeric
  loop variable), and the emitter puts the close on the outgoing branch
  whenever possible. Return expressions are evaluated before closing.
  `CLOSURE` no longer reads/sets a per-frame capture bit. The TS and C++
  interpreters, native runtime and shared return gate have no capture test
  on bare RET. Exceptional unwind still closes once at the discarded stack
  boundary, as in [`unwindstack`](../third_party/luajit/src/lj_err.c);
  RFE, reset and explicit coroutine close also release real captures.
- A real BIOS `load` bug: two counted-loop closures returned **320, 320**
  instead of **110, 220**; both still read the final counter and body local.
  [The same Lua source](../tests/fixtures/lua_capture_exits.lua) also tests
  nested break scope and a subsequent write to a still-open outer variable:
  ROM, RAM-compiled code, pinned LuaJIT and 32-bit PUC 5.5.1 give
  **110, 220, 3, 23**. No private addresses or grant endpoint in the oracle.
- **Why any extra Hot Resume work?** LuaJIT's [`snap_usedef` and `snap_useuv`](../third_party/luajit/src/lj_snap.c)
  preserve actual open slots and slots used by child prototypes. LuaJIT
  does not replace the source under an existing activation. In Studio,
  deleting the last reader, returning, reusing the stack and restoring the
  reader produced **100 instead of 41**. Only when compiling a revision,
  mapped former captures count as externally observable in their defining
  scope: keep their stores and physical slots and emit the close even with
  no new CLOSURE. No guest-side flag or versioned ABI. During native image
  installation/restore, one descending pass over the stack and open cells
  retains a live prefix in every window it intersects. A borrower does not
  consume its caller's cell. The three-word cursor allocates nothing; for
  intersecting windows it may keep some extra slots below the upper bound.
  The native regression loses a **real last write** if each open cell is
  assigned exclusively to the innermost frame. Ordinary debugger writes
  still do not flush immutable specializations. On actual stack shrink the
  collector respects the same highest open slot it already marks: raw
  instructions can return without issuing a close, but live storage must not
  point outside its backing. No private bus interface is implied.
- **Cost, not a speed claim.** The same 16,384-factory source returns
  **268,648,448** on the two TS modes, native x86-64, pinned LuaJIT and
  32-bit PUC 5.5.1. BMSX guest debit **3,686,424 → 3,719,192**: exactly
  16,384 additional two-cycle JMPs. At O3 the three native regions total
  **1,905 → 1,953 bytes**. The reader (480) and writer (1,291) do not grow;
  the factory grows **134 → 182**. The closing jump exits to the interpreter:
  the emitted factory tail now publishes its register top and dispatch/credit
  exit rather than going directly to the return terminal. The shared x86-64
  return gate stays **957 bytes**; the flags test now selects completion
  only (`0x01` instead of `0x41`). [LuaJIT's recorder](../third_party/luajit/src/lj_record.c)
  also stops at FNEW/UCLO, not at an invented mid-operation checkpoint.
  No wall-time, ARM32, or game-FPS result from this comparison.

**Why constants in firmware-created closures?** In LuaJIT `GCproto.k`
owns constants, [`gc_traverse_proto`](../third_party/luajit/src/lj_gc.c)
marks them, and KSTR/KNUM read them directly. Literals are not lexical
upvalues. BMSX ROM instructions address their execution image's constant
bank. BIOS `load` instead owns executable RAM via an arena whose weak keys
are the per-chunk constant tables; retaining that table keeps the chunk's
code alive. A child now inherits the **same** pool cell instead of opening
a new one for the pool and for each transitive literal. Each function reads
only its own constants; the compiler no longer propagates and sorts descendant
constant sets. No new CPU instruction, root registry or compatibility path.

For the four successive calls in
`return function(v) return function() return function() return v,'needle',3.25 end end end`,
comparing the two firmware emitters **both with explicit closes**, closure
descriptor entries **15 → 6**, executable bytes **132 → 92**, and TS
interpreter/generated-JS guest cycles **177 → 149**. The last call alone
costs **29 → 42**: a pool GETUP and two GETI reads replace two direct
literal GETUPs. No claim that all leaf calls improve. The guest case drops
all but the grandchild, collects from the host, then calls it and gets
`41, "needle", 3.25`.

## Numeric for: syntax at compile time, numeric conversion only at entry

Both the ROM compiler and BIOS `load` emit `FORPREP A,exit` and
`FORLOOP A,body` from the numeric-for syntax, not from an optimization
of an ADD/JMP pattern. `A..A+2` hold index, limit and step. Lua 5.5's
read-only control variable can be the index itself: a captured iteration
is closed **before** its slot advances. The old bytecode pattern recognizers
in the optimizer and the native array-range planner are gone. The generic
for's first binding is also read-only; its other bindings are not.

- **Reference.** LuaJIT `lj_parse.c:parse_for_num` emits FORI/FORL;
  `lj_meta.c:lj_meta_for` uses `lj_strscan.h:lj_strscan_numberobj` for coercion,
  not in each FORL. `vm_arm.dasc:BC_IFORL` adds and checks overflow;
  `lj_record.c:rec_for_iter,rec_for_loop,rec_for_check` reads known slots
  and guards type/direction. The 5.5 semantics come from PUC
  `lvm.c:forprep,forlimit,floatforloop`, not from LuaJIT's acceptance of a
  zero step. 32-bit PUC runs the same integer-endpoint, fractional-bound,
  conversion, zero-step and capture cases as BMSX.
- **Cost of 5.5.** Setup distinguishes integer start/step from float mode,
  converts or clips the limit, and rejects zero. Neither executor calls
  global `tonumber`. Only actual string operands reach the shared numeral
  scanner; source literals are read during compilation. BLua32 must round
  decimal and hexadecimal strings to **binary32**, not via an already
  rounded binary64. Native conversion reads the original ROM/RAM bytes
  with `from_chars(float)`; TS scans the lexer string or the guest byte
  range in place. Like `lj_strscan.c:strscan_dec`, it bounds significant
  digits and retains a sticky tail; even a very long string does not require
  a second guest-sized token. Integer strings take the word path without
  building a significand. This replaces the separate firmware decimal
  parser. There is no per-byte tariff, resumable scan or saved loop object.
- **Generated execution.** FORPREP runs once in the interpreter. The JS
  compiler emits the normalized integer/float latch; the native recorder
  specializes it to the observed type and direction. An invariant step
  checked on the first lap needs no direction test on the steady lap.
  Integer overflow ends the loop; a generic wrapping BLua32 ADD still wraps.
  Cortex-A7 Thumb-2 cross-disassembly of the C++ integer latch shows
  ADDS/BVS rather than a two-word addition and signed 64-bit comparison.
  Native array range checks use the induction slots plus an SSA proof,
  not sampled physical layout or an assumed step on reentry.
- **Encoding.** Opcode 54/55 are now the loop pair, at fixed base prices
  4/2. GETGL/SETGL use bit 19 of Bx for the BIOS bank; the linker relocates
  the ordinal in its own namespace, and the decoder resolves it before
  execution. No new name lookup, merged banks or compatibility decoder.
  K0/K1, NOT/BNOT and POW are unchanged.
- **Measured scope.** Fixed no-argument `luajit_compare` fixtures, O3,
  x86-64 Release, 8 warmups, checksum 1059840 on both engines. Against
  the preceding ISA, BMSX guest cycles were 10268 → 8224 (`scalar_loop`)
  and 86078 → 84034 (`field_loop`); emitted native region bytes were
  646 → 622 and 1173 → 1176 respectively. The field trace grew slightly.
  These are guest charges and code sizes, **not** host time or Mini FPS.
  The pinned LuaJIT traces were 150 and 332 bytes. Its scalar latch uses
  immediate 1 and 512 (`find_kinit,fori_arg`); at 93637f925 BMSX still
  used carried operands and an overflow branch, plus grant/exit publication
  and register shuffles. The compiler knowing this is a numeric loop is
  not proof that every dynamic step or limit is a literal. Propagating
  actual constant initializers into native traces is addressed below.

### Numeric loop literals in the native trace

LuaJIT [`find_kinit`, `fori_arg`, `rec_for_check`, `rec_for_loop`](../third_party/luajit/src/lj_record.c)
looks for the **producer** of a loop control before FORI. It uses a literal
when established, not the value of an arbitrary argument on its hot call.
It guards dynamic direction and can check the limit plus step once instead
of guarding overflow on every addition. Its
[`lj_opt_narrow_forl`](../third_party/luajit/src/lj_opt_narrow.c) chooses
integer IR only if the sampled inputs are integral and that endpoint fits;
[`asm_add` and `asm_comp`](../third_party/luajit/src/lj_asm_arm.h) lower the
resulting integer IR. The recording-time sample selects the strategy, not
the correctness of the generated code on a later invocation.

- BMSX's recorder walks back from the matching FORPREP through already
  decoded ROM instruction heads (including WIDE), ending at the index
  producer, a control boundary, or the existing 64-instruction source bound.
  It does not fetch another page or build a map of the function. K0/K1,
  KSMI and an integer LOADK can nominate the last writer; MOV, arguments,
  numeric strings and nonliteral expressions do not become constants by
  sampling them. Float addition and comparison keep floating-register inputs.
- **BMSX difference and cost:** a published frame permits an actual
  `SetFrameRegister` between grants. Even a literal store in immutable ROM
  does not prove that the stopped frame still contains it. Instead of
  scanning the entire preceding prototype for jumps and assuming unchanged
  slots, the first lap checks each nominated word. Step equality replaces
  the direction test. This also covers a branch bypassing the initializer.
  A miss resumes at FORLOOP without reissuing earlier effects. Only the
  private backedge can reuse the proof, and only if both laps' SSA names
  agree on the induction and invariant operands. Removed inputs no longer
  consume loop registers. There is no new guest-visible state or tariff.
- **Overflow:** the first advancing index is still checked. Once it is
  within the directional limit, a representable `limit + step` proves
  the following additions safe. Two literals fold this check; one leaves
  at most a comparison; two dynamic inputs use a checked sum on the first
  taken edge. If the recorded endpoint could overflow, retain the checked
  add in the loop. Never change a Lua integer into a float to avoid a guard.

Matched O3 source from `tests/benchmarks/luajit_compare`, eight warmups,
one measured invocation, checksum 1059840 for **each** engine and fixture.
On x86-64 Release, comparing **93637f925 → this change**:

| Fixture | BMSX emitted bytes | x86 instructions on one continuing steady lap¹ | BLua32 cycles (both) |
|---|---:|---:|---:|
| scalar_loop | 622 → 561 | 26 → 11 | 8,224 |
| field_loop | 1,176 → 1,126 | 31 → 21 | 84,034 |

¹ Disassembly from loop head through its ordinary backedge, no side exit.
The scalar loop uses an increment by 1, comparison with immediate 512 and
no per-lap overflow branch. The rest of the reduction is register traffic:
constant controls need no carried registers and the latch no longer reserves
all four scratch words. These are not elapsed times.

The ARM32 comparison harness (QEMU Cortex-A7 + counting plugin) executed
the current BMSX Thumb-2 and pinned LuaJIT A32 code. Each gave one valid
measurement envelope with no compilation or eviction. For the entire call:

| Fixture | ARM instructions, BMSX / LuaJIT | Data reads, BMSX / LuaJIT | Data writes, BMSX / LuaJIT |
|---|---:|---:|---:|
| scalar_loop | 8,406 / 9,209 | 978 / 651 | 536 / 387 |
| field_loop | 14,980 / 11,260 | 1,668 / 1,174 | 2,626 / 2,421 |

Both BMSX loops executed the immediate increment and `cmp.w …, #512` 511
times in their private lap, with no BVS there. The first lap still checks
overflow and BMSX still accounts for the guest grant. The scalar call
executes fewer instructions but more memory transactions than LuaJIT;
field access still costs more in all three counts. This ARM comparison
is between engines **after** the change, not an ARM before/after or a Mini
frame-time measurement.

## Open results in constructors and assignments

This is not a new Lua 5.5 cost. LuaJIT and [Lua 5.5 §3.4.9 and §3.4.12](https://www.lua.org/manual/5.5/manual.html#3.4.9)
agree: only an unparenthesized final list expression expands. Thus `{0,f()}`
needs a destination for an **open** tuple; `local a,b=f()` requests a
**fixed** pair from CALL. Neither requires packing values into an intermediate
table or asking the guest how many values a call returned.

- **Compiler.** LuaJIT `src/lj_parse.c:expr_table` changes the last list
  store to TSETM. `assign_adjust` requests the needed results or pads with
  nil; `assign_hazard` protects a borrowed index/table when a later LHS will
  overwrite it. The ROM and BIOS compilers now use SETLIST for the open case
  (ordinary SETI still suffices for one value). BIOS `load` resolves list
  arity and conflicting destinations while compiling, not while executing;
  return and call arguments consume the same open producer. No new frame,
  continuation or checkpoint field. No new assignment opcode.
- **Interpreter.** LuaJIT `src/vm_arm.dasc:BC_TSETM` consumes MULTRES,
  copies the actual stack slots, calls `lj_tab_reasize` only if capacity
  is insufficient, and applies one table barrier, not one per slot. BMSX
  SETLIST uses the already published register top and the immediate start
  offset; the table precedes the tuple on the stack. It grows the array
  once to the required end (preserving prior hash entries), then copies
  the two contiguous planes (4-byte payload and 1-byte tag) with their
  existing history notifications. A zero-result suffix writes nothing.
  One fixed SETI-class issue charge (8); no length scan, per-slot guest
  debit, suspended half-store, or second pass to find nils. An actual
  table allocation may collect. The raw instruction also handles a
  non-table receiver as an operand fault: unlike LuaJIT's trusted emitted
  bytecode, a cart can fetch its own RAM instructions. There is still one
  six-bit ISA: KBOOL with an immediate replaces KFALSE/KTRUE and both
  JITs resolve that literal before execution. No old decoder.
- **Library.** LuaJIT `src/lib_table.c:table_pack` (LJ_52) sizes the array
  from the call frame, stores the count at its captured `"n"` key and
  copies arguments straight into the new table. BMSX uses the same inputs
  and its existing builtin argument view (also for metamethod calls).
  There is one permanently rooted key and one builtin entry. No call to
  global `select`, no repeated forwarding of the suffix, no lookup or
  barrier per array element. This builtin implements **table.pack**, not
  table constructor syntax. Ordinary constructors add no `n` field.
- **Actual ARM32 code and remaining cost.** With the repository Cortex-A7
  comparison harness, `local function collect(...) return {0,...} end`,
  called for `i=1,120` with `i,i+1,i+2` and summing keys 2,3,4, returned
  **22140** on both engines. BMSX's linked body is NEWT, SETI, open VARARG,
  SETLIST, RET; LuaJIT emits TDUP, VARG, TSETM, RET1. BMSX emitted one
  270-byte Thumb-2 region (five source instructions). Its entry checks frame
  extent and credit and dispatches allocation; prefix SETI has table tag
  and capacity checks. The open suffix uses a published native terminal and
  the shared CPU copier, not a series of inlined native stores. LuaJIT's
  `src/lj_record.c:rec_tsetm` records each observed slot via `lj_record_idx`;
  this recording contains ASTORE for key 2 and NEWREF/HSTORE for keys 3/4,
  with calls to `lj_tab_dup` and `lj_tab_newkey` in the generated code.
  Growth/rewind explains the BMSX slow path, **not** a requirement to
  dispatch when arity and capacity can be proved on a trace. That remains
  JIT work. With eight warmups BMSX installed no new regions during the
  measured call, LuaJIT compiled eleven new traces (89 → 100). Those
  instruction counts are not a steady-state speed comparison.

## Nil ranges and table iteration

**Removed contract, not extra Lua 5.5 complexity.** A missing assignment
value is nil; [`next(t, nil)`](https://www.lua.org/manual/5.5/manual.html#pdf-next)
starts the traversal. Neither needs a payload in a nil. `LOADNIL` already
exists. Its only guest charge is issue (2), even for an empty range. The
host compiler now emits the missing local suffix as one range after the RHS
is evaluated; a final call that supplies multiple results still supplies
them. The guest compiler already emitted a range for fixed padding.

- **Compiler and interpreter.** LuaJIT's `lj_parse.c:assign_adjust,bcemit_nil`
  initializes a missing range; the latter also merges adjacent nil loads
  when there is no intervening branch target. BMSX emits the known suffix
  within the declaration, without a peephole across control flow.
  `vm_arm.dasc:BC_KPRI,BC_KNIL` writes only the primitive tag. BMSX clears
  a contiguous byte-tag range, including for stack padding. The payload is
  unspecified: no zeroing, scanning for a prior reference, or GC barrier for
  losing it. A known nil in a JS resident needs no reload of either plane.
  Stack growth preserves exact existing values; history still records the
  actual tag writes and any copied payloads.
- **Trace and recovery.** `lj_record.c:BC_KNIL` defines `TREF_NIL` in the
  trace slots and `lj_snap.c:snap_restoreval` restores primitive tags.
  BMSX's native register cache drops killed definitions, preserves live
  copies outside the range, and represents the new values by tag recipes
  alone. Wide BLua32 windows can exceed LuaJIT's whole-trace slot bound
  (`lj_def.h:LJ_MAX_JSLOTS`). One raw instruction must not expand into
  thousands of snapshot definitions: up to an ordinary block's number of
  single-slot literals are virtual, then one fixed-size byte-store loop
  writes the tag range. Neither representation changes the grant contract.
- **Iterator.** `lj_obj.h:LJ_KEYINDEX` is a private lightuserdata marker;
  ARM `BC_ISNEXT` verifies builtin identity, table, and initial nil, then
  seeds the scanner with zero. `BC_ITERN` consumes the cursor;
  `lj_record.c:rec_isnext,rec_itern` and `lj_snap.c:lj_snap_restore`
  transport its marked index. BMSX first distinguished a fresh nil from its
  private non-GC cursor in the existing control slot. No new frame field,
  allocation, opcode, or rewind data. The ordinary-call path remains for
  other iterators and guest starting keys. That first version checked the
  function again on every lap. The [entry change below](#generic-for-admit-next-at-loop-entry)
  removes this check without rewriting ROM.

ARM comparison fixture (same source, O3 BMSX, eight warmups, one counted
call under Cortex-A7 QEMU; checksum **49230** on both engines and PUC 5.5):

```lua
return function()
  local sum = 0
  for i = 1, 180 do
    local a,b,c,d,e,f
    if i % 2 == 0 then a,b,c,d,e,f = i,i,i,i,i,i end
    if a then sum = sum + a+b+c+d+e+f else sum = sum+1 end
  end
  return sum
end
```

| Measured invocation | BMSX before (`eba2faea7`) | BMSX after | Pinned LuaJIT |
|---|---:|---:|---:|
| Guest cycles | 12,448 | 10,648 | — |
| QEMU ARM instruction visits, whole marked call | 13,681 | 13,670 | 5,190 |
| Data reads / writes, whole marked call | 2,763 / 1,491 | 2,779 / 1,496 | 774 / 809 |

The compiled loop has one `LOADNIL r4,6` instead of six `KNIL`s. Both
BMSX captures use 734 bytes of region code and execute **8,640** instructions
inside the generated regions; neither emits six zero stores on the hot lap.
In LuaJIT the nils are visible in exit snapshots rather than in the ARM loop.
One independent cost in this fixture is arithmetic: LuaJIT folds `i % 2` to
integer `BAND`/`tst`. BMSX's captured Thumb entry packs operands on the
stack, calls `numericKernel<MOD>` and reloads the result. The call executes
90 times (2,610 instructions inside that leaf, excluding caller setup).
This is not a cost of nil or evidence that another opcode is needed. The
read/write counts went up slightly for the whole BMSX invocation. None of
these figures is a Mini frame-time claim or an acceptance threshold.

## Calls: a written parameter is not a minimum argument count

Lua 5.5 §3.4.11 adjusts actuals at function entry. The pinned LuaJIT
`lj_parse.c:parse_args` emits CALL/CALLM from the argument expressions;
`vm_arm.dasc:BC_IFUNCF/BC_IFUNCV` fills absent fixed parameters with nil.
`lj_record.c:rec_func_setup/rec_func_vararg` does the same with nil IR refs
and retains the actual excess arguments for varargs. None examines the
function body to decide if the caller is allowed to omit an argument.

**Removed cost, not new runtime complexity.** BMSX already performs that
adjustment in the CPU, and when inlining. The ROM compiler and Studio were
rejecting calls before they could reach it. Removed the body walks,
forwarding graph/SCC and signature caches used to infer a minimum. Signature
help reads the same written headers as hover, retaining the implicit receiver,
varargs and multiple possible definitions. Builtin parameter descriptions are
hints, not proof about a mutable callee or the size of an open argument list.
A builtin that requires an actual argument still reports its own error at
execution, inside `pcall` if protected. BLua32 compiler intrinsics keep their
own operand requirements. No interpreter, JIT, CALL tariff or ABI change.

## Metatables: a boot binding is not a second setter

`base.lua` installs the actual get/set builtin values in the ordinary global
bank. Neither is a Lua wrapper. The public bindings remain replaceable; a
second copy of either algorithm in firmware is not required. The TS dispatcher
now handles both directly, like C++. The setter checks the two guest arguments
and the **old** metatable's raw `__metatable` field before changing the link.
With no old metatable there is no field probe. A non-nil protection value,
even false, prevents a write. The storage owner writes the link once and
owns its GC barrier. There is no guest tariff per probe or GC step.

Pinned LuaJIT [ARM fast function](../third_party/luajit/src/vm_arm.dasc)
(`.ffunc_2 setmetatable`) stores the pointer directly for a first table
metatable, applying a barrier when needed.
[`lib_base.c:setmetatable`](../third_party/luajit/src/lib_base.c) handles
the other cases; those are not two sequential calls for a successful fast
case. [`lj_ffrecord.c:recff_setmetatable`](../third_party/luajit/src/lj_ffrecord.c)
records the protection guard, `IRFL_TAB_META` store and the applicable
table barrier. There is no requirement to run a host builtin on every lap.

**Actual ARM32 example, not a threshold.** With fresh tables `t, mt`, repeat
`if setmetatable(t,mt)==t and getmetatable(t)==mt then n=n+1 end;
setmetatable(t,nil)` forty times. Eight warmups, then both engines returned
40 under QEMU Cortex-A7 (ordinary BIOS boot for BMSX). In the BLua32 listing
the BIOS does GETGL(sys builtin)/SETGL(public slot) once; the application
has one CALL per source call, not a BIOS CALL followed by a builtin CALL.
The BMSX generated entry's first terminal is the setter CALL. Its Thumb
body contains call/exit machinery, not a specialized table-meta store.
LuaJIT guards both function identities and the metatable assumptions in the
trace preamble; the captured ARM loop contains the two pointer stores and
no slow-path call on a successful lap. That is a real JIT difference, not
evidence of a second BMSX implementation running. No timing/speedup claim.

### `pairs`: four results are observable; closing a scope is a different operation

[Lua 5.5 pairs](https://www.lua.org/manual/5.5/manual.html#pdf-pairs) and
PUC `lbaselib.c:luaB_pairs`/`lauxlib.c:luaL_getmetafield` inspect the
actual metatable, not the public protection token or an inherited field.
Without a hook they use the original next function, the argument and two
nils. With a hook the call takes the subject alone and adjusts to **four**
results. A shared probe with a replaced global next and a protected table
reports four results on PUC 5.5.1 versus three on the pinned LuaJIT. In the
latter `lib_base.c:ffh_pairs` uses its captured next; metamethod support is
conditional on the Lua 5.2/FFI configuration, and the hook path tailcalls.
Those older result rules are not our language contract.

**Actual cost.** The pairs fast function produces four results, not three.
A table with a metatable transfers to the BIOS for the private raw probe and
four-result adjustment. The ordinary path has no BIOS frame. Lua 5.5 ipairs
does not call __ipairs but its iterator can call __index; min/max can call
__lt and must keep the original winning value, even across mixed numeric
types. For these four possibly resumable operations FFH_TAILCALL selects
a BIOS function in the first four system slots, in Min..IPairsAux order.
Their Lua frames handle yields and adjustment, without new continuation
types. These are firmware bindings, not four new guest-visible globals.

### Generic for: pay for the fourth value at scope entry and exit, not per lap

**What changed.** The ROM compiler and BIOS `load` adjust the expression list
once, including side effects of discarded expressions. Iterator, state and
control still run the loop. The [fourth result](https://www.lua.org/manual/5.5/manual.html#3.3.5)
belongs to the enclosing scope, not the scope of each iteration's variables.
If no fourth result is possible, or it is literally nil/false, the compiler
emits no registration. An open call such as `pairs(t)` may return a genuine
resource; it cannot be specialized by the name of the function.

**Reference.** In [the pin's parser](../third_party/luajit/src/lj_parse.c)
`parse_for_iter` adjusts to **three** results; `ISNEXT` admits a predicted
next iterator and falls back on a mismatch. In
[`rec_itern`](../third_party/luajit/src/lj_record.c) the recorder carries
the table and private key-index through the trace. `BC_UCLO` in
[`vm_arm.dasc`](../third_party/luajit/src/vm_arm.dasc) and
[`lj_func_closeuv`](../third_party/luajit/src/lj_func.c) close **upvalues**,
not resources. The same empty loop with a fourth table whose `__close`
increments a counter gives **0** on the pin and **1** on PUC 5.5.1.
The latter's [`forlist`](https://github.com/lua/lua/blob/v5.5.1/lparser.c),
[`OP_TFORPREP`](https://github.com/lua/lua/blob/v5.5.1/lvm.c) and
[`luaF_newtbcupval`, `luaF_close`, `prepcallclosemth`](https://github.com/lua/lua/blob/v5.5.1/lfunc.c)
register a real value, pop it before calling the live method, and supply an
error argument only when unwinding an error. BMSX follows that lifetime.

**Actual interpreter/JIT cost.**
- The fourth value costs no instruction of its own: `ISNEXT` (one-cycle
  issue), which starts every generic for, tests its tag (see
  [the forlist layout](#generic-for-lua-55-forlist-layout-itern-is-call)).
  Nil/false require only their tag: no metafield lookup, heap reservation or
  continuation. A real resource costs an entry lookup and one **20-byte**
  live entry in the thread's existing protected-control block (capacity grows
  geometrically). It records the value, owning activation and lexical slot.
  PUC has an intrusive link in stack values; BLua32 has separate packed
  tag/word planes and writable debugger slots. This keeps private control
  links out of those slots and does not widen all values or frame headers.
  Two event names are rooted by the machine: `__close` and `__call`.
- Ordinary `ITERN`, iterator calls and plain returns acquire **no per-lap
  resource test**. Scope exits use the existing closing jump. A jump that
  already closes captured locals now also checks the protected stack, even
  on a loop backedge that closes a captured iteration variable. A real exit
  looks up the current `__close`; the last normal call returns directly to
  the jump target. Only further closes, unwinding or coroutine reset need
  a return continuation. Synchronous builtin closes drain iteratively.
  These are real guest calls, not resumptions of work split to fit a grant.
  Protected returns can handle those continuations; ordinary RET is unchanged.
- Both generated backends leave registration of a real/dynamic value to the
  interpreter. Static absence needs no exit for registration. Replacing the
  redundant scalar `KNIL` encoding freed the opcode: `LOADNIL r,1` is a
  literal in native IR; JS can keep its tag in a register.
- The [5.5 close rules](https://www.lua.org/manual/5.5/manual.html#3.3.8)
  apply also on error and on closing a suspended/failed coroutine. Keep the
  error and pending calls in the thread so a Lua handler can yield where
  allowed, and rewinding does not redo effects. `xpcall` runs the message
  handler **before** those calls. A direct Lua body now keeps the handler
  on the value stack, like LuaJIT's `ff_xpcall`. There is no separate
  20-byte record for that body. Running the error handler does need one:
  it tracks recursive failure and prevents yielding inside the handler.
  The unwinder finds the nearest protected link or runtime catch and a
  suspended closer retains the catch slot across stack moves. A failing
  closer can replace the error. A plain yield from the body does not close
  it. `coroutine.close` runs handlers on the original thread, non-yieldably.
- Both the iterator and the event may be callable tables. LuaJIT
  [`lj_meta_call`](../third_party/luajit/src/lj_meta.c) prepends the receiver
  and requires the event to be a function. PUC [`tryfuncTM`](https://github.com/lua/lua/blob/v5.5.1/ldo.c)
  also allows chained calls. BMSX can borrow the existing contiguous
  `[callee,args...]` for an ordinary single event; detached or chained calls
  place the receiver prefix once. Closures and builtins retain their direct
  call paths. This does not add general per-type metatables or source
  `local x <close>` declarations.

**Measured separately from the semantic change.** Cortex-A7 QEMU,
[ARM comparison harness](../tests/benchmarks/luajit_compare/README.md),
compile the source with `compileTableIterationTest(source, 3)` for the
actual BIOS `next`, eight warmups, one complete measured call, no compilation
inside either envelope:

```lua
local t = {}
for i=1,128 do t[i]=i end
return function()
  local sum=0
  for k,v in next,t do sum=sum+v end
  return sum
end
```

| Warm invocation (checksum 8256) | Executed ARM instructions | Memory reads | Memory writes |
|---|---:|---:|---:|
| BMSX native Thumb-2 | 11,628 | 3,348 | 1,783 |
| Pinned LuaJIT A32 | 5,839 | 1,576 | 763 |

The measured BMSX function contains **no TBC or closing JMP**. In the 586-byte
native region the iterator's tag and builtin id, table tag and cursor are
checked; the shared [scan](../machine/cpp/machine/cpu/jit/sljit/table_access.cpp)
reads table storage, and the [caller](../machine/cpp/machine/cpu/jit/sljit/table.cpp)
writes the results and cursor to slots. There are also frame/grant checks.
In the 144-byte LuaJIT trace the loop calls `lj_vm_next`, loads and guards
the returned values, and adds in registers without rechecking the iterator
function there. Counts include VM entry/exit and the called code; the body
sizes exclude the shared helpers. The gap is **not** a fourth-value charge,
a game frametime, or a measurement of one guard's cost. This is the
baseline at `19bae15d4`, before changing iterator admission.

### Generic for: admit next at loop entry

This removes repeated work, **not** a new Lua 5.5 cost. The first version
emitted the entry only when the source spelled `next` or `pairs`; the
[forlist layout below](#generic-for-lua-55-forlist-layout-itern-is-call)
dropped that prediction, and every generic for now starts with `ISNEXT`,
which tests the actual values. In the pinned LuaJIT,
[`predict_next` / `parse_for_iter`](../third_party/luajit/src/lj_parse.c)
choose `ISNEXT`; [ARM `BC_ISNEXT`](../third_party/luajit/src/vm_arm.dasc)
tests the actual builtin, table and nil key and initializes `LJ_KEYINDEX`.
`BC_ITERN` advances the index, rather than looking the previous key up
again. [`rec_isnext`, `rec_itern`](../third_party/luajit/src/lj_record.c)
record the entry guards and the `lj_vm_next` scan, respectively.

Both BMSX compilers now emit `ISNEXT A,sBx` **instead of** the old entry
`JMP`, at the same two-cycle issue price. On a hit it sets the existing
hidden control slot to `KeyIndex(0)`; on a miss the ordinary call receives
the original generator, state and key. The interpreters, JS generator and
native lowering implement this branch directly. No new frame slot,
allocation, save-state field, per-lap builtin check or guest tariff.
The four-result adjustment and closing event are unchanged.

LuaJIT can patch its prototype to fall back to `ITERC`; its
[`lj_tab_keyindex`](../third_party/luajit/src/lj_tab.c) even handles an
already active cursor after such a change. BMSX executes immutable ROM and
keeps the cursor **per activation**, not a shared mode for a PC. Its raw
`ITERN` is independently addressable;
a standalone entry checks the cursor and table before treating the payload
as a table address. That explains a check at independent entry, **not** a
requirement to repeat both checks on the backedge of a proven trace.

| Same 128-element Lua call, checksum 8256 | ARM instructions | Memory reads | Memory writes | First loop region / trace |
|---|---:|---:|---:|---:|
| BMSX before | 11,628 | 3,348 | 1,783 | 586 B |
| BMSX with entry admission | 10,628 | 3,104 | 1,658 | 524 B |
| Pinned LuaJIT, fresh capture | 5,832 | 1,574 | 763 | 144 B |

Same Cortex-A7 harness and eight warmups as above; no compilation inside
the measured call. BMSX still charged **2,088 guest cycles**. In the new
Thumb loop two tag guards precede the shared scan; no load of the iterator
function or its ID, no nil-start arm, and no store of the cursor tag for
the normal disjoint result window. Key/value lanes and the cursor word
still cross the frame, and the grant checks remain. LuaJIT guards table
and cursor at trace entry and carries the index across `lj_vm_next` in
its hot lap. The totals include the scan and entry/exit code; the reported
body sizes do not. This is not equal throughput or a game timing claim.

### Generic for: Lua 5.5 forlist layout, ITERN is CALL

**What changed (2026-12-12).** The loop follows PUC 5.5
[`forlist`](https://github.com/lua/lua/blob/v5.5.1/lparser.c) and
`OP_TFORPREP`/`OP_TFORCALL`/`OP_TFORLOOP` in
[`lvm.c`](https://github.com/lua/lua/blob/v5.5.1/lvm.c). R[A−3] iterator,
R[A−2] state, R[A−1] closing value (or the private traversal position),
R[A] the control and first variable, R[A+1]… the others.

- `ISNEXT A,J` (TFORPREP): swaps the initial control and the closing value,
  registers a closing value that is not nil/false, and jumps to `ITERN`.
  Without a closing value it admits builtin `next` over a table, a nil
  control, by writing `KeyIndex(0)`: LuaJIT's `BC_ISNEXT` test on the actual
  values, emitted for every generic for. No spelling prediction, no `TBC`.
- `ITERN A,3,C` (TFORCALL): steps a position in place; otherwise copies
  iterator, state and control to R[A], R[A+1], R[A+2] and executes
  `CALL A,3,C` through the shared call path (Lua frame entry, builtins,
  `__call`, yields). Its word has CALL's A/C layout, so a return into it
  places results exactly as into CALL.
- `ITERL A,J` (TFORLOOP): jumps back while R[A] is not nil.

The old shape was an `ITERN` with explicit result registers that skipped its
successor, then a compiler-emitted fallback per loop (three moves, CALL, a
nil test and the backjump), an entry `ISNEXT` only for a spelled `next` or
`pairs`, and a `TBC` for a possible fourth value. That duplicated CALL's job
in every loop body and cost three dispatches per lap; now there is one call
implementation, two dispatches per lap in both modes, and no TBC.

**Ownership findings.**
- A call-mode `ITERN` at A owns every register above A, as CALL does: the
  callee window starts at A+1. Frame-slot allocation treats it as a call band
  and fixes R[A−3] … R[A+max(3,C−1)−1]. The BIOS compiler kept constants above
  the locals, so a `load`-compiled generic for overwrote them; constants now
  sit below the locals. PUC has no analog (its constants are not registers).
- A `return` inside a generic for with a possible closing value must close
  it (PUC `needclose`). The ROM compiler had inferred that from an emitted
  TBC; it now records the loop's closing scope directly.
- The read-only control variable was already enforced by both semantic
  passes (the first generic variable binds as a constant), as Lua 5.5 requires.
- The JIT recorder expands a call-mode `ITERN` into its guard, the three
  moves and the CALL, so the recorded iterator call inlines like any CALL.
  Native `ISNEXT` side-exits only for a real closing value. The cursor step
  keeps the shared scan; `ITERL` is a truth branch.

**Not done.** LuaJIT's `BC_ITERN` reads the following `ITERL`'s offset and
jumps itself, one dispatch per lap on the cursor path. Fusing it here would
reinstate a successor rule (image validation of the pair, a price that
includes the successor, single-step stops) to save one dispatch on one path;
the Mini measurement below gave no reason to. The Cortex-A7 QEMU instruction
capture above was not repeated: the plugin build is no longer installed.

**Measured.** Mini, production interpreter-only core installed with
`deploy.ts --build`, Clover stopped, three rounds, `core_without_present`
average ms:

| Cart (frames, timeline) | Before (cf88ca19a) | After |
|---|---|---|
| pietious (2100, nocap) | 5.505 / 5.499 / 5.505 | 5.505 / 5.521 / 5.495 |
| nemesis_s (950, nocap) | 4.807 / 4.813 / 4.804 | 4.772 / 4.799 / 4.787 |
| 2025 (900, empty) | 3.263 / 3.263 / 3.238 | 3.255 / 3.291 / 3.315 |

Neutral. Desktop x86 (WSL, JIT and interpreter cores, same carts) stays
within run-to-run noise; five repeat interpreter pietious runs gave
0.583–0.621 ms against 0.581–0.604 before. ROM bytes, before → after: BIOS
329,186 → 328,126; pietious 23,003,098 → 22,999,206; nemesis_s
20,747,055 → 20,743,887; 2025 11,849,331 → 11,846,943.

### Standalone lexical blocks in BIOS `load`

A shadowing test at the iterator entry exposed a separate compiler gap:
`load('do end')` returned nil and a syntax error while the ROM frontend and
PUC accepted it. This is inherited Lua syntax, not a Lua 5.5 addition.
[`lj_parse.c:parse_stmt,parse_block`](../third_party/luajit/src/lj_parse.c)
consume `do`, open and end a lexical scope, then match `end`; there is no
interpreter operation for entering a bare block. BIOS now uses its existing
block node, binder and emitter too. An uncaptured block adds **no guest
instruction**: inspecting the BIOS-loaded `do end; return 17` and
`return 17` yielded the same two words (`KSMI`, `RET`). A block with a
captured local uses the ordinary closing JMP
on fallthrough; a break still closes the enclosing loop's exit range. No
new opcode, frame field or JIT path. The shared generic-for fixture checks
that shadowing `next` with the builtin `rawget` is local to the block and
that closures from successive visits retain distinct values.

### Ordinary ARM interpreter: dispatch, private stores and publication

These are not Lua 5.5 costs. The reference is
[`lj_dispatch.c:lj_dispatch_update`](../third_party/luajit/src/lj_dispatch.c):
select the recording or normal instruction handlers when the mode changes.
[`vm_arm.dasc:ins_NEXT1..3, hotloop, hotcall, vm_record, vmeta_tgetv`](../third_party/luajit/src/vm_arm.dasc)
shows the division of work: index the active dispatch table with the opcode,
count at loop/call sites, and publish the resident PC/base when entering a
runtime operation that needs them.

- BMSX's normal C++ handler now dispatches through the active row, without
  testing recording, heat and warm-up on each ordinary word. The recorder
  executes the already charged bytecode once through the static row. Writable
  instruction sources still have their own admission and invalidation. The
  JIT-enabled ARM build has 624 bytes of shared selector tables (was 616) and
  two row pointers per CPU. One normal loop and one debug loop serve both
  root and nested execution instead of four copies. The cold capture hits
  the same four Thumb instructions 362 times: load active row, indexed
  handler load, set the Thumb bit, indirect branch. LuaJIT keeps its
  dispatch base in an ARM register.
- An old test put an instruction watch on invented register backing in public
  RAM. Real register, global and table slots belong to the private heap; a
  slot write cannot change executable code. Interpreter and native stores
  retain rewind tracking for the actual tag/word pages, not instruction
  invalidation. Public RAM code writes, a changed bank binding, aliasing and
  exact own rewind are tested separately.
- On the normal path the issuing prefix and end of the encoding stay local
  until an exit, fault, observer or helper needs published state. The resume PC
  can differ from both on a taken branch; a failed fetch did not issue its
  candidate word. Tests inspect these distinctions, including WIDE inside an
  observer. Keeping publication out of line matters on ARM: in the JIT-disabled
  build the inlined version made the ordinary loop 36,964 bytes; the chosen
  version is 27,288 bytes plus a shared 112-byte routine (27,764 before).

Same [field-loop source and marker harness](../tests/benchmarks/luajit_compare/README.md),
Cortex-A7 QEMU, BMSX GCC 15.2 Thumb-2 vs pinned LuaJIT A32. Counts are
executed host instructions for the **whole call including helpers**. Short
input: change only the loop bound to 16, one warm-up, checksum 1376, 2690
BMSX guest cycles. Full input: 512 iterations, eight warm-ups, checksum
1059840, 84034 guest cycles. No hooks or new compilation in the measurement.

| Input and mode | BMSX before | BMSX after | LuaJIT |
|---|---:|---:|---:|
| 16, normal JIT settings, zero regions/traces | 53,354 (`a694d67d1`) | 47,117 | 8,326 |
| 16, interpreters only | 44,771 (`11c1ed5cb`) | 43,482 | 8,335 |
| 512, interpreters only | 1,367,603 (`11c1ed5cb`) | 1,326,634 | 226,575 |
| 512, one warmed region/trace | 14,928 (`a694d67d1`) | 14,807 | 11,260 |

`11c1ed5cb` already contains the private-write and dispatch changes: the two
interpreter-only deltas isolate publication. On the full interpreter call
reads/writes went from 509,743/152,464 to 460,565/120,702. With the trace hot,
publication increased the intermediate 14,797 to 14,807; this is not a Mini
frame-time result.

The residual cost is actionable. Both interpreters read the captured table
4098 times on the full input. LuaJIT's `BC_UGET` loads the cell's value
pointer and copies the TValue directly. BMSX's measured `GETUP` executes
53,274 ARM instructions **inside `ClosureRecord::captureCount` alone**;
`Upvalue::load` and `Upvalue::isOpen` are also called 4098 times each.
This identifies repeated work, not permission to lose open captures or to
silently change the error contract of writable bytecode.

### Direct capture locations in both interpreters

**Not a Lua 5.5 charge.** The reference
[`BC_UGET`](../third_party/luajit/src/vm_arm.dasc) follows closure → cell →
`uv->v` and copies the TValue. [`func_finduv`](../third_party/luajit/src/lj_func.c)
binds the stack location, [`lj_gc_closeuv`](../third_party/luajit/src/lj_gc.c)
redirects it into the cell, and [`resizestack`](../third_party/luajit/src/lj_state.c)
repairs only the owning thread's open list. Neither checking open/closed
nor looking up the owner or its capacity belongs on each scalar read.

- TS and C++ now do the same. BMSX stores two RAM offsets because the word
  and tag have different bases. Even if the stack grows or shrinks **in
  place**, the tag base moves. Resize does O(open cells of this thread)
  work; closed cells require none. A cell record grows from 16 to 20 bytes;
  including the 8-byte GC prefix, both occupy the same 32-byte dlmalloc
  chunk. Its guest heap charge stays 16. The closure's capture count uses
  a previously spare word of its prefix, not bits borrowed from the GC link.
  Raw bytecode and debugger redirection can index beyond the actual
  closure: the interpreter still checks that count. Native region admission
  can check it once.
- [`rec_upvalue`](../third_party/luajit/src/lj_record.c) distinguishes
  immutable/closed cells and an open alias of a recorded stack slot. The
  SLJIT closed-cell specialization remains; its generic open read uses
  the two references after publishing dirty aliases. In generated JS the
  open test is needed only if there are dirty slots to publish. The load
  feeds the register cache directly; there is no read-helper exit.
- TS now keeps the scalar PC, last issued word and register top local
  across ordinary instructions like C++, and publishes before observable
  exits, calls, device work and faults. The debug path takes single
  instructions from the same handlers. The static JS region compiler has
  no trace recording mode to dispatch to. Verified ROM heats at function
  entries and backedges; writable sources keep their own word visits and
  invalidation. Tests use actual calls/loops to exercise generated code.
  Neither nil padding nor a slot not yet written has a prescribed payload;
  boundary tests check the results, PC, effects and full cost of the group
  that actually executed, not a particular native stopping point.

Same 512-iteration `field_loop`, same marker and eight warm-ups as above,
no new trace during measurement. Counts include runtime helpers:

| Cortex-A7 (QEMU), whole call | BMSX `bba14f6f7` | BMSX after | Pinned LuaJIT, same input |
|---|---:|---:|---:|
| Interpreter: executed ARM instructions | 1,326,634 | 1,190,378 | 234,775 |
| Interpreter: data reads / writes | 460,565 / 120,702 | 419,585 / 104,310 | 94,095 / 12,506 |
| Warm JIT: executed ARM instructions | 14,807 | 14,734 | 11,266 |

The 4,098 scalar reads now execute `ldr; ldr; ldrb; ldr` for the two
references and their values, with no calls to count captures or to look up
the owner. Guest-address masking, the count check and a call to
`BasicValueSpan::setEncoded` remain. In the native trace the previous
load/shift/byte-load/mask/combine sequence is one `ldr.w [record,#-8]`;
the region is 820 instead of 830 bytes. Both BMSX modes returned 1,059,840
for 84,034 guest cycles. On Node v22.23.1 the TS scalar interpreter on the
same ROM went from 6.66 to 4.10 ms/call (median, 9 × 32 after 64 warm-ups).
A separate untimed call counted 6,149 → 1 frame-PC setter calls.
[Reproduction](../tests/benchmarks/luajit_compare/README.md#typescript-interpreter-on-the-same-rom).
These are host measurements, not Mini frame times.

**Remaining native JIT cost, not a language requirement.** In
[`open_capture.lua`](../tests/benchmarks/luajit_compare/fixtures/open_capture.lua)
the callee is loaded from a table so the production frontend really emits
CALL, GETUP and SETUP. A fresh closure with the same prototype is called
512 times while its variable is open. All engines returned 134,919
(BMSX: 33,324 guest cycles). BMSX took 947,710 ARM instructions interpreted
and **1,018,148 with the JIT**; LuaJIT took 76,960 and 7,141 respectively.
The native capture shows two exact-address guards missing and chaining to
side entries 512 times, not repeated compilation. The pinned LuaJIT dump
shows `UREFO`, a stack-alias guard, and the updates in the trace loop.
At `04c044825` even a recorded in-frame open write still left native code.
This is separate from recognizing a different closure of the same prototype.

### Open capture: prove the binding, not the contents

[Lua 5.5 §2.2](https://www.lua.org/manual/5.5/manual.html#2.2) requires the
assignment to reach the captured variable. It does not require the write to
pass through a heap cell, or a call to materialize a frame. **No extra Lua
5.5 cost here.** In [`rec_upvalue`](../third_party/luajit/src/lj_record.c)
LuaJIT compares the open referent to a stack-relative slot, then uses
`getslot` or assigns `J->base[slot]`. [`asm_uref`](../third_party/luajit/src/lj_asm_arm.h)
loads the reference from the actual closure/cell; the sample taken by the
recorder does not prove a future binding. Closed heap edges still need the
collector treatment in [`lj_gc_barrieruv`](../third_party/luajit/src/lj_gc.c).

- Native recording retains a root-relative slot in the existing observation
  word, not a pointer into the recorded stack or a new array. The cell's
  word reference proves the binding for **both** BMSX lanes: allocation,
  stack resizing and close redirect them together. A guarded SSA copy
  handles GETUP and SETUP, including a virtual callee writing a caller's
  local. The latter doesn't extend the callee's top. On a changed binding,
  resume at the issuing instruction, not the call. A straight-line read
  and write of the same binding share one check.
- The JS backend compiles single-frame regions, not traces across calls.
  Its dynamic test is LuaJIT's other case: a referent outside the current
  register window cannot alias a cached local. There is no flush/exit
  merely because that cell is open. Inside the window it must still
  publish a dirty read or leave before writing. Open stack writes track
  rewind on both lanes; only a closed heap edge needs the GC barrier.
  Neither scalar interpreter nor bytecode compiler needs a new opcode,
  dispatch or tariff.

Same `open_capture.lua`, eight warm-ups, one QEMU Cortex-A7 marker envelope
(including the native gate and C++ callees). All returned 134,919;
BMSX charged 33,324 cycles. These are instructions, not device frame times.

| Warm trace, whole invocation | BMSX before | BMSX after | Pinned LuaJIT |
|---|---:|---:|---:|
| Executed ARM instructions | 1,018,148 | 75,683 | 7,141 |
| Data reads | 357,602 | 19,039 | 819 |
| Data writes | 171,914 | 7,073 | 519 |

BMSX emitted **1,708 bytes vs 1,662** over the same three regions; none
was compiled or evicted in the measurement. The prototype side loads the
word reference, compares it with the frame base and goes directly to the
integer read/add/write on a hit. It no longer reconstructs a callee for
SETUP. The same two older exact-identity guards still miss 512 times:
unlike LuaJIT's dump, BMSX re-enters their chain each lap. This cost remains
open; it is not evidence that the binding check can simply be deleted.
The `field_loop` control remained at 14,734 ARM instructions. On Node
22.23.1 the generated-JS median in the open-capture fixture was 0.768 ms
vs 0.933 ms (9 batches); this is not a Mini measurement.

The [alternate-binding probe](../tests/fixtures/lua_open_capture_binding.lua)
switches after 500 calls, to the same prototype closing over another
variable. Its write to a table precedes the capture guard. In the actual
Thumb-2 capture the binding branch ran 512 times and was taken 12 times;
the heap write was not repeated. The test checks the two variables, the
513 table writes (including one final call), and the sum 140,328, **not**
the number of guards. PUC Lua 5.5, pinned ARM LuaJIT, C++ scalar/native
and TS scalar/generated JS agree. Both the offline and BIOS `load` compiler
produced the expected result in the TS runtimes.

### Open capture follow-up: the call guard belongs to a snapshot, not an opcode

The two identity misses per lap above were **not** a Lua requirement.
In the pinned [`rec_call_specialize`, `lj_record_setup`, `rec_loop_jit`](../third_party/luajit/src/lj_record.c)
the recorder guards the function identity or its prototype. An empty first
snapshot can start a side which self-links on returning to that loop in the
same frame. [`loop_unroll`](../third_party/luajit/src/lj_opt_loop.c) substitutes
SSA values into the second lap. In the actual ARM dump for `open_capture`,
SNAP #0 precedes the MOV preparing CALL; the function and open-slot guards
are before LOOP in all three traces. Neither guard occurs in the steady loop.

BMSX now checks an incoming callee before pure argument preparation, with
the PC, live values and debit **of that point**. It does not undo a write,
or restart after an effect with an earlier PC. A side can form an extra
loop only from the empty head in the same activation. On a fixed recorded
path the instruction planner follows the callee's SSA name through both
incoming edges of the private loop. A different closure with the same
prototype is not this proof. A successful first lap also proves the cell
binding for the same activation: no successful operation on that lap can
close or relocate the cell behind the compiler's back.

LuaJIT [restores virtual frames from snapshot operands](../third_party/luajit/src/lj_snap.c).
BMSX already uses one spill word per inline depth for a dynamic closure;
closed-capture reads and actual exits consume it. A sole writer at that
depth leaves the same proven value there on both edges. Multiple dynamic
callees at one depth must still supply the actual closure. This proof uses
a fixed depth-sized array **at compilation**, not a runtime cache or a new
guest guarantee. Neither compiler nor scalar interpreter needs to track it;
the JS backend has no cross-call loop trace. No additional Lua 5.5 runtime
complexity or guest tariff here.

| Same open-capture invocation, QEMU Cortex-A7 | Before | After | Pinned LuaJIT |
|---|---:|---:|---:|
| Executed ARM instructions | 75,683 | 14,452 | 7,141 |
| Data reads / writes | 19,039 / 7,073 | 2,696 / 2,989 | 819 / 519 |

Same 134,919 result, 33,324 guest cycles and eight warm-ups. Generated BMSX
code **grew** from 1,708 to 1,728 bytes. Each old identity misses once per
invocation, not 512 times. The final Thumb-2 body has neither a closure
check nor the five instructions that re-saved its address; the remaining
stack traffic includes `vstr; ldr; str; ldr` for the inline return/add and
the loop still checks guest credit. The field-loop control stayed at
14,734 instructions. These are whole-invocation counts, not frame times.

On the alternate-binding fixture the pre-roll guard still misses on the 12
switched calls **after** the table write. The [same-depth probe](../tests/fixtures/lua_loop_closure_calls.lua)
alternates two counters of one prototype: each must reach its own 193rd
value, and the sum must be 229,056. The native body assigns the closure home
at all three call sites on each lap in this case. PUC 5.5.1, pinned LuaJIT,
both BMSX interpreters and both JITs give the same result; BIOS `load` was
also exercised in both TS execution modes.

### Library integer arguments: reuse the numeral scanner, not a BIOS call chain

The previous open question about `select("2",10,20)` now has an owner:
the same byte-range scanner already used by FORPREP. PUC 5.5
`lbaselib.c:luaB_select` uses `luaL_checkinteger`; `lmathlib.c:math_toint`
uses `lua_tointegerx` plus an argument-presence check. Both reach
`lvm.c:luaV_tointeger`. The latter parses a string, then requires an
exact representable integer. LuaJIT [`lj_cf_select`](../third_party/luajit/src/lib_base.c)
uses [`lj_lib_checkint`](../third_party/luajit/src/lj_lib.c); its older
fractional conversion is not the 5.5 language rule.

- A numeric selector or the documented `"#"` does not parse a numeral.
  Other strings are converted at the builtin, without calling guest
  `tonumber`. An invalid selector still faults if results are discarded.
  The speculative native leaf handles numbers and the count selector; it
  declines other strings **before** scanning, since an ordinary CALL would
  otherwise parse a declined argument again. This is native call plumbing,
  not a second guest tariff or a resumable string primitive.
- BIOS exports the actual `math.tointeger` builtin. Its presence check
  distinguishes no argument (error) from an explicit nil (one nil).
  Removed the guest adapter that called the integer primitive, a string
  probe, the parser and the integer primitive again. Raw numeric equality
  and integer-key recognition still use the noncoercing value operation.
- On the same Lua loop selecting from `22,13,nil,7` with selectors cycling
  through `" 0x2 "`, `"-1e0"` and `2`, the result was 1,280 on PUC 5.5.1,
  pinned LuaJIT and all four BMSX execution modes. BMSX retained the
  argument hole and spent 18,508 guest cycles. In the ARM capture the 128
  numeric-string selections entered the parser exactly 128 times. The
  current native code still ends at a CALL and enters the ordinary builtin;
  LuaJIT's [`recff_select`](../third_party/luajit/src/lj_ffrecord.c) can use
  SSA slots for a constant selection, but its dynamic case here also
  stitches to the runtime. Whole-call totals: 499,754 BMSX vs 96,241
  LuaJIT ARM instructions. This fixes a **rejected** valid program; it is
  not a measured speedup over the old fault.

## Byte ranges: the result count belongs to the call, not the native leaf

[Lua 5.5, string.byte](https://www.lua.org/manual/5.5/manual.html#pdf-string.byte)
and [PUC lstrlib.c](https://www.lua.org/source/5.5/lstrlib.c.html)
(`posrelatI`, `getendpos`, `str_byte`, `str_sub`, `str_char`) are the
semantic oracle. The old BMSX probe gave one nil beyond the end, one value
for a two-byte interval, nil for -1 and byte 2 for 2.9. Only assignment to
one result slot is supposed to turn an empty sequence into nil.

- **Mechanism shared with LuaJIT.** In [lib_string.c](../third_party/luajit/src/lib_string.c)
  `lj_ffh_string_byte` resolves the inclusive range, admits stack space and
  writes unsigned byte values into result slots. Its `string_char` uses one
  temporary byte buffer followed by one intern. [lj_lib.c](../third_party/luajit/src/lj_lib.c) (`lj_lib_checkstr`,
  `lj_lib_optint`); neither a public `tostring` nor a guest floor division
  implements those conversions. BLua32's two register planes require writing
  integer tags as well as payloads. Normal **and protected** calls use the
  actual selected destination, not a Value array proportional to source
  length. A private thread-stack allocation can collect: its existing
  allocation-root parameter keeps even a freshly formatted source alive
  through a real growth. No new persistent root, continuation or byte tariff.
  A discarded `byte` still checks all its arguments but reads no source bytes.
- **5.5 cost.** Positions and char arguments must actually convert to int32;
  this needs the exact-integer check and, only for a string argument in an
  integer position, the existing numeral scanner. Pinned LuaJIT truncates
  some fractions. Zero/multiple returns, negative positions and binary data
  are shared Lua semantics, **not** extra complexity peculiar to 5.5. BIOS
  no longer has a second clipping/flooring algorithm in front of a stricter
  slice primitive. A true one-position read needs only a relative index and
  an unsigned bound, not an array of intermediate Lua values.
- **Measured on ARM32, not the Mini.** Same Lua loop on PUC 5.5.1, pinned
  LuaJIT and all four BMSX modes: create `s=string.char(65,0,255,90)`, then
  for `i=1,160` add both values of `string.byte(s,-2,-1)` and the value of
  `string.byte(s,(i-1)%4+1)`. The checksum was 71,600. After eight warm-ups
  the QEMU instruction counter gave **391,073** for the BMSX C++ interpreter,
  **482,228** with native enabled and **5,076** for LuaJIT. Both BMSX modes
  spent 20,873 guest cycles. In an intermediate correct implementation,
  acquiring temporary builtin results even for one byte cost 452,207 and
  544,165 total ARM instructions respectively; direct placement removed
  that round trip. This is **not** a speedup against the original master:
  the original single-result rule cannot execute this loop correctly.
- **Why the remaining gap is not a language requirement.** In the actual
  LuaJIT dump, [`recff_string_range`](../third_party/luajit/src/lj_ffrecord.c)
  records `FLOAD str.len`, unsigned byte loads and guards. Both fixed trailing
  bytes are loaded *before* the loop; only the varying byte is read inside
  it. BMSX's native region at 0x7028 ends at the two-result CALL at 0x7038.
  The measured invocation entered `dispatchNativeExit` **160** times (37,760
  instructions there alone); of the 321 library calls only the one `char`
  entered ordinary builtin-result scratch. The emitted JS region also has
  CALL exits at 0x7038 and 0x7064; enabling a JIT is not proof that either
  operation became a recorded string load. This is a concrete remaining
  recorder/exit cost, not a reason to require single-result Lua calls.

## Weak keys: a value is not a root for its own key

**Wrong promise.** The TS and C++ GC tests and the allocation-pressure cart
required `map[key] = {key}` to keep an otherwise unreachable key alive.
Some clearing tests also required an orphan string to disappear from the
intern pool during that very collection. Neither is the guest observation.
After a host collection the unanchored pair disappears; an independently
reachable key retains its value, transitively. Strings have value semantics.
See [Lua 5.5 §2.5.4](https://www.lua.org/manual/5.5/manual.html#2.5.4).

**Owner and exception to the LuaJIT rule.** Vendored
`lj_gc.c:gc_traverse_tab` marks every non-nil hash value unless values are
weak. Running the self-cycle on that ARM build returns a nonempty table;
PUC 5.5.1 returns an empty table. This is a semantic difference, not an
excuse to add guards to a table instruction. TS/C++ now follow
[PUC's `traverseephemeron`, `convergeephemerons` and `atomic`](https://www.lua.org/source/5.5/lgc.c.html#convergeephemerons):
mark array values normally (implicit integer keys); mark hash values behind
reachable keys; retain only tables with unresolved key/value object pairs on
the retry list. Propagate newly enabled ordinary edges and alternate hash
scan direction between rounds until nothing new becomes reachable.
Only the stopped mutator's collector needs the list. Weak strings cannot
unlock object identity, and a stable array never needs a second scan.

BMSX spreads host maintenance across slices and must restore its own in-flight
state. Two words in the existing GC control area hold the pending head and
current pass (head, direction, progress). A pending table reuses its gray
link. Bounded scans reuse the normal saved record/cursor; no host collection,
extra field per node or input-sized scratch allocation. Clearing follows
LuaJIT `gc_clearweak/gc_mayclear`: strong edges have already been marked,
so a white key **or** value retires the hash mapping. The spare weak-values
bit on the existing visit link selects whether to scan the array. No repeat
of the metatable lookup or mode-string scan while the guest is stopped.
Retiring a mapping writes its nil tag, not a zero payload. Marking a string
does not promise when its pool record will disappear. No guest-cycle, opcode,
BIOS, compiler, or JIT change for ephemeron reachability.

**Observed host cost (not a tariff or a target).** Same TS collector driver,
24 successive keys via strong intermediary tables, 128 hash slots, one
unanchored cycle, final-mark allowance 31. Against `fbd81ce4c`: 18 → 209
final-mark slices, 587 → 6,656 internal work units, max 45 → 33 in one
slice, including indivisible fixed work. The corrected pass revisited 2,816
hash slots at checkpoint `5075f5413`; mode probes in final mark **fell from four to two**. Debit of
guest cycles: zero in both. The old result retained the cycle. Adversarial
chains can cost a scan per newly unlocked key, even though each individual
host slice is bounded. This is a real cost of choosing the 5.5 semantics.

**Independent checks.** `tests/fixtures/lua_weak_key_ephemerons.lua` checks
cycles with no external key, anchored chains in either order, releasing the
root, and value-like scalar/string keys. Same body passed PUC and BMSX
scalar/JS/native via the GC-stress runner; LuaJIT fails precisely the first
dead-cycle assertion. BMSX supplies collection from the host at a halt;
there is no guest GC API. A TS own-rewind case seeks back and reexecutes
*every* small final-mark boundary before observing the live chain and the
empty weak slot. The pressure ROM checks both outcomes under ordinary
allocation pressure and replay, not just under forced full collections.

**Separate ARM check of ordinary table writes, not a GC timing.** An anchored
table key and `value={7}`, in `map=setmetatable({}, {__mode="k"})`:
`for i=1,192 do map[key]=value; sum=sum+map[key][1]; map[key]=nil end`.
Identical input, eight warmups, one measurement on Cortex-A7 QEMU.
Checksum 1,344 in all cases. With the previous and rebuilt executables,
BMSX scalar: 493,289 → 488,873 ARM instructions; native-enabled:
588,571 → 584,155. Both BMSX modes debit the same 15,964 guest cycles.
LuaJIT: 3,689 ARM instructions. No claim about game frametimes or the Mini.

At the weak-key checkpoint the observed BMSX Thumb region occupied 2,212 bytes: the key-tag
tests accept string/integer, not this table identity. The first store takes
the `WriteIndex` exit; 192 snapshot restores and 192 returns to C++ in
the measured call. `dispatchNativeExit` calls `storeTableIndex`; the
interpreter also runs the suffix. Of the 584,155 instructions, 215,439
are in the interpreter loop and 25,920 in snapshot restore alone. This is
**not** the cost of the new collector. LuaJIT `lj_record.c:rec_idx_key,
lj_record_idx` records the real hash reference; `lj_opt_mem.c:fwd_ahload`
can forward the store into the subsequent load. In the actual trace, `HREF`,
the absent `__newindex` check and the array load precede the loop; inside
it there are two `HSTORE`s, the addition and the induction. ARM
`asm_href/asm_ahustore` lowers that reference and a nil store needs no
payload register. BMSX needs its own slot-layout and GC barriers, not an
unconditional exit because an ordinary Lua table is used as a key.

### Collector-owned links, not a guest-editable queue

**Wrong promise.** The TS/C++ incrementality tests rewrote a private gray
link to point to itself and required tracing to repair it. Others prescribed
a FIFO head/tail/count and the exact remark in which a mode change took
effect. A cycle of *Lua objects* is valid; a raw cycle forged in the
collector's work list is not a guest operation. What must survive is a
reachable object, including one reached via a changed edge, and our own
checkpoint of an unfinished traversal.

**Mechanism.** In vendored `lj_gc.c:gc_mark,propagatemark`, marking puts
newly gray objects on the head; propagation follows the link and changes the
color. Its gray assertion is not a release bailout that discards the rest of
the list. `gc_traverse_tab/gc_clearweak` link weak tables at the head and
walk that list. TS/C++ now follow those mechanisms: no repeated allocator,
kind-validity, color or open-bit check on pop, no clearing the popped link,
and no tail or count on either revisit list. The work still dispatches on
the actual object kind. Only a **closed** upvalue can enter the gray list
via its write barrier; marking a captured cell directly still reads its real
open/closed value location. The saved weak-remark cursor walks the suffix
that existed on entry; later head insertions cannot extend that suffix.
Draining drops membership. The low gray link stays independent of the high
visit link. Removing the two tails, counts and their layout gaps moves the
end of the private controls down 32 bytes; it does not change guest capacity.
No new Lua 5.5 interpreter or JIT state is needed for this change.

**Hot barrier.** LuaJIT `lj_obj.h` packs color and other flags together;
ARM `lj_asm_arm.h:asm_tbar` therefore tests bits. BMSX byte 1 is *only*
the color; its open/immutable or lookup flags are in other bytes. Both JITs
compare the loaded byte with black directly. The TS color writer no longer
reads the previous byte to preserve fictitious bits. A black table/closed
cell still takes the real barrier when receiving a collectable value.

**Evidence.** In the same ephemeron chain, comparing `5075f5413` with
these list changes, final-mark allocator start checks fell 130 → 61.
Instrumented private RAM word reads/writes were 10,754/781 → 10,671/709;
byte reads 7,898 → 7,672. Both gave the correct graph, 209 host slices,
6,656 accounting units, 2,816 retry slots, two mode probes and zero guest
debit. Peak units in one slice **rose** 33 → 43 with the changed traversal
order. These are counts from this fixture, not timings or whole-machine
memory traffic. The shared Lua fixture now also tests a strong cycle with
and without an external root, and eventual adoption of a shared weak mode.
It passes PUC 5.5.1 and the four BMSX GC-stress configurations. The ARM
LuaJIT run passes these cases before failing the separate ephemeron case.

**Generated-code comparison.** Same Lua closure on all engines: 192 times
set an existing `object.field=first`, add `object.field[1]` to the sum,
then set `object.field=second` (two rooted tables). Eight warmups, one
Cortex-A7 QEMU measurement. Checksum 1,344; BMSX guest debit 14,812
before and after. Executed ARM instructions: native-enabled 15,150 →
14,767, LuaJIT 3,659. BMSX's one published region shrank 1,200 → 1,184
bytes: `ldrb; and #3; cmp #3` became `ldrb; cmp #3`. Both actual JS
store sites in the entered generated body also compare the byte directly.
LuaJIT's trace resolves the field and executes its table barrier before the
loop; the loop reuses that reference for both stores. BMSX still does more
work. This is not a Mini or game-frametime measurement.

### Identity keys: an own mapping does not require an interpreter exit

[Lua 5.5 §2.1](https://www.lua.org/manual/5.5/manual.html#2.1) uses raw
key equality: comparing table keys does not call `__eq`. There is no new
5.5 cost here. In the pinned LuaJIT, `lj_tab.h:hashgcref,hashrot` and
`lj_tab.c:lj_tab_get,lj_tab_newkey` select the key's home and walk its
collision chain. `lj_record.c:rec_idx_key,lj_record_idx` specializes the
key's type, distinguishing a missing node from an own nil value;
`lj_asm_arm.h:asm_href,asm_ahustore` lowers the hash reference and writes
the value. The search needs neither a whole-table scan nor a hop counter.
`lj_meta.c:lj_meta_tget,lj_meta_tset` handles what the own slot cannot.

BLua32 hashes a Table/Closure/Thread's stable 32-bit identity with LuaJIT's
32-bit GC-reference mixer. The scalar table owners compare **tag and word**
and follow the node links. The native recorder retains only the key tag,
never the sample object's identity. Typed HREF walks inline; polymorphic
sites share one generated search in the existing native frame. A write to
a matched nil checks the metatable's current `__newindex` absence just like
an empty array element. Genuine insertion or method dispatch can still
leave. The JS JIT calls the table owner directly, without spilling to the
interpreter on an own hit. Both source compilers already emit `GETT/SETT`;
there is no new opcode or compiler ritual. Unlike LuaJIT's exclusively
backward table barrier, a **plain** black BMSX table in its second mark pass
publishes the new edges directly so that final marking need not rescan a
large table. On revival these are the **key and value**. A weak owner is
instead revisited, never unconditionally marked strong.

Same tapped Cortex-A7 input as the weak-key measurement above, eight warmups:
all checksums **1,344**, BMSX **15,964 guest cycles**. Native-enabled at
`47a7f2b36` executed **583,964** ARM instructions; now **34,907**. Snapshot
restores and returns to C++ each fell **192 → 1**; the region shrank
from 2,196 to 1,736 bytes. The previously captured
scalar binary from the weak-key checkpoint executed **488,873**, the rebuilt
interpreter **336,605**; this comparison spans the intervening GC change too.
LuaJIT executed **3,696** on this run. The actual entered JS bodies contain
two identity stores and one identity read. This is operation evidence, not
a game benchmark or physical Mini speedup.

**Remaining gap:** BMSX still hashes the same key at three sites inside the
loop. LuaJIT's `lj_opt_mem.c:fwd_ahload` forwards the stored value and its
trace moves HREF, the method check and TBAR above the loop. The disassembly
has two HSTOREs in the loop. Removing the BMSX exit is not the same as
having eliminated those redundant probes. No numeric speedup target is a
unit-test assertion.

### Prototype chains: follow the reached operand

Lua 5.5 [§2.4](https://www.lua.org/manual/5.5/manual.html#2.4) repeats an
indexing operation on a non-function event value; it does not always pass
the original object to a later function. In particular a string's installed
`__index` is the string **library**. If the library's own metatable has a
function, that function receives the library, for both direct and forwarded
string reads. A non-table operand with no applicable event faults.

Pinned `lj_meta.c:lj_meta_tget,lj_meta_tset` retains the current operand
and follows a bounded chain until a raw hit, a function call, absence or
failure; it does not compute a guest tariff or synthetic number of visits.
[PUC 5.5.1 `luaV_finishget, luaV_finishset`](https://www.lua.org/source/5.5/lvm.c.html#luaV_finishget)
uses the same mechanism, but its implementation bound is 2,000 metamethod
dispatches instead of LuaJIT's `LJ_MAX_IDXCHAIN` (100). We use the Lua 5.5
bound: the identical finite **128**-link example succeeds on PUC and errors
on the pinned LuaJIT; both accept 64. This is not a new promise about private
hash probes or about how quickly cycles must be diagnosed. A genuine cycle
can now cost more **host** work than the old early cycle detection. There
is no per-hop guest debit, scratch allocation, or continuation on the path.

TS and C++ return the reached receiver, not a hop count for the CPU/JIT
to infer it from. The single semantic search handles primitive forwarding
as well as tables. The installed string library is rooted at the heap owner;
the builtin publishes that root, while the existing snapshot restores it.
Debugger reads may look through stored entries, but never execute a method.
Do not apply the indexing rule mechanically to **calls**: PUC 5.5.1
`ldo.c:tryfuncTM`, `lstate.h:MAX_CCMT` stores a four-bit count of prepended
receivers. A separate PUC probe accepted 15 nested `__call` receivers and
rejected 16. The similar-looking BMSX call bound is not the obsolete
32-table indexing contract.

**Measured baseline at `869483fcb`.** Same Lua source: 32 reads of
`root.answer` through 64 table prototypes, eight warmups, checksum **224**.
Cortex-A7 QEMU executed **312,669** instructions in the BMSX interpreter
and **330,102** native-enabled (both debit **828 guest cycles**), versus
**3,186** for the pinned LuaJIT. The BMSX native run actually entered the
region and restored/exited 32 times: the method search runs again on each
read. The entered JS code also uses the slow exit for the inherited field.
LuaJIT's recorded chain guards the metatables and their `__index` fields
before the loop; the loop IR contains the sum, induction and bounds guard,
not the chain walk. Those numbers were the cost of the old generated path,
not a speedup from making a previously failing program run.

### Inherited fields: prove the lookup at the read, not on every lap

Pinned LuaJIT `lj_record.c:lj_record_idx,rec_idx_key,lj_record_mm_lookup`
records the **own miss**, the live metatable and its own `__index` entry,
then repeats the lookup on the reached table. It does not merely remember
a holder or assume an empty receiver remains empty. `lj_opt_mem.c:fwd_ahload`
and `lj_opt_loop.c:loop_unroll` reuse the admitted loads; on ARM
`asm_href,asm_hrefk` in `lj_asm_arm.h` implement chain and recorded-slot
checks. The captured loop IR for the diagnostic below has no table lookup
after LOOP. `vm_arm.dasc:BC_TGETS`, `lj_tab.c:lj_tab_getstr` and
`lj_meta.c:lj_meta_tget` follow real links on the interpreted path.

- **Native:** the recorder retains hash sizes/slots, empty-hash observations
  and the terminal type, **not** guest object addresses. Lowering checks
  empty hash or the actual collision chain (a tombstone is absent), the
  current metatable/method and the current terminal key/value at the
  issuing PC. A failed proof returns to ordinary Lua resolution. Only
  the **value**, never the prototype's writable location, can be passed
  across the peeled backedge. Changing the key or `__index` through an alias,
  a heap boundary or rebinding the receiver ends that proof. Known primitive
  results do not fetch old payload bits. The recorder bounds its own
  workspace (100 probes per lookup, 1,024 per trace); it does not shorten
  the language's indexing limit. Each retained probe is two 32-bit words,
  a link count, tag and empty-hash flag.
- **JS:** this backend builds static regions, not native recorded traces.
  A fixed field read can resolve inside the entered JS function;
  an actual call/error leaves with the already-resolved operand. A straight
  read-only backedge imports invariant capture/field results to function
  locals on the first real lap. Public entry, returning from guest code or
  yielding never inherits them; a capture alias into the running frame
  disqualifies the private lap. There is no per-table cache to invalidate.
  A modifying or unsupported loop takes its ordinary generated route.
  Both normal and private exits belong to the region; dropping a region
  drops its links, without allocating per-entry copies of its exit list.
- **Both interpreters:** an ordinary string lookup follows next links. It
  does not decrement remaining table capacity per node or publish a cursor.
  The host-paced GC can stop while probing a metatable; it saves the next
  node, not an additional capacity countdown. At that checkpoint the string ID was needed
  while scanning arbitrary weak-mode text; the text continuation is now gone. None of this is a guest tariff.
- **BIOS compiler:** the shared receiver proof exposed a real independent
  discrepancy: ROM accepted `function ns.t:m(x, ...) ... end`; BIOS `load`
  tried to parse an anonymous function and rejected its name. In
  [Lua 5.5 §3.4.11](https://www.lua.org/manual/5.5/manual.html#3.4.11)
  this is ordinary field assignment with an extra first local parameter.
  LuaJIT `lj_parse.c:parse_func,parse_body,parse_params` and PUC
  `lparser.c:funcstat,funcname,body` do exactly that. The BIOS parser now
  shares member selection with ordinary expressions, prepends `self` only
  for a colon, and emits the existing assignment/function AST. The ROM
  compiler already had the proper lowering. No new runtime path.

[One reproducible Lua input](../tests/benchmarks/luajit_compare/fixtures/prototype_chain.lua),
eight warmups, one marker-delimited call, QEMU Cortex-A7. Independent
checksum **224**, BMSX debit **828 guest cycles** in every run.

| Engine | Executed ARM instructions | Memory reads / writes |
|---|---:|---:|
| BMSX scalar before | 312,669 | 101,978 / 35,661 |
| BMSX scalar, direct linked search | 312,509 | 99,866 / 33,581 |
| BMSX native before | 330,102 | 108,456 / 39,987 |
| BMSX native, proved chain | 4,693 | 1,425 / 529 |
| Vendored LuaJIT, `-joff` | 149,245 | 57,406 / 15,314 |
| Vendored LuaJIT, JIT on (fresh run) | 3,193 | 993 / 365 |

The measured native snapshot-restore gate ran **once instead of 32 times**.
The cost moved: 7,194 rather than 1,206 emitted native bytes across two
BMSX regions; LuaJIT exported 4,524 bytes of trace body (different scope).
The entered JS source performs **one** full `answer` resolution for the 32
reads, versus **32** on TS scalar; its private case just uses local lanes.
This is not a V8 instruction count. No Mini frametimes or game-speed claims.
At that checkpoint the scalar A7 profile spent 94,208 instructions in `getStringKey`,
73,728 in `metatableField`, 67,136 in `getStringKeyCached` and 59,136 in
`resolveStringIndex`. Its Thumb disassembly included construction
of record views, calls and stack prologues per hop. This gap, overlapping
prototype prefixes and the tradeoff in emitted bytes are **not** Lua 5.5
requirements.

### String fields: the instruction does not own a mutable hash slot

The ARM interpreter in the [pinned LuaJIT](../third_party/luajit/src/vm_arm.dasc)
(`BC_TGETS`, the string arm of `BC_TGETV`, and `BC_TSETS`) starts at the
key's home node in **this table** and follows links. The table owner does
the same in `lj_tab.c:lj_tab_getstr,lj_tab_setstr`. A raw miss can require
`lj_meta.c:lj_meta_tget,lj_meta_tset`; the helper forwards on the actual
receiver or arranges a guest call. None of these trains a bytecode slot.
It is the **recorder** (`lj_record.c:rec_idx_key,lj_record_idx`) that
observes a real node, guards its hash extent and records a constant key and
slot (HREFK); otherwise it emits an empty-hash proof or HREF. See
`lj_asm_arm.h:asm_href,asm_hrefk` for the different generated paths.

Both BMSX interpreters now use the table's typed key and next link.
After a raw miss, `finishIndex` starts with the metatable, not a second
search of the first table. An own non-nil overwrite marks the actual
history lanes and performs the heap-edge barrier without publishing the
frame. If a string assignment needs the full table path, the just-probed
slot is valid **only for that receiver and operation**; it is not saved
across a Lua call or allocation retry. This removes mutable decoder
state, worker/link bindings and generated JS closure arguments. The
decoder payload is shared with other operands: this is **not** a word
saved per decoded instruction.

Generated code: in the unrecorded Thumb field probe, the receiver supplies
the node vector and count. The emitted code masks the hash, scales the index
by 16, compares the interned key word and tag, and follows the signed link
at +12 on mismatch. The scalar and static paths no longer need hits at the
same slot on different receivers. A recorded native HREFK still checks the
extent and key; proved node addresses/values can still cross a private
backedge. LuaJIT's actual `field_loop` IR places the four HREFKs and HLOADs
**before** LOOP; the loop uses those values and stores. The entered BMSX JS
region performed one full inherited `answer` resolution for 32 reads (TS
scalar: 32), checksum 224. That counts lookups, not V8 instructions.

Cortex-A7 QEMU, same [chain](../tests/benchmarks/luajit_compare/fixtures/prototype_chain.lua)
and [field](../tests/benchmarks/luajit_compare/fixtures/field_loop.lua) inputs,
eight warmups, one marker-delimited call. Baseline `b6960b0e7`. Cells show
**executed instructions / memory reads / memory writes**, not time.

| Input and backend | BMSX before | BMSX after | Pinned LuaJIT, corresponding mode |
|---|---:|---:|---:|
| 64 prototypes, scalar | 312,509 / 99,866 / 33,581 | 165,597 / 45,880 / 16,908 | 149,245 / 57,406 / 15,314 |
| 64 prototypes, JIT | 4,693 / 1,425 / 529 | 4,694 / 1,426 / 530 | 3,186 / 991 / 365 |
| 512 laps on own fields, scalar | 1,189,361 / 430,858 / 101,239 | 1,252,389 / 422,154 / 110,472 | 222,479 / 89,484 / 12,506 |
| 512 laps on own fields, JIT | 14,728 / 1,612 / 2,625 | 14,773 / 1,615 / 2,644 | 11,267 / 1,176 / 2,421 |

Same results (224 and 1,059,840) and same BMSX guest debits (828 and
84,034). Chain scalar now spends 75,776 instructions in `metatableField`
and 72,384 in `finishIndex`; the separate predictive helper is gone. For
own fields the scalar result **regressed 5.3%** despite fewer reads. A7
calls the out-of-line `tryOverwriteString` (60,534 instructions inside
its own symbol across the call); the instruction loop and register/history
stores are not free either. Emitted BMSX native bytes: 7,194 → 7,198 for
the chain; 820 → 820 for own fields. No game or physical Mini measurement.
There is **no additional Lua 5.5 runtime requirement** here: it is the
current mapping, not a predicted storage position, that matters.

### Weak-mode spellings versus collector work

The active trace already names the table and has a cursor large enough
for a hash-node index (bounded by the guest arena's 16-byte nodes). When
the **hash search** for `__mode` suspends, it saves that index there and
retains the metatable identity so a replacement or a moved backing cannot
reuse the wrong chain. Once the value is found, the collector takes the
k/v flags in one visit. There is no saved string, byte offset or partial
mode, no negative-node continuation and no second node word. The private
control block is two words smaller in both runtimes. The metatable address
already loaded by the tracer is the one it probes. No instruction/trace
guard, guest debit or format version was added.

A [shared Lua probe](../tests/fixtures/lua_weak_modes.lua) keeps independent
key and value roots to distinguish all three modes. A table with no mode
retains its value. This passes on PUC and the pinned LuaJIT; ephemerons with
value-to-key cycles remain a **separate** Lua 5.5 test. The internal
collision/rewind test still interrupts a real search. It no longer fixes
the saved node, exact work, or the fate of an old weak entry during a mode
change: it tests that a value added after the strong mode settles survives.

[Matched workload](../tests/benchmarks/luajit_compare/fixtures/weak_mode_pressure.lua):
96 weak tables, 32,768 ordinary allocations and a rooted ring of 16 survivors.
Same source, eight warmups, one marker-delimited call on Cortex-A7 QEMU,
baseline `cd340da16`. All results 33,440; both BMSX builds debited
2,888,652 guest cycles. ARM instructions / memory reads / writes:

| Backend | BMSX before | BMSX after | Pinned LuaJIT |
|---|---:|---:|---:|
| Interpreter | 99,839,667 / 32,727,138 / 18,117,387 | 99,799,993 / 32,713,079 / 18,112,374 | 17,511,021 / 5,395,857 / 3,364,193 |
| JIT | 105,534,534 / 35,353,403 / 20,299,566 | 105,495,026 / 35,339,494 / 20,294,701 | 12,202,281 / 3,596,046 / 2,898,788 |

This is a small whole-workload difference (about 0.04%), not a game-speed
claim. Unlike a shorter calibration with no measured mark, the scalar call
ran the old `probeTableMode` (35,899 instructions in that symbol) and
`StringPool::byteAt` (15,867). The new Thumb path reads the string view and
compares at most two bytes. It still pays `readBytes` (12,513) and the real
hash search. LuaJIT recorded TNEW and array stores for the allocating loop;
BMSX emitted the same 2,952 native bytes before/after, in three regions.
The change is in the host collector, not in either compiler's guest loop.

### Table join: one pass, no recursive intermediate strings

- **Contract.** [Lua 5.5 `table.concat`](https://www.lua.org/manual/5.5/manual.html#pdf-table.concat)
  joins strings and numbers at the indicated integer keys. The default end is
  `#list`. This is not `__concat` or `tostring`. No guarantee that the
  implementation logs a particular sequence of reads on a self-mutating list.
- **Reference and normal path.** [LuaJIT `table_concat`](../third_party/luajit/src/lib_table.c)
  resets a scratch buffer. [`lj_buf_puttab`](../third_party/luajit/src/lj_buf.c)
  reads integer keys, rejects an unusable element, writes strings, numeric
  text and separators, then the caller interns the result. The old BIOS
  `concat_range` instead constructed and interned both halves of a tree.
  TS and C++ now borrow the current list's array view, use its hash part for
  other integer keys and build one result in the CPU's reusable byte buffer.
  There is no input copy, intermediate guest string per number, size prepass,
  per-byte debit, or private continuation on an ordinary list.
- **Where Lua 5.5 actually costs more.** LuaJIT reads raw keys; PUC's
  [`addfield` and `tconcat`](https://www.lua.org/source/5.5/ltablib.c.html#tconcat)
  use ordinary indexing. BMSX follows a forwarded table on a miss. If the
  lookup actually calls Lua, sharing scratch across that call would destroy
  a nested result. BIOS runs the method on its actual receiver in an ordinary
  Lua frame. Only already-produced nonempty bytes must survive: a stack-rooted
  16-byte leaf record plus its backing (and ordinary allocator/GC overhead).
  Growth is geometric; there is no reference array, list copy, suspended
  hash, custom return instruction, or save-state cursor. Abandoned buffers
  are collectible. With a saved prefix the string pool consumes its backing,
  transferring it on a miss or releasing it on an intern hit; it does not
  allocate a second complete guest result. Compare PUC's
  [`newbox`, `prepbuffsize`, `luaL_pushresult`](https://www.lua.org/source/5.5/lauxlib.c.html#luaL_pushresult).
  The opaque value needs GC/barrier and debugger classification, but adds no
  new branch to the generated general GC-edge range check. As in LuaJIT's
  `rec_upvalue_constify`, native immutable capture folding does not pin a
  userdata's backing. This is library-call lifetime, **not** suspension
  inside a primitive on a small grant.
- **Independent proof.** [One Lua source](../tests/fixtures/lua_table_join.lua)
  checks byte strings, real signed keys, numeric conversion, independent
  nested results, a thrown object, and enough abandoned prefixes to exceed
  RAM cumulatively without exhausting it. It runs on PUC 5.5.1 and through
  the ROM and BIOS compilers. Both TS modes and scalar/native C++ (QEMU
  Cortex-A7) complete at O0/O3, including collection, machine save/reboot
  and restore inside a nested lookup with *both* prefixes live. This tests
  our own rewind, not yieldability or PUC's incidental callback schedule.

**ARM cost.** [Fixed-input fixture](../tests/benchmarks/luajit_compare/fixtures/table_join.lua),
64 fields, 32 joins with one changing integer, 8 warm-ups then one
marker-delimited call. Compile it at O3 with the comparison harness's
`bmsx_compile.ts SOURCE OUT 3 --bios-libs` (the real base, table and string
modules, no console I/O). Same input on the pinned LuaJIT; checksum 13,879 on
all six runs. For BMSX, paired baseline BIOS/ELFs from `0b7737195` and
the changed owners, same compiler workload and library setup. Dynamic ARM
instructions / memory read events / write events, including all callees:

| QEMU Cortex-A7 | BMSX before | BMSX after | Pinned LuaJIT |
|---|---:|---:|---:|
| Interpreter | 13,554,520 / 4,853,813 / 2,004,181 | 699,672 / 194,928 / 82,064 | 202,935 / 40,233 / 12,812 |
| JIT | 11,938,848 / 4,339,029 / 2,039,947 | 692,273 / 193,557 / 83,530 | 186,852 / 34,750 / 11,209 |

The old native capture executed two recursive `concat_range` regions
(106,848 and 200,608 instructions in those bodies alone). Neither exists
now. The two remaining BMSX regions total 1,416 emitted bytes versus 3,038
before. The executed 414-byte `table.concat` region still returns through
the gate; BMSX does **not** record the byte loop. In the native-enabled run
the host join body accounts for 214,390 instructions, `StringPool::readBytes`
for 68,480 and `StringPool::intern` for 61,779 (symbol bodies, not inclusive
costs). The static Thumb-2 join body, including inlined slow paths, is 5,456
bytes; this is not a free addition to the interpreter. In the actual LuaJIT
IR, [`recff_table_concat`](../third_party/luajit/src/lj_ffrecord.c) records
`BUFHDR → CALLL lj_buf_puttab → BUFSTR` with a failure guard. LuaJIT still
executes fewer instructions in both modes. BMSX guest debit changed from
394,428 to 6,588 because the recursive BIOS instructions disappeared; this
is neither a host timing measurement nor a new per-element tariff. No
game-frame or physical Mini speedup measured.

### Decimal display: recover the value, not seven significant digits

- **Contract.** `1234566.5` is exactly representable in binary32; the old
  compiled-concatenation test required `"1234566.0"`. The [Lua 5.5 change](https://www.lua.org/manual/5.5/readme.html#changes)
  is decimal read-back for finite floats, not a particular spelling
  ([§3.4.3](https://www.lua.org/manual/5.5/manual.html#3.4.3)). PUC's
  [`tostringbuffFloat`](https://www.lua.org/source/5.5/lobject.c.html#tostringbuffFloat)
  tries seven significant digits in its binary32 build, parses, then
  retries with nine if necessary. Neither that retry nor *shortest* output
  is an oracle. Explicit format precision and the `%q` literal are separate.
- **Mechanism and cost.** In the pinned LuaJIT, `lj_strfmt.c:lj_strfmt_number`
  dispatches on the actual numeric type. `lj_strfmt_num.c:lj_strfmt_num`
  writes into bounded stack storage and interns once; `lj_strfmt_putnum`
  writes into an existing string buffer via `lj_strfmt_putfnum`.
  Its `STRFMT_G14` is for binary64, not BLua32. Our TS/C++ owners now
  take the Float word directly. The Mini SDK has integer but not floating
  `std::to_chars`. With [binary32 Schubfach (`ToDecimal32`, `RoundToOdd`)](https://github.com/abolz/Drachennest/blob/e6714a39ad331b4489d0b6aaf3968635bff4eb5e/src/schubfach_32.cc),
  the two rounding boundaries determine the digits without a parse or a
  second conversion. This replaces five-limb arithmetic with word products
  (including `umull`/`umlal` on ARM) and 616 bytes of read-only powers,
  formerly 340. C++ joins append from at most 15 caller-owned bytes, not a
  temporary string object. TS formats the same word for live values, ROM
  folding and static dimensions; BIOS-loaded code uses the ordinary CPU
  operation. No new interpreter/JIT state, opcode or guest debit.
- **Proof.** [The guest probe](../tests/fixtures/lua_float_display.lua) checks
  `tostring`, `..`, and `table.concat` against `tonumber`, including the sign
  of zero, on PUC 5.5.1 (binary32) and both BMSX compilers at O0/O3.
  TS interpreted/JS and C++ scalar/native-enabled runs completed. Separately,
  the Mini SDK build under QEMU recovered all 996,077 finite inputs in a
  million-word sample with its libc `strtof`; longest output observed: 15 bytes.
- **Measured ARM work.** [Identical Lua input](../tests/benchmarks/luajit_compare/fixtures/float_text.lua),
  128 fractional values, O3 with BIOS libraries, eight warmups and one
  measured invocation. Dynamic instructions / read events / write events:

  | QEMU Cortex-A7 | Before (`eecb81ebc`) | After | Pinned LuaJIT |
  |---|---:|---:|---:|
  | Interpreter | 495,890 / 160,150 / 65,582 | 449,999 / 151,871 / 60,078 | 160,811 / 41,181 / 19,971 |
  | JIT enabled | 521,597 / 173,244 / 79,501 | 476,861 / 165,478 / 74,510 | 83,428 / 18,648 / 11,550 |

  Checksum 7,626 throughout; BMSX used byte-identical ROMs and 10,396 guest
  cycles before and after. Its 1,014-byte region ends at `ConcatRange`;
  5,376 dynamic instructions ran inside it. The native-enabled run spent
  16,989 in `writeFloatBits` and 16,260 in `decimalText` (exclusive counts,
  not the total). LuaJIT's `lj_asm.c:asm_bufput` combines `BUFPUT` with
  `TOSTR NUM`: captured ARM calls `lj_buf_putchar`, `lj_strfmt_putnum`,
  `lj_buf_putchar` before interning the final string. BMSX still does more
  work; native-enabled is slower by instruction count than its interpreter
  on this input. These are not game frame times or physical Mini measurements.

### Boolean registers: publish the tag, not a zero payload

The [language rule for `not`](https://www.lua.org/manual/5.5/manual.html#3.4.5)
needs just the distinction between false/nil and everything else. In the
pinned [ARM interpreter](../third_party/luajit/src/vm_arm.dasc), `BC_NOT`
reads and writes the type word, and `BC_KPRI` only writes it. An untyped
`BC_MOV` still copies a full value. [`sload` / `BC_NOT`](../third_party/luajit/src/lj_record.c)
guard an imported slot's observed type once, use constant IR references for
primitive tags and fold the negation. [`asm_ahustore`](../third_party/luajit/src/lj_asm_arm.h)
omits the primitive payload register; [`snap_restoreval`](../third_party/luajit/src/lj_snap.c)
uses `setpriV` rather than reconstructing an old word.

BMSX's separate byte-tag plane allows the same interpreter store. Both
interpreters also write only the status tag into a caller's register for
protected/coroutine returns; rewind tracks the byte that was actually written.
The JS emitter and native lowering keep the tag, not an invented zero word,
through known primitive definitions, copies and exits. A previous integer,
float or reference copied elsewhere must still survive that overwrite. On a
generic native path `NOT` has a computed boolean tag: the existing compile-time
slot map can mark its word absent. That is not another guest tag, checkpoint
field, guard, or cycle tariff. Neither backend tests every untyped move for
primitiveness. Full transports and joins without a type proof can still
carry an arbitrary word.

**Measured** on the [same Lua loop](../tests/benchmarks/luajit_compare/fixtures/boolean_slots.lua),
512 toggles, eight warmups, one counted invocation under Cortex-A7 QEMU.
Dynamic ARM instructions / memory reads / writes; baseline `dd0c90b87`.

| Backend | BMSX before | BMSX after | Pinned LuaJIT |
|---|---:|---:|---:|
| Interpreter | 204,908 / 70,513 / 18,260 | 200,290 / 69,488 / 17,234 | 28,838 / 9,313 / 2,003 |
| JIT enabled | 24,756 / 4,501 / 2,070 | 22,676 / 4,498 / 1,811 | 4,250 / 623 / 376 |

Same BMSX ROM and 5,150 guest cycles; checksum 65,792 on all engines. The
two native regions shrink from 664 to 640 bytes. Inspection shows a byte
load/compare and a conditional select directly into the destination tag
register, no zero-word definition beside it. In generated JS the loop tests
`y0>1` and publishes its boolean temporary with a tag-only store. Public
entry and untyped merge paths still transport full values. LuaJIT's
108-byte trace guards the incoming flag, advances by two iterations and has
no negation left in its inner loop. BMSX has **not** closed that recorder
gap. No game timing or physical Mini speedup follows from these counts.

### Error objects: convert nil after the message handler

[Lua 5.5 §2.3](https://www.lua.org/manual/5.5/manual.html#2.3) and PUC
[`luaG_errormsg`](https://www.lua.org/source/5.5/ldebug.c.html#luaG_errormsg):
call the message handler on the faulting stack with the **original** argument,
adjust its results to one, then replace a nil error object with a string.
False and object identity survive. A regular error in this handler can call
it again; a memory-allocation error bypasses it. A persistently failing
handler must terminate; no particular retry count or wording is public.

In the pin, [`lib_base.c:error`](../third_party/luajit/src/lib_base.c)
puts exactly one argument on the stack. [`finderrfunc`, `lj_err_run` and
`lj_err_mem`](../third_party/luajit/src/lj_err.c) respectively find the
protected frame, pass one raw argument for one result, and throw OOM without
invoking a handler. LuaJIT can propagate nil and stops on the first handler
failure. The same probe on both reference engines confirmed these two
semantic differences. The [ARM fast functions](../third_party/luajit/src/vm_arm.dasc)
set up a protected frame; [`recff_xpcall`](../third_party/luajit/src/lj_ffrecord.c)
records its callee and requests a snapshot.

**Actual 5.5 cost.** TS and C++ root one short message in an existing CPU fault
slot. Only error propagation interprets nil this way. For a real handler
fault, BMSX retains nesting in five unused bits of its existing protected
record: a frame count alone cannot bound synchronous builtin-to-builtin
errors. It needs no new record, instruction hook or grant counter. A normal
coroutine close can now use nil to mean no error; the private
`CloseFailedThread` kind and the duplicate close-argument root are gone.
The result consumer adjusts zero results to nil; the C++ byte-range
accessor, like TS, only reads actual bytes. No change to either compiler
or to the guest CALL tariff.

**Same-source ARM check.** [32 protected calls](../tests/benchmarks/luajit_compare/fixtures/protected_errors.lua),
16 ordinary returns and 16 thrown tables mapped to false; checksum 288.
Cortex-A7 QEMU, eight warmups, one counted invocation, identical BMSX ROM
and 4,364 guest cycles. Dynamic ARM instructions / memory reads / writes:

| Backend | BMSX `a40e55250` | BMSX after | Pinned LuaJIT |
|---|---:|---:|---:|
| Interpreter | 584,059 / 125,192 / 70,380 | 539,738 / 118,296 / 65,916 | 17,581 / 5,678 / 2,162 |
| JIT enabled | 552,308 / 126,493 / 70,774 | 521,762 / 121,565 / 67,654 | 12,616 / 3,533 / 2,370 |

The eliminated `runBuiltinError` wrapper was a **real throw-site frame** on
ARM. Before removing it, the semantic change alone measured 584,138 scalar
and 552,274 native-enabled instructions. In the final binary, execution inside
`_Unwind_VRS_Pop` fell from 42,400 to 35,712 instructions in both modes.
The much larger remaining difference is not a Lua tariff: the BMSX scalar
capture still spent 375,376 instructions in libstdc++ and libgcc_s together.
This LuaJIT ARM build's `lj_err_throw` instead calls `err_unwind` and jumps
via the VM unwind routines. BMSX native published the same two regions
(530 bytes: the step's arithmetic/branch and the handler's upvalue/compare);
the protected call was still dispatched by the runtime. Generated JS also
exits to the CALL owner. LuaJIT recorded three traces, including into the
protected callee, with a snapshot at the real `error` call. These are counts
for exception-heavy input, **not** game frametimes or a Mini benchmark.

Separate, reproduced gap: `pcall(error, object, {})` reports a bad level in
PUC but still throws `object` in BMSX. Argument checking and source position
selection for [`error(message, level)`](https://www.lua.org/manual/5.5/manual.html#pdf-error)
are not fixed by changing error-object propagation.

**Next owner decision (not implemented): source lines for BIOS `load` are
wanted.** Extra guest RAM and guest cycles are acceptable; ordinary host
execution should see no or negligible cost. Do not fetch a line or publish
an extra PC at each dispatch, allocate line data per activation, or put a
debug guard in each trace. LuaJIT `lj_parse.c:bcemit_INS` records the source
line at emission; `fs_prep_line/fs_fixup_line` store deltas from the first
line in the immutable prototype (one, two or four bytes per entry according
to its line range). At the error, `lib_base.c:error` calls
`lj_err.c:luaL_where`; `lj_debug.c:lj_debug_frame/lj_debug_line` select the
activation and resolve its saved PC. Normal ARM dispatch does not read that
table. BMSX debug ROMs **already** carry a packed diagnostic range directory
(see `machine/bios/shell/source_location.lua:resolve`). The BIOS compiler has
source positions but `machine/bios/compiler/linker.lua:link` writes no line
table for loaded code. Reuse existing owners rather than copy ROM source
text, shell output state, or an entire AST into the CPU.

On the same named, three-frame input, 32-bit PUC 5.5.1 and the pin both
selected the error call (line 3) at level 1 and its caller (line 5) at level
2. Both left the string alone at levels 0 and 99, preserved a table error at
a valid level, and rejected a table as the level even with a non-string
error object. With stripped bytecode PUC returned just the message; the pin
added `stripped:0:`. Use [Lua 5.5's error owner](https://www.lua.org/source/5.5/lbaselib.c.html#luaB_error)
and [location lookup](https://www.lua.org/source/5.5/lauxlib.c.html#luaL_where),
not LuaJIT's stripped placeholder. Test a real location only when available;
check compile/load, error-path and ordinary execution costs separately.

### String patterns: match byte positions, not intermediate strings

The runnable pattern cart required an empty substitution to delete every
source byte, `false` in a replacement table to become text, and a plain
empty search at the final gap to fail. The BIOS also ignored `gmatch`'s
optional starting position. A source-level before/after probe on ARM
returned checksum 131 then 233: on `"ab"` the empty replacements are between
the bytes (`"!a!b!"`, three matches), and starting `"()a"` at −1 in
`"aba"` finds position 3, not 1.

- The pin's `lib_string.c:MatchState,classend,matchbracketclass,match`
  follows bytes and keeps the live prefix of start/length capture pairs.
  `start_capture/end_capture/match_capture` restore failed choices or
  compare against the original input; they do not need a Lua object for
  every attempted capture. `match_class_map` and `lj_char.c:lj_char_bits`
  classify a byte with masks (%w is alphanumeric, not underscore).
  BMSX keeps one scratch capture stack per call/iterator and uses the
  same masks in 288 immutable ROM bytes. Only real branching needs
  backtracking state; public captured strings are made on demand.
- `str_find_aux` and `lj_str.c:lj_str_find/lj_str_haspattern` distinguish
  plain search. `lj_ffrecord.c:recff_string_find` records an eligible plain
  search; it does not compile this general pattern iterator. The pin's
  `string_gmatch_aux` cursor and `string_gsub` are **not** the language
  oracle for adjacent empty matches. [PUC 5.5](https://www.lua.org/source/5.5/lstrlib.c.html#gmatch_aux)
  remembers the last accepted end, as required by the
  [multiple-match rule](https://www.lua.org/manual/5.5/manual.html#6.5.1).
  On `"abc", "()a*()"` PUC returned 1:2, 3:3, 4:4. The pin also returned
  2:2 and ignored the optional starting position. BMSX keeps the endpoint
  and checks it on successful matches; no CPU continuation or tariff added.
- `add_value/string_gsub` distinguish a text, table or function replacement;
  false/nil retain the match, but it still counts. Only an argument **tag**
  distinguishes the three modes. One private tag dispatch (TS/C++, fixed
  builtin price 1 per gsub call) admits the template/lookup/call once, not
  a type-name conversion and reparse per match. The BIOS owns traversal,
  grouping of unchanged spans, actual Lua calls and table indexing. Its
  output chunks are allocated only for a supplied replacement value (not
  for false/nil) and share the existing table join. Unlike a single
  unbounded host fast function, BIOS backtracking and
  callbacks can service actual guest deadlines via ordinary execution.
  This does not establish that the remaining host cost is necessary.

**Same-input ARM evidence.** [Three patterned fields](../tests/benchmarks/luajit_compare/fixtures/pattern_words.lua),
O3 real linked BIOS, Cortex-A7 QEMU, eight warmups and one counted call,
checksum 64 throughout. Dynamic ARM instructions / read events / write events:

| Backend | BMSX old matcher | BMSX new matcher | Pinned LuaJIT |
|---|---:|---:|---:|
| Interpreter | 791,969 / 277,840 / 116,051 | 571,732 / 197,982 / 71,326 | 6,911 / 2,064 / 1,097 |
| JIT enabled | 781,069 / 280,407 / 127,097 | 420,265 / 146,674 / 61,131 | 6,946 / 2,069 / 1,102 |

BMSX guest cycles were 24,391 → 18,765; the pin used its C matcher with
no published trace. There is a **code-size regression**: BMSX published
10,996 native bytes in eight regions, previously 5,434 in seven. Compared
with the intermediate conditional byte classifier, ROM masks made scalar
execution slightly more expensive (543,441 → 571,732 ARM instructions)
and native-enabled execution cheaper (531,722 → 420,265). The Thumb-2
`class_match` region masks the index and reads bytes, but retains slot tag
guards, mapped address selection, credit exits and cold branches. Generated
JS also executes guest blocks; it does not have a compiled pattern fast
function. These counts include callees; they do not predict a Mini frametime.

### Arithmetic events: a non-Number operand leaves the fast path

Lua 5.5 coerces a String numeral for arithmetic (lstrlib `arith`, not for
bitwise operators) and otherwise calls the first operand's event metamethod,
then the second's (`luaT_trybinTM`, LuaJIT `lj_meta_arith`).

- **Actual interpreter cost.** Each arithmetic handler first tests that both
  operands are Numbers (C++ one combined compare of the adjacent tags,
  `valuesAreNumbers`), then runs the unchanged numeric body; the numeric
  helpers no longer test or throw for non-Numbers. Everything else goes to one
  cold `executeArithmetic` (coercion, event lookup, `invokeImplicit`), behind
  the published scalar frontier. The fused SHL/ADD/SHR pairs test each half.
- **Actual JIT cost.** No new native code: a kernel, dynamic-number or
  dynamic-word miss that was a throwing `InvalidOperand` exit is now a scalar
  replay of the instruction; a proven non-Number operand turns the row into
  `NativeReplay`. The interpreter then owns the event. Metamethod calls are not
  recorded into a trace (LuaJIT does record them).
- **Actual compiler cost.** The SSA optimizer proves Numbers and Strings
  (constants, numeric `for` control registers, copies, phis, and arithmetic
  or `..` on proven operands) and hoists only arithmetic and concatenation
  with proven operands out of loops. Integer `//`, `%` and the bitwise
  operations stay in place, since they can fault. Arithmetic on a parameter,
  field or call result is unproven and stays in the loop; only a JIT can
  speculate there (LuaJIT's parser does no CSE or LICM either). CSE was never
  lost: value-numbering copies only ever resolved constants and branches.
  Value-flow facts give an operator a Number result only for Number/String
  operands, and a possible event degrades closure-written locals, as `..`
  already did. Constant folding is unchanged.
- **LICM fixed alongside.** A single-block loop (most numeric `for` bodies)
  was never optimized: the loop walk pulled the blocks before a self loop into
  it, FORPREP was refused as a preheader, and the first body instruction was
  pinned as a jump target. A numeric `for` now hoists into its FORPREP block,
  where a hoisted operation also runs for a skipped loop.

### `error` positions from debug ROMs

`error` is a BIOS function (`luaB_error`/`luaL_where`): it walks the running
thread with `__bmsx_frame_header` (which now also reports the protected-call
flag, so a `pcall`/`xpcall` target's C caller counts as a level without a
line) and reads the line from the ROM diagnostics directory through
`debug/lines` (shared with the monitor). Release ROMs, RAM chunks from `load`
and BIOS frames (Lua's C library) give no position. Cost: a frame walk only
when a String message is raised with level > 0; nothing on the success path.
The BIOS's own `error` calls stay level 1, so unlike `luaL_error` they do not
name the caller's line.

### `global` declarations: scope at compile time, one check per initialization

Lua 5.5 `global` (§3.3.7, lparser.c `globalstatflag`) is implemented in both
compilers as Lua defines it. Every rule is decided at compile time:

- `global` is contextual: it starts a declaration only before `<`, a Name, `*`
  or `function`. The BIOS lexer gets a one-token `lookahead`, which only a
  statement that starts with that name asks for.
- A free name in the scope of a global declaration is "not declared" unless a
  collective declaration is in scope, and the innermost collective declaration
  decides whether the name is `<const>`. The scope chain crosses enclosing
  functions.
- Writes to a `<const>` global are compile errors. Jumps into a declaration's
  scope follow the rule for locals.
- `local` also takes a prefix attribute.

The one run-time cost is `ERRNNIL A`, a new instruction. An initialization
(`global x = v`, `global function f`) reads each global back after the values
are evaluated and faults with `global already defined` unless it is still nil.
It checks and stores from the last name to the first, as `initglobal` does.
Fault messages are fixed reason strings, so the name is not in the message.
A declaration without values emits nothing.

Neither compiler gives a declared global storage of its own: it is the same
GETGL/SETGL slot, or the environment table in `load`. BLua's link-time
`require`, the memory maps and the reserved intrinsics are language forms,
not globals, so declarations do not govern them. Generated JS leaves the
block through a `GlobalDefined` exit when the check fails. The C++ JIT hands
the instruction back to the interpreter (`NativeReplay`): it runs once per
declaration, so it gets no native lowering.

The BIOS declares the library it defines as `global<const>` in `base.lua` and
`library.lua`, so the BIOS cannot assign these names itself. Lua scopes such
a declaration to its chunk. Carts still see ordinary globals: they can
assign them, and initializing one again with `global` faults. Making a BIOS
`global<const>` a ROM symbol that no program can write is a separate step.
It would let the compiler resolve the value at link time.

### Function identity: a capture-free ROM function is its record

Lua 5.5 (§3.4.4) leaves open whether two evaluations of a function
expression give the same function. PUC 5.2-5.3 cached closures, and 5.4
dropped the cache. BLua32 fixes it: a published ROM record with no upvalues
is a light value, `ValueTag.RomFunction` (12), whose payload is the record
address. It is Lua's `LUA_VLCF` for Lua code.

- `CLOSURE` on such a record writes the value and allocates nothing. Every
  evaluation gives the same function: `==`, `rawequal` and table keys compare
  the address. It has no GC edge.
- A record with upvalues, or one in RAM (`load`), still gets a closure. Program
  and exception entries enter a RomFunction when the record is ROM-backed,
  and a closure with no captures otherwise.
- A frame slot holds a Closure or a RomFunction. The tag byte selects how to
  read the domain, prototype and capture count (`functionDomain`,
  `functionPrototype`, `functionCaptureCount`). A RomFunction's domain follows
  from the ROM range. A coroutine's entry is a full Value: a thread record
  gained an `EntryTag` word (84 bytes).
- JIT: a fixed call plan or an inline target records whether its callee was a
  RomFunction. The guard is then tag + payload == prototype: no closure
  record read, no captured-closure snapshot word. The fixed-call gate and the
  return gate carry the callee as a Value (`pendingNativeFunction`).

Cost: one extra tag in function predicates (`valueTagIsFunction`,
`valueTagIsLuaFunction`) and one tag test where a frame's function is read.
Deleted in exchange: the canonical static-closure index, its sweep/retire and
restore re-indexing, and one closure allocation per evaluation of a
capture-free function expression.

Constant folding (phase B of `plans/bios-rom-symbols-20261211.md`) adds no
machine cost. A local that is never written and holds a capture-free function
or a builtin is read by nested functions as a pool constant (LOADK of a
RomFunction or BuiltinFunction) instead of a GETUP. This is transitive, so a
function that only uses such locals becomes capture-free in turn. The
validators accept the two function tags in the constant pool.

BIOS `global<const>` across images (phase C) is a BLua32 extension: in Lua 5.5
`global<const>` is per chunk. Cost: global name records grow from 4 to 16
bytes (flags and a linked value), and `setglobal` does one ROM read for the
const flag. The interpreter and the JIT pay nothing: SETGL has no check because
the compiler refuses the write, and a linked read is a LOADK instead of a GETGL.

`error(msg, level)` counts inlined calls as levels (Lua 5.5 §6.1, luaL_where;
LuaJIT also keeps inlining invisible to levels). Before this fix an inlined
`<const>` closure had no frame, so level 2 named the wrong function at O3.
Cost: debug-ROM frame records grow from 28 to 36 bytes (the inlined call's
line/file and column), and the BIOS error walk does a scope lookup (binary
search for the function plus a scan of its frame records) per physical frame
it passes. All of this is on the error path. Release ROMs have no diagnostics
directory, so the depth is 0 and positions are absent as before. The
interpreter and the JIT pay nothing.

### Library namespaces: static tables in ROM

In Lua 5.5 the standard library tables are ordinary tables. A program may add,
replace or remove fields (`string.trim = ...`, `math.floor = nil`), and the
string metatable's `__index` names the same mutable `string` table. BLua32
deviates on purpose. The BIOS library modules are const modules, and each
namespace (`math`, `string`, `table`, `utf8`, `coroutine`, `os` and the
compiler API) is a RomTable: a static table record in the BIOS image. A write,
including `rawset`, faults with the read-only reason. A RomTable has no
metatable, so `setmetatable(string, ...)` faults as well, and a missing method
on a string value is nil rather than a fall-through to a metatable. A cart that
needs a helper writes its own table, for example `local strings = { trim = ... }`.
String values index the BIOS `string` table, which header word 100 names.

What this buys:

- A namespace read with a known key folds at compile time: `math.floor(x)` is
  LOADK + CALL instead of GETGL + GETFIELD + CALL.
- Boot does not build these tables, and the collector never marks them.
- The string index needs no CPU state, no GC root, no save-state field and no
  builtin to install it.

Cost:

- A dynamic read of a RomTable is a hash probe over the ROM view, like a RAM
  table. RAM table fast paths test `tag === Table` first and are unchanged.
- `s:m()`: the C++ JIT records the ROM entry as a constant probe, so a trace
  pays nothing. The TS generated code and both interpreters do one ROM
  lookup per call.
- The measurement on the SNES Mini (string-method loop, dynamic ROM reads)
  is open; see phase 6 of `plans/rom-tables-20261211.md`.

## Open decisions and remaining implementation costs

- **Heap pacing is still complex.** The logical collection target and the
  physical allocator's estimate, runway and credit both drive host assists.
  None is a guest clock. Before keeping both, separate the actual memory
  capacity promise from the choice of when to collect; do not silently
  change capacity or give a cart a way to depend on this pacing.
  [Mini frame measurements and replay counts](runtime-architecture-20261213.md#1-allocation-and-collection)
  now separate these triggers. Host call 57 takes about 10 ms of GC in both
  games. Logical debt dominates the step count there. Physical reservation
  pressure accounts for all 73 ordinary steps in Pietious call 69. The split
  is implementation policy. No Lua 5.5 feature cost is inferred from it.

- **Generated string operations.** The library join no longer recursively
  invokes `..`. The native call still goes through the BIOS/builtin boundary;
  it is not LuaJIT's recorded buffer call. The native `..` operator itself
  still lacks buffer lowering. Neither gap requires reviving byte tariffs or
  suspending midway through a primitive for credit.
