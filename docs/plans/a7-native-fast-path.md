# A7 native and interpreter fast path

Handover for Codex and Claude. The code is the source of truth. Do not treat other files in `docs/` as a specification. This plan is the target contract for this change. Implement it completely. Do not leave the old cost model, the 12-byte node, or a second cache beside the new one.

## Goal

On a Cortex-A7 (in-order, Thumb-2, small instruction cache, few general-purpose registers), a hot guest instruction must lower to a handful of host instructions:

- A proved integer ALU operation stays in registers: two operands, one ALU, one result. No tag load, no C++ call.
- An own field hit (`GETFIELD`, `SELF`, `SETFIELD`) is about six to eight Thumb-2 instructions and does not call out. A miss is one cold leaf per region.
- A data store is the stores themselves. It does not inline write-watch shifts or a GC color check.
- A straight-line native block does not compare the cycle grant on every edge.

The same costs and the same hit sequence exist in the C++ interpreter, the SLJIT lowering, and the TypeScript interpreter and JavaScript region. Same names, same layout, same behavior.

## Non-goals

- Do not change Lua field semantics. A stale hint must not return another key's value. A nil slot is still "not present" and must not skip `__index`.
- Do not bake a host pointer into the shared prediction cell. That cell is also read by the interpreter and must survive rewind.
- Do not pin fewer registers by dropping the main-RAM base. `ram` stays in `S4`. That trade was already made so a heap access is one indexed load.
- Do not add a second slot cache, a compatibility node format, or a shim that keeps 12-byte nodes working.
- Do not add production APIs or state only so tests can read them.
- Do not edit other manuals. Tests follow the new contract: rewrite or remove tests of the old one.

## Why the current hit is large

This was already designed. Do not rediscover it, and do not replace it with a weaker scheme.

- `tableCacheSlot()` on the decoded instruction is the prediction. [machine/cpp/machine/cpu/jit/ir/translate.cpp](machine/cpp/machine/cpu/jit/ir/translate.cpp) copies it onto `NativeTableAccess::predictedSlot`. Lowering must keep using the live cell, not that snapshot: the interpreter updates the cell while native code exists.
- [machine/cpp/machine/cpu/jit/sljit/table.cpp](machine/cpp/machine/cpu/jit/sljit/table.cpp) `emitStringValueAddress` already loads that cell. It then reloads the hash count, rejects a non-home hint when the table is larger than `TABLE_STRING_HIT_BASE_NODES` (64), and calls `emitHashKeyOffsets` / `emitHashValueOffsets`.
- Those offset helpers exist because a node is 12 bytes, or 16 bytes past `HASH_NARROW_LINK_CAPACITY` (32768). Thumb-2 cannot fold `slot * 12` into an addressing mode, and the stride depends on the receiver, not on the bytecode site.
- `NativeTableReadPlan::OwnSlot` versus `StringLookup` exists so a fixed-cost segment does not perform a variable-cost collision walk. The walk is a side exit on purpose. See [machine/cpp/machine/cpu/jit/ir/field_addresses.cpp](machine/cpp/machine/cpu/jit/ir/field_addresses.cpp) and `emitSingleStringReads`.
- `emitReusedFieldAddress` rechecks the prediction cell because each site learns independently, and a worker may publish after scalar execution has already learned both slots. A reused address is not a proof across a call, a global write, or a different receiver.
- [machine/cpp/machine/cpu/jit/sljit/abi.h](machine/cpp/machine/cpu/jit/sljit/abi.h) pins `words`, `tags`, `state`, `budget`, and `ram` (`fixedSaved = 5`). On Thumb-2 that leaves almost no guest values. `R0`–`R3` are both cache and mandatory scratch, so [machine/cpp/machine/cpu/jit/sljit/register_cache.cpp](machine/cpp/machine/cpu/jit/sljit/register_cache.cpp) spills them for every helper sequence.
- Guest offsets wrap. `emitRamMask` is required for a fresh pointer. It is not required again for a pointer this grant has already admitted.
- Table value writes already skip the code-watch when history watches are off (`admitTableValueWrite` passes no code-word mask). The remaining watch and barrier cost is the contract below, not an accidental extra hash.

## Contract changes

