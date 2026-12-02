# Native evidence for the selected A7 runtime optimizations

## Scope and measurement conditions

Evidence collected on 2026-12-02 from the runtime-optimization branch based on
`bd514f89e3e525e6f086e8bca2b209006684c260`. This section covers Default NaN mode
and history write sequences. It does not claim a physical Cortex-A7 timing
measurement. QEMU verifies execution; disassembly and generated allocation sizes
describe the actual emitted work.

The ARM build uses Cortex-A7, Thumb-2, NEON/VFPv4, hard-float, Release/O3,
`-fno-fast-math` and `-ffp-contract=off`. The existing
`bmsx_a7_fast_path_probe` obtains allocation ranges from the existing native
perf map, writes those ranges to binary files, and checks guest results and
cycle accounting before reporting sizes. There is no new production inspection
API. Disassembly uses `arm-linux-gnueabihf-objdump -D -b binary -m arm -M force-thumb`.

All execution checks used `npm test` or `npm run test:exec` with the actual
8 GiB limit. In the sandbox this uses the established private read-only cgroup
namespace; the limit is unchanged.

## Default NaN mode

### Execution contract

`machine/cpp/machine/cpu/jit/sljit/gate.cpp` saves the host FP control/status at
the outer native entry and restores it at the one return to C++. On ARM32 the
saved register is FPSCR; on ARM64 both FPCR and FPSR are saved. The guest mode
enables DN, uses nearest-even rounding, disables flush-to-zero and disables FP
traps. Linked regions and native CALL/RET continuations remain in the same
native frame, so they do not repeat this work.

Guest numeric and table C++ helpers run inside that guest execution scope.
Their existing `noexcept` boundaries catch guest faults and deferred C++
exceptions; the gate returns before the CPU owner rethrows a deferred exception.
The full host status, including accumulated exception bits, is restored rather
than replacing just DN. The guest mode does not inherit a caller's FZ or
rounding setting.

General cold `ReadMemory`, `WriteMemory` and `WriteWords` exits return their
already-charged descriptor through the restoring epilogue. The CPU then invokes
the existing semantic bus dispatcher once, before ordinary CPU redispatch.
This is the host boundary for mapped read/write/readiness handlers and their
device observers; they can also change the host FP environment or throw without
a later guest epilogue overwriting those changes. No instruction is replayed,
no extra guest charge is added, and pending-write ownership stays in the existing
bus helper. Ordinary inline RAM/ROM access and the end-silent DeviceLocal write
helper remain in native execution. The latter contract forbids CPU observation,
IRQ/scheduler notification and mapping changes.

This boundary also covers cold watched-RAM bus accesses. Those use the existing
scalar CPU conversion contract, including its host FP environment. This change
does not redefine all scalar arithmetic under arbitrary external rounding modes;
the nearest-even/DN contract applies to native arithmetic, native narrowing and
the guest helpers executed inside the native scope. There is no thread-local
FP state or FP wrapper threaded through Memory and device owners.

