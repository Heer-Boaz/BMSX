# A7 native fast path measurements

Measured on 2026-12-02 from the restored feature branch. The reproducible
probe is `tests/cpp/a7_fast_path_probe.cpp`, enabled with
`BMSX_BUILD_TESTS=ON` and `BMSX_NATIVE_PERF_MAP=ON`.

## Environment and scope

- GCC/G++ 14.2.0 cross compiler, ARM hard-float ABI.
- `-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard`, Release build.
- SLJIT's Thumb-2 backend; QEMU ARM 10.0.13 with `-cpu cortex-a7`.
- GNU ARM objdump 2.44, binary disassembly with `-M force-thumb`.
- Execution uses the repository's 8 GiB test gate.

The probe executes every case and checks its values, complete charge and
terminal exit before dumping code through the existing process perf-map
diagnostic. It adds no production inspection API or test-only runtime state.

These are emitted-code and functional measurements, not physical Cortex-A7
wall-clock timings. Region sizes below include their local admission and exit
sequences; they exclude the separately shared entry/exit gate. Cold semantic
exits still use the shared CPU resolver. Zero inline calls is not a claim that
a complete machine run, entry/exit transition or cold miss never calls C++.

| Probe | Region bytes | Observation |
| --- | ---: | --- |
| Integer chain | 170 | Consecutive proved ADD operations each lower to one register ALU instruction. |
| Float chain | 238 | VADD/VMUL/VSUB retain FPR values; NaN canonicalization remains. |
| 70 ADDs across private compiler chunks | 254 | One uninterrupted sequence of 70 two-byte ADD instructions; one final cycle debit. |
| GETFIELD / SETFIELD / GETFIELD, history off | 376 | Live-slot checks and direct node accesses, no inline helper calls. |
| Same fields, history on | 458 | Record-history marking added; no code-word or GC-color watch. |

## Proved integer arithmetic

The short probe deliberately converts an input Float payload to Integer bits,
so its initial conversion has an input-tag guard. That guard belongs to the
conversion, not to the subsequent proved arithmetic:

```asm
0x24: movw  r7, #1
0x28: add.w r9, r6, r7
0x2c: add.w r10, r9, r9
```

The two ADDs perform no tag load, stack transport, helper call or intermediate
register publication. Their results are published at the actual terminal.

The longer case initializes two Integer registers and executes 70 ADDs across
the retained 64-row compiler working-set boundary. Its body from `0x1e` through
`0xa8` is exactly 70 repetitions of:

```asm
adds r6, r6, r7
```

There is no branch, grant load/comparison, PC write, top write or register-bank
reload at the private chunk boundary. Register values are stored at `0xaa`
and `0xb4`; top is published after that. The single accumulated debit is:

```asm
0xce: ldr.w  ip, [sp, #152]
0xd2: subs.w lr, ip, #146
0xd6: str.w  lr, [sp, #152]
```

The separate entry admission check remains, as do the final continuation or
grant-exit decision and cold exit code.

## Proved float arithmetic

The explicit Integer-bits-to-Float conversion performs one initial VMOV.
Arithmetic then stays in `s16`, `s18`, `s20` and `s22`:

```asm
0x22: vadd.f32 s18, s16, s16
0x26: vcmp.f32 s18, s18
0x2a: vmrs     APSR_nzcv, fpscr
0x2e: bvc.n    0x3c
       ; cold canonical-NaN materialization
0x3c: vmul.f32 s20, s16, s18
0x40: vcmp.f32 s20, s20
0x44: vmrs     APSR_nzcv, fpscr
0x48: bvc.n    0x56
       ; cold canonical-NaN materialization
0x56: vsub.f32 s22, s20, s18
```

The ordinary arithmetic path does not shuttle each result through a general
purpose register. VSTR publication occurs at the terminal.

## Safe own-field hit: actual instruction count

The first GETFIELD uses an already admitted receiver header. Starting at the
live prediction load and ending at the value-word load, the measured sequence
contains **21 instructions**:

