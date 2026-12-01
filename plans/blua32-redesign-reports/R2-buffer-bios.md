# R2 Buffer: guest unsigned words and admission

## Contract and ownership

The Buffer prerequisite activates managed TypeRef kind 3 as a four-byte,
four-aligned, non-nullable scalar with no GC edge. The guest descriptor validator
accepts it in records, inline structs and arrays and requires the canonical
`array<u32>` spelling. The existing record representation admits `buffer<u32>`
with `data:array<u32>` and `length:u32`; only `data` contributes an Array edge.

Raw BIOS `*u32` views retain their existing word codec. In particular, negative
hash-chain sentinels, signed allocator differences and explicit unsigned word
comparisons are unchanged. Language `u32` facts belong to the typed compiler.
They do not introduce a dynamic Value tag or permit unsigned words to escape
through the ordinary Value convention. Numeric conversions at that boundary
are explicit and checked.

Unsigned division is physically exported from its existing owner,
`kernel/word_arithmetic:internal.divide_word`. The `STOCK_UNSIGNED_DIVIDE`
binding points directly there; there is no forwarding function or second
division implementation. `kernel/word_unsigned` owns unsigned remainder and
the two binary32 conversions. Every entry receives and returns raw words and
has exactly one result. These helpers allocate no objects and borrow no GC
roots.

- Division and remainder retain all 32 input bits and use the existing hardware
  divide-by-zero exception for a zero divisor.
- Unsigned-to-binary32 conversion uses a sticky-bit half followed by exact
  scaling for high-bit words. This produces nearest-even rounding without the
  double-rounding error of separately converting the low 31 bits.
- Binary32-to-unsigned conversion accepts only finite integral values in
  `0..4294967295`. Both zero signs produce zero. Negative nonzero values,
  fractions, infinities, NaNs and `2^32` fail with `INVALID_ARGUMENT` through the
  ordinary protected boundary.

## Validation completed

Command, through the repository memory-limit runner:

```sh
npm test -- tests/machine/bios_word_unsigned.test.ts tests/conformance/heap_allocator/managed_array_admission.test.ts
```

The actual 8 GiB cgroup was exposed using the documented user/mount/cgroup
namespace route. No memory limit was raised. The final candidate included the
Buffer compiler checkpoint `24a6ee901`, image checkpoint `60cacbdc8`, numeric
entry registrations `7541f8437` and direct division binding `28b830fd2`.

Result: **76 tests passed, zero failed, exit code 0** (20.377 seconds). Both O0
and O3 ran. The numeric gate checks 634 unsigned operand pairs for quotient and
remainder against exact BigInt results, integer rounding boundaries and
nearest-even midpoints through exponent 31, checked float conversion, and
eight real divide-by-zero exception entries at each optimization level.

A second identical run archived stdout/stderr directly to
`R2/validation/buffer-bios/unsigned-admission-76.log`: again 76/76 passed,
exit code 0, in 18.895 seconds. The first run's timing and this archived run's
timing are separate observations.

The guest image gate admits actual serialized U32 scalar, Buffer and mixed
inline/reference metadata. It rejects nullable U32, nominal scalar detail,
invented scalar GC edges, incorrect Buffer layout or edge kind, and all prior
array contract corruptions. Every admission attempt finishes with zero net
physical bytes, logical bytes and inventory objects.

## ABI investigation retained

The initial helper at checkpoint `f703bc9b4` forwarded an open result tuple with
`return arithmetic.internal.divide_word(left, right)`, despite its exported
one-word firmware contract. The first owning run observed `12` instead of `0`
for `divide(0, 1)` at O0. O3 completed the valid numerical probes. Binding the
callee result to one local and returning that local made both O0 and O3 pass
the complete numeric gate, proving the difference was the open result
forwarding boundary rather than unsigned division arithmetic.

A direct cross-module table re-export was also checked. The current const
module contract rejects it before code generation: the export is not a
compile-time constant or static symbol (`const_module_exports.ts:175`). The
final implementation therefore binds the firmware symbol directly to the
existing division function in its owning module. No wrapper or const-module
exception was retained. General open-result forwarding is not claimed to have
been repaired by this change.

The minimized comparison is retained under `R2/validation/buffer-bios/`:

1. Create a detached worktree at `462dc74ac` (the original helper plus its
   physical entry registration), with the ordinary workspace dependencies.
2. Copy `forwarding-repro.test.ts.txt` into
   `tests/machine/forwarding-repro.test.ts` in that historical worktree.
3. Run `npm test -- tests/machine/forwarding-repro.test.ts` through the repository
   memory-limit route. `forwarding-open.log` records O0 returning `12` for
   `0/1`, O3 passing, and exit code 1 (the expected reproduction).
4. Apply `forwarding-single-result.patch` to that historical worktree and run
   the identical command. `forwarding-single-result.log` records both tests
   passing with exit code 0. No other historical source change was made.

The probe waits for ordinary startup to finish before writing its runtime
operands. Both variants therefore receive the same actual zero dividend and
one divisor; neither input is a compiler constant. This minimized comparison
took 9.746 seconds before and 8.589 seconds after the one-result change. The
patch is diagnostic evidence only; the final source uses the direct division
owner described above.

## Buffer runtime GC and roots

After the combined typed compiler `204bbc337`, unsigned capture symbols
`57669a033` and Buffer initializer correction `42235fb1f` were integrated:

```sh
npm test -- tests/conformance/heap_allocator/managed_buffer_gc.test.ts
```

Result: **4 tests passed, zero failed, exit code 0**, O0 and O3, 17.208 seconds.
Raw stdout/stderr is retained in `R2/validation/buffer-bios/buffer-gc.log`.

The barrier fixture runs the production `collectgarbage('step')` route until
the actual collector is in Mark and the Buffer is black. A live 16,384-element
reference array keeps real marking work outstanding. The test pauses only to
read the ordinary managed barrier's entry registers and RAM; it never edits
collector state, colors, queues or objects. It proves that:

- The replacement already has its complete Array header and immutable length
  while the Buffer still contains the original data address.
- The actual resize calls the shared barrier with the Buffer owner and edge
  kind 14, then places that black owner in Changed before returning to source.
- Full collection completes marking, remark and sweep with both live array
  aliases and their copied child intact.

The second fixture uses ordinary weak tables and full collections to observe
the lifetime boundary. A retained old backing survives growth; it is collected
after the alias's function returns. Shrinking drops the truncated reference,
and clearing the remaining slot releases its child. Pointer-shaped bits stored
in `buffer<u32>.data` do not keep an otherwise dead record alive. A closure's
captured Buffer remains an ordinary root through repeated resize and GC.

The initial diagnostic fixture called the internal `gc_collect_step` worker
directly. That worker is entered by the exception bridge with stopped roots in
production; a direct mutator call does not provide its required context. The
accepted fixture uses the existing public service route instead. No cycle
budget was increased and no collector state was synthesized to obtain a pass.
