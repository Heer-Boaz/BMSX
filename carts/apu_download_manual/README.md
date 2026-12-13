# APU download: requested words and surplus prefetch

The CPU writes 40 known words to APU sample RAM. DMA0 then reads back 20 words
and, from sample offset 40H, four more; STOP after each transfer discards the
surplus prefetch. No voice is started, so the cart is silent.

Manual: [Example: reading back sample RAM](../../docs/book1/apu.md#sec-apu-worked-download-requested-data-and-surplus-prefetch)

The program polls DMA0 directly; do not combine it with the `cartlib/dma`
callback route used by `apu_manual`.

Guest test: `tests/carts/apu_download_manual/apu_download_manual_assert.lua`.
See [Building and running a cart](../README.md).
