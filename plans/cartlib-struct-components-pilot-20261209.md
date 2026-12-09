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

## Useful by-products, not kept

- `velocity_system` can call Object2D's shared `write_world_origin2`
  instead of each component caching `_write_world_origin`. The same applies
  to `screen_boundary_component` and `prohibit_leaving_screen_component`.
  This change is independent of structs.
- The cart lint rule `self_property_local_alias_pattern` flags any
  self-derived name containing `state`. A struct handle field must not be
  called `state`.