Hardware layout and guest-visible cycle costs may change. Lua results may not. Apply each change in C++ and TypeScript together, then delete the old constant and every consumer. There is no dual stride and no "charge the old cost if the table is large".

### 1. Field hit cost is flat

An own hit of `GETFIELD`, `SELF`, or `SETFIELD` costs that opcode's `BASE_CYCLES` only. Table size, whether the slot is the home slot, and collision depth do not add cycles.

Delete the inline use of:

- `TABLE_STRING_HIT_BASE_NODES` (64) in [machine/cpp/machine/cpu/table.h](machine/cpp/machine/cpu/table.h) and [machine/ts/machine/cpu/table.ts](machine/ts/machine/cpu/table.ts)
- the home-slot surcharge in `emitStringValueAddress` and `emitReceiverSearch`
- `TABLE_INDEX_VISIT_CYCLES` (8) on the inline path, from [machine/cpp/spec/blua32/opcode.h](machine/cpp/spec/blua32/opcode.h) and the TypeScript opcode table

A miss, a metatable walk, or a hash mutation is a side exit. The helper charges one fixed cost for that exit, not a per-node or per-visit cost. Pick that fixed cost once, use it in both languages, and rewrite the tests that encode the old numbers. Known owners include [tests/cpp/cpu_table_index_work_test.cpp](tests/cpp/cpu_table_index_work_test.cpp) and the TypeScript table and timing tests that mention visit cycles. Search for the deleted constants and update every assertion. Do not keep the old numbers behind a comment.

`OwnSlot` versus `StringLookup` then collapses for the hit. The hit is linear and fixed-cost. The miss remains a checkpoint because it can run guest code. Delete the plan distinction if nothing else reads it. Do not leave it as a dead tag.

### 2. Every hash node is 16 bytes

One stride: 16. The link is one fixed field, not a 16-bit link packed into the tag word for small tables and a 32-bit link for large ones.

Delete `HASH_NODE_BYTES` (12), `HASH_WIDE_NODE_BYTES`, `HASH_NARROW_LINK_CAPACITY`, and `hashNodeStride`. Replace them with one constant and one field offset, in C++ and TypeScript, including `fillEmptyHashNodes`, allocation sizes, and GC scans.

`emitHashKeyOffsets` and `emitHashValueOffsets` in [machine/cpp/machine/cpu/jit/sljit/table_access.cpp](machine/cpp/machine/cpu/jit/sljit/table_access.cpp) must not remain as the hit path. A hit address is `headerBase + (slot << 4) + fieldOffset`, with the RAM base already in `S4`. On Thumb-2 that is an add-with-shift or a scaled addressing operand, then `LDR` / `LDRB`. No multiply, no narrow/wide branch, no second mask of an offset that was masked when the header was admitted.

This costs 4 bytes per node against the old small-table layout. That is accepted.

### 3. Prediction cell stays a slot index

The shared cell remains `decodedInstruction.tableCacheSlot()`: a signed slot index, or negative if untrained. Do not store a host pointer or a guest RAM offset there.

The hit must still:

1. Load the live cell. Not the IR snapshot.
2. Compare it, as an unsigned slot, against the receiver's current hash count. A rehash can shrink the table; an out-of-range slot is a miss, not a load.
3. Compare the key word and the key tag at that node. A matching key with a nil value is an empty node, not a hit.
4. On success, load the value word and value tag.
5. On failure, jump to the one cold leaf. That leaf may walk, consult the metatable, and store the learned slot back to the same cell.

Do not train the receiver's slot on a metatable hit. [table.h](machine/cpp/machine/cpu/table.h) already states that an unresolved lookup must not train the receiver. Keep that.

`emitReusedFieldAddress` may keep a masked header or node address in the existing field temporary only along the straight-line chain [field_addresses.cpp](machine/cpp/machine/cpu/jit/ir/field_addresses.cpp) already selects. It must still confirm the live prediction cell before use. Do not extend reuse across a call, a global write, or a different receiver.

### 4. Canonical pointers

A table, string, or closure payload that has entered a register is a canonical main-RAM offset: already masked, already aligned to the record rule. Producers mask once. Consumers of an admitted pointer use `ram + offset + imm12` and do not call `emitRamMask` again.

