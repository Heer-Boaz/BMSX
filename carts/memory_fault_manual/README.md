# Memory bus-fault manual example

`entry.lua` loads a Word from the unmapped address `0x01000000`. The load
stops in the BIOS monitor with a data bus error (DBE). At the monitor prompt,
type:

- `MEM 08010208 3` prints `08010208: 00000001 01000000 00000801`: the
  bus-fault CODE, ADDR and ACCESS words.
- `FAULT CLEAR` deletes the BIOS's fault report; the bus-fault registers keep
  their values.
- `CONT` retries the load at the same EPC. The address is still unmapped, so
  the program faults again.

Manual: [Example: an unmapped load](../../docs/book1/bios-monitor.md#sec-memory-inspect-an-actual-unmapped-load)

IDE test: `tests/ide/memory_fault_manual.idetest.js`, which types these
commands. See [Building and running a cart](../README.md).
