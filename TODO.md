# Open engineering work

The active work is the [host-runtime recovery](plans/blua32-recovery-selection.md).
The migration away from the Lua-aware CPU is cancelled. The following note
records an issue in the retired migration's register-window model; it does not
require porting that model or adding a prerequisite to recovery. Reassess it only
if an equivalent defect is identified in the recovered owner.

## Historical BIOS-window issue

- CPU/BIOS: When a reset or exception entry cannot fit in the register bank,
  raise a synchronous hardware exception instead of halting immediately. Record
  the failed entry and make the BIOS fault vector reachable without using the
  exhausted window. The BIOS owns terminal diagnostics; do not report Lua OOM.
  Verify on TS and native that a masked IRQ does not suppress the exception and
  that failure to enter the fault vector itself stops without recursive entry.