```asm
0x34: ldr.w r1, [ip]                  ; live slot
0x38: ldr.w ip, [r0, #20]             ; current hash count
0x3c: cmp   r1, ip
0x3e: bcs.w 0x152                     ; unsigned range miss
0x42: ldr   r2, [r0, #12]             ; fresh hash storage
0x44: ubfx  r2, r2, #2, #20
0x48: lsls  r2, r2, #2                ; normalize storage once
0x4a: add.w r1, r2, r1, lsl #4        ; one scaled node address
0x4e: add   r1, r8                    ; pinned RAM base
0x50: ldr.w ip, [r1]                  ; key word
0x54: movw  lr, #45104
0x58: movt  lr, #2111                 ; literal StringId in this run
0x5c: cmp   ip, lr
0x5e: bne.n 0x152
0x60: ldrb  r2, [r1, #8]              ; key tag
0x62: cmp   r2, #5
0x64: bne.n 0x152
0x66: ldrb  r0, [r1, #9]              ; value tag
0x68: cmp   r0, #0
0x6a: beq.n 0x152                     ; nil is absent
0x6c: ldr   r2, [r1, #4]              ; value word
```

This count excludes initial receiver-tag/address admission, materializing the
prediction-cell address, and result publication. It includes seven loads,
four comparisons, four conditional miss branches, four address operations,
and two instructions to materialize the constant key.

The shifted ADD was selected after examining this output. The bundled SLJIT
API `sljit_emit_op2_shift` combines the former separate shift/add without
handwritten machine encoding. It removes one executed instruction per field
site at the same four-byte code size.

**The handover's six-to-eight-instruction target is not met.** Its required
live cell, count, key, key-tag and non-nil checks have a larger complete cost
than that headline suggests. Stricter snapshot publication does not remove
the checks: one bytecode site can see different receivers and rehashed tables,
and prediction cells survive rewind. No key/count check was weakened to make
the reported instruction count smaller.

The verified structural properties are: one 16-byte stride, one shifted node
address, no multiply-by-12 or width selection, no collision walk in the hot
path, no BL/BLX in the lowered field sequence, and no repeated mask of each
node field. A failing check uses the region's cold exit and the existing shared
semantic resolver.

## Data-store and history verification

SETFIELD's admitted value store uses the selected node's word and byte fields.
The history-off region has no history-bit or collector-color sequence. The
history-on region clears the record's history-clean bits and has no code-word
watch. Allocation/collision/metatable behavior remains on the semantic exit.

The raw native regression suite additionally creates real hash backing aligned
to eight bytes whose value word and tag straddle a 4 KiB history-page boundary.
Both 1 KiB write-watch groups become dirty; rewind and forward restore recover
the correct values. Other cases exercise live hint changes, tables larger than
64 nodes, nil/inherited mappings, SELF aliases, Float reads and six live values
across successful reads and both cold exits.

Global banks retain their separate supported code-overlap contract and use the
cheap code-watch helper. The table/array record-store rule is not applied
indiscriminately to generic memory or mirrored/public bank storage.

## Reproduction

Configure the cross build with the compiler/sysroot appropriate to the local
toolchain, plus:

```text
CMAKE_SYSTEM_NAME=Linux
CMAKE_SYSTEM_PROCESSOR=arm
CMAKE_BUILD_TYPE=Release
CMAKE_C_FLAGS=-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard
CMAKE_CXX_FLAGS=-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard
BMSX_BUILD_TESTS=ON
BMSX_BUILD_LIBRETRO=OFF
BMSX_ENABLE_GLES2=OFF
BMSX_ENABLE_ZLIB=OFF
BMSX_NATIVE_PERF_MAP=ON
```

Then use the repository test gate (including the namespace prefix described
in the status note when required by the sandbox):

```sh
cmake --build build-a7-arm --target bmsx_a7_fast_path_probe --parallel 2
npm run test:exec -- qemu-arm -cpu cortex-a7 -L ARM_RUNTIME_ROOT \
  build-a7-arm/bmsx_a7_fast_path_probe a7-evidence
arm-linux-gnueabihf-objdump -D -b binary -m arm -M force-thumb \
  a7-evidence/fields-history-off.bin
```

Literal addresses can vary between runs. The instruction shapes and retained
checks are the relevant measurements. No physical-host speedup percentage is
inferred from QEMU execution time or from the byte sizes above.
