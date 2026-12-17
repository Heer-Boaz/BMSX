# Cartridge socket {#sec-cartridge}

The BMSX has one cartridge socket. A cartridge can hold ROM, RAM and a
mailbox, in any combination.

## Cartridge contents {#sec-cartridge-card-composition}

| Device | Use | Size |
| --- | --- | --- |
| ROM | Program and data | Up to 512 MiB |
| RAM | Writable data | Up to 15 MiB |
| Mailbox | Data word, interrupt, DMA request | 4 registers |

STATUS shows whether a cartridge is present; ROM_BYTE_COUNT and
RAM_BYTE_COUNT give the sizes of its ROM and RAM. The cartridge's own
documentation describes its devices.

## Execution {#sec-cartridge-selection-and-execution}

Reset checks the cartridge's program; the BIOS starts it with `cop0.exec`.
Instructions can be fetched from cartridge ROM and RAM, not from the mailbox;
a fetch there raises an instruction bus error.
See [[Starting a program](../book1/program-images.md#sec-memory-cartridge-entry)]{.content-visible when-format="html"}[Book II, §11.3.3]{.content-visible when-format="pdf"}
and [[CP0](../book1/cpu.md#sec-cpu-cp0-and-execution-control)]{.content-visible when-format="html"}[Book II, §12.13]{.content-visible when-format="pdf"}.

## Cartridge controller {#sec-cartridge-cartridge-controller}

The controller registers can always be accessed, also without a cartridge.

### Registers {#sec-cartridge-controller-registers}

| Address | Name | Access | Reset |
|---|---|---|---|
| `08010420H` | STATUS | R | Presence bit |
| `08010424H` | FAULT | R | Result of the image check |
| `08010428H` | FAULT_ADDRESS | R | Result of the image check |
| `08010444H` | ROM_BYTE_COUNT | R | ROM size |
| `08010448H` | RAM_BYTE_COUNT | R | RAM size |

| Register | Bit | Meaning |
|---|---|---|
| STATUS | 0 | 1: cartridge present |
| STATUS | 31–1 | 0 |
| FAULT | 31–0 | Number of the first failing check; 0: none |
| FAULT_ADDRESS | 31–0 | ROM address of the failing record; 0: none |
| ROM_BYTE_COUNT | 31–0 | Bytes of ROM; 0: none |
| RAM_BYTE_COUNT | 31–0 | Bytes of RAM; 0: none |

The checks are listed under
[[Cartridge selection](../book1/program-images.md#sec-memory-bios-cartridge-selection)]{.content-visible when-format="html"}[Book II, §11.3.2]{.content-visible when-format="pdf"}.

### Programming {#sec-cartridge-programming-route}

1. Read STATUS to see whether a cartridge is present.
2. Read ROM_BYTE_COUNT or RAM_BYTE_COUNT.

```lua
local present = (mem[0x08010420] & 1) ~= 0
local ram_bytes = mem[0x08010448]
```

### Presence {#sec-cartridge-selection-and-presence}

Without a cartridge, STATUS and the sizes read 0 and accesses give `UNMAPPED`.

### Reset {#sec-cartridge-controller-reset}

A controller reset resets the cartridge and clears FAULT and FAULT_ADDRESS;
STATUS remains. It raises no interrupt. The image check of reset then sets
FAULT and FAULT_ADDRESS.

## Address areas {#sec-cartridge-card-storage-and-mmio-access}

| Area | Address | Size |
| --- | --- | --- |
| ROM | `10000000H`–`2FFFFFFFH` | 512 MiB |
| RAM | `30000000H`–`30EFFFFFH` | 15 MiB |
| Devices | `30F00000H`–`30FFFFFFH` | 1 MiB |

ROM and RAM are little-endian and can be accessed in bytes, halfwords and
words. An access must lie wholly within the ROM or RAM of the cartridge;
otherwise it gives `UNMAPPED` and nothing is transferred. Writes to ROM have no
effect. RAM is 0 at power-on and keeps its contents at a cartridge reset.

Devices are written in words. Byte and halfword reads give the byte or half of
the word addressed; byte and halfword writes are ignored. Without a device the
area gives `UNMAPPED`.

## Boot {#sec-cartridge-boot-selection}

The BIOS starts a cartridge that is present, has FAULT 0 and a valid ROM
header; see
[[Cartridge selection](../book1/program-images.md#sec-memory-bios-cartridge-selection)]{.content-visible when-format="html"}[Book II, §11.3.2]{.content-visible when-format="pdf"}
and [[ROM header](../book1/program-images.md#sec-memory-rom-header-fields)]{.content-visible when-format="html"}[Book II, §11.4]{.content-visible when-format="pdf"}.

## Mailbox {#sec-cartridge-cartridge-mailbox}

The mailbox has a data word, DATA, and a control word, CONTROL, with which a
program raises an interrupt from the cartridge or sets the DMA requests of the
cartridge. DATA holds one word, the last one written. The meaning of the word
is defined by the cartridge.

Writing DATA does not raise an interrupt; an interrupt does not change DATA.
Write the word first, then raise the interrupt.

An interrupt is recorded twice: in the mailbox (STATUS bit 0) and in the
interrupt controller. Both must be acknowledged.

### Programming {#sec-cartridge-mailbox-programming-sequence}

1. Write the word to DATA.
2. Write CONTROL with bit 0 set (and the DREQ bits as required).
3. In the interrupt routine: process DATA, write 1 to IRQ_ACK and acknowledge
   bit 9 in the interrupt controller.

For DMA to the mailbox, set the DREQ bits; see
[DMA](#sec-cartridge-dma-between-sockets).

### Registers {#sec-cartridge-register-map}

| Address | Name | Access | Reset |
|---|---|---|---|
| `30F00000H` | DATA | R/W | `00000000H` |
| `30F00004H` | CONTROL | R/W | `00000000H` |
| `30F00008H` | STATUS | R | `00000000H` |
| `30F0000CH` | IRQ_ACK | W | — |

A read at `+01H`–`+03H` reads DATA, at `+05H`–`+07H` CONTROL, at `+09H`–`+0BH`
STATUS. Other addresses read 0. Writes take effect only as aligned words.

### DATA and CONTROL {#sec-cartridge-data-and-control}

DATA keeps the word written; reading does not clear it.

| CONTROL bit | Name | Function |
|---|---|---|
| 0 | IRQ_TRIGGER | 1: raise an interrupt; reads 0 |
| 1 | DREQ_READ | DMA may read from the cartridge's devices |
| 2 | DREQ_WRITE | DMA may write to the cartridge's devices |
| 31–3 | — | Stored; no function |

A write replaces bits 31–1.

### Interrupt {#sec-cartridge-interrupt-pending-and-acknowledgement}

| Register | Bit | Function |
|---|---|---|
| STATUS | 0 | IRQ_PENDING: 1 after IRQ_TRIGGER |
| IRQ_ACK | — | Writing a value other than 0 clears IRQ_PENDING |

An interrupt is raised only when IRQ_PENDING changes from 0 to 1. While it is
1, further IRQ_TRIGGER writes raise no interrupt.

### DREQ and reset {#sec-cartridge-dreq-levels-and-reset}

DREQ_READ and DREQ_WRITE follow CONTROL bits 1 and 2 until CONTROL is written
again. Reset clears DATA, CONTROL and IRQ_PENDING.

### Interrupt controller {#sec-cartridge-interrupts-two-latches-two-acknowledgements}

The cartridge interrupt is bit 9 (`00000200H`) of the interrupt controller.

![A card-local edge and its separate central pending bit](figures/cartridge-irq.svg){#fig-cartridge-irq}

ACK in the interrupt controller (`08000004H`) clears the controller bit, not
IRQ_PENDING; IRQ_ACK clears IRQ_PENDING, not the controller bit. Example:

| Write | IRQ_PENDING | Controller bit |
|---|---:|---:|
| CONTROL = 1 | 1 | 1 |
| ACK = `00000200H` | 1 | 0 |
| CONTROL = 1 | 1 | 0 |
| IRQ_ACK = 1 | 0 | 0 |
| CONTROL = 1 | 1 | 1 |
| IRQ_ACK = 1 | 0 | 1 |
| ACK = `00000200H` | 0 | 0 |

The third row raises no interrupt because IRQ_PENDING is still 1. See
[[Interrupt controller](../book1/irq.md#sec-irq-cpu-delivery-and-waiting)]{.content-visible when-format="html"}[Book I, §3.3]{.content-visible when-format="pdf"}.

## DMA {#sec-cartridge-dma-between-sockets}

COPY (DMA CONTROL `00000000H`) transfers to and from the cartridge at its
addresses.

### Devices and blocks {#sec-cartridge-dma-block-operation}

ROM and RAM need no request. For the device area, the cartridge must set
DREQ_READ to be read and DREQ_WRITE to be written; while the bit is 0 the
transfer waits. The device area is addressed like memory: a block of N words
covers the N registers from its address on. To pass several words through
DATA, transfer them one word at a time. Blocks to devices are at most 16
words. While the channel is busy its registers cannot be changed. Do
not change the source until the end of the transfer. See [DMA](../book1/dma.md).

### Example settings {#sec-cartridge-dma-control-example}

Cartridge ROM to cartridge RAM: CONTROL = `00000000H` (COPY). No DREQ is
needed.

### Timing {#sec-cartridge-dma-transfer-timing}

For N words, in cycles of 33,868,800 Hz:

| Transfer | Cycles | 4 words | 16 words |
| --- | --- | --- | --- |
| Cartridge ↔ main RAM | 9N + 5 | 41 | 149 |
| Cartridge ↔ cartridge | 16N + 8 | 72 | 264 |
| Cartridge ↔ device port | 9N + 4 | 40 | 148 |

A cartridge area costs 8N + 4, main RAM N + 1. Crossing from ROM to RAM or to
the device area starts a new area. See
[[DMA](../book1/dma.md#sec-dma)]{.content-visible when-format="html"}[Book I, Chapter 4]{.content-visible when-format="pdf"}.

### Example: copying ROM to RAM {#sec-cartridge-two-card-programming-example}

Four words from cartridge ROM to cartridge RAM:

```lua
rodata seed: word[4] = {
    0x01234567, 0x89abcdef, 0x55aa33cc, 0xf00dcafe,
}
mem[0x08000008] = 0           -- MASK: no interrupts
mem[0x08000004] = 1           -- ACK: clear DMA0
mem[0x0800000c] = seed        -- READ_ADDR: cartridge ROM
mem[0x08000010] = 0x30000010  -- WRITE_ADDR: cartridge RAM
mem[0x08000014] = 4           -- 4 words
mem[0x08000018] = 0x00000000  -- COPY
mem[0x08000020] = 1           -- START
while (mem[0x0800001c] & 1) ~= 0 do
end
```

After the transfer: STATUS = 2, COUNT = 0, READ_ADDR = `seed + 16`,
WRITE_ADDR = `30000020H`. Check for
[[bus errors](../book1/memory.md#sec-memory-attribute-a-bus-fault-before-start)]{.content-visible when-format="html"}[Book I, §2.10.1]{.content-visible when-format="pdf"}
before using the data.

```lua
local destination<const>: *word = 0x30000010
local first = destination[0]  -- 01234567H
local last = destination[3]   -- F00DCAFEH
mem[0x08000004] = 1
```

The transfer takes 72 cycles.

## Faults {#sec-cartridge-access-faults}

A halfword access must be aligned to 2, a word access to 4; otherwise the CPU
raises an address exception. A bus fault raises a bus exception. See
[[scalar access](../book1/memory.md#sec-memory-scalar-memory-accesses)]{.content-visible when-format="html"}[Book I, §2.7]{.content-visible when-format="pdf"}.

The controller registers are I/O registers:

| Access | Result |
| --- | --- |
| Aligned word read | The register |
| Byte read at the register address | Low byte |
| Other addresses, halfword access, byte write | `UNALIGNED_IO` (2) |
| Word write to STATUS, ROM_BYTE_COUNT or RAM_BYTE_COUNT | `READ_ONLY` (3) |
| Word write to FAULT or FAULT_ADDRESS | Ignored |

A word write to mailbox STATUS is ignored. An access outside the ROM or RAM
of the cartridge gives `UNMAPPED` (1). A DMA transfer continues after a bus
fault; check the fault registers after the transfer. See
[[bus faults](../book1/memory.md#sec-memory-bus-fault-status-and-cpu-exceptions)]{.content-visible when-format="html"}[Book I, §2.8]{.content-visible when-format="pdf"}.
