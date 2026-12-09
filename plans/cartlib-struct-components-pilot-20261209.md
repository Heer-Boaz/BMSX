# Struct-pool components: fixed-point velocity pilot (2026-12-09)

Branch `feature/cartlib-descaffolding-20261209`. Pilot for point 4 of the cartlib
de-scaffolding direction: move a scalar component's state into `struct` RAM and
settle how a struct-backed component keeps its references.

## The reference question, settled

`struct` memory is opaque to the collector, as LuaJIT's cdata is: `gc_mark`
(`third_party/luajit/src/lj_gc.c`, around line 83) blackens strings and cdata
without traversing them, so an FFI struct can never own a Lua reference.
LuaJIT code keeps scalars in cdata and keeps references in Lua tables. BMSX
follows the same split:

- The component **table** stays the identity and the holder of every
  reference: `owner`, `id_local`, lifecycle flags, class metatable (methods),
  `get_component` buckets, active-view membership.
- Only scalar words move into a **RAM slot**. The table holds the slot address
  in `slot` (an integer, nothing for the collector to see).
- References are never stored in slot memory. A slot that needs to name
  another object stores nothing; the component table holds that reference.

A component as a bare slot index (no table) would need `get_component`,
active views, lifecycle hooks and Studio inspection to work on indices. That is
a component-system redesign, not part of this pilot.

## Storage contract

- `cartlib/util/slot_pool.lua` (was `cartlib/collision/geometry_pool.lua`,
  generalized, not duplicated): fixed-size slots in a cart-supplied BSS span,
  stable addresses, free link in a retired slot's first word, error
  `slot pool capacity exceeded` on overflow.
- The cart supplies the span, as it already does for collider geometry and the
  GEO overlap workspace. The capacity is the cart's working-set bound, a real
  choice the compiler cannot make:
  `bss fixed_point_motions: fixed_point_motion[N]` and
  `fixed_point_velocity_component.use_storage(fixed_point_motions, #fixed_point_motions)`
  in each cart's `world_module.lua`.
- Lifetime: the slot is acquired at construction and released in `unbind`, the
  unconditional component teardown (same contract as `collider_2d_component`).
  No cart removes and re-adds a component.

## What moved

- `struct fixed_point_motion { velocity_x, velocity_y, fraction_x, fraction_y,
  committed }`, 20 bytes. `committed` is 1/0 (was the boolean
  `motion_committed`).
- `struct ballistic_motion { motion: fixed_point_motion, acceleration_x,
  acceleration_y }`, 28 bytes, own pool. The fixed-point integration reads both
  classes' `slot` at offset 0.
- `velocity_system.update_fixed_point` reads `component.slot` once and then
  uses direct word loads/stores. It calls `spatial_hierarchy.write_world_origin2`
  (Object2D's `set_global_position`) through a module upvalue, so the
  per-component `_write_world_origin` function reference is gone.
- Carts that only use the words (Nemesis `mijter_foe`, `rook`; Pietious
  `mijterfoe`) keep the slot address in `self.motion` instead of the component.
  Carts that call methods keep the component.

Component table before: 9 World/base fields + 6 motion fields
(`velocity_x/y`, `fraction_x/y`, `motion_committed`, `_write_world_origin`).
After: 9 + `slot`. Whether a table's hash part actually halves depends on
power-of-two sizing and transient attach keys. Measure on master after
merge.

Static RAM: Nemesis 128 × 20 + 16 × 28 = 3008 bytes; Pietious 32 × 20 = 640
bytes. The capacities are estimates. Overflow fails loudly at construction.

## Cart lint interaction

The cart lint rule `self_property_local_alias_pattern` treats any name containing
`state` as FSM state-caching. A typed pointer local is the only way to use `->`,
so slot fields and locals must not contain `state` (hence `slot`).

## Open for the next struct components

- Studio shows component tables generically. Slot words are not visible
  there until an inspector reads `slot` with the struct layout.
- `screen_boundary_component` and `prohibit_leaving_screen_component` still
  cache `_write_world_origin` per instance. Nemesis player missiles repeat
  the Q8.8 integration in table fields.
- Dense iteration of slots (no table hop per member) would need active-view
  membership to be slot-ordered. Not attempted. The table hop is one field
  load per member.
