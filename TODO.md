# Open engineering work

- [ ] CPU/BIOS: When a reset or exception entry cannot fit in the register bank,
  raise a synchronous hardware exception instead of halting immediately. Record
  the failed entry and make the BIOS fault vector reachable without using the
  exhausted window. The BIOS owns terminal diagnostics; do not report Lua OOM.
  Verify on TS and native that a masked IRQ does not suppress the exception and
  that failure to enter the fault vector itself stops without recursive entry.
