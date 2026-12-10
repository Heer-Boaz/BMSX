# Cart constants final in ROM (2026-12-10)

Branch `feature/rom-constants-20261210`. Status: design approved on 2026-12-10
with two changes from review: the cart is validated in full at reset (§5, §6),
and Hot Resume links against the running machine (§9). Implementation follows
this file.

## Decisions (user, 2026-12-10)

1. A cart is linked against the BIOS it is built with. A string the BIOS
   already has gets the BIOS address. No version field, no boot check: a
   mismatched cart simply fails.
2. Constants stay in ROM. Interpreter and JIT read them there, in C++ and TS.
3. The emulator's own interned names (`strings.intern("__index")` etc. in
   `gc_heap.cpp`, the fault messages in `cpu.cpp`) become system ROM strings at
   fixed places.
4. The second cart slot and its socket bit go (`string_id.h`, `FIRST_CART`,
   `cart_select`). So do the two test carts that use it and their data
   companions `cartridge_manual_data` and `cartridge_data_conformance`, and the
   `hot-resume` suite drops `--slot1`.
5. A cart can only be inserted at reset. String directories are registered at
   reset.
6. Table templates and global-name registration become link-time data.
7. Cart faults show on the BIOS boot screen (`machine/bios/main.lua`). No
   frame-spreading mechanism unless a later measurement requires one.
8. Review, 2026-12-10: there is one validation moment, and it is reset. Reset
   validates and registers the whole cart and publishes its execution image.
   The result is a fault code and a fault address in registers next to the cart
   status, which the BIOS prints. There is no prepare primitive, no "not
   prepared" state and no prepared flag in the save state.
9. Review, 2026-12-10: Hot Resume links against the running machine, as a cart
   links against its BIOS. A literal whose text already exists gets that
   address, including a RAM address. A new global name gets the next free slot
   in the live bank. Hot Resume refuses nothing new; a case that truly cannot be
   linked is listed here with its reason.

## Today

Pietious frame 51 on the Mini takes 50.2 ms unthreaded. About half of that is
image activation inside the `cop0.exec = startup` instruction
(plans/mini-rebaseline-20261209.md):

| function | share of frame 51 |
|---|---:|
| `StringPool::lookupRom` | 17.1% |
| `StringPool::findImageRecord` | 11.4% |
| `StringPool::lookupRamChain` | 3.0% |
| `Blua32RomFunctionDirectory::read` | 9.2% |
| `decodeConstantPool` | 3.8% |
| `installTableTemplates` | about 4% |

Counted by decoding the images of the ROMs built in `dist/` on 2026-12-10:

| image | constants | string constants (unique) | unique strings also in BIOS | ROM string records | global / system names | templates (values) | functions |
|---|---:|---:|---:|---:|---:|---:|---:|
| BIOS | 5,532 | 2,474 (712) | — | 898 | 27 / 138 | 97 (1,130) | 532 |
| Pietious | 23,286 | 15,522 (3,286) | 172 | 4,493 | 749 / 0 | 1,244 (9,792) | 2,313 |
| Nemesis S | 21,224 | 13,984 (3,098) | 170 | 4,283 | 868 / 0 | 1,074 (8,666) | 2,093 |

Activation does the following in C++ (`CPU::activateExecutionImage`,
`cpu.cpp:367`) and in TS (`CPU.activateExecutionImage`, `cpu.ts:985`):

- It copies every 12-byte ROM constant into an 8-byte Value in a heap record
  (186 KB of guest RAM for Pietious). It resolves every String constant through
  RAM, the system ROM and both cart directories (`findImageRecord`).
- It registers every global name in the banks by lookup, and writes an
  image-index → bank-slot map into RAM. The C++ interpreter reads that map on
  every GETGL/SETGL (`cpu_dispatch.inl:235`, `execution_image.cpp:172`).
- It builds every TDUP template on the host (`installTableTemplates`). Node
  positions follow the string identities resolved at that point.
- It keeps the constant strings that resolved to RAM as GC roots
  (`constantStringRoots`; root banks `SystemConstants`, `Cart0Constants`,
  `Cart1Constants`).

Activation runs lazily inside EXEC (`executeFunctionAddress` →
`readFunctionRecordOnBus` → `executionImageForDomain`), and its faults are host
errors.

Facts that shape the Hot Resume part (§9):

- The `SetGlobal` builtin registers any name at run time
  (`CPU::setGlobalByKey`), so the live global bank can hold names that no image
  lists.
