# PCRTC horizontal source sampling

One display circuit shows an 8 × 1 pixel window of a 16-pixel red ramp under
reset timing, with a signal step of 4 and a magnification of 3. Because the
two differ, the window reads source X 32, 34, 35, 36, 38, 39, 40 and 42
instead of consecutive pixels.

Manual: [Horizontal sampling](../../docs/book1/pcrtc.md#sec-pcrtc-6-horizontal-source-sampling)

Guest test:
`tests/carts/pcrtc_sampling_manual/pcrtc_sampling_manual_assert.lua`.
Timeline for the ordinary ROM, capturing frame 1:
`tests/carts/pcrtc_sampling_manual/pcrtc_sampling_manual_demo.json` with
`--ttl 5`. See [Building and running a cart](../README.md).
