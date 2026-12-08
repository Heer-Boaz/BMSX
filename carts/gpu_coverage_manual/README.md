# GPU shared-edge and joint example

Draws one 256 × 192 picture with additive blending: a quadrilateral whose two
triangles share a diagonal, a quadrilateral whose triangles overlap, and 24
two-segment polylines that both write their common point. Pixels written
twice are visibly brighter.

Manual: [Triangle edges: example](../../docs/book1/gpu.md#sec-gpu-see-shared-edges-and-repeated-writes)

Guest test: `tests/carts/gpu_coverage_manual/gpu_coverage_manual_assert.lua`.
There is no timeline; play the ordinary ROM in the headless player with
`--ttl 2`. See [Building and running a cart](../README.md).
