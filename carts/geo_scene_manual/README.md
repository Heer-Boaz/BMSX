# GEO docking-scene example

Draws two textured drones and overlays their collision hulls and the actual
GEO results for three poses of drone B. Six pictures are shown in turn, each
held for eight VBlanks: the local sprite with hull, axes and pivot; the plain
scene; then hull diagnostics for separated, touching (SAT2 hit of depth 0,
no contact), overlapping (depth bracket, both normals, contact cross) and
separated again (no stale contact drawn).

Manual: [Example: two drones](../../docs/book1/geo.md#sec-geo-an-authored-sprite-and-its-collision-hull)

- `assets.lua`: the 16 × 16 indexed drone artwork, its colours, the local
  hull vertices and the transform, pair and shape records.
- `results.lua`: register, job and result layouts and the BSS that holds the
  results of each pose.
- `cart.lua`: interrupt entry, texture upload, GEO jobs, drawing and display.

VRAM use: framebuffers at (0, 0) and (0, 256), each 256 × 192; the 64 × 64
drone texture at (640, 0).

Guest test: `tests/carts/geo_scene_manual/geo_scene_manual_assert.lua`.
Playback timeline: `tests/carts/geo_scene_manual/geo_scene_manual_demo.json`
with `--ttl 5`; it captures the six pictures at frames 4, 13, 22, 31, 40 and
49. See [Building and running a cart](../README.md).
