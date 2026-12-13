# CPU numbers, words, calls and memory

Computes division and floor division, modulus signs, Number and word
arithmetic, shifts, 16-bit and 32-bit reads of four ROM bytes, an
f32 store, a function call and a closure counter. It prints three `CPU:`
diagnostic lines and keeps the exact values in typed BSS.

Manual: [Example: numbers and bytes](../../docs/book1/cpu.md#sec-cpu-worked-computation-numbers-words-and-stored-bytes)

Guest test: `tests/carts/cpu_manual/cpu_manual_assert.lua`; timeline:
`tests/carts/cpu_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
