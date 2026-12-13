# DMA cartridge example

Runs three DMA transfers and retains each channel's final registers:

1. Channel 0 copies twenty words from cartridge ROM into RAM.
2. Both channels, programmed before either START, copy that RAM block into
   two separate destinations.
3. Channel 0 sends a five-word command list to GP0 (TO_GPU): a red 64 × 64
   fill at (0, 0) followed by the GPU interrupt marker.

Completion is counted by the cart's own `irq(flags)` handler. The display is
not programmed.

Manual: [Setting example](../../docs/book1/dma.md#sec-dma-program-a-transfer)

`results.lua` declares the BSS record that `cart.lua` fills and the test reads.

Guest test: `tests/carts/dma_manual/dma_manual_assert.lua`. See
[Building and running a cart](../README.md).
