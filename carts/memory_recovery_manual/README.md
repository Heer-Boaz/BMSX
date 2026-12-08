# Repair a retained address and retry

The first word read uses a pointer that holds an unmapped address and stops
in the BIOS monitor. Repair the pointer from the monitor and continue; build
the debug ROM, because the monitor needs its source and variable names.

1. `FRAMES` lists the active functions. Note the index of the entry frame.
2. `LUA --FRAME <index> 0 source = safe_words` changes the live pointer.
   Write the index in hexadecimal with a `0x` prefix, as displayed.
3. `CONT` repeats the read.

The program then reads two words, acknowledges the bus fault and prints
`RECOVERED`, `WORDS 12345678 9ABCDEF0` and `FAULT 00000001 -> 00000000`.

Manual: [Example: repairing a load](../../docs/book1/bios-monitor.md#sec-memory-repair-a-word-load-and-retry)

IDE test: `tests/ide/memory_recovery_manual.idetest.js`, which types these
commands. See [Building and running a cart](../README.md).