The [Cortex-A7 FPU TRM, FPSCR description](https://documentation-service.arm.com/static/5e8f07c588295d1e18d3b59f#page=19)
defines DN separately from FZ. ARM's [FP mode description](https://support.arm.com/documentation/ddi0489/b/floating-point-unit/fpu-functional-description/modes-of-operation)
also distinguishes arithmetic from the payload-preserving VMOV/VNEG/VABS
operations. The native implementation removes software NaN canonicalization
only at the existing arithmetic and binary64-to-binary32 conversion sites.
Raw Float copies, unary sign changes and explicit Float bit conversions retain
their existing instructions and observable bits. Other host architectures keep
their software canonicalization.

### Emitted A7 code

The existing three-operation Float chain changes from **238 to 172 bytes**,
a reduction of **66 bytes** in the generated region. Its arithmetic body is:

```asm
22: vadd.f32 s18, s16, s16
26: vmul.f32 s20, s16, s18
2a: vsub.f32 s22, s20, s18
```

The previous per-operation `VCMP`, `VMRS` and conditional branch are absent.
Each operation also loses its unreachable-for-ordinary-values NaN materializing
sequence. This removes three executed instructions per ordinary arithmetic
result in this probe; it does not change arithmetic precision or fuse operations.

The outer entry's new FP work is four instructions, **14 bytes**:

```asm
16: vmrs  r2, fpscr
1a: str   r2, [sp, #156]
1c: mov.w r2, #0x02000000
20: vmsr  fpscr, r2
```

The common return restores the host in two instructions, **6 bytes**:

```asm
00: ldr  r2, [sp, #156]
02: vmsr fpscr, r2
```

The final entry/return diagnostic ranges are **66/16 bytes**, including their
ordinary ABI setup/teardown. ARM32 needs one four-byte FP save slot. Removing the
now-unused retired-frame PC slot places that save directly after the budget at
offset **156**. The final A7 disassembly reserves and releases **160 bytes** of
local stack, plus its existing 32-byte GPR and 32-byte VFP save areas. ARM64 stores
two four-byte FP registers. No guest heap or per-operation allocation is added.
The fixed entry/return work is also paid by an integer-only native invocation;
it is shared across all linked regions within that invocation.

Unrelated probe sizes remain unchanged: Integer chain 170 bytes, 70-addition
linear chain 254 bytes, and GETFIELD/SETFIELD/GETFIELD 376 bytes with history off
or 458 bytes with history on. The field guard sequence remains intact.

### Numeric checks

`tests/cpp/native_float_environment_test.cpp` passes on the host and Cortex-A7
QEMU. On ARM it installs each of the four host rounding modes with host FZ set,
DN cleared and exception/status flags present, then verifies exact restoration.
Cases cover positive/negative and signaling NaNs, invalid arithmetic producing
NaN, signed zero, normal-to-subnormal results, subnormal inputs, nearest-even
ties, integer-to-Float rounding, the POW helper, binary64 narrowing, raw copies,
unary negation and Float bit observation. Both inline operand guards and a
caught numeric-helper fault preserve the previous destination and restore the
host environment.

The existing compiled-memory suite also passes on Cortex-A7, including Float
loads/stores and NaN widening/narrowing behavior. The ARM64 emission is present
under the same ownership contract, but no ARM64 execution result is claimed by
this A7 evidence section.

The final Cortex-A7 integration run passes the real CPU-level general-bus callback
regression for loads, scalar stores and counted stores. It checks all four host
rounding modes, FZ/status preservation, readiness callbacks, the published PC
and charged grant, exactly one access, and a read callback that changes the host
FP environment before throwing. The existing pending-write, partial-fault and
source-retirement cases continue to own the bus semantics.

The final gate keeps the existing CALL/RET dispatch checks ahead of the cold
bus classification, so those transfers acquire no new bus-kind comparisons.
After a general bus operation the semantic dispatcher returns directly to the
CPU loop; it does not resolve a native target that would then be looked up again.

## History write sequences

### Proof and invalidation

`field_addresses.cpp` uses the existing native guest-value identity analysis
to recognize a previous successful write to the same receiver and key inside
one straight block. MOV aliases retain identity; redefining the receiver or a
dynamic key produces a new identity. A failed guard leaves the span. Independent
entries, semantic continuations, guest calls, collector boundaries and general RAM
effects start with no retained write proof.

The resulting `NativeStorePlan::historyValueAdmitted` removes only the repeated
payload/tag history admission. Field identity, live prediction, bounds,
metatable and non-nil guards still run where required. Conditional array length
changes retain their own history mark: an earlier array write may have left the
header unchanged, so it cannot prove that header already dirty.

Generated JavaScript uses equivalent receiver/key definition identities and
the same block-local proof. The first store uses the existing tracked Memory
methods; repeated proved value stores write their two admitted lanes directly.
An independently entered continuation must perform a new first admission.
The compiler holds these facts only while generating code; there is no runtime
table cache, dirty-object set, additional guest allocation or cross-capture fact.

This proof covers the same exact value lanes. It does not assume that different
hash fields occupy the same history group, mark an object's entire backing, or
mark an unrelated heap range. Hash storage remains eight-byte aligned with a
16-byte stride. The first field write still handles a payload/tag pair crossing
a 1 KiB watch group; archive snapshots use 4 KiB pages.

### Emitted work

The new probe runs two SETFIELDs after a MOV. In the repeated case that MOV
copies the first receiver's captured value. In the independent case it reads
another incoming register; the two registers happen to contain the same table
at runtime, but the compiler cannot assume that alias.

| Probe | History off | History on | Added tracking code |
| --- | ---: | ---: | ---: |
| Two writes with a proved receiver/key alias | 316 B | 398 B | 82 B |
| Two writes with independent receiver definitions | 322 B | 482 B | 160 B |

The measured tracking-code difference is **78 bytes** after branch encoding
and layout effects. The repeated case emits the first field's marking sequence
once and proceeds directly from the second write's guards to its value stores.
In this A7 disassembly the redundant marking sequence would execute **14
instructions** when the lanes share a watch group and **23 instructions** when
the second group must also be marked. There is no new branch or runtime lookup
to decide whether the repeated sequence can be omitted.

### History checks

The native table-write suite passes on Cortex-A7 with new regressions for:

- reduced generated tracking code for a proved repeated receiver/key;
- receiver copies, receiver rebinding on a later invocation and new dynamic-key
  definitions;
- a later live-prediction miss preserving the completed write prefix;
- fresh history admission after a capture and an independently entered
  continuation;
- a length header first modified by the later array store;
- rewind and forward restore of both archive pages of a straddling hash node.

`tests/machine/compiled_history_sequence.test.ts` passes all four equivalent JS
tests. It also checks the actual tracked-memory call count: repeated payload/tag
writes call the admission owner once per lane, while independent definitions
retain both calls. The existing A7 and compiled-table TS suites pass 34 tests.

## Reproduction targets

Build the native Float, native table-write, compiled-memory and existing A7
probe targets using the configured ARM build directory. Then run the three
CTest targets under the configured Cortex-A7 emulator and invoke:

```sh
npm run test:exec -- qemu-arm -cpu cortex-a7 -L "$A7_SYSROOT" \
  build-a7-arm/bmsx_a7_fast_path_probe /tmp/a7-runtime-disassembly
npm test -- tests/machine/compiled_history_sequence.test.ts \
  tests/machine/a7_fast_path.test.ts tests/machine/cpu_compiled_tables.test.ts \
  tests/machine/cpu_compiled_table_write.test.ts
```

The probe includes numeric chains, unchanged field-hit cases, repeated and
independent history-write cases, and the outer gate entry/return ranges. The
raw binaries are diagnostic output, not checked-in executable artifacts.
