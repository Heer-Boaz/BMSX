# GTE cartridge example

Animates a triangle with red, green and blue corners. Each frame the GTE
projects it (RTPT), tests its winding (NCLIP) and calculates three vertex
colours (NCCT); the GPU draws it into the buffer that is not displayed.
Every 32 frames the triangle moves 16 pixels right or back.

Manual: [Programming example: animation](../../docs/book1/gte.md#sec-gte-hardware-frame-sequence)

The matrices, projection, vertices and normals are `rodata` records of the
`gte_matrix`, `gte_vector`, `gte_transform` and `gte_projection` types from
[`cartlib/gx/gte.lua`](../../cartlib/gx/gte.lua), copied to the GTE registers
as whole words.

Guest test: `tests/carts/gte_manual/gte_manual_assert.lua`. See
[Building and running a cart](../README.md).
