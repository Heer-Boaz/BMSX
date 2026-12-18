# Repair a retained address and retry

The program prints the address of `safe_words`; the first word read then uses a
pointer that holds an unmapped address and stops in the BIOS monitor. Repair
the pointer from the monitor and continue:

1. `FRAMES` lists the active functions; the one that faulted is `0x00000000`.
2. `LUA --FRAME 0x00000000 return reg(0)` shows the pointer, `01000000H`.
3. `LUA --FRAME 0x00000000 setreg(0, 0x0C005CD8)` sets it to the printed address.
4. `CONT` repeats the read.

The program then reads two words, acknowledges the bus fault and prints
`RECOVERED`, `WORDS 12345678 9ABCDEF0` and `FAULT 00000001 -> 00000000`.

Manual: [Example: repairing a load](../../docs/book1/bios-monitor.md#sec-memory-repair-a-word-load-and-retry)

Test: `tests/machine/monitor.test.ts`. See [Building and running a cart](../README.md).
