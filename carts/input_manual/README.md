# Raw input-controller example

Samples the input controller in a loop: arm one sample, wait for the sample
sequence to change, copy the keyboard, pointer and pad words, and derive
press and release edges for the A key (HID usage 04H) from successive levels.
The cart draws nothing and does not use the cartlib action mapper.

Manual: [Programming example](../../docs/book1/input.md#sec-input-sample-input-in-blua)

`results.lua` declares the BSS record that `cart.lua` fills.

See [Building and running a cart](../README.md).
