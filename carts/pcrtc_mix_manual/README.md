# PCRTC coefficient, source alpha and background

Both display circuits cover the same 256 × 192 screen: circuit 1 shows red
with alpha 0 in its left half and 128 in its right half, circuit 2 shows blue,
and the background is green. The cartridge draws the two images once and then
changes only PMODE through four phases, A to D: constant mixing, source-alpha
mixing, background instead of circuit 2, and output alpha from circuit 2.
D looks the same as B on screen; only the output alpha differs.

Manual: [Example: mixing](../../docs/book1/pcrtc.md#sec-pcrtc-7-composition-constant-coefficient-and-source-alpha)

Guest test: `tests/carts/pcrtc_mix_manual/pcrtc_mix_manual_assert.lua`.
Timeline for the ordinary ROM, capturing frames 1, 4, 7 and 10 (A to D):
`tests/carts/pcrtc_mix_manual/pcrtc_mix_manual_demo.json` with `--ttl 5`.
See [Building and running a cart](../README.md).
