# Cartridge-defined near plane

Shows two pictures of one blue triangle ABC whose vertex A lies in front of
the near plane Z = 256. The first projects and draws ABC unchanged, despite
its divide overflow flag. The second computes the crossing points D and E in
the program and draws the clipped shape as triangles DBC and DCE. It handles
this one case, one vertex outside and two inside, not general clipping.

Manual: [Programming example: near-plane clipping](../../docs/book1/gte.md#sec-gte-near-plane-clipping-actual-output)

`results.lua` declares the BSS record that `cart.lua` fills and the test reads.

Guest test: `tests/carts/gte_clip_manual/gte_clip_manual_assert.lua`.
Playback timeline: `tests/carts/gte_clip_manual/gte_clip_manual_demo.json`
with `--ttl 5`; it captures frames 1 and 4. See
[Building and running a cart](../README.md).
