# GPU cartridge example

Draws one static 256 × 192 picture: raw and modulated textured
quadrilaterals, a Gouraud triangle, additive rectangles, mask-protected
rectangles and an enlarged palette4 strip. It then reads three pixels back
and uploads them again as a small witness patch.

Manual: [Programming example](../../docs/book1/gpu.md#sec-gpu-program-a-complete-picture-in-blua)

Guest test: `tests/carts/gpu_manual/gpu_manual_assert.lua`. See
[Building and running a cart](../README.md).
