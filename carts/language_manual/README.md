# BLua values and byte storage example

The cartridge exercises BLua calls and values and records each observation in
a typed BSS record; it draws nothing.

- Passing the address of typed storage to a function that writes two words
  there and returns a sum and a count.
- Missing and excess arguments, varargs, a bare `return`, and a parenthesized
  call.
- A table alias, one-based tables next to zero-based typed storage, and a
  closure that keeps its captured value.
- Eight bytes, including NUL, copied by `string.from_bytes` and compared with
  `#text`, `string.byte`, `utf8.char` and `\x` escapes.
- A call to the BIOS function `gpu/system_vram_region`.

Manual: [Values and storage](../../docs/book1/blua-programs.md#sec-memory-language-execution-storage-and-byte-ram)

Guest test: `tests/carts/language_manual/language_manual_assert.lua`.
See [Building and running a cart](../README.md).