`emitRamMask` stays for a fresh guest address (a memory operand, a pointer just loaded from an untrusted word, a constant pool load that is not a record). Do not delete the helper. Delete the repeated calls on the admitted field and value path.

### 5. Data stores are not code watches

A store of a table node or an array slot does not run the code-word write-watch. Code watches remain on guest memory operations that can overlap decoded words (`LOAD_MEM` / `STORE_MEM` and the word-store opcodes). Those may use one "group is clean" load and compare, with the exact mask test only on the side exit. Do not put the shift, code-word load, and variable shift on the fall-through path.

History is not a code watch. [machine/cpp/machine/runtime/history/ram_history.cpp](machine/cpp/machine/runtime/history/ram_history.cpp) copies a page at the next checkpoint only when `historyPageDirty` is true. `armHistoryWrites` sets `MAPPED_WATCH_HISTORY_CLEAN` on every group. A store that does not clear that bit leaves the page shared with the previous snapshot. GUI seek then restores the old table. This is load-bearing. Do not delete it.

When the block was compiled with `historyWriteWatches` false, `synchronizeNativeHistoryWrites` already withdraws native code before a later arm. That fall-through has no watch. When the block was compiled with history armed, the data-store fall-through is one page-group load, a test of `MAPPED_WATCH_HISTORY_CLEAN`, and a clear of that bit. It does not side-exit, and it does not load `ramCodeWatchWords`. The first store in the page marks it dirty. A page whose clean bit is already clear skips the store to the group word. The interpreter path is `writeRamRecordWord` / `writeRamRecordByte`, which already call `invalidateWatchedRamRecordWrite` when the group word is non-zero. Do not replace those with a raw `ram[]` store. The JavaScript region uses the same record writes, not a bare `Uint8Array` poke.

`emitRamWordWriteWatch` today side-exits the whole store when the history bit is set ([machine/cpp/machine/cpu/jit/sljit/memory.cpp](machine/cpp/machine/cpu/jit/sljit/memory.cpp)). That is the sequence to replace for table and array value stores, not a sequence to keep.

### 6. Native grants do not run during mark

A native grant is issued only while the collector is outside Mark and Atomic. Marking runs between grants. If a phase change becomes necessary, the run signal ends the grant. Generated stores then do not load the GC phase or the object color.

The interpreter may keep the barrier. The native hit and the native data store do not inline it. A store that must run during mark is a side exit, not a mixed path.

### 7. Grant and register top

A straight-line native block charges its total cycle cost once, at entry or at the block exit, not on every internal edge. [machine/cpp/machine/cpu/jit/sljit/edges.cpp](machine/cpp/machine/cpu/jit/sljit/edges.cpp) still compares the grant on a back-edge and on a real exit (call, return, side exit, unlinked continue). An intra-region fall-through is a jump plus only the register moves the cache actually needs.

`registerTop` is published at a call, return, side exit, fault, and grant exit. A straight-line store inside a grant does not update it. `requiredSlots` is the frame capacity, not the guest-visible top. Do not skip a top update on a path that can reach an open call or a fault without publishing. Do not publish PC or `registerTop` on the integer or field fall-through so that the host can sample mid-grant. Hot resume and a requested pause wait for the display boundary below. They are not a reason to shorten grants or to store the frame on every guest instruction.

`state` and `budget` are not pinned for the whole block. After entry they live in the frame. `words`, `tags`, and `ram` stay pinned. Recompute `fixedSaved`, `savedWords`, and `wordCount` from that set. On Thumb-2 the integer fast path must have enough callee-saved registers that a proved integer value survives the next instruction without a spill. Assert that minimum in the ABI so an SLJIT config change cannot silently return to zero cache registers.

## Target sequences

### Integer ALU

When the numeric plan has proved both operands and the result are `Integer`:

- operands already in cache registers, or one load each from the word array if this is the first use
- one `ADD` / `SUB` / `MUL` / `AND` / `OR` / `EOR` (32-bit)
- result register tagged `Integer` in the cache metadata, not written to the tag array until publish

