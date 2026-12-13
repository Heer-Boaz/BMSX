# Memory manual example

The cartridge copies two readonly records from ROM to BSS field by field
through typed address views, adds the record count to a DATA counter and then
halts. It draws nothing.

Manual: [Example: copying records](../../docs/book1/blua-programs.md#sec-blua-programs-worked-static-storage)

- `storage.lua`: const module with the record type, the readonly inputs, the
  DATA counter and the BSS output and status records.
- `cart.lua`: the entry; records the initial counter and output contents, then
  copies the records.

Guest tests: `tests/carts/memory_manual/memory_manual_assert.lua` and
`tests/carts/memory_manual/memory_vram_assert.lua` (the BIOS
`gpu/system_vram_region` query).
See [Building and running a cart](../README.md).
