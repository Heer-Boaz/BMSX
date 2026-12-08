# IRQ-controller cartridge example

Exercises the interrupt controller with GPU markers and the cart's own
`irq(flags)` handler. Two markers sent while masked merge into one pending
bit; unmasking the GPU source delivers `44H`, which also shows the pending
but disabled VBlank. The handler clears the GPU latch and acknowledges only
the GPU bit, and a third marker is then serviced separately. Nothing is
drawn.

Manual: [Programming example: GPU marker](../../docs/book1/irq.md#sec-irq-program-and-service-a-gpu-marker)

`results.lua` declares the BSS record that `cart.lua` fills and the test reads.

Guest test: `tests/carts/irq_manual/irq_manual_assert.lua`. See
[Building and running a cart](../README.md).