No `callNumericKernel`, no stack transport, no tag compare. `MOD`, `DIV`, `POW`, an unproved tag, and any metamethod stay a cold call. That call must not be the fall-through. A tag miss reloads from the word and tag arrays on the miss edge. It does not spill the whole cache in order to resume the integer path.

Proved float stays in a VFP register: `VADD` / `VMUL` / `VSUB` and one `VCMP` for the NaN canonicalization that already exists. Do not move those bits through a GPR and back. The A7 pays a pipeline boundary for that `vmov`.

The JavaScript region in [machine/ts/machine/cpu/compiled_block_arithmetic.ts](machine/ts/machine/cpu/compiled_block_arithmetic.ts) uses the same split. A proved integer operation does not test `lt===Integer && rt===Integer` and does not call `Math.fround`. Unproved arithmetic keeps the current dynamic path.

### Field hit

Registers: receiver header address already admitted (masked once), `ram` in `S4`, prediction cell address as a PC-relative or page-base load.

1. `LDR` predicted slot from the live cell.
2. `LDR` hash count from the admitted header. Compare slot against count. Out of range: miss leaf.
3. Address = header storage base + `(slot << 4)`. Storage base comes from the admitted header, not from a fresh masked load of an untrusted word, unless this is the first use of that header.
4. `LDR` key word, `LDRB` key tag. Compare with the constant string id and `ValueTag::String`. Mismatch or nil value tag: miss leaf.
5. `LDR` value word, `LDRB` value tag. Write the destination register. Do not call `emitReceiverSearch`.

`SELF` is that sequence plus the existing copy of the receiver to `A+1`.

`SETFIELD` hit, after the same key check: two stores (value word, value tag) through `ram + offset`. No watch, no barrier, no hash helper. A nil value, a failed key check, or a need to grow the hash is the cold assign leaf (`assignNativeTableField` or its hinted form), which also updates the prediction cell.

The C++ interpreter `GETFIELD` / `SELF` / `SETFIELD` path uses this same 16-byte slot check inline. It must not construct a `TableRecord` and call into a general probe on the hit. The TypeScript compiled region emits the same compares and indexed loads. Do not paste a collision walk into the generated function.

### Field miss

One leaf per region, built from the current search in [table_access.cpp](machine/cpp/machine/cpu/jit/sljit/table_access.cpp), retargeted at the 16-byte stride. It is not inlined at the bytecode site. It charges the single fixed miss cost, not per visited node. It does not train the slot when the value came from a metatable.

## Registers

Unpin `NativeBlockAbi::state` and `NativeBlockAbi::budget` after the entry sequence in [machine/cpp/machine/cpu/jit/sljit/gate.cpp](machine/cpp/machine/cpu/jit/sljit/gate.cpp). Every later use loads them from the frame. Keep `words`, `tags`, and `ram` pinned.

Update `reserveScratch` so the integer fast path and the field hit do not reserve `R0`–`R3` across the sequence unless that sequence actually needs a scratch. A hit that fits in the pinned bases plus two temporaries must not spill a live guest value.

Do not unpin `ram` to buy a value register. Do not add a sixth pinned register.

## Interpreters

The native sequence is not a separate machine. The C++ interpreter and the TypeScript interpreter execute the same hit, the same miss cost, and the same node layout. A guest that has not been admitted to a native grant, and every instruction the grant side-exits, must not fall back to the old walk.

The interpreter cannot match the native instruction count. It still has a dispatch loop, a register file, and no proved-type cache across opcodes. Do not invent an interpreter IR, a second slot cache, or a host pointer in `tableCacheSlot()` to close that gap. The win is that a trained own hit no longer calls a probe, no longer multiplies by a runtime stride, and no longer accounts per-node cycles.

### What the contract already fixes in both interpreters

