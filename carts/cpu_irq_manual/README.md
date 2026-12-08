# Read CP0 during a cartridge IRQ

A VBlank interrupt handler saves the CP0 registers, which the program cannot
read in user mode, masks further delivery and acknowledges the interrupt. The
main program then resumes and prints two diagnostic lines.

Manual: [Example: reading CP0 in an interrupt](../../docs/book1/cpu.md#sec-cpu-read-cp0-in-a-cartridge-irq)

Guest test: `tests/carts/cpu_irq_manual/cpu_irq_manual_assert.lua`. The cart
has no timeline; run the ordinary ROM in the plain player with `--ttl 2`.
See [Building and running a cart](../README.md).
