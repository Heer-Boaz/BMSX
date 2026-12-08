# Protected calls and coroutines

Uses `error`, `pcall`, `xpcall` and the `coroutine` library: caught error
values, an error handler and its failure, values passed through yield and
resume, closing failed and suspended coroutines, and `coroutine.wrap`. It
prints 17 diagnostic lines.

Manual: [Protected calls and coroutines](../../docs/book1/coroutines.md#sec-coroutines-programming-examples)

Timeline: `tests/carts/coroutines_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
