# Unit test contract review — work list

This is a working record of decisions, not certification of the suite. A test
can be removed outright when its only failure is an allowed implementation
change. Retain independent oracles for program results, effects, tariffs, real
faults and resource bounds. A regression in a specific algorithm can warrant
an implementation test, but its result must not become cross-backend semantics.

| Reviewed contract | Decision / observable replacement |
| --- | --- |
| BIOS table ranges, concatenable elements, numeric select, print result count | Exercise guest Lua including nil positions, invalid numeric selectors (even if their results are discarded), argument faults and metatable reads. The same fixture runs on PUC Lua 5.5.1. No check for a particular compiler opcode. |
| Heap allocator differential runner | Slots in the workload are logical allocation IDs. Check live initialized bytes, resizing, non-overlap, alignment, refusal under pressure, and own replay. Do not compare returned addresses, unused words or total RAM between allocators. |
| GC stress differential runner | Force collection/rewind and check the agreed guest results. Reject missing pressure or unfinished runs, not differences in the number of internal allocation attempts. |
| GEO with one cycle of credit | Test a genuine bounded instruction with a known debit and check the resulting device debt/deadline. No requirement for native code to stop in the middle of a larger group. |
| Frame top, bases and extents | These are private slot indices/counts, not flag carriers. Normal calls, varargs, result placement and own restore exercise them. Remove fabricated closures and out-of-backing vararg windows from the frame-chain tests. Keep real Flags, including result-top extension, and the public bus contract. |
| Weak table modes | Probe observable reachability and own rewind using the three documented modes. Noncanonical spellings and nonstring modes have no general conformance oracle. Lua 5.5 ephemerons, not LuaJIT self-retention: see the shared cycle/chain case and the measured collector cost below. |
| Captures and constants at rewind | Resize a real defining stack, close its capture, write its cell through the upvalue owner and restore. Run the same ROM after perturbing a live register; never splice a different tag or constant into a private checkpoint. |
| Table borders, numeric keys, empty strings, freed objects | Assert a legal border (including the BLua32 max integer), presence, lookup after growth, signed-zero key aliasing, reclaimed space and re-interned contents. Delete fixture-forged backing/key words, exact bucket/hint/reuse-address requirements and the demand to collect the empty string. |
| Guarded native array reads; register-cache and snapshot transfers | A table lookup returns nil/false/true by tag; it need not preserve an arbitrary word. Use Integer and raw Float bits when proving independent value lanes or rewind. A nil read with a metatable must still take the method-capable exit; a stored false must not. |
| Resident scalar ADD/SHL and SHIFT/XOR pairs | One positive grant admits the bounded pair and pays for both opcodes. An unfunded following group does not start. Do not prescribe a yield inside that pair, assert decoder enum labels, or impose the same grouping on every backend. Real ROM tests keep source stepping, sparse observers, invalidation and second-instruction faults. |
| Toolchain probes of live BIOS / keyboard source | Delete the assertion that the first four data bytes and a private symbol must name the RNG. Rewind between guest draws and compare the four returned values after replay. Drop the test that counts keyboard manifest entries and edits exact C++ argument spellings; keep the independent parity-tool fixture and the real shared keyboard input/effect runner. |
| Browser D-pad and touch keyboard | Player and Studio use the same rendered page template. Delete nine checks of literal SVG markup, exact stroke widths, change order, animation duration and copied CSS formulae. Test touchable key height and unclipped legends on real viewports, all 16 guest direction masks, hit bounds, an unchanged idle DOM, and actual painted digital/analog contours in Chromium at DPR 1/2/3. Keep the separate product packager tests. |
| Value vectors and published state | Drop cross-backend equality of hash outputs, forced collisions, raw primitive padding and table length hints. Numeric tags and bits (including NaN and signed zero), reference identity, live extents and public RAM still compare exactly. Both formatters have an independent rational decimal oracle. Physical slot-plane, own-rewind and iterator continuation tests remain separate. |
| Host keyboard and controller | Test keyboard feedback against pixels of the actual hittable key, sampled HID values, source cancellation and eventual release; on native render each page over a known scene and check ink and transparency per reachable key. Drop exact palette, draw count/order and generation increments as requirements in these probes. Other bitmap layout/conformance probes still need review. |
| Comparison operators, method identity, rewind | Drop the cross-products that called both BMSX implementations (or the same low-level helper) their own oracle, including fabricated object IDs. An unchanged guest fixture runs in PUC 5.5, scalar TS, generated JS and native-enabled C++; mutate a metatable of a warmed operand, fault on mixed ordering, suspend in a method, retain the first result and prior effects across own rewind. Keep precise WIDE/skip fetch faults, numeric bits and the fixed comparison tariff. |
| Boot GC accounting, constant banks and library faults | Observe resources before the operation rather than hardcoding the number and spelling of permanent boot strings or the cost of scanning them. C++ joins TS in perturbing a real register and restoring an authentic checkpoint, not changing private constant lanes under immutable ROM. That review did not change machine memory quotas or GC tariffs; the internal GC tariff has since been removed. A time argument error is not an exact diagnostic sentence; an explicit hex float passed to tonumber is a number, not a parse failure. |
| Math RNG and integer arguments | Drop LCG state/first-value/multiply-high/no-draw-on-error oracles. Compare exact **public** seeded results with PUC Lua 5.5.1 (32-bit), including non-power-of-two rejection, seed arity, lossless string coercion, own replay and argument errors. No seed address or collector layout assertion. |
| Value presentation and format | Replace the oracle that requires calling a mutable global and formatting a table as the literal `"table"`. Check methods and errors, real default identities, result arity, integral arguments, exact binary32 ties, byte strings and source literal round trips. Lua widths/precisions are not C `*`/unbounded fields. Test the actual firmware's formatter against PUC outputs, not helper text or a count of internal calls. |
| Immutable string records | Remove fabricated records crossing the physical RAM end, fake lengths and byte edits inside existing interned strings. Use two genuine colliding byte strings, real over-limit concatenation from repeated live operands, and mutation of actual registers around own rewind. Keep direct ROM/socket addresses and public mapped-string admission tests. |
| Admitted string operations | Replace partial-buffer and byte-debt assertions with one positive grant, the length-independent debit and an atomic published result. Check long/binary strings, empty neighbours, 0/3/513 range operands, true fault PC and unchanged destination on OOM. No private scan cursor, root bank, mutation of interned bytes, or requirement to expose an unfinished primitive. |
| Ordinary concat and real method returns | The unchanged `tests/fixtures/lua_concat_contracts.lua` checks right association and parentheses, left/right dispatch, errors (even if discarded), non-string and absent first results, observable repeated calls, builtins as methods, an actual coroutine yield and own rewind. Distinct from the BIOS table join, which errors on a bad element even if it has `__concat`. Test true CALL result counts, not impossible counts forged in private frame words. |
| Returning into a concat prefix | Check the value after a real yield/resume, a second error caught by the *outer* protected call, and a chain of builtin methods. No guest program needs to suspend halfway through an ordinary join or observe a CPU pending-concat latch at a grant boundary. Collection must preserve a real root, not paint it a prescribed color at an intermediate instant. |
| Table field resolution and guest tariffs | A hit, an absent/deleted field, insertion or an inherited field pays the fixed opcode cost. Check returned values (including stored false), actual method calls, collision handling, committed writes and own replay. Do not prescribe an allocator slot, previous value probe or extra debit to detect a miss. Test device-deadline settlement separately with a known accepted CPU debit, not with a very long string. |
| Builtin costs and table copies | Instead of asserting a three-field price descriptor full of zeroes, execute the actual CALL through HALT. Identical live contents with different reserved capacities pay the same price when GC is not due. The result is a separate table preserving aliases, holes and identity keys. Under real collection pressure the copy sees the surviving weak entries; do not compare GC microsteps, backing sizes, cache bytes or absolute addresses. |
| Number32 comparison matrix | The standalone C++ suite still treated ordering a boolean or nil as false and used the production numeric comparison for its own expected values. Check known ordered/unordered numeric pairs and equality results, and check a guest ordering fault at the issuing PC. No carry-over from a preceding fault handler. |
| Private hash backing and keys | Delete the rehash test that changes a stored key behind the table's back. Test cached lookup against two genuine interned keys (`field` and `field\0`), not a manufactured String ID or a forged backing address one RAM length above its allocation. Real collision/growth tests retain the mappings. No change to public bus mirroring. |
| Table growth, rawset and allocator | Delete grants that prescribe exact numbers of scanned/cleared/moved slots and tests that manufacture partial rebuilds in a save file. Cover atomic SETT/SETI/SETFIELD, normal/protected rawset result placement, aliased roots, sparse false/nil and numeric bits, real OOM at the WIDE PC, and rewind. Verify a queued VBlank samples the published write. A Lua table need not retain its empty array backing. The allocator no longer exposes an uninitialized resize reservation only to let a caller complete a staged copy. |
| NEXT and fresh tables | Test cardinality (one nil or a key/value pair), all surviving entries in either order and continued iteration after deleting the key just returned. Do not select test keys by physical bucket, pass keys never returned by next, or require keys in numeric order. A table created with reservation hints is initially empty, independent of rounded capacities or the kind of exit that generated code used. |
| CALL / RET / VARARG, protected calls and coroutines | Remove per-slot price assertions, interior grant endpoints and forced native back-copies via a forged private return base. A real caller selects result count. Test fixed vs open, missing vs discarded, zero vs one nil, trailing nil, false, surviving captures on RFE/unwind, and returning through yield and xpcall. A weak table may visit the coroutine key last; require the surviving keys exactly once, not a specific successor. |
| CLOSURE and upvalues | Require a write through one binding to be visible through another for the same local, even after return. Exercise native/JS access to a real open slot overlapping a call argument, closed-cell GC barriers and distinct locals across GC rewind. Do not fabricate private upvalue chains, price descriptors, compare allocator occupancy on a descriptor fault, or use thousands of bindings to the same slot as proof that the collector traversed thousands of open cells. Keep the faulting WIDE PC and unchanged guest destination. |
| Internal GC and guest clocks | Same fixed guest tariff with and without allocation pressure, including protected OOM. Check actual device deadlines, roots, results and own replay. Do not prescribe per-word guest charges, the number of cells scanned, the lifetime of an unreferenced open cell, or cross-backend equality of private barrier bytes. |
| Escaped variables and coroutine lifetime | Two closures still share and update their variable after the defining coroutine and an unrelated local disappear from weak values. Retain the same-cycle mutation case: a write through a live open capture during marking must survive. Do not compare raw cell addresses, open-chain links, queue cursors, or an exact number of marking calls across executors. The large-scope test uses guest stops and each core's own checkpoint. |
| Closing a lexical scope, firmware `load` and live code replacement | Discard the implicit-close-on-bare-RET and private frame-flag oracles. Run the same closures through both compilers, observe distinct iteration variables, nested break, an early return reached by goto, and a RAM grandchild's literals after GC. A native exit and a source edit must preserve the value of a real outstanding capture, including after a borrower returns or its reader disappears and is restored. Check what that reader returns, not cell flags, slot-limit counts or addresses. |
| Detached Studio FSM recorder | Delete the hash-chain guest-cost calculation (the lookup now returns no cost), the private cache-slot oracle and the requirement that recording must be slower. After another 10,000 real transitions, a detached recorder still has its last published sequence; keep the two existing guest-work ceilings, with no layout-dependent allowance. |
| Captured arguments | Normal Lua source which captures both the original variable and a callee's parameter must keep the variables independent. Separately test a real raw fixed-call window which borrows the caller's captured slot: the borrower's return must not close it. Do not require two private cell identities for a fabricated second binding to one physical slot. |
| Function metadata and MMIO | Real ROM functions and RAM-loaded closures work. Binding a function must not read a device register, even if it supplies plausible words. A changed RAM prototype affects a new binding, not a closure already bound. Keep genuine observer IRQs and writes to executable RAM separate from function creation. |
| Runtime replay from the first cart tick with an active APU voice | Compare the anchor's tick and machine effects, and every subsequent observation including exact guest cycles elapsed from that independently selected event. Keep absolute clocks in each backend's save/restore/seek comparisons. No matched-budget runs, tolerance or event alignment after the anchor. |

