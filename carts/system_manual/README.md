# SYSTEM controller cartridge example

The cartridge measures four 100 ms intervals with TIME_MS, waking on VBlank,
reads the BIOS clock, writes the supervisor CONTROL commands from user mode
(they are ignored) and sends the line `Sé😀?` through the raw diagnostic
ports between two BIOS `print` lines. The diagnostic output shows all three
lines; the BIOS console shows only the two `print` lines.

Manual: [System control and timing](../../docs/book1/system.md#sec-system) and
[Diagnostic text and the console](../../docs/book1/bios-monitor.md#sec-system-send-a-diagnostic-line)

Guest test: `tests/carts/system_manual/system_manual_assert.lua`. Timeline for
the ordinary ROM: `tests/carts/system_manual/monitor_timeline.json`, which
requests the BIOS monitor at frame 82 and captures it at frame 90. IDE test:
`tests/ide/system_manual.idetest.js`, which enters, leaves and re-enters the
monitor. See [Building and running a cart](../README.md).