- `readOwnStringField` and `getStringKeyCached` today use the prediction only when `hashSlots() <= TABLE_STRING_HIT_BASE_NODES` (64). A trained slot in a larger table always falls into `findStringField` / `scanStringNodes`, then charges the walked links. After contract 1 that gate is gone. Any in-range live slot is the hit, at any table size.
- `hashNodeStride` is loaded or recomputed on every node touch, including the hit (`predictedString`, `hashSlotWord`, `hashSlotTag`). After contract 2 every one of those sites is `base + (slot << 4) + field`. Delete the function. A miss walk, a GC scan, `forEachEntry`, and length's integer-key probe use the same shift. One stride in the I-cache, no narrow/wide branch on the A7.
- `CYCLES_ADD(links)` in the C++ `GETFIELD` label, and `instructionBudgetRemaining -= resolveStringIndexCached(...)` in the TypeScript label, exist because the helper returns a variable link count. An own hit returns zero links and then still pays the call. After contract 1 the dispatch label charges nothing beyond the opcode base the dispatcher already took. The miss helper returns the one fixed miss cost, not a visited-node count.
- `TABLE_INDEX_VISIT_CYCLES` on `result.extraVisits` is the same variable cost. A metatable miss pays the fixed miss cost once inside the helper. The label does not multiply depth by 8.

Keep the shared prediction cell. The C++ label already aliases it with `TABLE_CACHE_SLOT()` (`decoded->tableCacheSlot()`). The TypeScript label already reads `page.tableCacheSlots[pageOffset]`. Both update that cell only when the value came from the receiver's own node. Do not train it from a metatable hit. That rule is already in `readOwnStringField` and in the TypeScript comment on inherited visits. Preserve it when the helpers are split.

### C++ interpreter

Owner: [machine/cpp/machine/cpu/cpu_dispatch.inl](machine/cpp/machine/cpu/cpu_dispatch.inl), labels `GETFIELD` / `SELF` / `SETFIELD`. The computed goto stays. Do not move these labels into a called function to share them with native code. On the A7 that call is the cost this change removes.

Own hit, inline in the label, same steps as the native sequence:

1. Receiver tag is `Table`. Otherwise the existing fault path.
2. Load the live prediction. Compare it, unsigned, with the header hash count. Out of range is not a hit.
3. Address the node as `hashStorage + (slot << 4)`. Mask the storage address once when it is loaded from the header. Do not construct a `TableRecord` and do not call `hashBody` on this path. `hashBody` selects a stride, remasks, and returns a view the compiler will not keep in registers across the later call.
4. Compare key word and key tag with the constant string id and `ValueTag::String`. A nil value tag is an empty node, not a hit.
5. `SET_REGISTER_FAST` the value word and tag. Do not call `readOwnStringField`, `getStringKeyCached`, or `findStringField`. Do not touch `links`.

`SELF` keeps the existing copy of the receiver to `A+1` before the lookup.

`SETFIELD` own hit is the same key check, then the value word and value tag stores. No write-watch. The interpreter still runs the GC barrier only when a grant is not active and the collector is in Mark or Atomic. Do not call `storePredictedStringKey` or `tryAssignCachedStringField` on a key that already matched. Those helpers re-read the node and, on the instrumented path, always take the slow assign when the inline store would have succeeded. A failed check, a nil write, or a grow stays the existing assign path, which may allocate and must still publish the scalar frontier before guest code.

Miss: one call, `resolveMissingStringIndex` or its replacement, retargeted at the 16-byte node. It charges the fixed miss cost. It does not add `extraVisits * TABLE_INDEX_VISIT_CYCLES` in the label. It does not write the prediction when the value came from a metatable.

`GETT` / `SETT` integer array hits already skip the hash. Leave that shape. Do not route them through the string prediction cell.

ALU: `valueAdd` and the other numeric helpers in [machine/cpp/machine/cpu/value_arithmetic.h](machine/cpp/machine/cpu/value_arithmetic.h) are already inline tag tests. Do not replace them with `callNumericKernel`, and do not add a parallel integer opcode. The interpreter has no proof that the next `ADD` is integer, so the tag test stays in the label. `SET_REGISTER_FAST` still updates `registerTop` when the result can be observed by a following open call that has not published top. Do not remove it so the label looks shorter.

### TypeScript interpreter

Owner: the `switch` in [machine/ts/machine/cpu/cpu.ts](machine/ts/machine/cpu/cpu.ts). It remains the cold implementation. The warm path for an admitted region is still the JavaScript region. Both must use the new hit. A region that side-exits into this switch must not pay the old probe.

