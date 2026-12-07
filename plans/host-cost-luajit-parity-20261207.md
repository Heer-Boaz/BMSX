# Host cost per guest operation toward LuaJIT (decided 2026-12-07)

Problem: the host cannot keep up with the guest during construction bursts
(Pietious/Nemesis S/2025 boot and stage setup). Evidence and per-handler ARM
counts: [frame-spike-measurement-20261207.md](frame-spike-measurement-20261207.md).

Decision (user, 2026-12-07): remove every host-cost contract listed there,
except one. Heap records stay in guest RAM, addressed by guest address
(save states and rewind depend on it). Frame state does not need a mirror
for save states: a state may be captured at a safe boundary instead.

## Order

1. BIOS asset loader (cartlib/bin, cartlib/rom_dir). Done: position-passing
   decoder with presized tables (`table.create`, Lua 5.5 / LuaJIT
   `table.new`, new builtin 45 in TS and C++), names via
   `string.from_bytes`, id hashing four bytes per `string.byte` call (a
   memo was measured useless: each id is hashed once). Pietious boot, 12 s,
   TS profile: bin 1.41 M -> 0.97 M guest cycles, rom_dir 0.82 M -> 0.66 M,
   whole boot 19.84 M -> 19.22 M. Tests: emptycart bios_runtime (table.create),
   pietious_bin_decode_equivalence (old vs new decoder on every payload and
   metadata block of both ROMs), nemesis_s water_tape / harbor_animation /
   stage_window, pietious_aem_completion. Mini host A/B not yet measured
   (device unreachable after the old-ROM copies filled its tmpfs).
2. Calls, interpreter protocol after `vm_arm.dasc` BC_CALL/IFUNCF/RET:
   - done: no callee re-validation (`objectRecordAddress`/
     `dlmalloc_is_object`); `asClosure(value)` is the payload in TS and C++,
     also in the JIT call gates and coroutine entry. actor_update_calls
     23.14 M -> 22.09 M ARM instructions (-4.5%), checksum and guest cycles
     unchanged. Side effect to fix in step 5: GCC now outlines
     `TableRecord::stringNode` (59 instructions per call in that fixture);
   - prepared code and execution image reached from the closure without a
     per-call domain lookup, `versionIndex` division or image latch;
   - frame state: guest RAM already owns it (13-word FrameField control
     record per frame; host CallFrame nodes are views). The cost is writing
     13 words plus thread depth and stack top per call. LuaJIT writes one
     (the PC link) and derives the rest: caller base and wanted results from
     the caller's CALL word, framesize from the proto, MULTRES VM-wide,
     frame kind in the PC link's low bits. Save states at a safe boundary;
   - RET: special frames (protected, completion, resumer) as frame-type bits
     tested once, not RAM reads on every return.
3. Interpreter tariff per statically bounded group (basic block), like the
   JIT grant contract, instead of load/sub/store/test per instruction.
4. One 8-byte register/stack slot instead of separate tag and payload lanes
   (interpreter, JIT, GC scan, TS).
5. Handler state: pinned RAM base, KBASE-style constant pointer, fewer live
   values so Thumb-2 handlers stop spilling.
6. Write watch and history recording as dispatch state: no test per record
   write while disarmed.
7. Guest loads/stores to RAM/ROM without the full bus path; MMIO and
   unmapped addresses keep bus semantics.

Each step: TS/C++ parity, LuaJIT source cited in the code, ARM count against
pinned LuaJIT, Mini burst A/B.