- Studio builds a revision (compile and link) before admission and installs it
  later. In between, the guest keeps running: the workbench waits for a video
  boundary, and a revision admitted in supervisor mode installs only when the
  supervisor-return plan reaches user code (`HotResumeSupervisorPlan`).
- Interning an existing RAM string marks it in the current string epoch
  (`StringPool.retain`). That also keeps a string that is unreachable but not
  yet swept. The remark pass rescans the root banks after the global banks
  (`remarkVisits`).

## LuaJIT reference

- `vm_arm.dasc BC_KSTR`: `ldr CARG1, [KBASE, RC, lsl #2]` plus the string tag.
  `BC_KNUM`: `ldrd CARG12, [KBASE, RC]`. A constant is one load from the
  prototype's constant base.
- `lj_bcread.c bcread_kgc` and `bcread_ktabk` intern string constants and
  template keys (`lj_str_new`) when bytecode is loaded. Templates are rebuilt
  with `lj_tab_set`, so their node positions follow load-time identity.
  `lj_tab_dup` copies a template.
- BMSX moves that load step into the linker. Identities are ROM addresses fixed
  at link time, so the ROM constant table is KBASE, and the ROM template is what
  `lj_tab_dup` copies. Nothing is loaded at run time.

## Target

### 1. One cartridge socket

- Hardware spec, both runtimes. These go: `CARTRIDGE_SLOT_COUNT`,
  `CARTRIDGE_STATUS_SLOT1_PRESENT`, `CARTRIDGE_STATUS_SELECTED_SLOT1`,
  `IO_CART_SELECT`, `IRQ_CARTRIDGE_SLOT1`, the DMA read/write slot bits,
  `MAPPED_BUS_CARTRIDGE_SLOT1`, `mappedBusSignalsForCartridgeSlot`, and the
  controller's `selectionWord`. `CARTRIDGE_STATUS_SLOT0_PRESENT` becomes
  `CARTRIDGE_STATUS_PRESENT`.
- The cart register block becomes `IO_CART_STATUS`, `IO_CART_FAULT` and
  `IO_CART_FAULT_ADDRESS` (§6). The registers after it move up one word.
- Execution domains: system (−1) and cart (0). `EXECUTION_DOMAIN_COUNT` becomes
  2.
- The machine is built with one optional cartridge instead of a pair. This
  covers both runtimes and every host: libretro (single content, no two-slot
  subsystem), the Node host (`--slot1`) and the browser (`slot1`). Studio gets
  one cart context and workspace, and the test helpers follow.
- Carts: `cartridge_manual` and `cartridge_conformance` go, with
  `cartridge_manual_data` and `cartridge_data_conformance`. The
  `cartridge-conformance` suite and its runner go; the `hot-resume` suite runs
  without `--slot1`.
- About 250 files mention `cartridgeSlots`, mostly tests. That change is
  mechanical.

### 2. String identity is decided by the linker

- A String id is its record address: system ROM below `RAM_BASE`, RAM up to
  `CART_ROM_BASE`, cart ROM from there. There is no socket bit.
- System image link: the machine strings (§3) come first, then the BIOS's own
  strings, in one system directory.
- Cart link: the input is already the BIOS ROM (`readBlua32BiosImports`).
  `Blua32BiosImports` gains the system image's string records (value →
  address) and its global and system-global names in slot order. A cart string
  that the BIOS has takes the BIOS address and is not written into the cart.
  The cart directory holds only records the cart owns.
- Both directories are registered at reset (§5). The lookup order stays RAM,
  system, cart.
- Invariant: no RAM String has the same bytes as a registered ROM record. At
  boot, three facts give this:
  - Both directories exist before the first guest instruction.
  - Nothing interns before reset registers them, because machine strings are
    no longer interned.
  - The reset collection leaves no RAM String of the previous session
    reachable.

  I will verify the third fact in both runtimes, including the JIT trace roots.
  If a host root survives reset, I will fix that root where it is owned. Hot
  Resume keeps the invariant by construction (§9).

### 3. Machine strings at fixed places

- A spec list (new `spec/blua32/machine_strings.{h,ts}`), in this order:
  - the metamethod and protocol keys `__index`, `__newindex`, `__len`,
    `__call`, `__close`, `__concat`, `__eq`, `__lt`, `__le`, `__metatable`,
    `__tostring`, `__name`, `__mode` and `n`;
  - `error in error handling` and the 13 Lua fault messages;
  - the Lua type names `nil` … `userdata`, plus `integer` and `float`;
  - the two coroutine resume messages;
  - the empty string.
