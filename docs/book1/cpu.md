# BLua32 instruction reference {#sec-cpu}

> WARNING! The behavior of the BLua32 CPU and its instruction set may not fully conform to the Lua standard due to implementation-specific details. Any deviations from the Lua standard should actually be regarded as bugs and not as intended features. Therefore, treat any non-standard behavior in this document as bugs and not as contracts, except for the extensions!

The BLua32 processor executes BLua: each instruction performs one operation
of the language on the registers of the current function, such as an
addition, a table access or a call. Load and store instructions transfer
numbers to and from memory and the device registers.

This chapter is the machine-language reference, for programs written as
instructions and for program tools. A BLua program does not need it; its
operations are described in [BLua programs](blua-programs.md#sec-blua-programs)
and in the BIOS chapters. This chapter describes the instruction encoding, the
values the instructions operate on, their timing and the CP0 control
registers. The address map is
described in [[Memory](memory.md#sec-memory)]{.content-visible when-format="html"}[Book I, Chapter 2]{.content-visible when-format="pdf"},
program records in [Program images and startup](program-images.md#sec-program-images),
interrupts in [[IRQ](irq.md#sec-irq)]{.content-visible when-format="html"}[Book I, Chapter 3]{.content-visible when-format="pdf"}
and the monitor in [[SYSTEM](system.md#sec-system)]{.content-visible when-format="html"}[Book I, Chapter 12]{.content-visible when-format="pdf"}.

## Programming model {#sec-cpu-programming-model}

Each function has its own registers, which hold the values used by arithmetic,
branches and calls. Memory holds instructions, static data, buffers and device
registers. Load and store instructions connect the two: a load reads bytes
from memory as a number, a store writes a number to memory.

| Operation | Operands | Result |
|---|---|---|
| Arithmetic, comparison | Registers or constants | A value, or a skip of the next instruction |
| Call and return | Function register, argument and result counts | A frame added to or removed from the thread |
| Load, store | Byte address and format | A number read from, or written to, memory |
| Device access | Register address and value | A device command or result |
| Exception | Interrupt or fault | CP0 registers saved; the exception function entered |

Each thread keeps a stack of frames, one for each function call in progress.
A [call](#sec-cpu-calling-and-returning-values) adds a frame: the called
function finds its arguments in R0, R1 and so on. A return removes the frame
and gives the results to the caller. A function can name only its own
registers.

To use a device, prepare its data, write its command register, and wait for
its status or interrupt before reusing the data; see
[[Memory](memory.md#sec-memory-device-specific-buffer-lifetimes)]{.content-visible when-format="html"}[Book I, §2.11]{.content-visible when-format="pdf"}.

### Values {#sec-cpu-values-are-not-register-words}

A register holds a value of one of these kinds: nil, false, true, Number,
String, Table, Closure, built-in function and Thread. Copying a register copies
the value with its kind: false stays false, and a table reference still refers
to the same table.

A Number is either an **Integer**, a signed 32-bit value (−2147483648 to
2147483647), or a **Float**, an IEEE 754 single-precision value with fractions,
signed zero, infinities and NaN. Integer arithmetic wraps at 32 bits; Float
arithmetic rounds to single precision. An Integer and a Float of the same value
are equal but keep their kinds.

Loading a 32-bit word gives an Integer with the same bits: `FFFFFFFFH` is −1.
Bitwise operations act on these bits. Addresses use the bits as an unsigned
number.

Arithmetic needs Number operands; other kinds raise the Lua error Invalid
argument (10). A protected call or a coroutine resume receives a Lua error;
otherwise it raises Trap and sets
[LuaFaultReason](#sec-cpu-lua-fault-reason), whose table gives the
numbers used in this chapter. Strings are not converted to numbers and booleans
are not converted to 0 or 1. In conditions, only nil and false are false; the
number 0 is true.

### Notation {#sec-cpu-values-and-register-notation}

| Notation | Meaning |
|---|---|
| `R[i]` | Register i of the current function |
| `K[i]` | Constant i of the current function |
| `index(base, key)` | Table lookup or assignment |

The operand kinds are part of the opcode. In an arithmetic or comparison
instruction, the suffix VV takes both operands from registers, VK the second
operand from a constant and KV the first; `ADDVK 0,1,2` is R0 = R1 + K[2].

A range of registers is given by its first register and a count. Where a count
is written as the number plus 1, 0 selects an open range instead: it ends at
the **top**, which the preceding CALL or VARARG with an open result count set
after its last value.

### Example: loading bytes {#sec-cpu-from-stored-bytes-to-a-frame-value}

Memory holds four bytes:

| Address | `p` | `p+1` | `p+2` | `p+3` |
|---|---|---|---|---|
| Byte | `78H` | `56H` | `34H` | `12H` |

With R1 = p:

| Instruction | Operands | Result |
|---|---|---|
| `LDU16 0,1,0` | R0 ← halfword at R1 + 0 | R0 = 22136 (`5678H`) |
| `LDU32 2,1,0` | R2 ← word at R1 + 0 | R2 = 305419896 (`12345678H`) |

The opcode selects how many bytes are read and how they form a number. The
formats are listed under [memory transfers](#sec-cpu-memory-transfers).

### Example: a call {#sec-cpu-following-a-closure-call}

R3 holds a function that adds its two arguments. To call it with the values
in R4 and R5 and keep one result:

| Step | Effect |
|---|---|
| Caller: `CALL 3,3,2` | Add a frame for R3 with two arguments (B = 2 + 1) and one result (C = 1 + 1) |
| Callee: `ADDVV 0,0,1` | R0 = R0 + R1 |
| Callee: `RET 0,2` | Return one value, R0 (D = 1 + 1) |
| Caller | Continues after the CALL with the result in R3 |

The call may change every register from R3 up; R0 to R2 keep their values. See
[calls](#sec-cpu-calling-and-returning-values) and the
[encoding example](#sec-cpu-linkage-operands-and-encoding-examples).

## Example: numbers and bytes {#sec-cpu-worked-computation-numbers-words-and-stored-bytes}

```lua
module<entry>
rodata operands: i32[2] = { -7, 3 }
rodata bytes: u8[4] = { 0x78, 0x56, 0x34, 0x12 }
bss word_result: word
bss rounded: f32

local numbers<const>: *i32 = operands
local halves<const>: *u16 = bytes
local whole<const>: *u32 = bytes
local quotient = numbers[0] / numbers[1]
local floor_quotient = numbers[0] // numbers[1]
*word_result = 0x80000000
*rounded = 16777216.0 + 1.0
```

| Expression | Value | Reason |
| --- | --- | --- |
| `quotient` | ≈ −2.33333325 | `/` gives a Float |
| `floor_quotient` | −3 | `//` rounds down |
| `numbers[0] % numbers[1]` | 2 | The remainder has the sign of the divisor |
| `-numbers[0] % -numbers[1]` | −2 | |
| `*word_result` | −2147483648 (`80000000H`) | All 32 bits are kept |
| `*word_result >> 1` | 1073741824 | `>>` shifts in zeros |
| `1 << 32`, `8 << -1` | 0, 4 | Shifts of 32 or more give 0; negative counts shift the other way |
| `halves[0]`, `halves[1]` | `5678H`, `1234H` | Little-endian |
| `*whole` | `12345678H` | |
| `*rounded` | 16777216.0 | Single-precision rounding |

## Instruction format {#sec-cpu-instruction-words-and-execution-resources}

| Item | Specification |
|---|---|
| Clock | 33,868,800 Hz |
| Instruction | 32 bits, little-endian |
| Opcode | 8 bits; `00H`–`74H` assigned |
| Numbers | Integer (32 bits) or Float (single precision) |
| Registers | Per function; the function record gives the parameter count and the number of registers |

### Fields {#sec-cpu-word-fields}

| Format | `31:24` | `23:16` | `15:8` | `7:0` |
|---|---|---|---|---|
| ABC | B | C | A | Opcode |
| AD | D, bits 15–8 | D, bits 7–0 | A | Opcode |

A, B and C are 8-bit fields and D a 16-bit field, all unsigned. KSMI reads D as
a signed number SD (−32768 to 32767). A branch stores its word offset J as
D = J + `8000H`, so J ranges from −32768 to 32767.

The table instructions except TDUP and SETLIST, the arithmetic and comparison
instructions except UNM and BNOT, CONCAT, CONCATN, ITERN, CALL and the memory
instructions use the ABC format; all others use AD.

### Encoding {#sec-cpu-constructing-instruction-bytes}

```text
ABC:  word = (B << 24) | (C << 16) | (A << 8) | opcode
AD:   word = (D << 16) | (A << 8) | opcode
```

The word is stored least significant byte first, so its first byte is the
opcode.

| Instruction | A | B | C | Word | Bytes |
|---|---:|---:|---:|---|---|
| `LDU16 0,1,0` | 0 | 1 | 0 | `0100005DH` | `5D 00 00 01` |
| `LDU32 2,1,0` | 2 | 1 | 0 | `0100025EH` | `5E 02 00 01` |

### Calls and branches {#sec-cpu-linkage-operands-and-encoding-examples}

CALL takes the function from a register; RET returns from the current function.
CLOSURE makes a function value from a function record whose address is an
Integer constant, CLOSUREREG from one whose address is in a register. A branch
target is an instruction of the same function.

Constant and global-name operands are indices into the program's tables, not
addresses; see [program images](program-images.md#sec-memory-blua32-executable-image).

| Operation | Bytes | Instruction |
|---|---|---|
| Call R3 with two arguments, keep one result | `5E 03 02 03` | `CALL 3,3,2` |
| Return R0 | `5F 00 02 00` | `RET 0,2` |
| Return R0 up to the top | `5F 00 00 00` | `RET 0,0` |
| R1 = closure of the record whose address is K[4] | `62 01 04 00` | `CLOSURE 1,4` |
| R1 = closure of the record whose address is in R2 | `63 01 02 00` | `CLOSUREREG 1,2` |
| Jump to itself | `57 00 FF 7F` | `JMP 0,−1` |

A branch offset is counted in words from the instruction after the branch to
the target; see [branches](#sec-cpu-branches).

### Registers and constants {#sec-cpu-register-and-constant-selection}

A register field reaches R0–R255. Constants belong to the function: K[i] is
entry *first constant* + i of the program's constant table, and i must be
below the function's *number of constants* (see
[function records](program-images.md#sec-memory-blua32-executable-image)). An
8-bit field reaches K0–K255, the D field of LOADK K0–K65535.

Each instruction is checked against its function before it first executes.
A constant must exist, a field name must be a String constant, a global must
be bound, a branch target must lie in the function and every register named
must lie within the function's registers. The last instruction must be JMP,
ISNEXT, RET or RFE, and a comparison cannot be one of the last two. An
instruction that fails a check raises Invalid argument (10) when it executes,
before it reads or writes anything, and takes its normal time. A skipped
instruction raises no fault.

A function has as many registers as the largest of 1, its declared number of
registers and its parameter count. Missing parameters are nil. Naming a
captured variable that the closure does not have raises Invalid argument (10).

### Function records and code {#sec-memory-execution-addresses-and-instruction-reads}

#### Function records {#sec-memory-function-records-and-instruction-addresses}

A function address is the address of a **function record**, whose
`CODE_ADDRESS` word gives the address of the first instruction. Both are
little-endian.

#### Execution domains {#sec-memory-execution-domains-and-cartridge-sockets}

| Domain | Program |
|---|---|
| −1 | System ROM |
| 0 | Cartridge |

A cartridge program reads its instructions from the cartridge. A call of a
System ROM function runs it without changing privilege. Its constant operands
refer to the System image. A return to the caller resumes with the cartridge's
own constants.

A function record in main RAM below [`RAM_END`](#sec-cpu-ram-end), outside the
I/O area, describes code in that same area. Such a function has no constants
and runs in the domain of the program that made its closure.

### Instruction fetch {#sec-cpu-fetch-and-conditional-skip}

#### Alignment and faults {#sec-memory-instruction-alignment-and-read-faults}

The PC is a 32-bit byte address and a multiple of 4. Instructions come from the
functions of the System and cartridge program images, and from function
records in main RAM below `RAM_END`. Cartridge RAM, the I/O areas and main
RAM from `RAM_END` up supply no instructions. An instruction in RAM is read
from RAM when it executes, so a store to it takes effect the next time it runs.
If `RAM_END` has moved below it, the fetch is a bus fault: InstructionBusError,
with EPC and BadAddress at the instruction. A fetch exception takes 1 cycle.

The instruction before a failing fetch is completed.

An instruction that skips the next instruction skips one word; the skipped
instruction takes no cycles.

## BLua operators {#sec-cpu-blua-operators-and-instruction-costs}

| Operator | Instructions |
|---|---|
| `+`, `-`, `*`, `/` | `ADD`, `SUB`, `MUL`, `DIV` |
| `//`, `%`, `^` | `IDIV`, `MOD`, `POW` |
| `&`, `\|`, `~` | `BAND`, `BOR`, `BXOR` |
| `<<`, `>>` | `SHL`, `SHR` |
| `<<<`, `>>>` | `SAL`, `SAR` |
| Unary `-`, `not`, `~`, `#` | `UNM`, `NOT`, `BNOT`, `LEN` |
| `==`, `~=` | `EQ`, `NE` |
| `<`, `<=` | `LT`, `LE` |
| `>`, `>=` | `LT`, `LE` with the operands exchanged |
| `..` | `CONCAT`, `CONCATN` |

Each binary operator has a VV, a VK and a KV opcode, such as `ADDVV`; see
[notation](#sec-cpu-values-and-register-notation). `#` of a declared static
array is its fixed length. Comparisons skip the next instruction; producing a
Boolean from a comparison takes further instructions. `and` and `or` are described in
[BLua — Logical expressions](blua-programs.md#sec-cpu-logical-expressions).

## Value and arithmetic instructions {#sec-cpu-values-and-numeric-instructions}

### Instruction tables {#sec-cpu-reading-the-instruction-tables}

In the tables, A is the destination register unless stated otherwise. B and C
of an arithmetic or comparison instruction name a register or a constant as
the suffix selects; the opcodes are listed in the order VK, KV, VV.

| Operand | Range |
|---|---:|
| A, B, C | 0–255 |
| D | 0–65535 |
| KSMI SD | −32768 to 32767 |
| Branch J | −32768 to 32767 words |

The Cycles column gives the time of each instruction; see
[instruction timing](#sec-cpu-cycle-accounting-and-execution-boundaries).

### Constants and copies {#sec-cpu-constants-and-copies}

| Mnemonic | Opcode | Operands | Function | Cycles |
|---|---:|---|---|---:|
| MOV | `00H` | A, D | `R[A] = R[D]` | 1 |
| MOVFI | `01H` | A, D | `R[A]` = Integer with the 32 bits of Float R[D] | 1 |
| MOVIF | `02H` | A, D | `R[A]` = Float with the 32 bits of Integer R[D] | 1 |
| LOADK | `03H` | A, D | `R[A] = K[D]` | 1 |
| KSMI | `04H` | A, SD | `R[A] = SD` (Integer) | 1 |
| KBOOL | `05H` | A, D | `R[A]` = true if D ≠ 0, otherwise false | 2 |
| LOADNIL | `06H` | A, D count | `R[A]` to `R[A+D−1]` = nil; D = 0 does nothing | 1 |
| LOADKR | `07H` | A, D | `R[A]` = entry R[D] of the program's constant table | 1 |

LOADNIL 4, 3 writes nil to R4, R5 and R6. LOADKR counts from the start of the
program's constant table, not from the function's first constant. R[D] is
converted as an address (see [addresses](#sec-cpu-address-operands)); an
index past the end of the table raises Invalid argument (10).

### MOV {#sec-cpu-numeric-word-moves}

MOV copies a value of any kind; the copy has the same kind and bits. MOVFI and
MOVIF keep the 32 bits of a Number and change only its kind, NaN payloads and
the sign of zero included; they do not convert the value. MOVFI needs a Float
and MOVIF an Integer. Any other source raises Invalid argument (10) and R[A] is
not written.

### Arithmetic {#sec-cpu-arithmetic}

| Mnemonic | Opcodes | Operands | Result in R[A] | Cycles |
|---|---|---|---|---:|
| ADD | `1BH`, `27H`, `33H` | B, C | B + C | 2 |
| SUB | `1CH`, `28H`, `34H` | B, C | B − C | 2 |
| MUL | `1DH`, `29H`, `35H` | B, C | B × C | 2 |
| DIV | `1EH`, `2AH`, `36H` | B, C | B / C (Float) | 6 |
| MOD | `1FH`, `2BH`, `37H` | B, C | Remainder, with the sign of C | 6 |
| IDIV | `20H`, `2CH`, `38H` | B, C | Quotient rounded down | 6 |
| POW | `21H`, `2DH`, `39H` | B, C | B to the power C (Float) | 24 |
| UNM | `3FH` | R[D] | −D | 2 |

The operands must be Numbers; otherwise Invalid argument (10) is raised and
R[A] is not written. The times do not depend on the operands.

**Integers.** ADD, SUB, MUL, MOD and IDIV with two Integers give an Integer.
ADD, SUB, MUL and UNM wrap at 32 bits: −(−2147483648) = −2147483648. IDIV
rounds down; MOD satisfies a = (a // b) × b + a % b, with a non-zero remainder
having the sign of b. Integer IDIV and MOD by 0 raise Invalid argument (10).
−2147483648 // −1 = −2147483648, remainder 0. IDIVP2 is IDIV by 2^C,
with C from 0 to 30 in the instruction; for an Integer it is SAR.

**Floats.** If one operand is a Float, the other is converted and the result
is a Float. DIV and POW always give a Float. Rounding is to nearest, ties to
even; subnormal values are kept. A NaN result of an arithmetic instruction is
always `7FC00000H`. UNM of a Float inverts bit 31 only, so −NaN is
`FFC00000H`. Float IDIV rounds down. Float MOD takes the remainder r of the
truncated division and adds b if r and b have opposite signs. Float division
by 0 gives infinity or NaN.

### Bitwise operations {#sec-cpu-bitwise-operations-and-shifts}

| Mnemonic | Opcodes | Operands | Result in R[A] | Cycles |
|---|---|---|---|---:|
| BAND | `22H`, `2EH`, `3AH` | B, C | B AND C | 2 |
| BOR | `23H`, `2FH`, `3BH` | B, C | B OR C | 2 |
| BXOR | `24H`, `30H`, `3CH` | B, C | B XOR C | 2 |
| SHL | `25H`, `31H`, `3DH` | B, C | B shifted left by C | 2 |
| SHR | `26H`, `32H`, `3EH` | B, C | B shifted right by C | 2 |
| SAL | — | B, C | B shifted left by C, keeping the sign | 2 |
| SAR | — | B, C | B shifted right by C, keeping the sign | 2 |
| BNOT | `42H` | R[D] | NOT D | 2 |

The operands must be Integers, or Floats with an exact integer value in the
32-bit range; otherwise Invalid argument (10). The result is an Integer.
Shifts fill with zeros; a negative count shifts the other way, and a count of
32 or more gives 0. So `−8 >> 1` is 2147483644, `8 << −1` is 4 and `1 << 32`
is 0.

SAR fills with the sign bit: for an Integer B it gives B // 2^C, rounding
down, and a count of 32 or more gives 0 or −1. SAL B, C is SAR B, −C: for a
count from 0 it equals SHL. So `−8 >>> 1` is −4, `−8 <<< −1` is −4 and
`−8 >>> 32` is −1. SHLI, SHRI, SALI and SARI are SHL, SHR, SAL and SAR with
C as a count from 0 to 31 in the instruction.

### Truth, length and text {#sec-cpu-truth-length-and-text}

| Mnemonic | Opcode | Operands | Result in R[A] | Cycles |
|---|---:|---|---|---:|
| CONCAT | `43H` | R[B], R[C] | B and C joined as text | 120 |
| CONCATN | `44H` | B first register, C count | R[B] to R[B+C−1] joined | 160 |
| NOT | `40H` | R[D] | true if D is nil or false, otherwise false | 2 |
| LEN | `41H` | R[D] | Length of D | 8 |

Only nil and false are false; 0, NaN and the empty string are true.

CONCAT and CONCATN join Strings and Numbers. With C = 0 CONCATN gives "", with
C = 1 a copy of R[B]. A result must be shorter than 4 MiB, otherwise Out of
memory (9). The result is written when it is complete. Numbers are converted
to text as follows:

| Value | Text |
|---|---|
| Integer | Decimal, with `-` if negative |
| NaN, +infinity, −infinity | `nan`, `inf`, `-inf` |
| Other Float | See [number to text](#sec-cpu-default-number-to-text-conversion) |

Other operands are joined from the right, two at a time, as in BLua: when one
of the two is a table, `__concat` of its metatable (that of the left operand
first) is called with both and its first result is used. Without `__concat`
the instruction raises Invalid argument (10).

LEN of a String gives its length in bytes and LEN of a table its
[length](#sec-cpu-table-length). Other values raise Other (0).

### Comparisons {#sec-cpu-comparisons-and-conditional-execution}

| Mnemonic | Opcodes | Operands | Function | Cycles |
|---|---|---|---|---:|
| EQ | `45H`, `4BH`, `51H` | B, C | Skip the next instruction unless B == C | 2 |
| NE | `46H`, `4CH`, `52H` | B, C | Skip the next instruction if B == C | 2 |
| LT | `47H`, `4DH`, `53H` | B, C | Skip the next instruction unless B < C | 2 |
| NLT | `48H`, `4EH`, `54H` | B, C | Skip the next instruction if B < C | 2 |
| LE | `49H`, `4FH`, `55H` | B, C | Skip the next instruction unless B ≤ C | 2 |
| NLE | `4AH`, `50H`, `56H` | B, C | Skip the next instruction if B ≤ C | 2 |

A is not used.

**Equality.** Values of different kinds are unequal; there is no conversion
between strings, booleans and numbers. Numbers compare by value: 1 == 1.0,
+0 == −0, NaN ≠ NaN. Strings compare by contents; tables, closures and threads
by identity; built-in functions by their number. Two different tables are
compared by `__eq` of the first one's metatable, or else of the second's, if
there is one; its first result, as a condition, is the result.

**Order.** Two Numbers compare by their exact values, so Integer 16777217 is
greater than Float 16777216.0. NaN is unordered. Two Strings compare byte by
byte (unsigned). For other operands, a table operand's `__lt` (LT, NLT) or
`__le` (LE, NLE) is called as for `__eq`. Without one, the instruction raises
Invalid argument (10).

To get a Boolean for `R1 < R2` in R0:

| Address | Instruction | Function |
|---|---|---|
| P | `LTVV 0,1,2` | If R1 < R2 is false, skip P+4 |
| P+4 | `JMP 0,+2` | To P+16 |
| P+8 | `KBOOL 0,0` | R0 = false |
| P+12 | `JMP 0,+1` | To P+20 |
| P+16 | `KBOOL 0,1` | R0 = true |

Both paths take 6 cycles.

## Number details {#sec-cpu-numeric-result-details}

### POW {#sec-cpu-pow-exponentiation}

POW converts both operands to Float and calculates x^y as a Float.

#### Special cases {#sec-cpu-order-of-special-cases}

These rules are applied in order:

1. x^(±0) = +1, for every x (NaN included).
2. 1^y = +1, for every y (NaN included).
3. Otherwise, a NaN operand gives NaN.
4. An infinite exponent:

| \|x\| | y = +infinity | y = −infinity |
|---|---|---|
| < 1 (zeros included) | +0 | +infinity |
| = 1 | +1 | +1 |
| > 1 (infinities included) | +infinity | +0 |

#### Finite exponents {#sec-cpu-finite-nonzero-exponents}

Positive y:

| x | Odd integer | Even integer | Fraction |
|---|---|---|---|
| +0 | +0 | +0 | +0 |
| −0 | −0 | +0 | +0 |
| +infinity | +infinity | +infinity | +infinity |
| −infinity | −infinity | +infinity | +infinity |
| +1 | +1 | +1 | +1 |
| −1 | −1 | +1 | NaN |

Negative y:

| x | Odd integer | Even integer | Fraction |
|---|---|---|---|
| +0 | +infinity | +infinity | +infinity |
| −0 | −infinity | +infinity | +infinity |
| +infinity | +0 | +0 | +0 |
| −infinity | −0 | +0 | +0 |
| +1 | +1 | +1 | +1 |
| −1 | −1 | +1 | NaN |

For other x: a positive x gives a positive result; a negative x with a
fractional y gives NaN; a negative x with an odd y gives a negative result, with
an even y a positive result.

#### Particular exponents {#sec-cpu-specific-finite-exponents}

| y | Result |
|---|---|
| +1 | x |
| −1 | 1/x (−0 gives −infinity, −infinity gives −0) |
| +2 | x × x |
| +0.5 | Square root of x; +0 for ±0, +infinity for ±infinity, NaN for negative x |

#### Odd and even {#sec-cpu-represented-exponent-parity}

Odd and even refer to y after conversion to Float. From 2^23^ every Float is an
integer and from 2^24^ every Float is even. (−1)^16777215 = −1 and
(−1)^16777216 = +1; Integer 16777217 is converted to 16777216.0.

#### Range {#sec-cpu-range-limits-and-subnormal-results}

Subnormal operands and results are kept; overflow gives infinity.

| Expression | Result |
|---|---|
| 2^(−149) | 2^(−149), the smallest subnormal Float |
| 2^(−150) | +0 |
| 2^128 | +infinity |
| (−2)^129 | −infinity |
| (−2)^(−151) | −0 |

### Number to text {#sec-cpu-default-number-to-text-conversion}

#### Integers and special values {#sec-cpu-sign-zero-and-the-integer-shortcut}

An Integer is written in decimal, with `-` if negative. Float zero is `0.0` or
`-0.0`; NaN, +infinity and −infinity are `nan`, `inf` and `-inf`.

#### Rounding {#sec-cpu-normalization-and-rounding}

A Float is rounded to 7 significant decimal digits, to nearest with ties to
even, from its exact binary value.

#### Notation {#sec-cpu-choosing-and-spelling-the-notation}

With e the decimal exponent (one digit before the point): fixed notation for
−4 ≤ e < 7, otherwise scientific notation. Trailing zeros of the fraction are
removed. Fixed notation always has a decimal point (`.0` if needed), so that a
Float is distinguished from an Integer. Scientific notation uses `e`, a sign
and at least two digits.

#### Examples {#sec-cpu-number-to-text-examples}

| Number | Text |
| --- | --- |
| Integer 0, Integer 1000000 | `0`, `1000000` |
| Float +0, Float −0 | `0.0`, `-0.0` |
| Float 2.0 | `2.0` |
| Float 0.1 | `0.1` |
| Float 1000000.0 | `1000000.0` |
| Float 10000000.0 | `1e+07` |
| Smallest subnormal Float | `1.401298e-45` |
| Largest Float | `3.402823e+38` |
| NaN, +infinity, −infinity | `nan`, `inf`, `-inf` |

Different Floats can give the same text.

## Calls, closures, globals and tables {#sec-cpu-calls-closures-globals-and-tables}

### Calls {#sec-cpu-calling-and-returning-values}

`CALL A, B, C` calls the value in R[A] with the B − 1 values from R[A+1] as
arguments. B = 0 passes the values from R[A+1] up to the top. The results are
placed from R[A] on: C − 1 of them, with nil for missing results, or all of
them if C = 0, which sets the top after the last one. A call may change every
register from R[A] up; registers below R[A] keep their values.

| R[A] | Effect |
|---|---|
| Closure | A frame is added and the function starts at its first instruction |
| Built-in function | The function runs and the results are placed at once; its own time is added |
| Table | `__call` of its metatable is called with the table as an extra first argument; a chain of up to 15 tables is followed, otherwise Metatable loop (5) |
| Other | Call of a value that is not a function (1) |

In the new frame, R0, R1 and so on are the parameters; missing parameters are
nil. A function marked VARARG keeps the extra arguments for VARARG. A frame
takes as many slots on the thread's stack as the function has registers; if
the stack cannot grow, the call raises Out of memory (9).

`RET A, D` returns the D − 1 values from R[A], or with D = 0 the values from
R[A] up to the top. It removes the frame, and the caller continues after its
CALL. `VARARG A, D` places D − 1 extra arguments from R[A] on, with nil for
missing ones, or with D = 0 all of them, setting the top.

RET does not close captured variables or to-be-closed variables: a closing
JMP before it does; see [branches](#sec-cpu-branches). TBC marks R[A] as a
to-be-closed variable. nil and false need no closing. A table needs a
`__close` metafield; any other value raises Invalid argument (10). A closing
JMP calls `__close` with the value, the last marked first. An error that
leaves the variable's scope calls it with the value and the error.

### Closures {#sec-cpu-closures-and-captured-variables}

CLOSURE makes a closure of the function record whose address is the Integer
constant K[D]; CLOSUREREG takes the address from R[D]. The record's capture
table names, for each captured variable, a register of the running function
or a captured variable of the running closure. Naming one that does not exist
raises Invalid argument (10). A captured register stays shared with the
function until a closing JMP closes it. A function marked STATIC without
captures reuses its existing closure. If the record cannot be read, the CPU
hard-halts.

GETUP and SETUP read and write captured variable D of the running closure.

### Globals {#sec-cpu-two-global-namespaces}

There are two global namespaces: the ordinary globals and the system globals.
The program's name tables bind each name to a numbered global when the program
is checked at reset. GETGL and SETGL read and write ordinary global D, GETSGL
and SETSGL system global D. See
[program images](program-images.md#sec-memory-blua32-executable-image).

### Table access {#sec-cpu-tables-keys-and-method-receivers}

GETT, GETFIELD, GETI and SELF read a table or a string (through the installed
string table). Other values raise Index of a value that is not a table (2).
SETT, SETFIELD, SETI and their K forms write only a table; other values raise
Assignment to a field of a value that is not a table (3). SELF puts the
original receiver in R[A+1], also when the method was inherited.

A table constructor makes the table with NEWT, or with TDUP from a table
template of the program, and stores the fields with SETLIST and the store
instructions.

### Table entries {#sec-cpu-table-entries-and-inherited-reads}

A table maps keys to values other than nil.

#### Keys {#sec-cpu-keys-and-presence}

| Key | Matches |
| --- | --- |
| Boolean | The same boolean |
| Number | The same value; +0, −0 and 0 are the same key |
| String | The same contents |
| Table, closure, thread | The same object |
| Built-in function | The same function |

The number 1, the string "1" and true are different keys; Integer 2 and Float
2.0 are the same key. An integral Float key is stored as an Integer. nil and NaN
cannot be keys: a read misses, a write raises Assignment with key nil (4) or
Assignment with key NaN (12), unless `__newindex` handles it.

A value false is present. Assigning nil removes the entry.

#### Table length {#sec-cpu-table-length}

`#t` calls `__len` of the metatable if there is one, with t as both
arguments, and uses its first result. Otherwise it returns a **border** of t: a
number L ≥ 0 such that

- L = 0 or t[L] is not nil, and
- L = 2^31^ − 1 or t[L + 1] is nil.

Only the table's own entries count. For a sequence 1…n without holes the
length is n. A table with holes can have several borders: with keys 1, 3, 4 and
5, both 1 and 5 are borders. Repeated reads without a change return the same
border. Keep a count when holes are possible.

LEN takes its 8 cycles whatever the size of the table; a `__len` method adds
the time of its call.

#### Metatables {#sec-cpu-metatables-and-indexed-reads}

A read first looks for the key in the table itself; a value (false included)
is returned at once. If it is missing, `__index` of the metatable is used:

| `__index` | Effect |
|---|---|
| Missing | nil |
| Table | The lookup continues in that table |
| Function | Called with the table and the key; its first result is used |
| String | The lookup continues in the string table |
| Other | Index of a value that is not a table (2) |

A lookup visits at most 2000 tables; more raises Metatable loop (5). The search
adds no time to the instruction; a called `__index` function adds the time of
its call.

An assignment to an existing entry changes it directly. For a missing entry,
`__newindex` is used: a table receives the assignment instead; a function is
called with the table, the key and the value. Without `__newindex` the entry is
created. The same limit of 2000 tables applies.

The destination register is written only when the lookup succeeds. `rawget`,
`rawset`, `getmetatable` and `setmetatable` are described in the
[BIOS](bios-base.md#sec-bios-base-table-and-metatable-access).

### Instructions {#sec-cpu-instruction-reference}

#### Subroutine transfers {#sec-cpu-calls-and-captured-values}

| Instruction | Opcode | Operands | Function | Cycles |
|---|---:|---|---|---:|
| `CALL` | `5FH` | A, B, C | Call R[A] with B − 1 arguments, keep C − 1 results | 12 |
| `RET` | `60H` | A, D | Return D − 1 values from R[A] | 12 |
| `VARARG` | `61H` | A, D | R[A]… = D − 1 extra arguments | 12 |
| `TBC` | `62H` | A | Mark R[A] as to be closed | 1 |
| `CLOSURE` | `64H` | A, D | R[A] = closure of the function record at K[D] | 120 |
| `CLOSUREREG` | `65H` | A, D | R[A] = closure of the function record at R[D] | 120 |
| `GETUP` | `0CH` | A, D | R[A] = captured variable D | 3 |
| `SETUP` | `0DH` | A, D | Captured variable D = R[A] | 8 |

#### Globals {#sec-cpu-global-namespaces}

| Instruction | Opcode | Operands | Function | Cycles |
|---|---:|---|---|---:|
| `GETGL` | `08H` | A, D | R[A] = ordinary global D | 2 |
| `SETGL` | `09H` | A, D | Ordinary global D = R[A] | 3 |
| `GETSGL` | `0AH` | A, D | R[A] = system global D | 2 |
| `SETSGL` | `0BH` | A, D | System global D = R[A] | 3 |

#### Tables {#sec-cpu-tables-and-field-lookup}

| Instruction | Opcode | Operands | Function | Cycles |
|---|---:|---|---|---:|
| `GETT` | `0EH` | A, B, C | R[A] = R[B][R[C]] | 8 |
| `GETFIELD` | `0FH` | A, B, C | R[A] = R[B][K[C]], K[C] a String | 8 |
| `GETI` | `10H` | A, B, C | R[A] = R[B][C] | 8 |
| `SELF` | `11H` | A, B, C | R[A+1] = R[B]; R[A] = R[B][K[C]], K[C] a String | 8 |
| `SETT` | `12H` | A, B, C | R[A][R[B]] = R[C] | 16 |
| `SETTK` | `13H` | A, B, C | R[A][R[B]] = K[C] | 16 |
| `SETFIELD` | `14H` | A, B, C | R[A][K[B]] = R[C], K[B] a String | 16 |
| `SETFIELDK` | `15H` | A, B, C | R[A][K[B]] = K[C], K[B] a String | 16 |
| `SETI` | `16H` | A, B, C | R[A][B] = R[C] | 16 |
| `SETIK` | `17H` | A, B, C | R[A][B] = K[C] | 16 |
| `NEWT` | `18H` | A, B, C | R[A] = new table with room for B array and C hash entries | 160 |
| `TDUP` | `19H` | A, D | R[A] = copy of the program's table template number K[D] | 187 |
| `SETLIST` | `1AH` | A, D | R[A][D+1], R[A][D+2], … = R[A+1] up to the top | 32 |

The key of GETI is C, that of SETI and SETIK B, as an Integer 0–255. SETLIST stores without
`__newindex`; R[A] must be a table, otherwise Invalid argument (10).

## Example: zero signs and inherited fields {#sec-cpu-worked-values-signed-zero-and-inherited-fields}

```lua
local values = { -0.0, 3, -3, 0.5 }
local negative_zero = values[1] ^ values[2]
local positive_zero = values[1] ^ values[4]
local reciprocal = 1 / negative_zero

local parent = { answer = 42 }
local child = {}
setmetatable(child, { __index = parent })
local inherited = child.answer
child.answer = 9
local own = child.answer
child.answer = nil
local inherited_again = child.answer
```

The first group gives −0, +0 and −infinity: the reciprocal shows the sign of
zero, which comparison does not.

| Expression | Result |
| --- | --- |
| `(-0.0)^3`, `(-0.0)^0.5` | −0, +0 |
| `(-0.0)^(-3)` | −infinity |
| `(-infinity)^0.5`, `(-infinity)^(-3)` | +infinity, −0 |
| `(-1)^infinity`, `(-2)^0.5` | 1, NaN |
| `NaN^0` | 1 |
| `(-1)^16777215` | −1 |
| `(-1)^16777217` | 1 (the exponent becomes 16777216.0) |
| `2^(-149)` | Smallest subnormal Float |
| `(-2)^(-151)` | −0 |

The second group gives 42, 9 and 42 again: assigning nil removes the child's own
entry, so the parent's value is seen again. `rawget(child, 'answer')` is then
nil.

## Memory transfers {#sec-cpu-memory-transfers}

### Formats {#sec-cpu-scalar-formats}

The opcode selects the format:

| Load | Store | Format | Bytes | Load gives | Store writes | Alignment |
|---|---|---|---:|---|---|---:|
| `LDW` | `STW` | `Word` | 4 | Integer, all 32 bits | The low 32 bits | 4 |
| `LDU8` | `STU8` | `U8` | 1 | Integer 0–255 | The low 8 bits | 1 |
| `LDU16` | `STU16` | `U16LE` | 2 | Integer 0–65535 | The low 16 bits | 2 |
| `LDU32` | `STU32` | `U32LE` | 4 | Integer, all 32 bits | The low 32 bits | 4 |
| `LDF32` | `STF32` | `F32LE` | 4 | Float | The number as a single-precision Float | 4 |
| `LDF64` | `STF64` | `F64LE` | 8 | Float, rounded from double precision | The number as a double-precision value | **4** |
| `LDI8` | — | `I8` | 1 | Integer −128–127 | — | 1 |
| `LDI16` | — | `I16LE` | 2 | Integer −32768–32767 | — | 2 |

All formats are little-endian. `Word` and `U32LE` transfer the same bits; they
are reported differently in the bus-fault registers. `I8` and `I16LE` are bus
reads of `U8` and `U16LE`, reported as those, and extend the sign of the result. F32LE keeps all 32 bits,
NaN payloads included. An F64LE NaN loads as `7FC00000H`. F64LE is two word
accesses: the low word at the address, then the high word 4 bytes further on.

The integer stores take an Integer, or a Float truncated toward zero, modulo
2^32: storing Float 1.0 with STU32 writes 1, and −1.5 writes `FFFFFFFFH`. NaN,
an infinity or a value of another kind raises Invalid argument (10). STF32 and
STF64 take a Number and convert an Integer; another kind raises Invalid
argument (10). Nothing is written in either case.

### Addresses {#sec-cpu-address-operands}

```text
address = R[B] + 4 × C       (modulo 2^32)
```

C is an unsigned word displacement (0 to 255, byte offset 0 to 1020). R[B] is
converted as for an integer store. STWORDS has no displacement: its C is a
word count.

### Loads, stores and devices {#sec-cpu-scalar-access-and-io}

The alignment is checked before the access. A load that causes a bus fault
leaves its destination register unchanged.

A store to a device register that is not ready (a full FIFO, for example)
waits until the register accepts it. Only the first address is checked, also
for F64LE.

If the low word of an F64LE access faults, the high word is not accessed; if
the high word faults, the low word has already been written.

Memory instructions work in user and supervisor mode. Device registers follow
the [register access rules](memory.md#sec-memory-io-widths-and-read-side-effects).

### Counted word stores {#sec-cpu-counted-word-stores}

`STWORDS A, B, C` stores C registers as words, each converted as for STW:

```text
R[A+i] → R[B] + 4 × i          for i = 0 … C − 1
```

The start must be a multiple of 4, also when C = 0. Before writing, the
instruction waits until all device registers in the range are ready. A bus
fault or a value that cannot be converted stops the sequence; earlier writes
stay written.

### Instructions {#sec-cpu-memory-instruction-reference}

| Opcode | Instruction | Function | Cycles |
|---|---|---|---:|
| `62H`–`69H` | `LDW` … `LDI16 A, B, C` | R[A] = memory[R[B] + 4 × C] | 2 |
| `6AH`–`6FH` | `STW` … `STF64 A, B, C` | memory[R[B] + 4 × C] = R[A] | 2 |
| `70H` | `STWORDS A, B, C` | Store R[A]… as C words at R[B] | 2 + C |

The opcodes follow the order of the format table; the signed formats have no
store, since STU8 and STU16 write the same bits. LDF64 and STF64 take 2 more
cycles.

## Branches {#sec-cpu-branches}

```text
target = address of the branch + 4 + 4 × J
```

J is a signed word offset. Only nil and false are false.

| Opcode | Instruction | Function | Cycles |
|---|---|---|---:|
| `57H` | `JMP A, J` | Jump; if A ≠ 0, close from R[A−1] up first | 2 |
| `58H` | `JMPIF A, J` | Jump if R[A] is true | 2 |
| `59H` | `JMPIFNOT A, J` | Jump if R[A] is false | 2 |
| `5AH` | `FORPREP A, J` | Prepare a numeric loop; jump if it runs no iteration | 4 |
| `5BH` | `FORLOOP A, J` | Step a numeric loop; jump if it continues | 3 |
| `5CH` | `ISNEXT A, J` | Prepare a generic loop and jump | 1 |
| `5DH` | `ITERN A, B, C` | Step a generic loop | 30 |
| `5EH` | `ITERL A, J` | Jump if R[A] is not nil | 2 |

A closing JMP (A ≠ 0) first closes the captured variables from R[A−1] up, so
that closures keep their current values, then calls `__close` for the
to-be-closed variables from R[A−1] up, and jumps.

**Numeric loops.** R[A] is the index, R[A+1] the limit and R[A+2] the step;
the index is the loop variable. A String operand is converted to a Number;
any other value that is not a Number raises Invalid argument (10). If the
index and the step are Integers, the loop counts in Integers: a Float limit is
rounded down for a positive step and up for a negative one, and one outside the
32-bit range lets the loop run to the end of that range or not at all. Otherwise all three
become Floats. A step of 0 raises Invalid argument (10). FORPREP jumps past the
loop when the index is already beyond the limit. FORLOOP adds the step and
jumps back unless the new index is beyond the limit; an Integer loop stops
instead of wrapping around.

**Generic loops.** R[A−3] holds the iterator, R[A−2] the state and R[A−1] the
closing value. R[A] is the control variable and the first loop variable; the
other loop variables follow it. Before ISNEXT, R[A−1] holds the initial control
and R[A] the closing value. ISNEXT exchanges the two, marks the closing value as
TBC does, and jumps, normally to the ITERN at the end of the loop. If there is
no closing value, the control is nil, the iterator is the built-in `next` and the
state is a table, ISNEXT also sets R[A−1] to the start of the table. ITERN, when
R[A−1] holds such a position, places the next key in R[A] and, if C > 2, its
value in R[A+1], sets the rest of R[A] to R[A+C−2] to nil and advances the
position. After the last entry, R[A] is nil. Otherwise ITERN copies the
iterator, state and control to R[A], R[A+1] and R[A+2] and calls as
`CALL A, 3, C`. B must be 3 and C at least 2. ITERL jumps back to the loop body
while R[A] is not nil.

## Instruction timing {#sec-cpu-cycle-accounting-and-execution-boundaries}

The CPU runs at **33,868,800 cycles per second**. Each instruction takes the
number of cycles given in its table, plus the additional cycles stated with
it. For example, `LOADK` followed by `LDW` from RAM takes 1 + 2 = 3 cycles.
An instruction that raises an exception takes its full time.

A store to a device register that is not ready waits; the waiting adds to the
time. An interrupt is accepted only when the instruction is complete. When the
monitor is entered during such a wait, the store is repeated after the return.

The devices keep running while the CPU executes, waits or halts. Use device
status and interrupts for synchronization, not instruction counts. DMA timing is
given in [[DMA — Transfer timing](dma.md#sec-dma-transfer-timing-and-sharing-the-bus)]{.content-visible when-format="html"}[Book I, §4.8]{.content-visible when-format="pdf"}.

## Reset and program start {#sec-cpu-cpu-reset-and-program-replacement}

After reset, Status is `00000001H`: supervisor mode, interrupts enabled.
Cause, EPC, BadAddress and LuaFaultReason are zero. Reset sets
[`RAM_END`](#sec-cpu-ram-end) for the System program and enters the startup
function named by the System ROM header, without arguments.

Reset does not map, copy or clear program DATA or BSS. A write to
[`EXEC`](#sec-cpu-exec) starts a program. See
[program startup](program-images.md#sec-memory-reset-and-cartridge-startup).

### Hard halt {#sec-cpu-hard-halt-and-instruction-exceptions}

Executing an unassigned opcode (`75H`–`FFH`) takes no cycles and raises
Reserved Instruction (Cause `00000028H`), with EPC at the instruction. A
reserved opcode does not itself cause a hard halt.

The CPU stops until reset (hard halt) if it cannot read the entry record during
reset, exception entry or a write to `EXEC`, or the function record named by
CLOSURE or CLOSUREREG.

### RAM_END {#sec-cpu-ram-end}

`RAM_END` is the exclusive end of main RAM on the system bus. It is not a CP0
register. Reset sets it for the System program and a write to
[`EXEC`](#sec-cpu-exec) for the program started; these are its only writers.
The new end lies just above the program's DATA and BSS, rounded up to a 4 KiB
boundary, at least `08040000H` and at most `083FC000H`. The Lua heap lies
above `RAM_END`; if live objects lie below the new end, the CPU collects
garbage first.

Instruction fetch, CPU loads and stores, DMA and the RAM ranges that devices
accept end at `RAM_END`. A CPU or DMA access from `RAM_END` up is a bus fault
(`UNMAPPED`): a load or store raises DataBusError, a fetch
InstructionBusError. A device rejects such a range with its own fault. Moving
`RAM_END` changes the bus map, not the contents of RAM. See
[Starting a program](program-images.md#sec-memory-cartridge-entry).

## CP0 {#sec-cpu-cp0-and-execution-control}

**Status bit 1** is the mode: 0 = supervisor, 1 = user. Status bit 0 is the
interrupt enable. System programs start with Status = 1, cartridge programs with
Status = 3.

In user mode, `MFC0`, `MTC0` and `RFE` raise Coprocessor Unusable. Calling
code in System ROM does not change mode or grant access to Status.

### Registers {#sec-cpu-cp0-fields}

For `MFC0` and `MTC0`, A is the register and D the CP0 register number.

| No. | Name | MFC0 | MTC0 |
|---:|---|---|---|
| 8 | `BadAddress` | Read | Ignored |
| 9 | `LuaFaultReason` | Read | Ignored |
| 12 | `Status` | Read | Write |
| 13 | `Cause` | Read | Ignored |
| 14 | `EPC` | Read | Write |
| 15 | `EXEC` | 0 | Start a program; see below |

An unimplemented CP0 selector stops the CPU (hard halt).

#### EXEC {#sec-cpu-exec}

`EXEC` reads as 0. A write of a function-record address starts a program; in
user mode it raises Coprocessor Unusable, like every `MTC0`. The CPU moves
[`RAM_END`](#sec-cpu-ram-end) above the static storage of the program that
holds the record, reads the record, discards the call stack and enters the
function without arguments: in user mode for a cartridge, in supervisor mode
for System ROM, with interrupts enabled. If the RAM below the new end cannot
be freed, or the record cannot be read or is not marked STATIC, the CPU
hard-halts. See
[Starting a program](program-images.md#sec-memory-cartridge-entry).

#### LuaFaultReason {#sec-cpu-lua-fault-reason}

A Lua error that no protected call or coroutine resume receives raises Trap
(Cause `00000034H`) and sets LuaFaultReason:

| Value | Reason |
|---:|---|
| 0 | Other |
| 1 | Call of a value that is not a function |
| 2 | Index of a value that is not a table |
| 3 | Assignment to a field of a value that is not a table |
| 4 | Assignment with key nil |
| 5 | Metatable loop |
| 6 | Iteration over a value that is not a table |
| 7 | `xpcall` handler is not a function |
| 8 | `error` |
| 9 | Out of memory |
| 10 | Invalid argument |
| 11 | Invalid key for `next` |
| 12 | Assignment with key NaN |

### Exception entry {#sec-cpu-exception-entry-and-cartridge-dispatch}

For a maskable IRQ, Cause becomes `00000400H` and EPC the address of the
interrupted instruction. Bits 5–0 of Status are shifted left by 2:

```text
Status = (Status AND NOT 3FH) | ((Status << 2) AND 3FH)
```

so that interrupts are off and the mode is supervisor. The CPU enters the
IRQ function for the interrupted mode, with no arguments: that of the running
program in user mode, that of System ROM in supervisor mode. Synchronous
exceptions and NMI enter the exception function of the System ROM header. For
a Trap, R0 of the exception function holds the Lua error value.

Entry pushes the handler as a frame on the interrupted thread;
[RFE](#sec-cpu-exception-return) pops it. Exceptions nest: a fault in the
handler pushes another frame and enters the exception function again, with
new Cause and EPC. If the function record cannot be read or there is no room
for the frame, the CPU hard-halts.

The standard BLua `irq` and `exception` functions are described in
[BLua control](blua-programs.md#sec-cpu-blua-control-syntax); they return to
the entry routine, which executes RFE. See also the
[BIOS monitor](bios-monitor.md#sec-memory-installed-response-to-a-memory-exception).

### RFE {#sec-cpu-exception-return}

`RFE` pops the exception function's frame and continues the interrupted
function at EPC, in its execution bank. Status bits 3–0 take the former bits
5–2. RFE outside an exception function hard-halts. If EPC is not an
instruction of the interrupted function, the CPU raises AddressErrorLoad (EPC
not word-aligned) or InstructionBusError, with EPC in BadAddress. Returning
from NMI additionally restores the pre-NMI Cause, EPC, BadAddress and
LuaFaultReason after taking the return address from EPC.

### HALT {#sec-cpu-halt}

`HALT` waits until an interrupt is accepted. If an interrupt was accepted since
the last HALT, it returns at once. HALT works in user and supervisor mode. See
[waiting for an interrupt](irq.md#sec-irq-wait-for-service-not-merely-for-a-wake-up).

### Instructions {#sec-cpu-control-instruction-reference}

| Opcode | Instruction | Function | Cycles |
|---|---|---|---:|
| `71H` | `MFC0 A, D` | R[A] = CP0 register D | 1 |
| `72H` | `MTC0 A, D` | CP0 register D = R[A] | 1 |
| `73H` | `RFE` | Return from exception | 1 |
| `74H` | `HALT` | Wait for an interrupt | 1 |

### Example: reading CP0 in an interrupt {#sec-cpu-read-cp0-in-a-cartridge-irq}

```lua
module<entry>
bss saved_status: word
bss saved_cause: word
bss saved_epc: word
bss services: word

function irq(flags)
    if (flags & 4) ~= 0 then
        mem[0x08000008] = 0
        *saved_status = cop0.status
        *saved_cause = cop0.cause
        *saved_epc = cop0.epc
        mem[0x08000004] = 4
        *services = *services + 1
    end
end

mem[0x08000008] = 0
mem[0x08000004] = 4
mem[0x08000008] = 4
while *services == 0 do
    await interrupt
end
```

The program itself runs in user mode and cannot read CP0; the interrupt
handler runs in supervisor mode. In the handler, Status is `0000000CH`, Cause
`00000400H`, and EPC the address of the interrupted instruction.

## Memory faults {#sec-cpu-memory-faults-and-saved-pc}

A misaligned load raises `AddressErrorLoad`, a misaligned store
`AddressErrorStore`; both set BadAddress. A bus fault raises `DataBusError`;
BadAddress is not changed. EPC is the address of the faulting instruction. The
[bus-fault registers](memory.md#sec-memory-bus-fault-status-and-cpu-exceptions)
keep the first fault, but each new fault causes an exception.
