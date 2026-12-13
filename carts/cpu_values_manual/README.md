# CPU powers, text, keys and metatables

Computes powers with signed-zero, infinity, NaN and subnormal results, the
default Number-to-text conversion of 18 values, Table lengths and keys (zero,
NaN, references, nil deletion), and metatable `__index` lookups. It prints 18
`CPU format` lines and two `CPU values:` lines.

Manual: [Example: zero signs and inherited fields](../../docs/book1/cpu.md#sec-cpu-worked-values-signed-zero-and-inherited-fields)

Guest test: `tests/carts/cpu_values_manual/cpu_values_manual_assert.lua`;
timeline: `tests/carts/cpu_values_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
