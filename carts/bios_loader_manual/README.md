# BIOS runtime compilation

Compiles Lua at run time with `load`, `lua_compiler.compile_syntax` and
`lua_compiler.syntax_factory`: source strings with an environment table,
external bindings, an escaping child function, load modes, result counts and
syntax trees built by the factory. It prints 13 `Load ...` diagnostic lines.

Manual: [BIOS runtime compilation](../../docs/book1/bios-loader.md#sec-bios-loader)

`results.lua` keeps closures, environments and error values in an exported
table besides its typed BSS, so it must not be declared `module<const>`.

Timeline: `tests/carts/bios_loader_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
