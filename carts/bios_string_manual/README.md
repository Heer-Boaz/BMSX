# BIOS String operations

Calls the base `string` functions `byte`, `char`, `len`, `upper`, `lower`,
`sub`, `reverse`, `rep` and `from_bytes` on text containing multi-byte UTF-8
codepoints, an embedded zero and a 257-byte buffer. It prints nine diagnostic
lines.

Manual: [BIOS String library](../../docs/book1/bios-string.md#sec-bios-string-example-codepoints-and-mapped-utf-8)

Timeline: `tests/carts/bios_string_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