LuaJIT `src/lj_tab.c:lj_tab_len,lj_tab_len_hint` search for a valid border,
not a public cache/bucket value. `src/lj_str.c:lj_str_new` returns the global
empty string. Neither strategy is mandatory for BMSX. The full boot cart test,
not just the TS unit, must reject nil elements in a specified concat range.

For frames, LuaJIT `src/lj_state.c:resizestack` relocates base/top and open
captures to valid backing. `src/lj_frame.h` separately encodes frame link/type
information: stack extents are not containers for arbitrary payload bits. BMSX
keeps slot indices in guest-private records for GC, debugger and save state;
the TS VM, C++ VM and native return emitter now consume those numbers directly.
The runtime producer reserves the two full planes at once: `ArgumentPlacement::forEntry`
bounds the activation; `Thread::reserveFrame` / `CPU::ensureRegisterCapacity`
grow it before binding or extending a receiving window. Zero copied results
never dereference the source; overlapping arguments/results still move before
padding. Global and constant banks also allocate complete planes. Rewind
reattaches these backing blocks, not arbitrary synthetic spans. Accordingly,
remove the private wrap paths in TS `ValueSlots`, C++ `BasicValueSpan`, frame
initialization and native dispatch. Keep dirty-page tracking, endian handling,
exception slot reservation, source-instruction validation and public bus
mirroring. LuaJIT keeps actual TValue storage; BMSX retains words and tags in
two planes for its BLua32 value model. A shared guest check descended 80 calls,
returned an escaping mutable capture and a tuple containing nil; PUC 5.5.1,
LuaJIT, both TS backends and the C++ native-enabled runtime completed it.

For this array path LuaJIT `lj_record.c:rec_idx_key` bounds an AREF against
the live array size; `lj_record_idx` records a typed load and checks for
metamethods on nil. `lj_opt_fold.c` forwards matching loads, and
`lj_asm_arm.h:asm_ahuvload,asm_ahustore` keep an observed primitive tag
but require no separate payload register. `lj_snap.c:snap_restoreval` uses
`setpriV` for primitive values. In BMSX SLJIT, after the tag and any nil
metatable guard, the primitive result has a tag recipe, not a loaded or
zeroed word. A runtime move of a value of unknown type may still copy both
planes. Numeric bits (including NaN payloads and negative zero), references,
and public RAM are unaffected.

**Nil ranges and iterator control (resolved).** Storage, argument padding,
returns, and generated-block tests used to compare cleared slots against a
raw zero word. The replacement model checks the nil tag, exact cardinality,
untouched neighbors and every meaningful payload. The mixed storage test
uses real integer/float tags and still verifies the exact transported bits.
A fixed instruction price replaces the separate per-slot debit in the
independent charge oracles. Empty, one-slot, short and wide clears exercise
both native lowering paths. Host and BIOS compilers can issue the range
instruction without asking the guest to clear anything.