- Place: inside the system image, directly after its header, at
  `SYSTEM_ROM_BASE + SYSTEM_IMAGE_OFFSET + BLUA32_IMAGE_HEADER_SIZE`. The image
  offset 0x100 moves from `toolchain/ts/rompack/system.ts` into the machine
  spec.
  - Record *i* sits at the base plus the sum of `align8(16 + length)` over the
    records before it.
  - C++ computes that table at compile time (constexpr); TS computes it once at
    module load.
  - The system function table follows the machine strings. Its start is still
    a spec constant, so the pinned BIOS export addresses stay fixed.
- They are ordinary system ROM records in the system directory. BIOS constants
  with the same bytes use them.
- Runtimes: `gc_heap.cpp`, `cpu.cpp`, `cpu_concat.cpp`, `join_buffer.h`, the type
  builtins and their TS mirrors use these constants. Fields that only cached an
  interned id (`GcHeap::indexKey` …, `m_luaFaultErrorValues`, TS `concatKey` …)
  become the constants. Boot primitive names are already BIOS system-global
  names in system ROM, so `installBootPrimitives` keeps finding them by name.

### 4. ROM image format

- **Constant table**: 8-byte records (today 12, with one unused word) in the
  Value encoding: payload word, then tag word (`ValueTag`), 8-aligned. A String
  payload is the final String id. Function records keep their constant base and
  count.
- **Encoding in the spec layer**: `ValueTag`, the table key rules
  (`canonicalTableKey`, `hashCanonicalTableKey`, `hashCapacity`) and the node
  layout (`value, key, next, pad`, 24 bytes) move into the spec layer. The
  linker produces them but may not import `machine/ts/machine/**` (boundary
  rule), and both runtimes read them. `Blua32ConstantTag` goes; its String and
  Float numbers differ from `ValueTag`.
- **Table templates**: consecutive 8-aligned records in the final table storage
  layout. Each starts with `arraySize, hashSize, free, newIndexAbsent`
  (16 bytes), followed by the array Values and the hash nodes exactly as TDUP
  copies them into a table record. Node positions use the final String ids.
  - The linker builds them with the rules of plans/tdup-20261209.md: a
    nil-valued string key keeps its node, and `__newindex` with a non-nil value
    clears `newIndexAbsent`.
  - The template builder moves out of the runtimes into the toolchain. In TS
    that is `TableRecords.createTemplate/setTemplateEntry/finishTemplate`; in
    C++, `TableRecord::setTemplateEntry/finishTemplate`.
- **Global names**: the linker assigns bank slots, and the D operand of GETGL,
  SETGL, GETSGL and SETSGL is the bank slot.
  - At boot, the system image's global and system-global names take slots
    0..n−1. In a cart, a name the BIOS has takes the BIOS slot; the cart's
    other names follow after the BIOS's count.
  - An image's name tables list the names that image brings into the banks, in
    slot order. Registration is find-or-append per name. For a boot link that
    produces exactly the linked slots. For a Hot Resume link (§9), old names are
    found and new ones appended at the live count.
- **String directory**: each image's directory holds only its own records.
- **RAM string references** (new header fields: address and count): a sorted
  table of the RAM String ids that the image's constants, templates and name
  tables use. Only a Hot Resume link fills it (§9); a boot link writes count 0.
- **Size**: computed from the current ROMs, the constant tables shrink by a
  third and the templates grow. The net change per image is −13 KB for the BIOS,
  −18 KB for Pietious and −25 KB for Nemesis S. Strings the BIOS owns are also
  no longer duplicated in the cart.

### 5. Reset: the one validation moment

CPU reset does the following, in order, before the first guest instruction.
Reset clears the global banks itself; today `clearExecutionEnvironment` does
that before reset.

1. **System image.** It goes through the cart's steps 2–4 below. A fault in the
   system image stays a host error, as today; the BIOS cannot show its own
   faults.
