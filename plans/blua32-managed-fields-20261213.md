# BLua32: managed fields and the cost of a match

## What actually changed

In 644a400da the compiled FSM definition owns timeline instructions and
completion actions. Playback still belongs to the actor. The existing
completion context identifies the active state; only a target path needs
actor-specific options. History and inactive flags have shared defaults.
This follows the separation between a [state machine and its playback in
Godot](https://github.com/godotengine/godot/blob/master/scene/animation/animation_node_state_machine.h).
No change to the allocator, table layout, collection policy or RAM size.

The TS headless probe used a captured `cart/intcup94` 2026 debug cartridge
(SHA-256 prefix `aea2effa93a78049eef632c6`, BIOS `454469a6c303e163f263122e`).
Recompile its guest test dependency closure with only `cartlib/fsm/fsm.lua`
changed. Load `tests/football_world`, then create each scene through
`require('tests/field_entry').players(cup.new(0x13, 0, 0), 6, 1, 3, 0)`.
These are constructed matches, not concurrently simulated full games.
The branch has its own machine changes; this is not a master build of 2026.

| Guest heap, bytes | Before | After |
|---|---:|---:|
| Before first match, after collection | 536,312 | 539,904 |
| One match | 1,342,824 | 950,144 |
| Two matches | 2,133,768 | 1,343,504 |
| Three matches | 2,929,960 | 1,742,104 |
| Increment from one to two | 790,944 | 393,360 |
| Of that: 714 state nodes | 311,360 | 125,600 |
| Of that: 644 binding lists and 644 bindings | 210,848 | 0 |
| Live tables added | 2,950 | 1,662 |
| After disposing all three, then eight serial create/dispose cycles | 545,536 | 549,632 |

Use allocator occupied bytes after collection, including actual physical
array/hash blocks and allocation headers, not host heap or cumulative churn.
To find the limit, drop the local handles **without disposing** the scenes:
the world still retains them. With 3,571,712 bytes of guest heap, construction
failed on match 4 before and 8 after, both with forced collections between
matches and under normal GC. Disposing scenes still matters.

The two-owner playback test covers independent target resolution and replacing
one live machine's completion action. The 2026 contact and special cases
passed (12 + 5). Native software-rendered Pietious and Nemesis S runs each
matched all 3,599 captured frame hashes over 3,600 input steps against the
previous O3 builds. This says nothing about Mini wall time.

## Missing contract, not implemented

The [scalar component pilot](cartlib-struct-components-pilot-20261209.md)
would not address this case. After the change, **684** additional nodes
occupying **105,416 bytes** have just `definition`, `target`, `parent` and
`root`. All 2,736 edges resolve to heap tables in this snapshot. Four
ordinary tagged Values per node would take 21,888 payload bytes; four
statically known 32-bit table references would take 10,944. Neither includes
object headers, layout, allocation overhead, or later state changes. Most
of the opportunity is eliminating repeated keys and hash nodes, not removing
tags. A snapshot is not proof of a closed set of fields: state entry,
callbacks and live definition replacement can add data.

* `StructTypes` describes raw layouts. `bss`, `data` and `rodata` own
  static storage. A local `: *T` gives the compiler a view of an address,
  not ownership of its lifetime. Keep this model for device packets, rays
  and ROM data. Neither `word` nor `addr` keeps a referent alive. Ordinary
  memory writes, including DMA, don't run object write barriers.
* Both `machine/{ts,cpp}/machine/cpu/heap/gc_heap` implementations trace
  tagged values and have explicit object traversal, barriers and sweep.
  Their internal buffer is a leaf, just as LuaJIT's `lj_gc.c:gc_mark`
  doesn't traverse the payload allocated in `lj_cdata.c`. Neither is
  suitable for a graph of actors, parents, children and callbacks.
* For **closed managed records**, a shared compiler layout should describe
  size, field offsets and which slots contain strong references. A known
  heap kind can use a payload word only when its identity and nullability
  are unambiguous. A field that can hold arbitrary Lua values needs a
  complete Value, including its tag. In particular a Lua table can also
  be a ROM table. See V8's [Wasm field layout](https://github.com/v8/v8/blob/main/src/wasm/struct-types.h)
  and [WasmStruct::BodyDescriptor](https://github.com/v8/v8/blob/main/src/objects/objects-body-descriptors-inl.h)
  for separating field offsets from tracing. No raw aliases into managed
  fields, static pool reservations or cart-maintained roots.
* For **open Lua tables**, compare a shared key layout plus compact tagged
  slots first. An annotation alone does not close a table. Preserve normal
  indexing, method lookup, metatables, absence vs nil, raw access, identity,
  iteration and changes of shape. Don't require type declarations for facts
  the compiler already knows, or substitute a closed record for an open
  table based on one run.

Before choosing syntax or opcodes, compare the cost of these representations
on the same matches **after** real state transitions. Count layout storage,
instance bytes, constructor work, access cost and GC work. For a managed
representation, require host and BIOS compiler agreement, TS/C++ parity,
bounded tracing, barriers when a marked owner acquires a new edge, collection
of unreachable cycles, weak-key behavior, save/replay mid-collection and
live replacement. The four-reference case must not need a second table to
own the references.
