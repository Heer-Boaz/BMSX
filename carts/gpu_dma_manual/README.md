# GPU raw-image DMA example

Uploads a raw 9 × 9 image from RAM to VRAM through GP0 with DMA channel 0,
then reads the same 81 pixels back through GPUREAD into a separate 41-word
buffer. Interrupts stay masked and the program polls. The display is not
programmed.

Manual: [Programming example: DMA](../../docs/book1/gpu.md#sec-gpu-move-a-raw-image-through-dma)

`storage.lua` holds the upload data and the return buffer; `cart.lua` is the
transfer sequence.

Guest test: `tests/carts/gpu_dma_manual/gpu_dma_manual_assert.lua`. See
[Building and running a cart](../README.md).
