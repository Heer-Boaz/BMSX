# R2 compiler/frontend

Status: component checkpoint, not integrated. Base `c1ee58626`.

## Implemented

- Recursive `array<T>` source types and literal/default/fill constructors, including
  adjacent generic closes and assignment (`array<array<i32>>=...`).
- Canonical array descriptors using qualified element names and exact imported
  descriptor reuse; nullable/element metadata closure follows the same contract.
- Typed reads/writes, one unsigned bounds predicate, `#array`, readonly `.length`,
  exact TypeId unboxing, fixed scalar encodings and explicit dynamic boundaries.
- Inline struct elements are flattened/copyable only inside managed storage.
  Every scalar/reference leaf is evaluated before constructor reserve; array
  element field stores retain and barrier their true array owner.
- All private initialization is emitted as direct word stores/no-poll loops,
  including deterministic padding. Empty-struct stride zero has no extent loop.
- Records and arrays use the sole `kernel/managed_object` reserve/publication/
  barrier owner. Record callers pass length zero. Result/root/value facts admit
  Array14, including optimized Table overwrite barriers.

## Current validation

- `npm test -- tests/machine/managed_array_sources.test.ts`: 30/30 passed.
- `npm run test:exec -- npx tsc --build ./toolchain/ts/lua`: exit 0.
- Full `compile:toolchain` before image integration: three expected unresolved
  old STOCK_RECORD symbols in image-owner `system.ts`, no compiler diagnostics.
  The image component already owns their change to STOCK_MANAGED symbols.
- All commands used the unchanged bounded npm runner and actual cgroup wrapper
  from the benchmark README. Initial test launch failed because this new worktree
  had no dependency symlink; it was added and the same test passed afterward.

Runtime/GC/native/browser/product and performance gates remain open at this
checkpoint. No execution or integration pass is claimed by this component yet.
