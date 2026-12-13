# IMGDEC cartridge example

Runs four decoder jobs, then displays the decoded 16 × 6 palette4 texture
enlarged over a purple rectangle:

1. DMA channel 0 feeds a 16-word stream using all four token kinds; channel 1
   writes the twenty decoded words (twelve texture, eight palette) to RAM.
2. The same stream is decoded straight to VRAM (IMGDEC_TO_GPU). The program
   sends the texture header, drains twelve words, then sends the palette
   header and drains eight.
3. An invalid reference token, fed by the CPU, leaves the decoder in its
   fault state.
4. A two-word stream decoded to RAM by DMA shows normal operation afterwards.

Manual: [Programming example](../../docs/book1/imgdec.md#sec-imgdec-programming-imgdec-in-blua)

`results.lua` declares the BSS record that `cart.lua` fills and the test reads.

Guest test: `tests/carts/imgdec_manual/imgdec_manual_assert.lua`. There is no
timeline; play the ordinary ROM in the headless player with `--ttl 2`. See
[Building and running a cart](../README.md).
