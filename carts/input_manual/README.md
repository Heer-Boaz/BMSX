# Raw input-controller example

Reads the input snapshot of every frame: after each VBlank it copies the keyboard,
pointer and pad words, and derives press and release edges for the A key (HID
usage 04H) from successive levels.
The cart draws nothing and does not use the cartlib action mapper.

Manual: [Programming example](../../docs/book1/input.md#sec-input-sample-input-in-blua)

`results.lua` declares the BSS record that `cart.lua` fills.

See [Building and running a cart](../README.md).
