# GPU dither comparison

Draws four panels with the same texture colour and modulation in every
field: a textured quadrilateral with dithering off and on (top), and a
textured rectangle with dithering off and on (bottom). Only the top right
panel is dithered. The GPU moves its dither phase at every VBlank, so that
panel changes from field to field and repeats after eight.

Manual: [Example: dithering](../../docs/book1/gpu.md#sec-gpu-compare-polygon-dither-with-a-rectangle-control)

See [Building and running a cart](../README.md).