`case GETFIELD` / `SELF` today always calls `resolveTableFieldIndexCached`, which always calls `resolveStringIndexCached`, which always calls `getStringKeyCached`. That last function re-reads the hash size, rejects the prediction above 64 nodes, and on a miss scans and returns a link count that the caller subtracts from `instructionBudgetRemaining`. That is a call chain and a budget update on the hit.

Own hit, inline in the case, before any of those calls:

1. Tag check, then load `page.tableCacheSlots[pageOffset]` and the header hash count.
2. Node address `hashAddress + (slot << 4)`. `hashSlotWord` / `hashSlotTag` must not call `hashNodeStride`. After the layout change those helpers are a shift plus a constant field offset, or the case uses the offsets directly. Do not multiply.
3. Key word, key tag, nil value check, then `setRegisterValueFast` / the existing register write. `SELF` keeps `copySlot` and `bumpRegisterTop`.
4. No budget subtract on this path. The opcode base was already charged by the dispatcher.

Miss falls through to `resolveStringIndexCached` with prediction `-1` (the inline check already failed). That helper returns the fixed miss cost, subtracted once. Do not also charge `extraVisits * TABLE_INDEX_VISIT_CYCLES` for the same exit.

`SETFIELD` today calls `storePredictedStringKey` and, on failure, `resolveAssignment` plus `assignScheduled` / `storeStringKey`. The predicted store already refuses a nil value and a mismatched key. Keep that refusal, but implement it as the inline key check plus two record writes, not as a method that re-derives the stride. The assign path remains the miss.

`loadPredictedStringKey` in [machine/ts/machine/cpu/table.ts](machine/ts/machine/cpu/table.ts) currently replaces a large-table prediction with the home slot (`predicted = hash & (hash - 1)`). That is the 64-node gate in another form. Delete it. A large table uses the live slot or it misses. Do not probe the home slot from the fast path.

ALU: `valueAdd` in [machine/ts/machine/cpu/value_arithmetic.ts](machine/ts/machine/cpu/value_arithmetic.ts) already splits integer and float. The switch may keep calling it. Do not add a numeric kernel, and do not special-case the interpreter with a second arithmetic implementation that can drift from native. Integer bitwise already uses `integerOperand` and `setRegisterIntegerFast`. Leave that.

The JavaScript region is not this interpreter, but it must not be left on the old helper. [machine/ts/machine/cpu/compiled_block_table.ts](machine/ts/machine/cpu/compiled_block_table.ts) and [machine/ts/machine/cpu/compiled_region.ts](machine/ts/machine/cpu/compiled_region.ts) emit the same inline compares and `slot << 4` loads. Residents cover the hot slots so a hit does not call `r.t(n)` / `r.p(n)`. A miss calls the same leaf the interpreter calls, not a copied `scanStringNodes` inside `new Function`.

### Shared miss helper

One miss implementation per language, used by the interpreter label and by the native leaf. It walks 16-byte nodes, charges the fixed cost, and trains the prediction only for an own hit. Do not keep `readOwnStringField` as a second hit implementation "for the interpreter". After the label is inline, that function's 64-node special case is dead. Delete it, or reduce it to the miss walk if something cold still needs a full probe. Native code must not call it on the hit.

## Order

One change, not a stack of temporary formats.

1. Change the node layout and every allocator, scanner, and test that knows 12-byte nodes. Both languages. Delete the dual stride.
2. Change the cycle contract and delete the old constants. Rewrite the tests that count visits, home surcharges, and per-node link cycles.
3. Lower the native hit and the miss leaf against that layout. In the same change, inline the same hit in the C++ dispatch labels and the TypeScript `switch`, and point the JS region at it. Delete `readOwnStringField`'s 64-node special case and `loadPredictedStringKey`'s home-slot replacement. One miss helper per language.
4. Stop remasking admitted pointers. Restrict write-watch to guest memory operations that can overlap code. Issue native grants only outside mark.
5. Unpin `state` and `budget`. Split proved integer and float ALU away from `callNumericKernel`. Charge straight-line blocks once.

If a prerequisite for a step is missing, stop and report it. Do not invent a parallel path that preserves the old model.

## Acceptance

Measured on a Thumb-2 SLJIT build, not only on x86-64:

