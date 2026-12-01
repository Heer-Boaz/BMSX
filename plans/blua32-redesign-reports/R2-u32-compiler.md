# R2 unsigned compiler — implementation in acceptance

This checkpoint activates the concrete `u32` source type for Buffer's prerequisite. It is not a completed R2 acceptance claim.

The compiler owns exact context literals, modulo arithmetic, unsigned ordering/division/remainder, explicit checked numeric conversions and bit reinterpretations, typed local/parameter/result/record/array storage, unsigned SSA facts, rejection of dynamic Value escapes and unsigned callable signature erasure. Raw `*u32` remains the existing signed word codec. No managed `word`, `addr`, general typed closure syntax, mandatory signatures or effect syntax are activated.

The source spelling is `u32(4294967295)`, `u32.bits(-1)`, `i32.bits(unsigned)`, `f32(unsigned)`, `f32.bits(float)` and `f32.from_bits(unsigned)`. Known u32 contexts accept exact decimal/hex literals without a suffix. General untyped decimal literals retain their current language codec; the global default-literal migration remains L1. Shifts require an i32 count and preserve the unsigned left operand. Numeric `for` rejects unsigned controls; explicit `while` with unsigned comparisons uses LTU/LEU. Ordinary local closures may retain unsigned scalar state, but a callable with unsigned parameters/results cannot be erased through a Value/Table, global publication or unknown callable boundary.

The physical ordinary activation/capture ABI may retain a nonroot Integer carrier for an unsigned word. This is not a public Value conversion: source/SSA type and lexical debug `scalarType: U32` preserve the unsigned interpretation. Shared symbol codecs and typed observer projection are owned by the images component.

## First checkpoint validation

- `compile:toolchain` passed, including unsigned signature-erasure and capture metadata producers.
- Source gates: 47/47 passed, including rejection of `pcall` on an unsigned-result function, unsigned parameter/result functions crossing Table/Value/global boundaries, incompatible return joins, and a valid closure retaining unsigned state while exposing a converted i32 result.
- The combined owning selection `typed_unsigned_sources`, `typed_unsigned_faults`, `managed_record_sources`, `managed_array_sources` passed 187/187. The former inactive-u32 source gate now asserts that managed `word` remains inactive; unchanged record/inline diagnostics retain their precise errors.
- O0 and O3 full execution fixtures passed with 44 exact output words each: arithmetic, bounds of signedness, ordered comparisons, casts/bit conversions, typed calls/tuples, record/array/inline stores, mutable and closed captures, and collection. Runtime inputs use the real mutable DATA section; injecting BSS before module startup was invalid because startup zeroed those inputs. GC runs through the ordinary `collectgarbage('collect')` product API.
- O0 and O3 fault fixtures passed: 16 checked conversion failures return `Invalid argument.` through ordinary protected continuations; six accepted boundary outputs preserve negative zero and NaN bits; eight unsigned division/remainder-by-zero probes per mode trap with the exact existing CPU integer-divide-by-zero cause and do not execute the following statement.
- The initial fixture's direct fixed `kernel/gc_full:collect_full` export combined with nested captures has an O0 compiler limitation. The root integration review owns its independent baseline classification; this report does not count that failed diagnostic as an accepted gate or change the numeric semantics to hide it.
- BIOS unsigned arithmetic is separately owned and validated by `R2-buffer-bios.md`; this does not prove typed compiler lowering.

Only memory-capped npm test entrypoints were used. No cold performance measurements are claimed here.
