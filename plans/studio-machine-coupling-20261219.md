# Studio and the TS machine: coupling inventory (2026-12-19)

Question (phase 8): which behaviour-neutral change to the TS emulator would
force a change in Studio? Measured over Studio's production code (`ide/`
without tests): 81 of 976 files import `machine/ts/machine/**`.

BMSX's CPU is a Lua machine in hardware: tables, strings, closures, frames,
threads and tagged slots live in guest RAM and are CPU-architectural, as the
Lua C API is to PUC Lua. That decides most of the categories below.

## Categories

| Category | What Studio uses | Verdict |
|---|---|---|
| Spec | `spec/blua32` (ValueTag, valuePayload), `spec/bmsx`, `spec/gx` | Legitimate |
| Machine control (the host contract) | `Runtime`, `frameScheduler` (lastTickSequence, runCyclesToNextLogicalTick, clearQueuedTime), `scheduler.nowCycles`, `history` (rewind), save-state capture/apply/codec, execution hook, instruction observer, GX GPU/GTE observers | Legitimate: what every host uses |
| Architectural guest objects | value helpers (isNil, asInteger, valueInteger, valueString ...), table operations (get, set, getInteger, getStringKey, length, next, metafield: 100+ uses), string interning (intern, find, toString), frame and thread readers (readFrameRegister, readFramePc, readThreadStatus ...), CP0 words (cause, EPC, bad address) | Legitimate in substance; reached through implementation objects: `cpu.gc.tables`, `cpu.stringPool`. A behaviour-neutral move of table operations out of `GcHeap`, or a different interning structure, breaks ~20 Studio files |
| Implementation internals | GC record lifetimes (`observedRecordLifetime`, `retireObservedRecordLifetimes`), `GcHeap` as a type in observations, `forEachStoredEntry`, `TABLE_INDEX_CHAIN_LIMIT`, `protoSizeBc`, `MAX_CPU_SLICE_CYCLES`, `CpuExecutionResult`, `scheduler.isCpuSliceActive` / `acceptedCpuCycles`, `admitExternalCpuMutation`, `requirePublishedState`, `releaseLocalRoots`, `executionAddressSpace.resolveSystemDomain`, GX command-buffer capacities and views, `MAPPED_BUS_MASTER_DMA` | Unwanted: the real coupling |
| Utilities | `machine/ts/common` (rect 217, clamp 55, scratchbuffer 25, ...) | Placement: not emulator code |

## Where the real coupling sits

The internals are used in about ten files, nearly all in `ide/runtime/`:
`suspended_guest`, `guest_advance`, `guest_call`, `inspection`,
`gte_history`, `gpu_history`, `fault_state`, `record_lifetimes`,
`value_snapshot`, and the two `ide/testing/observations`. The rest of
Studio (actor lab, behaviour lens, scene editor ...) uses machine control and
the architectural guest-object operations. `ide/runtime` is in effect
Studio's in-process debug agent: the seam already exists as a folder, not as
an interface.

## Not decided

- Whether the architectural guest-object operations get a CPU-owned home
  (instead of `cpu.gc.tables` / `cpu.stringPool`); no new interface layer.
- Per internal in the table above: does the machine own a public operation
  for it, or does Studio stop needing it.
- Where `machine/ts/common` utilities belong.