- A proved integer `ADD` in a straight-line block is a handful of ALU instructions. It contains no `bl` / `blx` and no tag load.
- An own `GETFIELD` hit is a handful of `LDR` / `CMP` instructions. It does not call `emitReceiverSearch`, does not multiply by 12, and does not branch on node width.
- A `SETFIELD` hit does not call the code-word write-watch or the GC barrier helper. A block compiled with history armed still clears `MAPPED_WATCH_HISTORY_CLEAN` on the written page. A block compiled with history disarmed does not.
- A straight-line edge inside a region does not subtract and compare the grant.
- C++ and TypeScript agree on node size 16, on the flat hit cost, and on the fixed miss cost.
- The C++ `GETFIELD` label and the TypeScript `GETFIELD` case, on a trained in-range own hit, do not call `readOwnStringField`, `getStringKeyCached`, `resolveStringIndexCached`, or `findStringField` / `scanStringNodes`. They do not multiply a node index, and they do not subtract a link count from the budget.
- A trained own hit in a table larger than 64 nodes has the same interpreter result and the same cycle cost as a hit in a small table. A metatable miss does not update `tableCacheSlot()`.
- Existing native table, grant, and conformance tests pass after they have been rewritten to the new costs. A memory-limit failure from the repository test runner is a failure. Run tests only through `npm test -- <files>`, `npm run test:*`, or `npm run test:exec -- <command>`.

## Checked against the current code

These are findings, not a checklist for the next agent. Do not reopen them unless the cited code has changed.

### Assumptions that are allowed

- Hardware layout and guest-visible cycle costs may change. Lua results may not. That includes node size, the flat hit cost, and the fixed miss cost.
- A recording made before this change is not replay-compatible. Checkpoints and seek grants are measured in cycles ([machine/cpp/machine/runtime/history/history.h](machine/cpp/machine/runtime/history/history.h) `advanceSeek`, `checkpointIntervalCycles`). New recordings are compatible only if C++ and TypeScript charge the same new costs. Do not add a second cost mode to keep old journals bit-identical.
- `tableCacheSlot()` is host state on the decoded page, not a guest RAM word. Rewind restores RAM pages and does not clear those cells. The key compare on the hit is what makes a stale slot safe. A host pointer in that cell would dangle across restore. That is why the cell stays a slot index.
- Native code is withdrawn when history arms or disarms (`CPU::synchronizeNativeHistoryWrites`). A block compiled for one arming is not entered under the other. The history bit test belongs only in blocks compiled while armed.

### Rewind and GUI replay

RAM history is a page map, not a per-word log. `RamHistory::capture` shares a page with the previous checkpoint when `historyPageDirty` is false. `restore` copies a page when the map id differs or the page is dirty. Seek replays input from `InputJournal` (`HistoryMode::Replaying`) until `targetTick`, then reviews. Skipping the history bit on a table store drops those stores from the next checkpoint. Contract 5 is the fix. Do not also log every word.

Replay does not depend on the prediction cell. After restore, the next hit rechecks count and key. A miss retrains the cell. Do not flush every `tableCacheSlot` on seek. Do not skip the recheck either.

`onWillEndReview` reconciles host bookmarks before the reviewed heap is replaced. It does not read table nodes. No change there.

### Hot resume waits for vblank

Hot resume is a host operation. It must not add a check, a PC store, or a `registerTop` store to the integer or field fall-through, and it must not force a grant to end early so the UI can install an image.

[machine/ts/machine/runtime/runtime.ts](machine/ts/machine/runtime/runtime.ts) `admitExternalCpuMutation` is already false while a CPU slice is active. That is necessary and not sufficient. A slice gap mid-frame is the wrong install point: the beam, the input sample, and `init` would observe a half-drawn field. The admit point is the vblank edge that already completes the tick.

[machine/ts/machine/runtime/vblank.ts](machine/ts/machine/runtime/vblank.ts) `enterVblank` presents the frame, samples input, raises `IRQ_VBLANK`, and sets `tickCompleted`. Hot resume waits until that edge has been handled and `admitExternalCpuMutation` is true. It does not poll slice gaps. If the machine is paused between frames, that wait is already satisfied. If it is inside a frame, the request stays pending until the next vblank. Do not drain the cycle budget to zero from the IDE to make admission succeed sooner.

