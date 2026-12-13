# PCRTC source position and display-window example

The cartridge draws one 256 × 192 image once and shows it in three states
without changing its pixels. Circuit 2 shows the whole image; circuit 1 shows
a 128 × 96 cutout on top of it. State B moves only the source position of the
cutout (DISPFB1), state C only its position on screen (DISPLAY1).

Manual: [Example: start position and window position](../../docs/book1/pcrtc.md#sec-pcrtc-5-source-origin-and-display-window-position)

Guest test: `tests/carts/pcrtc_window_manual/pcrtc_window_manual_assert.lua`.
Timeline for the ordinary ROM, capturing frames 1, 4 and 7 (A to C):
`tests/carts/pcrtc_window_manual/pcrtc_window_manual_demo.json` with
`--ttl 5`. See [Building and running a cart](../README.md).
