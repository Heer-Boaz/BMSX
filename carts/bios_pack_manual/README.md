# BIOS String packing

Packs and unpacks a header and a record with `string.pack`, `string.unpack`
and `string.packsize`: endian changes, alignment, integer and float fields,
fixed, length-prefixed and zero-terminated text. It prints eight diagnostic
lines, three of them deliberate protected errors.

Manual: [BIOS String library: packed record example](../../docs/book1/bios-string.md#sec-bios-string-example-a-packed-record)

Timeline: `tests/carts/bios_pack_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
