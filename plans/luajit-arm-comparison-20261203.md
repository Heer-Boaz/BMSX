# LuaJIT / BMSX ARM comparison — 2026-12-03

## Scope and pinned inputs

Compare real generated code and dynamic instruction/memory work on identical Lua,
including complete actor updates and nested record construction. No historical
commit matrix or host-time benchmark was used.

- BMSX base: `eb92ab91381755018014b4c23ef4f0895861f0ec`.
- LuaJIT v2.1: `b82d612fe6d4d9901e63cb9fb9d7ddd201b03180`.
- QEMU 10.0.13, Cortex-A7, hardfloat; LuaJIT A32 and BMSX Thumb-2.
- Production Lua frontend/linker, optLevel 3; no handmade bytecode probes.
- Eight warm-up calls, then one measured call; sixteen warm-ups for construction.
- BMSX grant: 100,000,000 guest cycles. Native worker and emitted opcode diagnostics
  disabled. No production compiler/runtime changes.
- Each call resets fixture state and returns an independently checked checksum.

Reproduction instructions are in
[`tests/benchmarks/luajit_compare/README.md`](../tests/benchmarks/luajit_compare/README.md).
The standalone report and evidence bundle are named
`bmsx_luajit_arm_comparison.html` and `bmsx_luajit_arm_evidence.zip`.

## Final measured work

The instruction column is QEMU instruction **visits**, including predicate-failed
A32/Thumb instructions. Memory events are actual guest data accesses, not cache
misses or DRAM traffic. None of these counts is a physical A7-cycle measurement.
Whole-call counts include helpers, gates, interpreter work and call boundaries.

| Fixture | Checksum | LuaJIT visits | BMSX visits | BMSX/LuaJIT |
| --- | ---: | ---: | ---: | ---: |
| Scalar loop | 1,059,840 | 9,182 | 17,241 | 1.8777 |
| Field loop | 1,059,840 | 11,239 | 241,471 | 21.4851 |
| Actor update, inline | 1,008,355 | 525,297 | 2,999,486 | 5.7101 |
| Actor update, calls | 1,008,355 | 537,162 | 6,719,769 | 12.5098 |
| Record construction | 94,455 | 188,396 | 1,998,553 | 10.6083 |
| Empty calibration | 0 | 1,144 | 1,469 | 1.2841 |

Empty-call overhead was not subtracted. Final captures have no measured native
publication/eviction or LuaJIT compilation events. Source hashes and checksums
match for every pair.

## Concrete generated-code findings

### Field loop

A repeated steady iteration has 18 LuaJIT instructions, one memory read and four
writes. BMSX has 466 instructions, 110 reads and 43 writes. LuaJIT's first iteration
is part of the 78-instruction trace prefix; the total native count is exactly
`78 + 511 * 18 + 1 = 9277`.

BMSX repeats eight closed-upvalue loads per iteration, each 17 instructions,
totalling 136. Its eight hash-field address/guard sequences add 174 instructions.
The remaining work includes receiver checks/address unpacking, arithmetic,
word/tag materialization, register-cache traffic and loop/grant administration.
238,643 of the 241,471 visits are in the generated region. This fixture's large
cost is therefore in emitted native code, not an interpreter fallback.

### Actor functions

BMSX's call version spends 2,811,351 instructions in shared native gates:
1,269,760 in the fixed-call gate and 1,048,576 in native return, with the remainder
in entry/dispatch/publication/leave. Region bodies add 3,890,300 visits.

LuaJIT's recorded bytecode and IR show `update_actor`, `move` and `update_status`
inlined into trace 1. Its 247-instruction main trace contains no runtime-helper
call site. Updated x/y values remain available across the source function
boundaries, including when calculating the returned checksum. Conditional BL
instructions target trace exits, not those Lua functions. Reset traces still call
the modulo helper; those calls are included in the whole-call counts.

### Construction and its GC qualification

BMSX performs 388 table initializations and 1,666 field-assignment resolutions.
Direct symbol ownership attributes 569,932 visits to TableRecord/hash
initialization and 597,590 to CPU methods, including native dispatch and table
helpers. The final call contains zero `prepareNativeBlock` entries. LuaJIT uses
384 `lj_tab_dup` calls for the record templates.

The construction factor is specific to the captured GC phase. The final LuaJIT
call has zero `lj_gc_step_jit` calls. The preserved eight-warm-up call had 39,
315,840 LuaJIT instructions and 2,033,010 BMSX instructions (6.4368×). That earlier
BMSX call also compiled a 110-byte continuation after SETINDEX. Named compiler/
emitter methods contributed 14,096 visits; shared allocator costs are not assigned
inclusively. Only construction was repeated, with sixteen warm-ups in both engines,
to remove compilation from the final interval. The final factor is not a
phase-independent construction speedup.

## Implication

The observed gaps support optimizing complete hot loops and their callees:
hoist stable upvalue/table proofs, keep proven field addresses and values live,
and avoid materializing VM frames at every source-level function boundary.
Construction additionally needs a path that initializes known layouts/templates
without resolving each field through the generic runtime assignment chain.
Mutation, metatable, GC, snapshot and grant contracts remain part of that design.
This comparison does not prescribe unguarded deletion of correctness checks.

## Validation and deliverables

- Counter calibration: 38 visits, 7 reads, 5 writes, 28/20 logical bytes;
  four non-sequential backedges over five conditional-branch visits.
- All six final pairs: exact input hashes, expected checksums, one valid BEGIN/END
  pair, no marker-read errors, no measured compilation or eviction.
- Every observed generated instruction byte sequence matches its final exported
  code. No duplicate address/byte records or unexplained scope-total differences.
- Independent audit of totals, byte identity, scope partitions, ABI and annotation
  semantics. `VMRS r2,FPSCR` and `VMRS APSR_NZCV,FPSCR` are distinguished.
- Complete Dutch instruction annotations for every emitted trace/region and BMSX
  gate, with visit counts and real memory-event counts. Source mapping is precise
  at BMSX block boundaries; unproven individual source roles are not invented.
- Dedicated target build and fixture executions used the unchanged 8 GiB memory
  gate. No full test suite, per-commit builds or production patches were needed.

## Check from a plain BMSX clone

The harness was imported from `65ba6e7b6a58b1540d1bac2726471abcb077f24a`
on the BMSX base above. The default reference is now a tracked directory:
all 232 files and the Git tree ID match [the upstream pin](../third_party/luajit.upstream).
No submodule initialization, external LuaJIT checkout, `LUAJIT_SOURCE` or
`LUAJIT_BINARY` was used for this check.

Under `npm run test:exec`, GCC/G++ 15.2.0 built both ARMhf runners. QEMU
10.0.13 with Capstone 5.0.7 passed the counter calibration above. All six
pairs used the original source hashes, returned their expected checksums and
had one valid marker interval each, without measured compilation or eviction.
In `field_loop`, the exported **and executed** LuaJIT loop matched all 72 bytes
of the original capture (18 A32 instructions, 511 visits each). Whole-call
totals were not identical: this run counted 11,267 / 241,673 visits for the
same field fixture. It validates the reference and the capture path; it does
not replace the historical measurements above or measure physical A7 speed.
