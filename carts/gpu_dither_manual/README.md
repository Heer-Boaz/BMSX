# GPU dither comparison

Draws one static picture of four panels with the same texture colour and
modulation: a textured quadrilateral with dithering off and on (top), and a
textured rectangle with dithering off and on (bottom). Only the top right
panel is dithered.

Manual: [Example: dithering](../../docs/book1/gpu.md#sec-gpu-compare-polygon-dither-with-a-rectangle-control)

Guest test: `tests/carts/gpu_dither_manual/gpu_dither_manual_assert.lua`.
There is no timeline; play the ordinary ROM in the headless player with
`--ttl 2`. See [Building and running a cart](../README.md).
