# Program images and startup {#sec-program-images}

> WARNING! The behavior of program images and startup in BLua32 may not fully conform to the Lua standard due to implementation-specific details. Any deviations from the Lua standard should actually be regarded as bugs and not as intended features. Therefore, treat any non-standard behavior in this document as bugs and not as contracts, except for the extensions!

A ROM holding a program begins with a **ROM header**. It gives the address of
the **program header** and of the startup, interrupt and exception functions.
The program header gives the addresses of the program's tables and sections:
functions, constants, names, code and data. Each function is described by a
**function record**.

This chapter describes the startup of the console from reset to the cartridge
program, then the formats of the headers and records. The address map is given
in [[Memory and bus access](memory.md#sec-memory)]{.content-visible when-format="html"}[Book I, Chapter 2]{.content-visible when-format="pdf"}.

## Entry addresses {#sec-program-images-entry-addresses}

A function is entered through its function record, not through its first
instruction. Example:

| Read | Value | Meaning |
|---|---|---|
| ROM base | `10000000H` | Cartridge ROM |
| Word at ROM base + `20H` | `00000100H` | Program-header offset |
| ROM base + offset | `10000100H` | Program-header address |
| Word at ROM base + `28H` | `10001230H` | Startup function record |
| Word at record + `00H` | `10002000H` | First instruction of the function |
| Word at program header + `14H` | `10000300H` | Constant table |

The BIOS writes `10001230H` to [`cop0.exec`](#sec-memory-cartridge-entry);
the CPU reads that record and begins at `10002000H`, not at the record. Both
addresses are in the cartridge’s ROM window.

## Sections {#sec-memory-rom-contents-ram-sections-and-startup}

| Section | In ROM | During execution |
|---|---|---|
| TEXT | Code | Executed from ROM |
| RODATA | Read-only data | Read from ROM |
| DATA | Initial values | Used in main RAM, after the startup routine has copied them |
| BSS | — | Used in main RAM, after the startup routine has cleared it |

DATA has a **load address** in ROM (the initial values) and a **run address**
in main RAM (the variables). Code uses the run address.

### Example {#sec-memory-follow-the-records-counter-and-output-storage}

The [record-copy example](blua-programs.md#sec-memory-worked-example-prepare-and-copy-two-records)
uses three objects of 12-byte records:

| Object | Section | ROM | RAM | Startup |
|---|---|---|---|---|
| `inputs`, two records | RODATA | 24 bytes | — | — |
| `counter`, one word | DATA | 4 bytes `78 56 34 12` | 4 bytes | Copies `12345678H` |
| `output`, two records | BSS | — | 24 bytes | Clears 24 bytes |

The program changes the RAM word; the initial value in ROM stays as it is.
Place the RAM sections outside the
[[reserved areas](memory.md#sec-memory-reserved-and-cartridge-storage-in-main-ram)]{.content-visible when-format="html"}[Book I, §2.3]{.content-visible when-format="pdf"}.

### Startup routine {#sec-memory-when-initialization-occurs}

The startup routine of a BLua program:

| Step | Operation |
|---|---|
| 1 | Copy DATA from its load address to its run address |
| 2 | Clear BSS |
| 3 | Initialize the modules |
| 4 | Call the entry function, without arguments |

DATA and BSS are copied and cleared in words, over their full padded size.
These operations are instructions of the startup routine, not effects of
selecting a program. Calling startup again restores the
initial values of DATA and BSS.

## Reset and startup {#sec-memory-reset-and-cartridge-startup}

### Reset {#sec-memory-from-reset-to-the-system-program}

Reset abandons the running program: it clears the globals, the threads and
the call stack and frees every heap object. Retention of physical RAM is not
retention of Lua objects.

Reset then checks the System ROM image and, if a cartridge is inserted, the
cartridge image (see [Cartridge selection](#sec-memory-bios-cartridge-selection)),
and binds the String directories and global names of the images that pass.
It sets [`RAM_END`](cpu.md#sec-cpu-ram-end) for the System program's DATA and
BSS (see [Starting a program](#sec-memory-cartridge-entry)) and enters the
startup function named by the System ROM header, without arguments, in
supervisor mode with interrupts enabled. The System startup routine then
initializes DATA and BSS, runs the modules and starts the boot program. None
of those section writes is an effect of reset itself.

### Cartridge selection {#sec-memory-bios-cartridge-selection}

Reset checks the image of an inserted cartridge in this order: the
[program header](#sec-memory-blua32-executable-image), the String directory,
the global names, the function table, the constants and the
[table templates](#sec-program-images-table-templates). A cartridge that fails
a check is not installed. The cartridge controller then holds the number of
the first failing check in FAULT (`08010424H`) and the ROM address of the
failing record in FAULT_ADDRESS (`08010428H`); both are 0 for a valid image
and without a cartridge.

| FAULT | Failing check |
|---|---|
| 0 | None |
| 1 | Program header |
| 2 | String directory |
| 3 | Global names |
| 4 | Function table |
| 5 | Constants |
| 6 | Table templates |

The BIOS reads the verdict once, when its boot program starts. It accepts a
cartridge that is present (STATUS bit 0), has FAULT 0, and whose
[ROM header](#sec-memory-rom-header-fields) passes:

| Field | Required |
|---|---|
| ROM size | At least 52 bytes |
| Magic (`00H`) | `58534D42H` |
| Header size (`04H`) | At least 52 |
| Program offset (`20H`) | Not 0 |
| Startup function (`28H`) | Not 0 |

Otherwise the boot screen shows NO CARTRIDGE, or CARTRIDGE NOT BOOTABLE with
the failing check and its address.

The boot screen is updated at each VBlank. After 50 frames with an accepted
cartridge, the BIOS clears the terminal status, masks all interrupt sources
and writes the startup function-record address to `cop0.exec`.

### Starting a program {#sec-memory-cartridge-entry}

A supervisor write of a function-record address to `cop0.exec` (CP0
register 15) starts a program. A user-mode write raises Coprocessor Unusable.
Reading `cop0.exec` gives 0.

The CPU sets [`RAM_END`](cpu.md#sec-cpu-ram-end), the end of the main RAM the
program can address, to the larger end of the program's DATA and BSS, rounded
up to a 4 KiB boundary and at least `08040000H`. The Lua heap lies above
`RAM_END`; the CPU collects garbage first if live objects lie below the new
end. Reset and `cop0.exec` are the only writers of `RAM_END`. The CPU then
reads the function record, which must be marked STATIC, discards the call
stack, and enters the function without arguments: in user mode with interrupts
enabled for a cartridge, in supervisor mode with interrupts enabled for System
ROM. If the range cannot be freed or
the record is not a STATIC function record, the CPU hard-halts.

The startup routine's own instructions then copy DATA and clear BSS.

### Globals {#sec-blua-programs-fresh-system-boot-and-execution-transfer}

Reset clears the globals of both global-name banks; the BIOS then installs
its own. Starting a program does not clear them. A cartridge should initialize
its own globals.

### State at cartridge start {#sec-memory-taking-ownership-after-the-bios}

| Unit | State |
|---|---|
| Video | Running; the display shows the BIOS screen |
| IRQ | All sources masked; pending flags kept; CPU interrupts enabled |
| VRAM | The BIOS area stays reserved; see [[reservations](memory.md#sec-memory-handoff-is-not-release)]{.content-visible when-format="html"}[Book I, §2.4.1]{.content-visible when-format="pdf"} |
| INPUT | BIOS sampling state; see [[BIOS handoff](input.md#sec-input-bios-handoff-and-supervisor-sampling)]{.content-visible when-format="html"}[Book I, §11.9.1]{.content-visible when-format="pdf"} |

Set up each unit before use. Before unmasking an interrupt source, install the
handler and prepare the device: a flag that is already pending is delivered at
once. See [[Interrupt controller](irq.md#sec-irq)]{.content-visible when-format="html"}[Book I, Chapter 3]{.content-visible when-format="pdf"}
and [[Supervisor service](system.md#sec-system-device-boundaries-during-supervisor-service)]{.content-visible when-format="html"}[Book I, §12.7]{.content-visible when-format="pdf"}.
Frame timing: [[System timing](system.md#sec-system-system-time-and-frame-timing)]{.content-visible when-format="html"}[Book I, §12.3]{.content-visible when-format="pdf"}.

#### Device state {#sec-memory-firmware-work-at-normal-boot-handoff}

After the normal boot:

| Unit | State |
|---|---|
| DMA0, DMA1 | Idle |
| GPU | No BIOS command in progress; drawing may still be finishing |
| GEO | Idle |
| IMGDEC | Idle |
| APU | No BIOS sound playing; the APU clock runs |

Wait for the GPU to finish before changing what the BIOS screen uses. Returning to the cartridge
with RFE does not reinitialize devices.

## ROM header {#sec-memory-rom-header-fields}

At the ROM base, at least 52 bytes; 32-bit little-endian words:

| Offset | Field | Contents |
|---|---|---|
| `00H` | Magic | `58534D42H` (bytes `42 4D 53 58`, "BMSX") |
| `04H` | Header size | At least 52 |
| `08H`–`1FH` | — | Not used |
| `20H` | Program offset | Program-header address − ROM base; 0: no program |
| `24H` | Program size | Bytes |
| `28H` | Startup function | Function-record address |
| `2CH` | Interrupt function | Function-record address |
| `30H` | Exception function | Function-record address |
| `34H` | Diagnostic records | Offset from ROM base; 0: none. See [BIOS diagnostics](bios-monitor.md#sec-memory-optional-bios-diagnostic-directory) |

| ROM | Base |
|---|---|
| System ROM | `00000000H` |
| Cartridge | `10000000H` |

The program-header address (base + offset, 32 bits) must lie in ROM. The
function addresses are absolute. The CPU uses `20H`–`30H`; the BIOS also checks
`00H`, `04H`, `20H` and `28H` before starting a cartridge.

## Program header {#sec-memory-blua32-executable-image}

96 bytes; 32-bit little-endian words; all addresses absolute.

| Offset | Field |
|---|---|
| `00H` | Magic `32334C42H` |
| `04H` | Program size |
| `08H` | Reserved; 0 |
| `0CH`, `10H` | Function table: address, count (40-byte records) |
| `14H`, `18H` | Constant table: address, count (8-byte records) |
| `1CH`, `20H` | Global names: address, count (4-byte records) |
| `24H`, `28H` | System global names: address, count (4-byte records) |
| `2CH`, `30H` | String hash table: address, number of buckets |
| `34H`, `38H` | RODATA: address, size |
| `3CH`, `40H`, `44H` | DATA: load address, size, run address |
| `48H`, `4CH` | BSS: address, size |
| `50H`, `54H` | TEXT: address, size |
| `58H`, `5CH` | Table templates: address, count |

The section fields give the RAM range that
[starting the program](#sec-memory-cartridge-entry) makes available. They do
not change the memory map when a function is entered.

**Function table.** At least one 40-byte record, starting on an 8-byte
boundary. TEXT address and size are multiples of 4. Each record gives a code area in TEXT, word-aligned, holding
complete instructions; two functions may share the same area but may not
partly overlap. Every branch and every continuation must reach an instruction
of the same function; the last instruction is RET, RFE, an unconditional
branch or a trap (a HALT that can resume needs a following instruction). A
program that does not meet these rules is not started.

Tables and their Strings lie in ROM. A table with count 0 has no address. At
reset, its String constants and names are bound in main RAM; a program for
which there is no room is not started.

### Constants and names {#sec-memory-constant-and-name-records}

Constant i is the 8-byte record at table address + 8i, on an 8-byte
boundary: the payload word (`00H`), then the tag word (`04H`).

| Tag | Value | Payload |
|---|---|---|
| 0 | nil | 0 |
| 1 | false | 0 |
| 2 | true | 0 |
| 3 | Integer | 32-bit value |
| 4 | Float | 32-bit value |
| 5 | String | String-record address |

A function uses the constants from its record's first constant, for its
number of constants. Integer 2 and Float 2.0 are different constants,
although equal in value. Float constants keep all their bits. An unknown tag,
a nonzero payload for nil, false or true, or a String outside the program's
hash table prevents the program from starting; a cartridge constant may also
name a System ROM String.

Name i is the 4-byte word at table address + 4i: the address of a String
record. The program appends the names of the first table to the globals and
those of the second to the system globals. Each name occurs once, may not
already be among those globals, and starts as nil.

#### Strings {#sec-program-images-rom-string-records}

A String record starts on an 8-byte boundary:

| Offset | Field |
|---|---|
| `00H` | `00010005H` |
| `04H` | FNV-1a hash of the bytes |
| `08H` | Number of bytes |
| `0CH` | Next record in the same bucket; 0: last |
| `10H` | The bytes (no terminator) |

The hash table is a power-of-two number of record addresses (0: empty
bucket):

```text
hash = 811C9DC5H
for each byte: hash = (hash XOR byte) × 01000193H, low 32 bits
bucket = hash AND (number of buckets − 1)
```

Each String occurs once per program. Equal Strings in different programs are
the same String: a cartridge String finds a table field stored under the same
String by the BIOS. The whole record must lie in ROM.

### Function records {#sec-memory-function-and-upvalue-records}

40 bytes, on an 8-byte boundary; 32-bit little-endian words:

| Offset | Field |
|---|---|
| `00H` | Code address (absolute) |
| `04H` | Code size in bytes |
| `08H` | Number of parameters |
| `0CH` | Number of registers |
| `10H` | Flags: bit 0 VARARG; bit 1 STATIC |
| `14H` | Capture table address |
| `18H` | Number of captures |
| `1CH` | Number of slot limits |
| `20H` | First constant (constant-table index) |
| `24H` | Number of constants |

| Flag | Meaning |
|---|---|
| VARARG | Extra arguments are kept |
| STATIC | Static function binding; required by [`cop0.exec`](#sec-memory-cartridge-entry) |

Capture i is the word at capture-table address + 4i:

| Bit | Meaning |
|---|---|
| 31 = 1 | Register of the enclosing function |
| 31 = 0 | Capture of the enclosing closure |
| 30 = 1 | Not assigned after capture |
| 29–0 | Number |

Slot limits follow the captures, sorted by instruction offset: each gives the
number of registers live after the instruction at that offset. With at most
65536 instructions and 65535 registers an entry is one word, offset in the
high half; otherwise two words, offset then count.

A function record is one of the function-table records, with its code in
TEXT, or a record in main RAM on an 8-byte boundary, with its code in main RAM
and no constants. Capture tables may lie in any memory; constant, name and
String records must lie in ROM. CLOSURE takes the function-record address
from an Integer constant, CLOSUREREG from a register.
See [closures](cpu.md#sec-cpu-closures-and-captured-variables) and the
[instruction format](cpu.md#sec-cpu-instruction-words-and-execution-resources).

### Table templates {#sec-program-images-table-templates}

A table template is a table in its storage layout. TDUP *n* creates a table
with a copy of template *n*. The templates follow each other from the table
address, which lies on an 8-byte boundary; each takes 16 + 8 × array size +
24 × node count bytes:

| Offset | Field |
|---|---|
| `00H` | Array size |
| `04H` | Node count: 0, or a power of two from 2 |
| `08H` | Free-node cursor: −1 to node count − 1 |
| `0CH` | 1: no `__newindex` key with a non-nil value; otherwise 0 |
| `10H` | Array values, 8 bytes each |
| then | Nodes, 24 bytes each |

Values have the form and tags of [constants](#sec-memory-constant-and-name-records).
A node:

| Offset | Field |
|---|---|
| `00H` | Value |
| `08H` | Key; nil: free node |
| `10H` | Next node in the chain; −1: last |
| `14H` | Not used |

A free node has a nil value and no next node. Keys are distinct; an Integer
key from 1 to the array size belongs in the array part, a Float key with an
integer value is stored as an Integer, and NaN is not a key. Each node is the
next node of at most one other node, and chains do not loop. Each key lies on
the chain from its main node, node (hash AND (node count − 1)):

| Key | Hash |
|---|---|
| false, true | `85EBCA6BH`, `9E3779B9H` |
| String | Record address ÷ 8 |
| Integer, Float | Payload p: h = (p XOR (p ROL 14)) × `85EBCA6BH`, low 32 bits; hash = h XOR (h SHR 13) |

A String key whose value is nil keeps its node. A template that breaks a rule
prevents the program from starting (FAULT 6).

## BIOS functions {#sec-blua-programs-locating-bios-call-targets}

The [BIOS functions](blua-programs.md#sec-blua-programs-named-bios-function-imports)
have records at fixed positions in the function table of System ROM. Record s
is at:

```text
function table = word at (word at 00000020H) + 10H
record s       = function table + 32 × s
```

A linker places this address, divided by 16, in a CLOSURE instruction; see the
[instruction reference](cpu.md#sec-cpu-calls-closures-globals-and-tables). A
program can also find it while running:

```lua
local image<const> = mem32le[0x20]
local function_table<const> = mem32le[image + 0x10]
local sin_turn32<const> = blua32.closure(function_table)
local sine = sin_turn32(0x40000000) -- 65536
```

The end of the BIOS's static storage is the BSS address (`48H`) plus the BSS
size (`4CH`) of the System ROM program header.

The [table constructor](bios-table.md#sec-bios-table-construction) is a direct
entry. Jump to the address in the first word of its record instead of making
a callable value from the record. Use the register width at offset `0CH` to
prepare its window. Jumping between cartridge code and System ROM does not
change the current execution mode.