2. **Cart, if present: validate everything, writing nothing.** Validation runs
   in table order, and the first failing check gives the fault code and the ROM
   address of the bad item (§6). The checks:
   - **header**: every table inside cart ROM and aligned;
   - **string directory**: every record is a well-formed ROM String inside cart
     ROM, its stored hash matches its bytes, and every chain ends. No record
     repeats the bytes of another record in this directory or in the system
     directory;
   - **RAM string references**: every listed id is a live RAM String. At reset
     no RAM String exists, so a non-empty table faults;
   - **global names**: every entry is a String id (see constants) that the bank
     does not hold yet;
   - **function directory**: today's `Blua32RomFunctionDirectory::read` checks;
   - **constants**: tags only Nil through String. A String payload is either
     on the chain of its hash bucket in the system or cart directory (address
     compare, no byte compare), or a listed RAM reference;
   - **templates**: sizes, tags and String payloads as for constants, plus node
     links and `free` inside the hash part.
3. **Register.** The cart directory becomes the second ROM table, and the names
   are appended to the banks.
4. **Publish.** The execution image is built with views into ROM (§7), the
   function directory and the bank counts that operand verification uses.

If the cart validation fails, nothing of the cart is registered or published,
and the fault goes into the cart registers. Installing cart ROM bytes without a
reset is only allowed for Hot Resume (§9).

Because every registered directory was validated, `lookupRom` stops validating
each record it visits (`bindRomStringHeader` and the `remaining` guard).
Interning gets cheaper.

Instruction verification stays where it is (lazily, per function). It checks
GETGL/SETGL operands against the bank count.

### 6. Validation result on the boot screen

- Spec (`spec/bmsx/cartridge.{h,ts}`): the fault codes, in table order:
  - none (0)
  - image header
  - string directory
  - RAM string reference
  - global name
  - function directory
  - constant
  - template
- Registers: `IO_CART_FAULT` holds the code, and `IO_CART_FAULT_ADDRESS` the ROM
  address of the failing record. Both are 0 when the cart is valid or absent.
  The cartridge device owns them; reset writes them.
- The BIOS reads `IO_CART_STATUS` and `IO_CART_FAULT` once at boot, then prints
  `CARTRIDGE READY` and starts the countdown, or `CARTRIDGE NOT BOOTABLE` with
  the fault text and address, or `NO CARTRIDGE`.
- EXEC to a cart function when no cart image is published (no cart, or a cart
  that failed validation) takes the existing path for a function address
  without an execution image. That is not a new state. Lazy activation in
  `executionImageForDomain` goes. EXEC keeps its heap-floor step.
- Reset is not a frame, so validation causes no frame hitch. Its cost is
  measured on the Mini (see Measurement).

### 7. Execution

- **C++**: `image.constPool` is a `ConstValueSpan` over ROM storage, with
  `m_ram` null. These read through it unchanged: the interpreter (`KVALUE`,
  `readRK`), the verifier, trace recording and the JIT
  (`NativeBlockRunState::constants`, `NativePoolRead`, compile-time captures).
- **TS**: `image.constSlots` is a `Uint32Array` over the ROM bytes. The
  interpreter, `compiled_*` and `region.execute` read it unchanged.
- **Host requirements**: an 8-byte aligned ROM backing and a little-endian host,
  so that a ROM Value is a host Value. Every host meets both today: libretro
  maps the package with mmap, and browser and Node buffers start at offset 0. C++
  states it with a `static_assert` where the span is formed. In TS the
  `Uint32Array` constructor already throws on a misaligned backing.
- **GETGL/SETGL**: the operand is the slot. C++ reads
  `m_globalBank.readSlot(OP_D)`, one RAM load fewer per execution. TS decode
  keeps the operand, and the JIT uses `NativeGlobalAccess.index = row.bx`.
- **TDUP**: `TableTemplate` keeps its `array` and `nodes` fields, built once
  when the image is published. In C++ they become pointers into ROM; in TS,
  `Uint32Array` views into ROM. The host vectors `tableTemplateArrays` and
  `tableTemplateNodes`, and template building, go. `initializeFromTemplate`
  copies ROM → RAM as it does today.

### 8. String pool, GC, save state

- **String pool** (both runtimes): `ROM_TABLES` holds two directories. These go:
  `FIRST_CART`, `findImageRecord`, `resolveImageRecord`, the self stop in
  `lookupRom`, socket handling (`romStringId`, `StringBacking::Cart1`, the
  `romOffset` mask) and TS `shadowsResidentRomString`.
