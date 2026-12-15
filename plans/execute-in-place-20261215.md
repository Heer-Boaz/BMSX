# Execute BLua32 bytecode in place

Decided 2026-12-15. Base: `0aacd978c`. Reference: `third_party/luajit/src/`
`lj_obj.h` (GCproto, GCfuncL, MRef), `lj_parse.c`, `lj_func.c`,
`lj_dispatch.c` and `vm_arm.dasc`. Status: address-space gate passed;
no implementation yet.

## Contract

1. A prototype and its bytecode are one allocation in guest memory.
   `IFUNCF/V` is `bc[0]`. The ROM linker and the BIOS compiler emit the
   final words, including `RET0/1`. The machine keeps no second copy.
2. `LFUNC.pc` is the guest address of `bc[0]`. C++ and ARM translate it
   with one fixed base. Frames keep guest PCs, never host pointers.
3. ROM and RAM functions use the same entry and return path.
4. Bytecode is trusted, as in LuaJIT. No per-word runtime verification.
   Malformed ROM or overwritten RAM code may crash the host (accepted).
5. Observation and stepping switch the dispatch table, as in
   `lj_dispatch_update`. They do not patch code words.
6. Live compilation by the BIOS stays. It is ordinary game code, not only
   `load()`: cartlib AEM, timelines, input programs and `event_matcher`
   use `function_builder` and `compile_syntax`.
7. A RAM prototype is a GC object in the guest heap, like `GCproto`:
   header, bytecode and constants in one allocation. The collector marks
   it from `LFUNC.pc`, and its constants and child prototypes from it.
   ROM prototypes are not collected. The BIOS linker needs one primitive
   to allocate a prototype (compare `lj_parse.c:fs_finish`).

Cycle budgets and grants remain: BMSX can stop inside Lua code.

## Must not exist afterwards (C++, ARM and TypeScript)

`PreparedCode`, `ClosurePage`/`closurePages`, `bindClosure`,
`retireClosure`, `ramCode`, `invalidateRamCode`, `framePcBias`,
`closure_pc`, `load_funcpc`, latched closure prototypes, RAM code write
watches, `compiler/arena.lua` with its 256 KiB reservation and weak owner
table, the hidden constant-pool capture (`root_upvalues`,
`owner_upvalue_index`), and the dispatch codes `Refresh`, `Observe`, `ObserveFault`,
`ReservedInstruction` and `InvalidImageOperand`.

## Address-space gate

Physical SNES Mini, Linux 3.4, standalone static ARM binary. Reserve
0x31000000 bytes `PROT_NONE`, then map 4 MiB RAM and the 22,114,648-byte
Pietious ROM at their guest offsets and touch every page. Passed. VmSize
803 MB, VmRSS 25.9 MB, page tables 36 kB. A second equal reservation also
fit. Not tested inside the libretro host with its libraries loaded.
