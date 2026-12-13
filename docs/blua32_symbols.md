# BLua32 private symbols

`__blua32_symbols__` contains the private tooling graph embedded in a debug ROM.
The compiler/linker produces it; the symbol codec owns its wire
representation. Debuggers and source inspection consume it. Neither
the CPU nor the cartridge linker consumes these symbols. BIOS public targets
are resolved from the ROM's executable header and published function slots;
see [Named BIOS function imports](book1/blua-programs.md#sec-blua-programs-named-bios-function-imports).

## Independent metadata consumers

The public BIOS diagnostic directory supplies the console monitor's names,
source locations and binding availability without a host debugger. Its
product interface is specified by
[BIOS diagnostic directory](book1/bios-monitor.md#sec-memory-optional-bios-diagnostic-directory).
The private tooling graph supplies the richer source and live-compilation
information used by host tools. The BIOS does not decode that graph.

`includeDiagnostics` selects the public directory and `includeSymbols` selects
the private graph independently at ROM production. The ordinary build requests
neither; `--debug` requests both in one `.debug.rom`. Neither payload requires
the other, and no separate symbols file is exported.

Both payloads occupy ordinary mapped ROM bytes. “Private” describes the tooling
format and its consumers, not a hidden address range or an access restriction.
The separation is logical within the ROM, not a second file or container.

## Shared values, not a dumped object tree

The wire representation has one string table and pools for source ranges,
inline-call chains, instruction-word interval lists and register lists. Records
refer to these pools by integer index. Function identities remain intact: their
lexical ancestry matters for live compilation. They are stored once, not
repeated at every PC, local binding and continuation.

Both decoders preserve sharing. TypeScript returns shared objects and readonly
lists; native tooling uses `shared_ptr<const T>`. The native references own their
nodes, so copying a symbol record or retaining a source range does not borrow
storage from a destroyed decoder or image. Required lists include a shared empty
list, not a null pointer. Only nullable source declarations use the null range.
These are immutable published values; live compilation builds new metadata
rather than changing a decoded range/list in place.

The PC-indexed range/inline-chain arrays stay direct lookups. Pooling runs during
symbol publication/loading, not during instruction dispatch. No guest
instructions, constants, addresses, cycles or heap accounting change.

`compiledModulePaths` records the entry followed by every canonical module supplied
to that compilation. It includes const modules whose values are folded into other
inputs and which have no runtime module function. The selected inputs supply the
build's diagnostic source texts; available source text and compilation membership
remain distinct from the packed source-directory admission.

## Lexical scopes

Every source range in the metadata names the compiled module itself. Lexical
visibility is stated by ranges, not by per-function copies of the bindings
around it:

- A local slot is a register of its own function: a definition range, the
  scope range in which the name is visible, its inline chain and the
  instruction-word intervals where the register holds the value.
- A lexical declaration records the function that declares it, its
  definition range and its scope: from after the declaration to the end of its
  block. A declaration of another function is in scope at a source position of
  the same module when its scope contains that position. Of two in scope with
  one name, the one whose scope starts later shadows the other.
- A function's upvalue bindings name, for each upvalue index, the lexical
  declaration it captures. An outer declaration that the function does not
  capture has no value there and still shadows a global of the same name.
- A static declaration records its name, kind, definition and scope range: a
  type's whole block, storage from after its declaration to the end of its
  block. Storage kinds also carry their address.

A nested function's source lies wholly inside or wholly outside the scope of an
enclosing declaration, so ranges decide visibility without a parent link
between functions.

The design follows LLVM's
[DWARF string interning](https://github.com/llvm/llvm-project/blob/llvmorg-20.1.8/llvm/lib/CodeGen/AsmPrinter/DwarfStringPool.cpp)
and [shared inline origins](https://github.com/llvm/llvm-project/blob/llvmorg-20.1.8/llvm/lib/CodeGen/AsmPrinter/DwarfCompileUnit.cpp),
without adopting DWARF's external ABI or reproducing its full format. General
compression alone would retain the repeated decoded object tree.

## Wire layout

The payload starts with the magic `BSYM` as a little-endian u32, then the
string table: a varint count followed by each string as a u32 byte length and
its UTF-8 bytes. Four word sections follow: `ranges`, `chains`, `intervals`
and `records`. Each is a varint word count followed by the words as zigzag
varints. A list is a count followed by its items; nested lists each carry
their own count. IDs are zero-based except range IDs, where zero means absent
and the first range is one.

| Pool | Item |
| --- | --- |
| `ranges` | path string ID, start line, start column, end line, end column |
| `chains` | list of (callee function string ID, call-range ID) |
| `intervals` | list of (start word, exclusive end word) |

Each pool deduplicates equal values as well as repeated object references.
Chain/interval IDs index lists, not individual words. The empty list is
an ordinary pooled value. The original `debugInlineCallSiteChainIds` still index
`debugInlineCallSiteChains`; that declared table in turn references the pool.

`records` contains these fields in order (`text` means string-table ID):

1. Image address.
2. Function-address list; module-function list of (path text, address).
3. Optimization level; trace selector (0 erase, 1 emit, 2 selected channels,
   followed by a text list for selector 2); preload-module text list;
   compiled-module-path text list.
4. Function-ID text list; display-name text list; function-definition range list;
   global-name text list; system-global-name text list.
5. Declared inline-chain list of pool chain IDs.
6. PC word count, then runs covering every word in order: (word count, range
   ID, declared chain ID).
7. Statement lists per function: (word offset, range ID, chain ID).
8. Local-slot lists per function: (argument index, name text, const boolean,
   register index, definition range ID, scope range ID, chain ID, interval ID).
   Argument index is signed i32 represented by its raw u32 bits; -1 is a local.
9. Lexical-declaration list: (function text, name text, kind, const boolean,
   definition range ID, scope range ID); upvalue-binding lists per function:
   one lexical-declaration index per upvalue.
10. Static-declaration list: (name text, definition range ID, scope range ID,
    kind), followed by an address for storage kinds only; static-global index
    list.

Booleans are 0/1. Kinds retain their existing enum values. There is
no schema version, negotiation or legacy reader: this is generated internal
data, and both producers and readers change together. Rebuild debug ROMs
after a format change. The rompacker hashes the tooling sources into
its build identity, including the codec, so old cached outputs are not reused.
