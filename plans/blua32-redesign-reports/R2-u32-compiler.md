# R2 unsigned compiler — implementation in acceptance

This checkpoint activates the concrete `u32` source type for Buffer's prerequisite. It is not a completed R2 acceptance claim.

The compiler owns exact context literals, modulo arithmetic, unsigned ordering/division/remainder, explicit checked numeric conversions and bit reinterpretations, typed local/parameter/result/record/array storage, unsigned SSA facts, rejection of dynamic Value escapes and unsigned callable signature erasure. Raw `*u32` remains the existing signed word codec. No managed `word`, `addr`, general typed closure syntax, mandatory signatures or effect syntax are activated.

The source spelling is `u32(4294967295)`, `u32.bits(-1)`, `i32.bits(unsigned)`, `f32(unsigned)`, `f32.bits(float)` and `f32.from_bits(unsigned)`. Known u32 contexts accept exact decimal/hex literals without a suffix. General untyped decimal literals retain their current language codec; the global default-literal migration remains L1. Shifts require an i32 count and preserve the unsigned left operand. Numeric `for` rejects unsigned controls; explicit `while` with unsigned comparisons uses LTU/LEU. Ordinary local closures may retain unsigned scalar state, but a callable with unsigned parameters/results cannot be erased through a Value/Table, global publication or unknown callable boundary.

The physical ordinary activation/capture ABI may retain a nonroot Integer carrier for an unsigned word. This is not a public Value conversion: source/SSA type and lexical debug `scalarType: U32` preserve the unsigned interpretation. Shared symbol codecs and typed observer projection are owned by the images component.

## Compiler acceptance evidence

The final selected run uses source commit `32fad2bde278d5563a113b3eeb52c33eb14d65f1`, tree `9219f590a998eb3ac1754c4322615d55b73677d8`. Its commands, source hashes and complete logs are registered in [`R2/validation/u32-compiler/validation.json`](R2/validation/u32-compiler/validation.json).

- `compile:toolchain` passed, including unsigned signature-erasure and capture metadata producers.
- Source gates: 48/48 passed, including rejection of `pcall` on an unsigned-result function, unsigned parameter/result functions crossing Table/Value/global boundaries, incompatible return joins, and a valid closure retaining unsigned state while exposing a converted i32 result. Imported System-owned record metadata also preserves the unsigned boundary when the consuming source contains no `u32` spelling.
- The combined owning selection `typed_unsigned_sources`, `typed_unsigned_values`, `typed_unsigned_faults`, `managed_record_sources`, `managed_array_sources` passed 190/190, exit 0, with no skipped or cancelled cases. The former inactive-u32 source gate now asserts that managed `word` remains inactive; unchanged record/inline diagnostics retain their precise errors.
- O0 and O3 full execution fixtures passed with 56 exact output words each: arithmetic, bounds of signedness, ordered comparisons, casts/bit conversions, typed calls/tuples, record/array/inline stores, mutable and closed captures, and collection. The same fixture keeps unsigned local/captured words alive through coroutine yield/resume and GC during suspension, and retains an unsigned closed upvalue after a protected exception unwinds its declaring activation. The coroutine yields and returns explicitly converted i32 values, so no unsigned Value escape is used to prove the lifetime contract.
- O0 and O3 fault fixtures passed: 16 checked conversion failures return `Invalid argument.` through ordinary protected continuations; six accepted boundary outputs preserve negative zero and NaN bits; eight unsigned division/remainder-by-zero probes per mode trap with the exact existing CPU integer-divide-by-zero cause and do not execute the following statement.
- BIOS unsigned arithmetic is separately owned and validated by `R2-buffer-bios.md`; this does not prove typed compiler lowering.

Runtime inputs use the real mutable DATA section. An earlier host injection into BSS before module startup was invalid because startup zeroed those inputs. The accepted fixture invokes collection through the ordinary `collectgarbage('collect')` product API. It replaces an earlier direct fixed `kernel/gc_full:collect_full` fixture that did not pass O0 compilation. The original direct-entry shape has not been independently classified; simpler direct-entry probes passed on both reference and candidate. No general compiler limitation or R1 defect is inferred from that superseded fixture, and it contributes no acceptance count.

Only memory-capped npm entrypoints were used. The complete reproduction commands are in the validation registration. No cold performance measurements or complete R2 acceptance are claimed here.