One raw assertion was hiding a language bug: `ITERN` interpreted the
payload of any nil as a traversal position. A nil with payload 73 must
start a traversal just like any other nil. The tests now delete the returned
key, check every remaining mapping once without prescribing order, and
continue after real restore. A separate raw-instruction fixture verifies
the same continuation when results overlap the hidden control. No test
requires a particular cursor number. The private control is a distinct
non-GC value, as in LuaJIT's `LJ_KEYINDEX`, not a new kind of Lua nil.
The C++ `--execute-rom` output and the TS completion observer now compare
the same published values, not the incidental word bits of nil or booleans.
[Mechanism, costs and ARM comparison](lua55-complexity-review.md#nil-ranges-and-table-iteration).
Focused validation: 392 TS/JS, compiler, ROM-observer and IDE tests (both
native runner variables enabled); 17 CTests; 10 shared table-iteration
cases including restore. This is coverage of this contract, not all tests.

For strings, LuaJIT `lj_obj.h:strdata`, `lj_str.c:lj_str_alloc,lj_str_new`
own one header and contiguous bytes; a hash and length match still requires
comparing the actual bytes. `lj_record.c` uses `lj_str_cmp` for string ordering.
The BMSX allocator returns `RAM_BASE + offset` to an admitted complete record;
ROM records have separate socket-specific immutable backing. Neither legitimate
owner supplies a string split across the RAM seam. Byte access, hash, equality,
slice, copy and compare now use one contiguous range. String assembly now hands the pool
one contiguous candidate; a hash and length match compares exactly those bytes.
Only a slice borrows a guest record across admission. A forced collection
checks that real borrow and reclamation of unrelated storage.
In an x86-64 native builtin capture the in-range `string.byte` path loads length
at +8, checks the index and reads one byte at +16+index, with no RAM mirror masks.
LuaJIT's trace for the guest loop holds that immutable byte load outside the loop;
BMSX's observed leaf still has the call guards and result publication. These
are instruction observations, not ARM timings. The same guest concat/slice/byte
loop passed on PUC 5.5.1 (`LUA_32BITS`), vendored LuaJIT, TS (two modes), and
the C++ native-enabled runner.

**Open:** a one-buffer library table join, specialization of generated concat,
remaining format conversions, nil iterator cursors versus
unused primitive payload bits, logical versus physical
heap quotas. The opcode set and the hardware
model are in scope; see the [temporary cost log](lua55-complexity-review.md)
for the numeric-for reproducer and competing lowerings.

**Coverage:** the Lua/CPU tests named by a decision above were examined for
that decision; adjacent assertions are not automatically approved. Do not count
filename searches as test-by-test review. A reproducible inventory (`git ls-files tests`, suffix
`\.test\.([cm]?[jt]s|lua)|_test\.(c|cpp|py)` at end of name) gives
1,126 files at `8baf3ad5c` and 1,125 after dropping the RNG source-layout
test. It excludes some fixtures/runners and is **not** a count of reviewed
tests. The 617 Studio files, remaining host/platform/carts/ROM packer areas
and compiler/machine assertions not named above are not signed off. Running
the whole machine suite verifies integration, not the validity of all its
oracles.

Earlier integration check (before the comparison/presentation changes): 1,830 machine tests (none skipped), 65 selected
native CTests, 62 host tests and 35 browser/packaging tests passed. The
allocator differential and all nine GC stress cases passed. The shared Lua
library fixture also completed on 32-bit PUC Lua 5.5.1, the two TS execution
modes, and the native-enabled C++ runner. These checks do not measure speed
or certify the rest of the repository.

Comparison and presentation integration (4 December): 1,827 machine tests
with all four native fixture runners, 65 native CTests and the actual
headless emptycart BIOS builtins test. All 229 binary32 decimal cases also
ran against an independent LUA_32BITS PUC 5.5.1. The GEO race test now switches
to single-cycle observation before guest hardware setup, not immediately
before its command store: a coarse boot offer could retire HALT itself before
the test began observing it. No change to device behavior or timing.

After unchanged-string reuse: 1,829 machine tests, no skips; 65 native
CTests; nine GC-stress cases, allocator conformance, cross-core runtime replay
and host/libretro rewind. The binary string grant/rewind probes were also
run separately after removing private collector/cursor assertions. No
hardware, FPS or project-wide manual review is implied.


After fixed string/field and builtin-copy tariffs and direct delivery of
concat method results: 1,831 machine tests (all four native runners, no
skips), 74 selected native CTests including the standalone CPU32 suite,
nine GC-stress cases, allocator conformance, the
headless BIOS builtins cart, and cross-core runtime replay including libretro
rewind. The same guest concat fixture ran in 32-bit PUC 5.5.1, vendored
LuaJIT, both TS execution modes and native-enabled C++. None of these counts
certifies unreviewed assertions or establishes a host-performance gain.

After removing mid-rehash execution: 1,818 machine tests passed (none
skipped); 74 selected native CTests passed. The bulk-cost probes were also
rerun after making their nil/boolean comparisons semantic. Removing
unnecessary array payload clearing exposed a real example in the cartlib BIN
test: the decoded hole had tag Nil and a nonzero payload. The test now checks
Nil; surrounding integer, float, string and nested-table checks are unchanged.

The Clang/LLD 21 embedded allocator rebuild check, logical-handle allocator
conformance, nine GC-stress cases with own rewind, and runtime replay
(including both TS ↔ C++ modes and libretro rewind) passed. This covers the
changed storage, collector and save-format paths, not all tests in the
solution. The two same-input native/LuaJIT/PUC comparisons and actual
generated-code observations are in [the temporary cost log](lua55-complexity-review.md).

After fixed call/return transport: 1,779 machine tests (none skipped),
75 native CTests, nine GC-stress cases and runtime replay including libretro
rewind. The 10 guest + 7 host coroutine cases passed in both backend pairs
(TS interpreter / C++ native OFF and JS generated / C++ native ON); the
same protected/coroutine transport case also passed in LuaJIT and PUC 5.5.1.
The replacement RFE test ran a real NMI, then called the escaped getter in
a fresh frame. No game frame-time claim or project-wide sign-off.

The replay fixture exposed an old boot assumption. Tracing the same ROM:
in the scalar and generated TS executions the BIOS IRQ-status load at PC
`0x2d0d0` saw the interrupt on poll 53 and 54 respectively. One more
actual 11-cycle loop retired before the cart started its raster timeline.
All subsequent sample intervals matched exactly. Do not prescribe an
identical BIOS polling count or refund a real loop to align absolute clocks.

After fixed-price closure construction: 1,777 machine tests (all four
native runners, none skipped), 75 selected native CTests, nine GC-stress
cases in both backend pairs with live collection rewind, runtime replay
including libretro rewind, and the 10 guest + 7 host compiled coroutine
cases passed. The same raw ROM reproduced the duplicate-capture bug before
the change and returned the corrected value afterwards. The separate Lua
comparison and generated-code observations are in [the temporary cost
log](lua55-complexity-review.md). This is not a review of every unit test.

After removing GC work from the guest clock and restricting function metadata
to ROM/RAM: 1,771 machine tests (none skipped) and 76 selected native CTests
passed. The nine GC-stress cases passed in both backend pairs with their own
live-collection rewind, as did cross-core runtime replay, host rewind and
libretro rewind. The BIOS `load` test exercises a real RAM closure; device
handlers in the invalid-metadata tests saw no reads. The focused call tests
also returned the correct shared variable after a real allocation refusal
and collection, without asserting a private cell address or a retry count.

After changing open-variable ownership: 1,775 machine tests (none skipped),
76 selected native CTests, the ten GC-stress cases on both backend pairs
with independent rewind, 24 frame-evaluation cases at O0/O3, compiled
coroutines (10 guest and 7 host cases), and runtime/host/libretro replay
passed. After reusing the already-loaded sweep header, the affected machine
and native tests and conformance runners were run again. A negative control
suppressing only the final reread of the captured variable made the Lua
mutation probe return false. No timing of weak clearing in an ordinary cart
and no private capture-cell layout are inferred from these tests.

After making scope exits, not bare RET, responsible for closing captured
locals: 1,775 machine tests (none skipped), 76 selected native CTests,
25 frame-evaluation cases at O0/O3, ten GC-stress cases with own rewind,
compiled coroutines and cross-core/host/libretro replay passed. The same
loop/break source returned 110, 220, 3, 23 in ROM, through BIOS `load`,
in vendored LuaJIT and in 32-bit PUC 5.5.1. The native borrower regression
failed on the captured value, not on how many slots a trace retained.
A separate Studio Hot Resume probe returned 100 instead of 41 when the
last reader disappeared from the source and the slot was reused. The
corrected probe covers both a number and a table. Selected Studio,
source-correspondence and compiler/liveness tests passed; the rest of
Studio has not been certified.

With the FSM recorder detached, the 10,000-transition workload used
17,990,024 guest cycles and left its published sequence unchanged. Recording
added 2,320,000 guest cycles. Both original ceilings (20,320,024 and
2,620,000) held with no hash-chain allowance. These are guest charges,
not host timings.


### Numeric loops and banked global operands

- Replaced the wraparound numeric-loop oracle with the 5.5 result: integer
  loops stop at overflow; float steps can round back to the same value.
  `lua_numeric_for.lua` checks the same source through ROM and BIOS load,
  including wrong types, evaluation order, both directions and captures.
- Removed the TS/C++ assertions that every opcode had to be admitted by
  each JIT. Whether setup runs natively is not Lua semantics. Independent
  result tests and actual generated-loop captures cover the intended behavior.
- Allocator/layout assumptions are not part of this ISA change. Bank
  relocation, distinct effects at the same ordinal, GC barriers and fault
  attribution are still tested. While enabling the usually-skipped packed
  directory test, found the two CPUs did not even receive equivalent
  media. Both now receive the same cartridge with a real, empty TOC.
  The BIOS float runner's separate init-participant probe read the old
  image offset 0x5c, not the current init-vector field at 0x58. It now
  uses the format owner's offsets; no image layout was changed for it.
- **Separate open finding**, not fixed by numeric loops: with
  `local function f() return 7,9 end; local t={f()}; return #t,t[1],t[2]`,
  32-bit PUC 5.5 and pinned LuaJIT return `2,7,9`. The current ROM compiler
  emits a single result for that final list field; TS scalar/generated and
  C++ execute it as `1,7,nil`. The owner to review is
  `FunctionBuilder.compileTableConstructor`, not the scalar return tariff.

### Numeric induction: test the accessed values, not the guard count

Removed the exact 0/1/3 range-check and covered-access counts from
`native_loop_bounds_test.cpp`. Some cases only built IR and never executed
it. An endpoint outside the sampled capacity, or another valid step on a
later entry, does not have to cause an exit at the first access. Retained
the issuing tariff, prior store and destination checks at a real index
exit. The raw instruction test now **executes** the body that changes the
limit and observes the last read and store.

The Lua replacement reads, writes and rereads the same key, changes to a
different table and reaches a negative hash key after a wrapped index. Its
expected table contents and sums also pass on 32-bit PUC Lua 5.5. Both
the ROM and BIOS compilers compile the loop itself. Another test uses the
actual debugger register-write operation after FORPREP and resumes the warm
native entry with a changed limit or step. Nothing asserts how many guards
or which registers a backend must use.

**Separate BIOS frontend finding:** the ROM compiler and PUC accept
`local a,b=1,2; return a+b` and `return {}`; BIOS `load` cannot parse
either (single-name `parser.lua:parse_local_statement`; braces are not
tokens in `compiler/lexer.lua` or constructors in `parse_primary_expression`).
The table-loop probe supplies its inputs from the caller so it tests the
same indexed operations in both compilers. This is a parsing gap, not an
instruction or JIT requirement; it was not fixed in the induction change.

### Open list results: which construct actually needed an instruction?

The preceding BIOS parsing gap is fixed. Multiple assignment uses existing
CALL/VARARG result adjustment; the missing operation was storing an open
tuple in a table. The ROM compiler used to ask the last call for just one
value, which silently lost later results. The BIOS could not parse that
constructor at all. Both now compile it to SETLIST. See the [mechanism and
ARM32 comparison](lua55-complexity-review.md#open-results-in-constructors-and-assignments).

- **Wrong oracles removed.** The `language_manual` integration cart required
  `select('#', empty()) == 1` after a bare return and required
  `a,b=(pair())` to yield both 11 and 22. It now distinguishes zero results
  from their adjustment to one nil, and observes 11 plus nil for the grouped
  call. It no longer asserts a byte size for its own observation struct.
  The cart was built and run, not used as a language reference.
- **Independent expectations.** `tests/fixtures/lua_list_results.lua` checks
  values, holes, side effects, aliasing and adjustment using ordinary Lua.
  The same source passes on 32-bit PUC 5.5.1 and pinned LuaJIT, and runs
  through ROM compilation and BIOS `load` at O0/O3. The frame-evaluation
  suite additionally checks `table.pack` with trailing nils and a replaced
  global `select`; the previous 1,024-result unpack test now exercises
  list growth with a pre-existing keyed field. There is no oracle for private
  capacity, addresses, the number of copies or a backend's code shape.
- **Fixture, not hardware.** The cross-domain IRQ test selected function
  2 in its two-function cart instead of function 2 in its BIOS. Corrected
  the fixture's relocation bank; no compatibility or runtime exception.
- **Validation boundary.** The focused TS run passed 222 tests (two skipped);
  the 18 selected C++ CPU/JIT tests, the compiler worker, and frame-evaluation
  parity (28 cases at O0/O3) passed. The repository-wide static parity audit
  is not green: it reports unpaired paths/symbols and pre-existing differences,
  including the missing C++ declaration of `MAX_FIELD_EXTRA_HASH_SLOTS`.
  It reports no mismatch in opcode names, encodings or prices for this change.
- **Next candidate.** BIOS `math.min/max` still do `select(index,...)`
  inside a loop, forwarding the arguments again for each comparison. That
  is not a Lua tariff or a requirement to construct intermediate suffixes.
  Check their comparison semantics and actual generated calls separately.

### Ordinary Lua calls have no inferred minimum arity

Four Studio assertions treated short local, method and member calls as errors.
The optionality tests then prescribed which guards, aliases, recursive calls
and even shadowing of `type` had to change a synthesized minimum. Removed
that oracle and its solver, not the tests for real binding/receiver identity,
signature labels, varargs, hover or snapshot isolation. Studio now checks
that these are legal calls. The same ordinary Lua fixture
[`lua_call_arguments.lua`](../tests/fixtures/lua_call_arguments.lua) checks
nil padding, open versus grouped final arguments, evaluation of excess
arguments, implicit self, and errors caught *inside* the callee. It runs
unchanged on PUC 5.5.1 and the pinned LuaJIT; the BMSX frame-evaluation
runner executes both ROM and BIOS-loaded versions at O0/O3 in TS and C++.

### Table iteration: public library versus private tags

- **Incorrect assertion:** the native builtin test grouped `getmetatable(17)`
  with invalid calls and required a fault. A present number without a
  metatable yields one nil; no arguments still faults. The replacement probes
  the actual native call and protected/unprotected tables from guest Lua.
- **Representation, not semantics:** a `__newindex` activation received a
  nil with a previous payload of 91. Two TS backend tests called that a wrong
  argument. Check its nil tag instead. Native builtin results likewise use
  the published-value comparison (numeric bits and references remain exact).
  The public invalid-next-key test requires the error, not its literal text.
- **Missing coverage, not an old explicit assertion:** BIOS `pairs` used the
  global next, always returned three values and ignored `__pairs`; the setter
  accepted a missing metatable as nil and ignored protection. The independent
  [guest fixture](../tests/fixtures/lua_pairs.lua) covers rebinding, raw versus
  inherited hooks, false protection/keys, a real starting key, yield and
  four-result adjustment without assuming any iteration order. Passed on PUC
  5.5.1, O0/O3 in TS interpreter/JS, and the TS/C++ table-iteration runner.
- **Generic for no longer drops the fourth result.** The shared
  [Lua program](../tests/fixtures/lua_generic_for_close.lua) checks empty
  loops, per-iteration captures, callable iterators/events, early exits,
  protected errors, yielding, and coroutine closure. Run unchanged in PUC
  5.5.1, the ROM compiler and BIOS `load`; a separate ROM goto and a
  checkpoint inside an actual closing method cover their own boundaries.
  Assert effects, order of nested closes, error identity and actual argument
  counts, not a bytecode shape or the location of a private record.
  [Mechanism and measured costs](lua55-complexity-review.md#generic-for-pay-for-the-fourth-value-at-scope-entry-and-exit-not-per-lap).
  Folding singleton nil into `LOADNIL` exposed further tests of stale
  primitive payloads: compiled block, heap/GC, table store and replay tests
  now compare the published nil/boolean. Numeric payloads remain exact.
- **Predict a name, admit the actual iterator.** Do not require a function
  check at each table step, or a particular JMP immediately after the step.
  Two coroutines suspend in the same `pairs` loop in either admission order:
  one visits both own entries, the other's `__pairs` starts at 17, yields
  false as a real key and closes its fourth result exactly once. The result
  is checked by the [same Lua fixture](../tests/fixtures/lua_generic_for_close.lua)
  on PUC and both compilers. Native/JS WIDE-skip tests observe which write
  happened at HALT, not which scalar PC a one-cycle offer reached.
- **An opcode slot isn't a bus contract.** Neither production compiler
  emitted the displaced counted store. Its slot now encodes `ISNEXT`. Keep
  ordinary counted stores (large WIDE ranges, MMIO readiness, first fault,
  issued debt) and displaced scalar addressing; don't test the Cartesian
  product of obsolete forms. A separate nominal-price fixture now checks
  the final effects and complete charge of the same pre-funded program on
  both engines, not every intermediate scalar prefix. The stale C++ price
  oracle also listed SETLIST at 2 rather than its existing price of 8; the
  production SETLIST tariff did not change. The protected-call
  fixture tests that a missing result **is nil**, not its stale payload.
- **Missing coverage, not an assertion requiring rejection:** the BIOS
  parser treated standalone `do` as the start of an unsupported expression.
  The iterator fixture now scopes a different builtin named `next` and
  checks captured locals across two visits to a bare block. No instruction
  backend needed to change for the BIOS to accept the same Lua program.
- **Separate error-library candidate, not a loop contract.** A standalone
  `xpcall` whose message handler raises on its first call and returns 55
  on its second gives `false,55` with two visits on PUC 5.5.1. BMSX
  stops after the first handler error. `pcall(error,nil)` also exposes nil
  on BMSX versus a string on PUC. Both were reproduced without a loop in
  the TS runtime. Do not prescribe either BMSX outcome in a generic-for
  test, or mistake it for a reason to run a handler per iteration. Both
  discrepancies were subsequently fixed at [the error boundary](#error-objects-and-protected-results).

### Open captures and the closed-cell write barrier

Scope: capture/SETUP cases in `tests/{machine/cpu_compiled_context.test.ts,cpp/cpu_compiled_context_test.cpp}`,
including the TS global-root barrier and the contrasting valid lexical close
in `tests/cpp/cpu_compiled_calls_test.cpp`. Other assertions in those files
are not signed off by these probes.

- **Rejected execution requirement:** a store through an open capture
  needs an interpreter/physical call frame. It needs the correct *variable*.
  The recorder now names the aliased stack slot subject to a binding guard;
  the JS compiler excludes aliases against its own frame. The shared Lua
  [probe](../tests/fixtures/lua_open_capture_binding.lua) checks that two
  instances of the same prototype update different variables and an earlier
  table write happens exactly once. [ARM evidence and limits](lua55-complexity-review.md#open-capture-prove-the-binding-not-the-contents).
- **Rejected assertions:** TS and C++ context tests prescribed the black
  cell's color, exact GC queue head or generated exit after SETUP. The TS
  version even required the *overwritten* referent to be marked immediately.
  Keep the black/white edge as a test setup using the real collector;
  after collection the last captured table must remain readable with its
  contents intact. The global-bank test likewise checks that the two
  distinct roots still share their descendant, not *when* it was marked.
  No collector algorithm or guest tariff was changed to satisfy these tests.
- **Handwritten bytecode:** the TS duplicate-descriptor fixture omitted
  the closing JMP before returning the escaping closure. It now issues the
  same explicit lexical close as both compilers and the C++ fixture. Bare
  RET did not acquire an implicit stack scan.

### A closure identity miss need not occur at CALL

- **Old oracle:** `nativeCallProfileKeepsCaptures` required a snapshot at
  the CALL PC, after K1, and exactly that scalar prefix after a small grant.
  A guard on the unchanged incoming function before K1 failed the test.
- **Observation:** the two closures must read different captured values;
  each issued instruction takes its tariff once. Only a genuinely completed
  prefix is published. A different landing PC *at the guard* is not a
  language error. The native lifetime test still checks creation and release
  of roots retained by a real installed trace.
- **Owner and proof:** the recorder/IR choose a safe snapshot and reuse
  invariant callee and binding proofs on a peeled loop. The C++ test now
  checks the values after predetermined offers and the complete guest debit,
  not matching intermediate PCs. The guest probes switch to a closed
  variable after an actual table write and call distinct counters at one
  depth. PUC Lua supplies the independent results, not a second BMSX backend.
  [Mechanism, ARM captures and remaining costs](lua55-complexity-review.md#open-capture-follow-up-the-call-guard-belongs-to-a-snapshot-not-an-opcode).

### A numeric string is not an invalid select index

The previous invalid-selector tests checked a nonnumeric string, but never a
valid numeral. Both engines rejected `select("2",10,20)`. The independent
[library fixture](../tests/fixtures/lua_library_contracts.lua) now checks an
actual suffix with a nil hole, an empty or embedded-NUL numeral, rejection of
a fractional index even without result consumers, and the difference between
`math.tointeger()` and `math.tointeger(nil)`. The C++ range test uses a real
string selector as well. A table with `__tostring` must not be coerced.
The fixes are in the TS/C++ builtin owners and their BIOS binding, not a
new string-index opcode or library wrapper.

### String byte ranges, substring and character codes

| Old promise / fixture | Actual observation and replacement |
| --- | --- |
| The TS/C++ CPU boundary and native builtin tests expected wrapped word or truncated Float positions, and nil for a negative index. | A numeric source can become a string, a position must convert exactly to a BLua32 integer, and negatives count from the end. A fixed caller receives nil padding; an open caller can receive **zero** values. The native leaf handles its proven single-position case; a range goes to ordinary placement, not a fake nil. |
| A strict internal slice rejected 0, reversed or oversized bounds; the BIOS silently floored fractions and supplied a missing start. | BIOS exposes the substring operation itself. Sub requires a start and clips the literal byte span. Byte/sub do not invoke an object's coercion metamethods. Char checks every code, even when ignored. |
| The Studio frame scheduler generated three VBlanks by multiplying a substring's tariff by its length. | Test actual device settlement (VBlanks, readback fence, IRQ, sampled input, and own history seek) from the scheduler's accepted-time input, as in the C++ scheduler fixture. CPU string tests separately establish the real fixed CALL/primitive debit. |
| A raw nil/boolean payload or a cleared private copy of an integer in a retired argument slot. | Check nil padding/false by value. Check that the fixed parameter, varargs, result count and exact numeric bits survive mutation, real collection and restore; the old integer copy did not even test object liveness. |
| The Studio font-source test called a codepoint the result of `string.byte`. | Its result was right for a different reason: `cartlib/text/font_catalog.lua` uses `utf8.read` for glyph keys. Two glyphs with the same leading UTF-8 byte remain distinct, without relying on glyph enumeration order. No runtime change here. |

[Independent Lua fixture](../tests/fixtures/lua_string_ranges.lua): zeros, 0xff,
integer-string coercion, discarded errors, empty/fixed/open calls, 2,049
ordinary and 4,098 protected byte results across stack growth. Ran on 32-bit
PUC 5.5.1, TS interpreter/JS and C++ ARM interpreter/native enabled. A
separate test compiles a multireturn expression with BIOS `load` and checks
non-final adjustment and final expansion; neither compiler needed a new
opcode. [Generated code and measured limits](lua55-complexity-review.md#byte-ranges-the-result-count-belongs-to-the-call-not-the-native-leaf).

Reviewed here: these assertions in `cpu_boundaries` / `cpu_boundary`,
`cpu_shared_stack`, `cpu_string_work`, the native builtin continuity/leaf
and gate profile, and the two named Studio cases. Current tracked test-file
inventory: 1,125 by the filter above; the new shared Lua fixture isn't a
test-file certification. Other GC, string-library, compiler and Studio
assertions still require review.

### Weak-key reachability and deletion

| Old assertion | Required observation | Owner and replacement evidence |
| --- | --- | --- |
| A weak-key value keeps its otherwise dead key; even the orphan's reclamation cycle is prescribed | Unanchored pairs vanish, anchored values and their transitive descendants survive; weak strings are value-like | TS/C++ GC marks edges conditionally, converges before clearing. Shared ordinary-Lua fixture `lua_weak_key_ephemerons.lua`, GC stress and pressure in four backend configurations, and TS rewind through every bounded final-mark slice. |
| A fake `clearWeakEntries(predicate)` may declare arbitrary values dead | Length and copies reflect deletion by a real collection | TS table and length tests and their C++ length/string-key counterparts now construct a genuine weak table, root it and collect. Table cleanup asks the collector directly. |
| Deleting a mapping, growing a dense array, or reading a tombstone returns the very same nil payload | Only the nil tag denotes absence. Numeric payloads, references, inherited lookup and unrelated registers still matter | Retirement writes a private tag only. Fixed the nil comparisons in table32/string-key, compiled GC/table reads and writes, length/storage, copy and rewind assertions. Differential observations keep exact numeric bits. |

[Mechanism, measured cost and ARM comparison](lua55-complexity-review.md#weak-keys-a-value-is-not-a-root-for-its-own-key).
At the weak-key checkpoint the generic JIT table-key exit was taken on each
of 192 iterations. The identity-key review below follows that measured path.

### Collector-owned links and the write barrier

| Old assertion | Required observation | Owner and replacement evidence |
| --- | --- | --- |
| Rewrite the pending gray link to itself; require pop to truncate the queue | A strongly reachable Lua object cycle survives, including after a root write; dropping the last independent root allows collection | TS/C++ gray-list pop follows the established producer link. The shared Lua fixture observes a real cycle through weak references; the separate barrier tests exercise black-parent writes. |
| Require tail/count, exact revisit order, or adoption of a shared mode at a particular remark | Correct eventual weak/strong reachability, and faithful rewind of the implementation's own interrupted scan | Intrusive head lists and a saved cursor at the collector. The shared fixture switches the mode in both directions. Incremental tests retain large weak-table and root-mutation cases, including bounded host slices and own replay. |
| Treat a private color byte as a packed machine flag word | The black-parent barrier must retain a newly stored collectable child | TS/C++ read the actual color byte. Scalar, generated JS and native table and closed-upvalue tests exercise the barrier. No extra emitter mask or fake high bits. |

[Producer audit and actual RAM/ARM costs](lua55-complexity-review.md#collector-owned-links-not-a-guest-editable-queue).
This accounts for the gray/visit assertions in `cpu_gc_incremental.test.ts`
and `cpu_gc_work_test.cpp` and the color/barrier uses in compiled table,
context, GC and builtin tests, not every assertion in those suites.

### Runtime replay: executed code, not surviving cache entries

`tests/conformance/runtime_replay/ts_runner.ts` counted entries on the
*remaining root frames* after the last seek and required a nonempty cache
for JS. That neither proves that a cached block ran nor allows executing a
block and then retiring it. The required observation is identical guest
input, video, audio and clock effects on replay, **with evidence that the
chosen backend ran**. Observe the actual region body in the test process
only. Sampling during the seeks, rather than at boot, also exposed that the
old vblank-only cart did not exercise generated code in that interval.
The cart now advances an eight-bit palette register in a short inner loop;
its result reaches scanout. Seeks ran 19 generated entries in JS and none
in scalar in the measured run; no particular positive count, PC or cache
lifetime is an expectation. Both TS modes matched the independent C++ trace,
including the input branch. Host rewind and libretro restore also passed.
This changes no production code, tariffs, or Lua 5.5 complexity.

### Table, function and thread keys: result, not a required JIT exit

The mixed-key case in `native_block_table_write_test.cpp` required a
`ReadIndex` exit at a particular instruction and an unchanged private
string-slot prediction. An inherited result must be right whether the JIT
produces it or calls the interpreter. It is not required to exit even for
an **own** entry merely because its key is a table, closure or thread.

Both interpreters now probe the owning table before publishing a frame.
Generated JS uses the same nonallocating probe/assignment. The native
recorder records the **type**, not a particular key address or node: an
own hash hit runs as generated code. A retired node's nil triggers method
resolution, not a blind assignment. Its key is a fresh GC edge on revival.

[One ordinary Lua program](../tests/fixtures/lua_table_identity_keys.lua)
checks distinct identity despite `__eq`, false vs nil, two closures,
a thread, live metatable replacement, growth, deletion and actual strong
and weak reachability. It releases the last temporary in a returned
frame, not by requiring a particular register-clear schedule. The same
program passed PUC 5.5.1, the pinned LuaJIT, and both TS/C++ backend pairs
under allocation stress and own rewind. The C++ GC work test also exercises
a generated store reviving a tombstone on an already scanned strong table;
both new edges survive a real collection and restore. The IR unit check
still tests a type proof, not an observable deoptimization point.

[Actual generated code and remaining redundant searches](lua55-complexity-review.md#identity-keys-an-own-mapping-does-not-require-an-interpreter-exit).

### A finite prototype chain is not a loop; the reached receiver is the argument

| Old promise | Guest observation | Change at the owner and evidence |
| --- | --- | --- |
| The 33rd table faults, a cycle reports exactly the allowed number of visits, and a forwarded lookup requires a specific native exit/hint and recycled holder address | A finite chain reaches its current member (including false). An actual cycle errors at the issuing read/write, without committing the following instruction. A replacement method takes effect immediately. | Removed the artificial 32-table cutoff, synthetic visit report and partial-tail cycle bookkeeping from the TS/C++ resolver. Cache a slot only for its actual receiver. Removed the native test that simulated its own resolver/required a reused address. Retained the real WIDE/SELF fault and own replay tests. |
| A function on the string library's metatable receives the intermediate string | Both direct string indexing and table → string → library indexing call the method with the **library table** | A single lookup follows the actual Lua operands. The TS interpreter/JS exit, C++ interpreter/native exit and read-only Studio inspector use that lookup. Their publication and fault handling remain separate. Changed the explicit incorrect assertions in both CPU metamethod suites. |
| A missing dynamic native hash read must copy the exact raw nil into the destination and suffix, and the same compiled region must stay installed | Both result consumers observe nil/false; integers, NaN and signed-zero bits remain exact. Continued execution need not retain the same region. | The compiled-table tests keep noncanonical boolean inputs for field reads and table growth but compare published values, not nil/boolean payloads. The dynamic read no longer requires cache identity. No runtime normalization. |

[Shared Lua proof](../tests/fixtures/lua_index_chains.lua): 64 forwarding
tables, two keys, function receivers, shadowing/replacement, a write on the
reached table, two real cycles and an invalid target. It runs on PUC 5.5.1
and the pinned LuaJIT. The firmware suite runs it from ROM (64 links) and
via BIOS `load` (128 links) in O0/O3 images. Only PUC is the oracle for
128: the vendored LuaJIT explicitly stops earlier. The debugger test also
uses a string prototype installed through the real boot primitive; listing
members leaves clocks and guest state unchanged.

Reviewed: chain, receiver, cache and primitive-value assertions in the
compiled-table, table-index-work, table-string-key, table-metamethod and
native-block-write tests, plus the suspended-guest read/enumeration case;
not a new full-file certification. [Code paths and measured remaining cost](lua55-complexity-review.md#prototype-chains-follow-the-reached-operand).

### Inherited field proofs, private GC cursor and compiled exit ownership

| Old expectation | Required observation | Owner change and independent proof |
|---|---|---|
| A sliced hash search publishes the exact home/displaced node, capacity `8 → 7 → 6`, and the matched tombstone slot; inserting a shadow must leave private storage and traversal length unchanged | Reach a live mapping even through a collision. Missing and deleted keys read as nil. Internal collection may pause without losing its place. | TS/C++ table owners use next links. Only the GC uses the sliced form, without the capacity/slot result. Changed both table-string-key suites; the WIDE program checks prefix, inherited result, shadow/deletion, replacement holder and suffix at HALT, with independent funding and the complete fixed instruction debit. No scalar halfway PC imposed on native. |
| A field read needs its own slow exit and a fixed count of descriptors to demonstrate compiled execution; every block needs its own exit list | Correct effects, including method calls/errors, without losing the issuing state. Evicting code must not leave a callable stale target. | The region owns all exits. Observe the actually executed JS function across a suspend; check returned values and effects instead of descriptor counts. Link/rewind probes still examine actual region-owned links when testing their lifecycle. |
| BIOS `load` cannot compile named field/method declarations accepted by ROM | A dotted name stores the closure on the reached table; `:` prepends the original receiver to explicit arguments/varargs. A name without `:` has no implicit receiver. | Shared syntax lowering in the BIOS parser. This was an actual compiler error exposed by the new cross-frontend probe, not an assertion previously requiring rejection. |

The [shared guest proof](../tests/fixtures/lua_index_chains.lua) now warms a
read, changes the live holder, inserts/removes a receiver shadow, replaces
false with true, writes through a metatable alias **between two reads** in
the same loop, and finally replaces the method by a counted function and a
cycle. Also checks inherited method `self`, varargs, scoped and dotted
declarations. PUC 5.5.1 and the pinned LuaJIT accept the 64-link input;
PUC and both BMSX frontends also accept 128. O0/O3 firmware ran scalar and
generated on both the TS and C++ CPUs, including ARM32. The native/JS
optimization and code-size tradeoff are [measured separately](lua55-complexity-review.md#inherited-fields-prove-the-lookup-at-the-read-not-on-every-lap).

Coverage additions: relevant collision/weak-mode tests and compiled
field/register/continuation/cache assertions, not a blanket sign-off on the
other CPU or Studio tests. The standalone benchmark is not an output-count
or speed oracle.

### String field lookup: a mapping, not the last node visited by a PC

| Previous assertion or fixture assumption | Required observation | Owner change and replacement proof |
|---|---|---|
| A decoded instruction must learn a particular slot; clearing or substituting it must force a native/JS exit, including at a WIDE access. | The same instruction reads/writes the current receiver and key through collisions, growth, shadowing and deletion. An invoked method receives the right arguments exactly once; a failed write preserves its completed prefix. | Removed the mutable slot from both decoders and all four execution paths. Raw probes start on the receiver; a recorded native slot must still match its extent **and key**. The mixed-receiver Lua fixture checks 96 alternating updates, actual calls, false versus nil and final values. Native hash/write tests use an actual different key or missing mapping, not a fabricated hint. |
| A single cycle must expose a particular scalar prefix between field operations on a generated backend. | Correct fixed debit and effects at completion; no duplicated method effect, lost state or unpaid group. | The field-index/WIDE probes fund the work independently and check its result and debit. Separate grant tests still exercise the stop before another unfinanced group. No scalar-prefix rule was added to production. |
| A history capture must call the word/byte write helpers a fixed number of times. The benchmark can hold unrooted host references and wait for keys at a prescribed allocator position. | Rewinding restores the values before/after each checkpoint, even through aliasing or when tag and word are on different pages. A timed operation must act on live mappings. | The JS history tests use real archives and inspect the restored Lua values. The C++ lookup benchmark roots its bounded key/receiver set and checks hit/miss, replacement and inheritance; collision and tombstone coverage stays with the table owner tests. |

[Independent guest proof](../tests/fixtures/lua_index_chains.lua): checked on PUC
5.5.1 and the pinned LuaJIT (64 links); PUC and both BMSX compilers also
accept 128. ROM and BIOS `load` paths run at O0/O3 on the TS interpreter,
JS regions, C++ interpreter and native code. These are checks on the two
source producers, **not** a claim of a compiler speedup. See the [paired
Cortex-A7 results](lua55-complexity-review.md#string-fields-the-instruction-does-not-own-a-mutable-hash-slot)
for the scalar improvement and regression. Coverage here is confined to the
field, history, lowering and run-boundary assertions affected; the 1,125-file
inventory above is not a completed review.

### What the table contract says, not everything the reference happens to do

| Previous expectation | Actual requirement | Owner and replacement evidence |
|---|---|---|
| `"keys"`, `"very weak"`, two letters separated by 8,192 bytes and a nonstring must each produce a prescribed reachability result. | Lua 5.5 defines only `k`, `v` and `kv`; no field means an ordinary strong table. A later change may take a collection to settle. | Removed the invalid-input stress vector and its text-scanning continuation in TS/C++. The [shared probe](../tests/fixtures/lua_weak_modes.lua) distinguishes all three modes with real roots; the separate ephemeron and own-rewind tests remain. No rejection or promised interpretation of other values. |
| `table.unpack` over a virtual list must log precisely three `__index` calls, in an asserted order. A proposed `table.concat` oracle would prescribe an intermediate mutation's visibility. | [§6.7](https://www.lua.org/manual/5.5/manual.html#6.7) specifies the ordered results, bounds and defaults, not a log of internal reads for a changing list. | The [list fixture](../tests/fixtures/lua_library_contracts.lua) checks the result tuple including a trailing nil, and the bytes returned by a nested join on independent input. PUC's traversal and up-front length check are observations about its implementation. No interpreter state is needed just to satisfy these tests. |

Coverage: affected weak-mode and collision assertions in both GC suites,
the stress vectors, and the BIOS list test, not all GC or library behavior.
[Measured costs and remaining join work](lua55-complexity-review.md#weak-mode-spellings-versus-collector-work).

### String join, sweep order and empty-string lifetime

| Old promise or assumption | Guest requirement | Correction and proof |
|---|---|---|
| A recursive BIOS join interns both halves; a virtual list might appear to require an accessor event log. | The ordered bytes or Lua error, including for virtual list elements. Neither an allocation tree nor a callback schedule is public. | Replaced the BIOS recursion at its TS/C++ byte-buffer owners. A [shared Lua test](../tests/fixtures/lua_table_join.lua) checks independent nested results, binary prefixes, error identity and reclamation under pressure; BMSX also restores its own suspended activation. [Reference, extra cost and ARM evidence](lua55-complexity-review.md#table-join-one-pass-no-recursive-intermediate-strings). |
| The very next swept string has a particular name after exactly one more unit of work. The native test also required that collection retire the empty string. | Rehash can reverse a collision chain. Reachable colliding strings and a new insertion survive; unreachable nonempty strings are reclaimable; an empty string still interns as empty. | TS and C++ now take the checkpoint on actual sweep progress and compare the completed own replay, not the name retired by the next step. Native empty-string coverage permits both a permanent empty string (LuaJIT `lj_str_new`) and a collectible one. The additional boot name crossed the directory-growth threshold and exposed the old ordering oracle without any change to the sweep algorithm. |

The Lua 5.4/5.5 release lists are cross-checks, not an instruction to copy
PUC's storage layout or implement its C API. In particular keep Float32
print/read-back, `gmatch`'s optional start and string arithmetic on the list
of inherited behavior to verify; none was fixed at that checkpoint.

### Numeric text and return padding

| Old expectation | Required observation | Owner and replacement proof |
|---|---|---|
| Exactly seven significant digits, even when the displayed value changes. Static memory dimensions were checked against those same hard-coded strings. | Reading finite decimal display back recovers the number, including the sign of zero. Folded and live strings agree as keys, and a static dimension is the actual byte length. | Fixed the shared TS/C++ binary32 conversion, including ROM constants and both CPU consumers. Replaced the independent implementation of seven-digit rounding in the TS test with numeric read-back. The [guest test](../tests/fixtures/lua_float_display.lua) also runs through BIOS `load` and on binary32 PUC. [Costs and target validation](lua55-complexity-review.md#decimal-display-recover-the-value-not-seven-significant-digits). |
| The native value-window test seeded occupied slots, padded an overlapping return with nil, then compared the *entire* two padded values with raw zero. | The requested positions are nil; the moved integers and the adjacent untouched slots retain their values. | The existing slot owner already clears just the tags. Fixed the failing oracle in `tests/cpp/value32_test.cpp`, including the primitive checks for missing builtin arguments and transported true. No payload write added. |

Coverage here is the two numeric TS suites, native value test and BIOS number-text
conformance case, not the whole inventory. String arithmetic remains separate;
`gmatch(init)` is covered by the pattern probe below.

### Private primitive words at test and debugger boundaries

| Old expectation | Required observation and replacement |
|---|---|
| A returned/inspected `true`, `false` or `nil` compares bit-for-bit with a newly constructed host value. Even the shared case runner rejected a successful `return true,true` when its slots had held numbers. | Compare the primitive tags **and result count**; keep every numeric bit and reference identity. This applies to test results and Studio readiness checks, not to the CPU's actual stack or its own rewind. To detect corruption of a neighbouring payload, put an integer there. The [Lua fixture](../tests/fixtures/lua_boolean_slots.lua) observes truthiness, boolean keys, copies of overwritten values, captures and protected results. [Implementation and ARM evidence](lua55-complexity-review.md#boolean-registers-publish-the-tag-not-a-zero-payload). |
| A Studio behavior-tree test explicitly required the trailing builder call to contribute only one child. Studio literal submission also had to reject `1e40`. | The [final list expression](https://www.lua.org/manual/5.5/manual.html#3.4.9) contributes both results: this fixture runs five children, in order 1,2,1,2,1. The debugger and cart compiler both read positive/negative overflow as binary32 infinity, as did 32-bit PUC. Both production owners already produced those results; changed the incorrect expectations. |
| Hot Resume found an `xpcall` handler through a particular private record offset. That field no longer exists. | Identify the real closure passed by the guest and remove other roots. After collection, an edit deleting its function must be refused; continuing the unedited call must return the handler's captured result. No test access to protected-record layout. |

Coverage: a targeted sweep of direct primitive comparisons and expected tuples
across machine, C++, conformance, platform, ROM packer and Studio tests. The
initial TS search found 68 operator comparisons, 168 scalar and 147 array
assertions; these are candidates, not 383 errors. Some already compare
published values or legitimately check a separate transport. Real guest
code ran in PUC 5.5.1, the pinned LuaJIT, both BMSX interpreters and both
generated backends, through both BMSX frontends at O0/O3. This is not a
claim that every assertion in those suites or every Studio scenario ran.

### Error objects and protected results

| Old promise | Guest observation | Replacement |
|---|---|---|
| Event dispatch and the headless BIOS test required `pcall(error,nil)` to return nil. Two runnable example carts used the same pass flag for `error` or `assert`. | The caught error is non-nil; the original argument to a message handler can be nil. False remains false. | Both CPUs now distinguish raw and propagated errors. The [shared Lua probe](../tests/fixtures/lua_error_objects.lua) checks arity, identity, empty handler results, genuine retry, repeated failure, and the error delivered by coroutine resume, close and its closing method. Corrected the event and boot expectations and the runnable examples, not the manuals. |
| Two supervisor/Studio tests duplicated protected-call execution, specified a private protected-record position or used it to select a checkpoint, and prescribed the implementation's error string. | A protected call returns the right tuple. Invalid handlers do not run the body. An actual suspended handler survives the machine's own save/load. | Replaced the hand-assembled and host-driven scenarios with the same semantic fixture compiled from ROM and by BIOS `load` at O0/O3. The BMSX-only [integration case](../tests/helpers/frame_evaluation.ts) checks real OOM in the body and in the handler, then parks a re-entered handler, collects, saves/loads, and finishes with false. The separate completion-root probes check that a fault reaches the supervisor rather than the interrupted caller. |
| The headless integration program assigned to the first generic-for variable; the coroutine sample expected a fault from `rawget({},nil)`. | Lua 5.5 makes the first loop variable read-only, not the second. An explicitly supplied nil key is a read miss, not a bad store. | Corrected the tests/examples; no compiler or table change needed. The headless builtins test ran on a rebuilt BIOS and host. |

The semantic probe passed unchanged on binary32 PUC 5.5.1; the originally
failing BMSX probe passed on TS and C++, including JS/native-enabled execution
and ARM32 scalar and native-enabled replay. [Costs and open error-level
handling](lua55-complexity-review.md#error-objects-convert-nil-after-the-message-handler).
Scope is the listed assertions and error paths, not all BIOS or Studio tests.

### Pattern search, iteration and replacement

| Old promise or missing coverage | Guest observation | Replacement |
|---|---|---|
| The runnable BIOS sample expected `gsub("abc", "", "_") == "____"`, a false table value to print as text, and an empty plain search at the final gap to fail. It also checked three exact error messages. Its old automated cart assertion was removed in `389a7277b`; do not count it as a current failing unit test. | The text is `"_a_b_c_"` with four matches. Nil/false keep the original bytes. An empty search at 4 in `"abc"` returns **4,3**. An invalid replacement argument fails even when the pattern never matches; error spelling is not the contract. | Corrected the executable cart and both BIOS pattern owners. The [Lua 5.5 fixture](../tests/fixtures/lua_pattern_matches.lua) independently checks those public results together with byte classes, captures, anchors, callback reentry and actual result counts. |
| `gmatch` silently ignored its third argument and accepted another empty match at the previous endpoint. | A negative start is relative to the string; a caret is literal in `gmatch`. Adjacent accepted ends differ. A live iterator resumes correctly after an ordinary guest stop and its own save/load. | Same Lua input compiled from ROM and by BIOS `load` at O0/O3. The frame case stops **after a real match**, collects and restores; it does not inspect a private cursor or budget. [Sources and ARM comparison](lua55-complexity-review.md#string-patterns-match-byte-positions-not-intermediate-strings). |
| The frame-conformance watchdog granted the entire growing batch exactly as much work as a single case. | Each backend must complete the inputs and real restore checks under predetermined funding; one case's workload is not an upper bound on the sum. | `3247ebdaa` supplies both runners the same independently chosen allowance **before** execution. No price, guest clock or backend endpoint changed. Table iteration and BIOS float keep their own prior limits. |

Focused validation: binary32 PUC 5.5.1, the pinned LuaJIT at the specific
points of difference, both BMSX compiler paths, TS interpreter/JS and
Cortex-A7 scalar/native-enabled replay. The full frame runner completed
all 37 cases at O0/O3; the separately built sample cart and headless BIOS
builtins test completed. This is coverage of the assertions above, not the
entire string library or the current 1,125-file test inventory.