- **GC roots**: `constantStringRoots` and the root banks `SystemConstants`,
  `Cart0Constants` and `Cart1Constants` go. In their place are two root banks,
  `SystemImageStrings` and `CartImageStrings`.
  - Each walks the RAM string reference table of its domain's published image,
    reading the ids from ROM.
  - For a boot image the table is empty, so the walk costs nothing.
  - The remark pass rescans these banks after the global banks, as it rescans
    the constant banks today. No host list is built and nothing is copied.
- **Save state** (frozen, minimal change): `constantPoolBases` and
  `globalMapBases` go.
  - Registration (string pool metadata, global banks) lives in RAM and comes
    back with it.
  - Restore rebuilds the published execution images from ROM with the same
    validation and publish steps as reset, without registering anything.

### 9. Studio

**Boot links** (build, reboot, entry selection) link against the BIOS only.

- The BIOS imports carry the BIOS strings and names, whether they come from
  `installedSystem.biosImports` or from a relinked system. A BIOS relink
  already relinks the cart.
- A boot-mode cart link still takes the installed image as its previous
  baseline (`lua_pipeline.ts`). Previous cart records whose text the BIOS now
  has are dropped from that baseline, because a cart record may not repeat a
  system record (§5).

**Hot Resume links** link against the running machine, so they run in the
installation step itself.

- The build task compiles as today, so compile errors still surface before
  admission. The link moves into `installation()` in `admitHotResume`, and
  likewise into the AEM install path. It runs synchronously with the install,
  so no guest instruction runs between the link and the install.
  - Why: between today's build and install the guest runs (vblank wait,
    supervisor-return plan). It can intern strings, create globals and collect
    strings, so a link made at build time can be stale.
  - The init addresses and the breakpoint compile use the link made at
    installation.
  - The cart compile uses the installed BIOS export addresses. Those sit in
    pinned slots, so a system relink does not move them.
- **Strings**: the linker resolves each literal in lookup order:
  1. the live machine (`stringPool.find`: RAM, system, cart);
  2. with a system relink in the same revision, the new system records;
  3. otherwise a new own record after the previous image's end, as now.

  A text that resolves to RAM goes into the image's RAM string reference table.
  The invariant of §2 holds, for two reasons:
  - a new ROM record is made only for a text the live machine does not have;
  - no guest instruction runs before the install registers it.
- **Global names**: the linker reads the live bank names in slot order (global
  and system-global banks). Existing names keep their slots. New names get the
  next free slots, after the system relink's own new names when both images are
  relinked. Nothing shifts.
- **Install** (TS `replaceExecutionImages`, extended):
  - It validates the relinked images as reset does (§5), registers the replaced
    directory and appends the new names (find-or-append).
  - It marks each listed RAM string in the current epoch (`markReachable`, as
    an intern hit does), so an unswept string survives the current sweep.
  - It publishes the images. From then on the image root bank keeps the
    strings alive.

  A validation fault here is a linker defect and stays a host error, as
  activation errors are today.
- **Admission**: `verifyHotResumeStringIdentities` and
  `shadowsResidentRomString` go. They have nothing left to check.
- **Decoder**: for cart images, `decodeBlua32Image` takes the system image, so
  it can decode BIOS string addresses and slot names. For a Hot Resume image the
  slot names come from the live bank. The disassembler, rominspector and Studio
  use this.
- **Lifetime**: a Hot Resume image is valid for its session only, as it already
  is. The next boot links against the BIOS again.
- **Refusals**: no refusal is added. Two existing refusals stay, because
  linking against the live machine cannot solve them:
  - "Hot Resume cannot move installed String records": live values hold those
    addresses.
  - "Hot Resume needs N system function records, beyond the installed table":
    live closures and pinned exports hold function record addresses.
- Hot Resume stays frozen otherwise.

### 10. BIOS (`machine/bios`)

- `main.lua`:
  - no slot loop and no `cart_select`;
  - at boot, once: read the cart status and fault registers (§6) and print the
    result; there is no waiting for a later insert;
  - when ready, countdown and `cop0.exec = startup` as now.
- `shell/monitor.lua` and `debug/frame.lua`: the `cart_select` save/restore and
  the domain check go, since the one cartridge is always mapped.
- MMIO addresses after the cart block move up one word. This touches the BIOS,
  cartlib `dma.lua` (which also loses the DMA slot bits) and the
  `system_manual` cart.

The manuals describe the second slot, the cart registers and the RAM constant
pool. They will be out of date; per AGENTS.md they are not edited here.

## Tests

Each item is tested where its contract is owned:

