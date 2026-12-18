# Shared display storage example

Shows three pictures from two 256 × 192 VRAM regions: A in red with a white
square, then B in blue while A is redrawn in green, then A again, now green.
Each change is published by rewriting the framebuffer word and waiting for a
fresh VBlank.

Manual: [Example: two pictures](../../docs/book1/gpu.md#sec-memory-prepare-publish-and-reuse-two-surfaces)

`results.lua` declares the BSS record that `cart.lua` fills.

See [Building and running a cart](../README.md).
