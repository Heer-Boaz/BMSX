# Unit test contract review — work list

This is a working record of decisions, not certification of the suite. A test
can be removed outright when its only failure is an allowed implementation
change. Retain independent oracles for program results, effects, tariffs, real
faults and resource bounds. A regression in a specific algorithm can warrant
an implementation test, but its result must not become cross-backend semantics.

| Reviewed contract | Decision / observable replacement |
| --- | --- |
| BIOS table ranges, concatenable elements, print result count | Exercise guest Lua including nil positions, argument faults and metatable reads. The same fixture runs on PUC Lua 5.5.1. No check for a particular compiler opcode. |
| Heap allocator differential runner | Slots in the workload are logical allocation IDs. Check live initialized bytes, resizing, non-overlap, alignment, refusal under pressure, and own replay. Do not compare returned addresses, unused words or total RAM between allocators. |
| GC stress differential runner | Force collection/rewind and check the agreed guest results. Reject missing pressure or unfinished runs, not differences in the number of internal allocation attempts. |
| GEO with one cycle of credit | Test a genuine bounded instruction with a known debit and check the resulting device debt/deadline. No requirement for native code to stop in the middle of a larger group. |
| Frame top, bases and extents | These are private slot indices/counts, not flag carriers. Normal calls, varargs, result placement and own restore exercise them. Remove fabricated closures and out-of-backing vararg windows from the frame-chain tests. Keep real Flags, including result-top extension, and the public bus contract. |
| Weak table modes | Probe observable key/value reachability and real rewind, not the spelling of a whitelist. Exercise long modes and non-strings. Do not treat LuaJIT weak-key cycles as a 5.5 oracle; the outstanding ephemeron case is in the cost log. |
| Captures and constants at rewind | Resize a real defining stack, close its capture, write its cell through the upvalue owner and restore. Run the same ROM after perturbing a live register; never splice a different tag or constant into a private checkpoint. |
| Table borders, numeric keys, empty strings, freed objects | Assert a legal border (including the BLua32 max integer), presence, lookup after growth, signed-zero key aliasing, reclaimed space and re-interned contents. Delete fixture-forged backing/key words, exact bucket/hint/reuse-address requirements and the demand to collect the empty string. |
| Guarded native array reads; register-cache and snapshot transfers | A table lookup returns nil/false/true by tag; it need not preserve an arbitrary word. Use Integer and raw Float bits when proving independent value lanes or rewind. A nil read with a metatable must still take the method-capable exit; a stored false must not. |
| Resident scalar ADD/SHL and SHIFT/XOR pairs | One positive grant admits the bounded pair and pays for both opcodes. An unfunded following group does not start. Do not prescribe a yield inside that pair, assert decoder enum labels, or impose the same grouping on every backend. Real ROM tests keep source stepping, sparse observers, invalidation and second-instruction faults. |
| Toolchain probes of live BIOS / keyboard source | Delete the assertion that the first four data bytes and a private symbol must name the RNG. Rewind between guest draws and compare the four returned values after replay. Drop the test that counts keyboard manifest entries and edits exact C++ argument spellings; keep the independent parity-tool fixture and the real shared keyboard input/effect runner. |
| Browser D-pad and touch keyboard | Player and Studio use the same rendered page template. Delete nine checks of literal SVG markup, exact stroke widths, change order, animation duration and copied CSS formulae. Test touchable key height and unclipped legends on real viewports, all 16 guest direction masks, hit bounds, an unchanged idle DOM, and actual painted digital/analog contours in Chromium at DPR 1/2/3. Keep the separate product packager tests. |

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
metatable guard, the immediate result recipe now replaces the payload load.
On the x86-64 generated GETI/nil body the byte tag load and metatable compare
are followed directly by publication of the result; publication still writes
a word in this standalone exit. This is not a promise of zeroed padding or
higher FPS. The same guest array probe including a live metatable change
completed on PUC, LuaJIT, both TS modes and the native-enabled C++ CPU.

Do not globally drop the payload of every register whose tag happens to be nil:
`CPU::stepTableIterator` and the native ITERN gate currently use that word as
a private iteration cursor. LuaJIT `rec_itern` / `snap_restore` distinguish
`TREF_KEYINDEX` from nil. Revisit the owner of the iterator control value,
not raw numeric lanes or the public RAM bus.

**Open:** ordinary operator semantics, weak keys, nil iterator cursors versus
unused primitive payload bits, logical versus physical
heap quotas. The opcode set and the hardware
model are in scope; see the [temporary cost log](lua55-complexity-review.md)
for the numeric-for reproducer and competing lowerings.

**Coverage:** the Lua/CPU tests named by a decision above were examined for
that decision; adjacent assertions are not automatically approved. Do not count
filename searches as test-by-test review. Studio, platform, hosts, cart tests,
ROM packer and the remaining compiler/machine tests still need that review.