- **Rompacker/toolchain**:
  - the linker places machine strings at their spec addresses;
  - a cart literal the BIOS has gets the BIOS address and is absent from the
    cart directory;
  - global slots: a BIOS name gets the BIOS slot, and new names follow after
    the BIOS count;
  - templates behave like tables built by insertion: same lookups, `next`
    order and `__newindex` behaviour. The byte layout is not tested;
  - a live link: an existing RAM text resolves to its RAM id and is listed;
    a name from the live bank keeps its slot.
- **Machine** (TS, plus the C++ tests where they exist):
  - constants are read from ROM in the interpreter and in compiled code;
  - identity: a string built at run time that equals a cart literal and a BIOS
    literal is the same key (`rawequal`, table lookup), across cart, BIOS and
    RAM;
  - reset validation: a cart with a bad tag, a bad String payload, a bad
    template link or a broken directory chain publishes nothing and reports
    its code and address in the cart registers;
  - GETGL slots work across BIOS and cart;
  - metamethod keys and fault messages still work (existing suites).
- **BIOS boot** (headless): a valid cart boots. A malformed cart shows
  `CARTRIDGE NOT BOOTABLE` with its fault on the boot screen.
- **Studio Hot Resume**, each checked by observing the running program:
  - an edit adds a literal that equals a string the program built at run time:
    it installs, the literal is that string, and it survives a full
    collection;
  - an edit uses a global the program created with `setglobal`: it keeps its
    value;
  - an edit adds a new global: it works next to the old ones.
- **Removed**: the two-slot and socket-bit tests, the `findImageRecord` tests,
  the runtime template-building tests (linker tests replace them), and the
  string-identity admission tests.

Runs: `npm test -- machine toolchain rompacker studio hosts`, the C++ tests
through `npm run test:exec`, `npm test -- hot-resume headless`, and
`npm run audit` (core parity, boundaries).

## Measurement after implementation

Same setup as plans/mini-rebaseline-20261209.md: Mini, interpreter core, frame
worker off, timer sampler, on Pietious and Nemesis S.

- Reset cost: the time of the reset that validates, registers and publishes the
  cart, recorded here.
- Frame 51 (EXEC): activation should be gone.
- Live heap at the end of startup. Constants alone should free 186 KB for
  Pietious and 44 KB for the BIOS.
- Play frames: the C++ interpreter saves a RAM load per GETGL; otherwise
  neutral.

Remaining activation work after this change is `Blua32RomFunctionDirectory::read`
(a host vector of function versions, 9.2% of frame 51 today). It now runs at
reset. It will be measured but is not changed here.

### Result (2026-12-10)

Old: master `b85f063be`. Its core and BIOS were built at `1dc25af15`; the C++
and BIOS sources are the same at `b85f063be`. Its cart ROMs are the
de-scaffolded ROMs of `57d98d3a1`. New: this branch at `f6755a0e1`, with its
own core, BIOS and ROMs. Both sides use the same host binary and timelines.
Saves were cleared before every run, and swap stayed at 0. The new ROMs are
smaller: Pietious by 23 KB, Nemesis S by 47 KB, the BIOS by 12 KB.

**A/B.** Frame worker on, as in the earlier passes; three alternating rounds.

| | old | new |
|---|---|---|
| Pietious frame 51 | 43.4 / 43.8 / 42.6 ms | 20.7 / 20.9 / 21.5 ms |
| Pietious startup, frames 51–75 | 578 / 578 / 577 ms | 535 / 535 / 535 ms |
| Pietious startup, 32 slowest frames | 622 / 621 / 621 ms | 578 / 579 / 579 ms |
| Pietious startup, slowest frame | 42.6–43.8 ms (frame 51) | 31.6–32.4 ms (frame 73) |
| Nemesis S frame 51 | 40.5 / 40.5 / 44.8 ms | 23.6 / 20.5 / 22.4 ms |
| Nemesis S startup, frames 51–58 | 206 / 206 / 222 ms | 185 / 179 / 181 ms |
| Nemesis S startup, slowest frame | 40.5–44.8 ms (frame 51) | 27.0–27.9 ms (frame 56) |
| Pietious play average | 5.60 / 5.61 / 5.62 ms | 5.67 / 5.63 / 5.66 ms |
| Nemesis S play average | 5.47 / 5.46 / 5.47 ms | 5.46 / 5.47 / 5.48 ms |