At that boundary the grant has exited, so frame PC and `registerTop` are the published resume state. `admitHotResume` keeps reading frame depth, function address, exception frames, and completion latches from that state. Replacing the image still rebuilds decoded pages. Prediction cells start untrained. Do not persist `tableCacheSlot` across the install.

A fault or exception is not deferred to vblank. Those already leave the grant through a side exit.

### Console stack traces stay on the exception path

The guest console does not sample the native cache. A Lua fault, `error`, or other exception enters the system handler through `enterException`, which stores `m_currentInstructionPc` as both `COP0_EPC` and the interrupted frame's PC ([machine/cpp/machine/cpu/cpu.cpp](machine/cpp/machine/cpu/cpu.cpp)). Caller frames already carry `callSitePc` from the call that entered them. The handler walks those published words. It never reads a native register.

That walk keeps working without a PC store on the hit or the integer fall-through:

- A fault or explicit error is a side exit. `dispatchNativeExit` sets `m_currentInstructionPc` from that exit's `currentPc` before the interpreter raises. The console line is the faulting opcode, not the block entry. This is cold.
- A call or return already publishes the call-site PC, because it leaves the grant. The frames under the faulting one stay accurate.
- An IRQ is taken at a slice or grant boundary, not inside an ALU or a field hit. The console frame for that interrupt is the resume PC. That is the real next guest instruction. Do not poll IRQ, and do not store PC, on the fall-through to make the interrupt land on the instruction that was in a register.

Do not add a console traceback helper that runs inside the grant. If the handler needs a line, it reads EPC after the exit. The same exit serves the IDE fault overlay. A UI pause that is not a fault still waits for vblank, as below. The console path does not.

### Stack traces are sampled, not traced

[ide/runtime/stack_trace.ts](ide/runtime/stack_trace.ts) reads published frame words. It does not read native cache registers. Do not keep those words current on every guest instruction so a pause can be precise to the ALU that was in flight.

Two different traces:

- A fault, exception, or failed opcode publishes the guest PC of that opcode on the side exit, then the stack reader runs. `lastPc` stays the last completed instruction. The exit contract in [machine/cpp/machine/cpu/jit/exit_contract.h](machine/cpp/machine/cpu/jit/exit_contract.h) already has a per-exit PC. A fault on a later instruction must not report the block entry. This path is cold.
- A pause, a breakpoint requested from the UI, or a stack sample while the machine is running waits for the same vblank boundary as hot resume. The trace shows where execution will resume, which is a real guest PC at a grant exit, including the call-site PCs of callers. It is not a sample of a register-cached instruction that had not yet stored its PC. Locals are read from the published register file at that PC. Do not flush the native cache on every instruction to make a mid-grant sample possible.

Do not add an instruction observer, a PC write, or a stack walk to the hit or the integer fall-through. An inline site that faults still uses the fault path above. An inline site that does not fault is invisible until the next boundary, and that is accepted.

### What is not a problem

- Input replay (`replaySample`, `replayLine`) does not read table layout or cycle counts. The cycle change does not corrupt the journal format. It only changes how far a cycle grant runs.
- Stack traces do not walk hash nodes. The 16-byte layout does not change them.
- Hot resume does not call `readOwnStringField`. Inlining the interpreter hit does not change admission.

## Do not reintroduce

- A 12-byte node "for small tables", or a runtime stride load on the hit path.
- A host pointer in `tableCacheSlot()`.
- Treating a nil predicted slot as a successful nil result when a metatable exists.
- Training the prediction on a metatable result.
- Inlining the collision walk at every field opcode to avoid a leaf.
- Per-node cycle accounting on the native hit.
- Pinning `budget` or `state` again so the edge code is shorter to write.
- A JS copy of the hash walk inside `new Function`.
- The 64-node prediction gate, or replacing a large-table prediction with the home slot, in either interpreter.
- An interpreter-only hit helper that still walks while native uses the inline slot check.
- A PC or `registerTop` store on the integer or field fall-through so hot resume or a stack sample can interrupt mid-grant.
- Draining the frame budget, or admitting hot resume at an arbitrary slice gap, instead of waiting for vblank.
