# Read CP0 during a cartridge IRQ

A VBlank interrupt handler saves the CP0 registers, which the program cannot
read in user mode, masks further delivery and acknowledges the interrupt. The
main program then resumes and prints two diagnostic lines.

Manual: [Example: reading CP0 in an interrupt](../../docs/book1/cpu.md#sec-cpu-read-cp0-in-a-cartridge-irq)

See [Building and running a cart](../README.md).