Startup ends at the same frame on both sides. The peak is now the guest's own
startup work, not image activation.

**Reset.** Frame worker off, timer sampler, two runs each. The reset time is
the span from the first to the last sample in the validator or in publishing.

| | old (BIOS only; the cart at frame 51) | new (BIOS and cart) |
|---|---|---|
| Pietious | 3.3 / 3.7 ms | 15.6 / 15.5 ms |
| Nemesis S | 3.3 / 3.3 ms | 13.7 / 13.8 ms |

In the new Pietious reset:
- `validate` takes 10 ms. The function directory read is inlined into it, so
  it has no separate figure.
- `isImageString` takes 2.6 ms: each String constant found on its directory
  chain.
- The reset hashes every String record and checks every instruction word,
  once. Old checked instruction words lazily, in the startup frames
  (`verifyInstructionWord`, 1.9 ms of Nemesis S frames 52–58).

The reset runs inside `retro_load_game`, 46 ms before the first frame. It is
not in any frame, so no frame-spreading mechanism is needed.

**Frame 51.** Frame worker off, per profiled run:
- Pietious went from 48.9 to 23.6 ms, Nemesis S from 46.2 to 24.0 ms.
- Gone from the frame: `lookupRom` (7.5 ms), `findImageRecord` (5.3),
  `Blua32RomFunctionDirectory::read` (4.8), `decodeConstantPool` (2.6),
  `lookupRamChain` (1.2) and `installTableTemplates` (1.1).
- The guest's own work (`runLoop`, 8.5 ms) is unchanged.

**The startup frames after 51** are lighter too. Pietious frames 52–75 went
from 635 to 608 ms, profiled:
- Marking: −13 ms (`traceTableEdges` −5.9, `traceQuantum` −3.2,
  `markRecord` −2.2). Constants are no longer heap records.
- Strings: −6.5 ms.
- The removed global map reads (`globalSlot`, `systemSlot`): −2.4 ms.

**Live heap.** Measured with a temporary print in `LuaHeap::finishCollection`
(not committed), in a counting core built from this branch. The old figures
are from the de-scaffolding pass.

| | old | new |
|---|---:|---:|
| BIOS, first collection | 47,508 | 144 |
| Pietious, sixth collection (end of startup) | 2,338,974 | 2,064,554 |
| Pietious, last collection in 1300 frames | 2,370,960 | 2,135,977 (−235 KB) |
| Pietious, collections in 1300 frames | 8 | 8 |
| Nemesis S, last collection in 1150 frames | 1,581,124 | 1,360,113 (−221 KB) |
| Nemesis S, collections in 1150 frames | 7 | 7 |

The Pietious drop matches the estimate of 186 KB plus 44 KB. Collections are
paced by allocation, so the sixth collection does not fall at the same moment
on both sides. The last collection is the closer comparison.

**Play.** Pietious is 0.04 ms (0.7%) slower in the A/B. Nemesis S is
unchanged.

Profiles of Pietious frames 900–1300, frame worker off, two runs per side,
show +0.08 ms per frame. Two further runs were left out: every function in
them was slower, the GLES driver included. The +0.08 ms is spread over code
that this branch does not change:
- GPU service and command preparation: about +0.05 ms (`__udivmoddi4`,
  `prepareGpuPacket`, `onService`, partly offset by `processGp0Pipeline`).
- `TableRecord::stringNode`: +0.03 ms.

The game runs identically on both sides: its 33 log events and their guest
times match. So the GPU functions do the same work, and the difference comes
from host code and data layout. `stringNode` takes the bucket of a String key
from its record address (`hashCanonicalTableKey`, id >> 3). The linker places
the records differently, so the collision chains differ. That reading was not
checked further.

What this branch removes is visible: the global map read (`globalSlot`,
−0.011 ms per frame). The interpreter loop changes by less than 0.002 ms per
frame.

## Order of work

One branch; each commit is a whole contract.

1. One socket: hardware, both runtimes, hosts, Studio, BIOS, carts, tests.
2. Spec layer: Value encoding and table key rules; machine strings, with their
   fixed placement in the system link and their use in both runtimes.
3. ROM-final constants, templates and global slots across everything:
   - format, linker and decoder;
   - both runtimes: reset validation, registration and publish, fault
     registers, views, string pool, GC root banks, save state;
   - BIOS boot screen;
   - Studio: link at install, live resolution, install marking;
   - tests.
4. Mini measurement, recorded in this file.
