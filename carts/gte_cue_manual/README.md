# GTE depth-cue and material comparisons

Shows two pictures of GTE colour results drawn as plain rectangles. The
first has four swatches of one lit material at depths 256, 384, 512 and 768
(RTPS then NCDS), fading towards the far colour. The second has three
swatches under the same light: NCS without a material, then NCCS with
materials A and B.

Manual: [Programming example: depth cue](../../docs/book1/gte.md#sec-gte-depth-cued-color-four-equal-swatches)

`results.lua` declares the BSS record that `cart.lua` fills and the test reads.

Guest test: `tests/carts/gte_cue_manual/gte_cue_manual_assert.lua`. Playback
timeline: `tests/carts/gte_cue_manual/gte_cue_manual_demo.json` with
`--ttl 5`; it captures frames 1 and 4. See
[Building and running a cart](../README.md).
