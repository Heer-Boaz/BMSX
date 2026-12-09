# Struct-backed components: pilot result (2026-12-09)

Branch `feature/cartlib-descaffolding-20261209`. Point 4 of the cartlib
de-scaffolding direction. The pilot moved `fixed_point_velocity_component`
words into `struct` RAM (a1766c035) and was reverted in the next commit.
It is blocked on a missing prerequisite.

## Finding

`struct` storage exists only in static sections (`bss`, `data`, `rodata`).
There is no way to allocate a struct at run time with a lifetime the
collector owns. `ValueTag.Buffer` is runtime-internal string-building storage,
not guest-addressable records.

Without that, a struct-backed component needs a fixed pool, and someone has to
choose its size up front. The pilot made each cart do it:

    bss fixed_point_motions: fixed_point_motion[32]
    fixed_point_velocity_component.use_storage(fixed_point_motions, #fixed_point_motions)

That is the wrong contract. The number of live movers is not a semantic
choice the cart makes. It is a consequence of what the game spawns. A
reservation per component class is a mandatory ritual with a guessed number:
it either wastes RAM or fails at run time. A cartlib-chosen capacity has
the same defect. Collider geometry and the GEO workspace differ: those spans
size device-visible staging data that the cart's assets bound.

## How LuaJIT does it

`ffi.new(ct)` allocates a GC object (`GCcdata`, `lj_cdata.c`). The collector
owns its lifetime, frees it when unreachable, and never traverses its payload
(`gc_mark` in `lj_gc.c` blackens cdata directly). So the payload holds scalars
only, and references stay in Lua tables. That split still holds, and the
reference question is answered by it:

- The component table keeps identity and every reference: owner, `id_local`,
  lifecycle, methods, `get_component` and active-view membership.
- Only scalar words would move into a struct record. The table holds that
  record by an ordinary GC value, not by a cart-managed address.

## Prerequisite

Struct-backed components need a GC-owned struct allocation, the BMSX
analogue of `ffi.new`. It needs a heap object kind whose payload the
collector does not scan, a typed handle that `->` field access can use, and
TS and C++ parity in the interpreter and the generated code. That is a
language and runtime change of its own. It must be designed against
`lj_cdata.c`, `lj_gc.c` and the guest-heap layout before any component moves.

## Parked (2026-12-09)

Struct components are parked until the de-scaffolding is finished. At that
point the heap shows which component classes actually fill it, whether that is
ten classes or two. A struct only pays off for number-heavy components
(transform, velocity, movement). A component remains a table for identity and
references, so each struct-backed component becomes two objects. For small
components that costs memory.

Open design question: does the representation belong in source? With
`struct` and `->` the cart author chooses the representation. AGENTS.md
gives that choice to the compiler wherever it can infer it. The design
must at least weigh the alternative: store fixed-shape tables more compactly,
without new syntax. It has not been checked whether that was tried before.

## By-products

- Done separately: the physics components no longer cache
  `_write_world_origin` per instance. They call Object2D's shared
  `spatial_hierarchy.write_world_origin2` through a module upvalue.
- The cart lint rule `self_property_local_alias_pattern` flags any
  self-derived name containing `state`. A struct handle field must not be
  called `state`.
