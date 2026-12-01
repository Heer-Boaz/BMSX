# R2 compiler/frontend

Status: compiler/frontend component implemented; integrated component execution
verified. The overall R2 product and publication gates belong to the integrator.
Base `c1ee58626`; compiler checkpoints `dc8f50088` and `44b78859d`.

## Implemented

- Recursive `array<T>` source types and literal/default/fill constructors, including
  adjacent generic closes and assignment (`array<array<i32>>=...`).
- Canonical array descriptors using qualified element names and exact imported
  descriptor reuse; nullable/element metadata closure follows the same contract.
- Array payload layouts resolve separately from their fixed-width references.
  Finite recursive layouts such as `struct node children:array<node> end` are
  valid; genuine infinite inline struct layouts remain rejected.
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
- The parser retains ordinary comparisons using an identifier named `array`.
  Local `table`/enumeration names retain ordinary shadowing.

## Validation and integration dependencies

The component worktree contains the actual BIOS checkpoints `85339b24f`,
`b9a425757`, `854dff4f6`, `36218de2a` and image checkpoint
`bb62860de351cbade1e984e29fadefb5015f217b`. They are integration dependencies,
not additional compiler-owned changes. No locally invented firmware stand-in
is used by the execution tests.

The final eight-file compiler selection passed **153/153**, exit 0, on source
checkpoint `7743f2370220d6d95bce8879cd6522117f30c96c` (tree
`306115d9215eaa436bf7cbaf0fe0e07842ef0bd5`). Full `compile:toolchain` on the same
checkpoint also exited 0. No failing, skipped or cancelled cases are included
in that count. Exact outputs, source hashes and commands are retained under
`R2/validation/compiler/`, with `validation.json` as the registration.

Earlier intermediate runs are retained separately: 152/152 before the recursive
case, then a 35/35 source/value selection including O0/O3 execution of a live
self-cycle through an inline struct array element. They are superseded by the
final complete 153-case run and are not added to the acceptance count.

The owning execution cases cover:

- Left-to-right literal evaluation, allocating initializer calls, single fill
  evaluation, scalar/reference/Value representations, nullable references,
  nested arrays, empty arrays and the maximum i32-length zero-stride array.
- Inline element copies, self-copy, swaps, record/array payload copies, nested
  field writes and references surviving actual guest collection.
- Base/index/RHS order and the actual array owner remaining rooted while both
  index and RHS allocate/collect; the stored interior offset is not a root.
- Nineteen protected failures per optimization level: zero/negative/high
  indices, i32 extremes, negative extents, overflow-sized scalar/Value/struct
  allocations, mismatched element TypeIds, nil and Table casts. Host assertions
  check each actual false status, string tag and precise error text. Failed
  extent requests publish no new inventory object and leave existing storage
  intact.
- Replacing a managed owner's `data` field with a new longer array. After GC the
  prior alias retains its original extent and contents. Arrays never resize
  in place; no temporary `buffer<T>` facade or u32 contract is activated.
- Record and array constructor preflight at O0/O3. The test removes exactly one
  register of final transitive capacity, observes REGISTER_WINDOW at the first
  instruction with unchanged RAM, restores the normal capacity and completes
  the same program.
- Existing record source, value and exact-unbox regressions under the changed
  shared reserve/publication call contract.

All commands used the unchanged bounded npm runner inside the actual cgroup
wrapper documented by the benchmark README. The first launch on this worktree
failed for missing dependencies; the existing dependency symlink was installed
and the command rerun. Earlier image integration failures were unresolved old
STOCK_RECORD imports and are superseded by the successful integrated build.

## Existing O3 argument-copy deviation

The initial fault fixture exposed an O3 defect in a generic local helper that
forwards `(fn, value)` to the ordinary protected-call entry. With a third typed
`expected:string` parameter, 8/9 incoming expected payloads are wrong; without
that third parameter, 3/9 incoming numeric payloads are wrong. O0 carries the
parameters correctly. The actual error is therefore observable before entering
the protected operation.

Both forms were reduced to **array-free source** and executed on the published
R1 commit `a764ad10daa1904660784e01639d1b2cbd35d811` and this R2 component. They
show exactly the same corruption patterns (apart from relocated immutable
string addresses). The preserved `r2-protected-probe.mts` and
`r2-protected-two.mts` print the incoming/outgoing words; the four corresponding
reference/candidate logs are evidence of an existing failure, **not passing
tests**. Reproduce from a checkout using the bounded `npm run test:exec -- node
--import tsx <probe> <absolute-checkout>` command, with that checkout as cwd.

The R2 fault gate uses separate direct protected calls, matching the existing
record-unbox fixture, and retains every failure oracle. No compiler workaround
or alternative runtime path was added. Mandatory signature/ABI redesign remains
L1; this deviation is recorded for the integrator rather than counted as an R2
success.

Native/browser/save/replay, product consumer/oracle and performance evidence is
reported by the corresponding component owners and the integrator.
