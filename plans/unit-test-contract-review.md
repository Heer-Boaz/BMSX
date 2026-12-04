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

For frames, LuaJIT `src/lj_state.c:resizestack` relocates base/top and open
captures to valid backing. `src/lj_frame.h` separately encodes frame link/type
information: stack extents are not containers for arbitrary payload bits. BMSX
keeps slot indices in guest-private records for GC, debugger and save state;
the TS VM, C++ VM and native return emitter now consume those numbers directly.
This does not establish that every caller of the separate mirrored slot-span
path already has valid backing.

**Open:** ordinary operator semantics, weak keys, nil iterator cursors versus
unused primitive payload bits, mirrored private spans, logical versus physical
heap quotas and fused interpreter admission. The opcode set and the hardware
model are in scope; see the [temporary cost log](lua55-complexity-review.md)
for the numeric-for reproducer and competing lowerings.

**Coverage:** the Lua/CPU tests named by a decision above were examined for
that decision; adjacent assertions are not automatically approved. Do not count
filename searches as test-by-test review. Studio, platform, hosts, cart tests,
ROM packer and the remaining compiler/machine tests still need that review.
