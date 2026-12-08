# BLua modules and globals: an ordinary cartridge

The cartridge shows that a module is initialized once, before the entry runs,
that repeated `require` calls share its state, that modules returning `false`
and `nil` are distinct, and how a global differs from a lexical local of the
same name. It prints five `Modules` lines with the observations.

Manual: [Modules](../../docs/book1/blua-programs.md#sec-blua-programs-module-modes-static-imports-and-init)

- `entry.lua`: the entry module, selected by `module<entry>`, not by its name.
- `results.lua`: the typed BSS record that receives the observations.
- `lib/settings.lua`: a `module<const>` with the compile-time `step`.
- `lib/counter.lua`: a stateful module whose `advance` reads a global.
- `lib/false_export.lua`, `lib/nil_export.lua`: modules that return `false`
  and `nil`; the first requires the second.

Guest test: `tests/carts/modules_manual/modules_manual_assert.lua`. Timeline
for the ordinary ROM: `tests/carts/modules_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
