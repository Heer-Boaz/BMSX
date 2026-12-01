# R2 integrated BIOS regression gate

## Result and tested source

**258/258 tests passed, zero failures, exit code 0.** There were no skipped,
cancelled or TODO tests. The selected run completed in 115.496 seconds.

The exact tested source commit was
`b80c69b009a67813aa15f68ef59e00714417ae70`, tree
`bd6df72f2e9abbade402a4cf4e8774aa699707dc`. The working tree was clean before
the run and no source, runtime or test changes were needed. The separate
`redesign/r2-bios-regression` branch preserves this evidence without changing
the earlier component branch or the central validation manifest.

This candidate includes the combined typed unsigned compiler, the canonical
Buffer implementation, the corrected unsigned Buffer initializer boundary,
the shared numeric helper registrations and the production GC service route.
All ten requested test files ran at both O0 and O3 against that same source
tree; these are newly executed results, not comparisons of stored outcomes.

## Selected tests

The counts below follow the Node test runner, including parent tests and their
nested subtests. They sum exactly to its reported 258 passes.

| File | Passing tests | Contract exercised |
| --- | ---: | --- |
| `tests/conformance/heap_allocator/managed_record_gc.test.ts` | 2 | Record accounting, bounded edges, weak liveness and compiler stores |
| `tests/conformance/heap_allocator/managed_record_admission.test.ts` | 62 | Actual ROM metadata validation and allocation rollback |
| `tests/conformance/heap_allocator/managed_record_import_admission.test.ts` | 50 | Exact public/private System import closure in both cartridge sockets |
| `tests/conformance/heap_allocator/managed_record_root_lifetimes.test.ts` | 2 | Ordinary roots through captures, coroutine suspension and protected unwind |
| `tests/conformance/heap_allocator/managed_array_gc.test.ts` | 2 | Array accounting, bounded tracing and mutation during suspension |
| `tests/conformance/heap_allocator/managed_array_admission.test.ts` | 74 | Scalar, U32, Buffer, nullable, nested, Value and inline contracts; corruptions rejected |
| `tests/conformance/heap_allocator/managed_array_import_admission.test.ts` | 58 | Array element and private schema closure in both cartridge sockets |
| `tests/conformance/heap_allocator/managed_array_root_lifetimes.test.ts` | 2 | Nested allocation, captures, suspension, unwind and zero-stride lifetime |
| `tests/conformance/heap_allocator/managed_buffer_gc.test.ts` | 4 | Actual black-owner resize barrier, abandoned backings, shrinking edges, scalar pointer bits and captured roots |
| `tests/machine/bios_word_unsigned.test.ts` | 2 | Exact unsigned division/remainder, nearest-even conversion and fault boundaries |
| **Total** | **258** | **All selected gates passed at O0 and O3** |

The existing record and array gates therefore remain green with the new
unsigned scalar and Buffer owners present. The same run also confirms the
unsigned helper and Buffer GC gates on the integrated compiler candidate.
No concrete regression was found within this selection.

## Invocation and memory boundary

The existing repository runner enforced its kernel memory cap of at most
8 GiB. The documented user/mount/cgroup namespace route exposed the already
bounded cgroup; no limit was raised or bypassed.

```sh
set -o pipefail
unshare --user --map-root-user --mount --cgroup bash -c 'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests npm test -- \
  tests/conformance/heap_allocator/managed_record_gc.test.ts \
  tests/conformance/heap_allocator/managed_record_admission.test.ts \
  tests/conformance/heap_allocator/managed_record_import_admission.test.ts \
  tests/conformance/heap_allocator/managed_record_root_lifetimes.test.ts \
  tests/conformance/heap_allocator/managed_array_gc.test.ts \
  tests/conformance/heap_allocator/managed_array_admission.test.ts \
  tests/conformance/heap_allocator/managed_array_import_admission.test.ts \
  tests/conformance/heap_allocator/managed_array_root_lifetimes.test.ts \
  tests/conformance/heap_allocator/managed_buffer_gc.test.ts \
  tests/machine/bios_word_unsigned.test.ts \
  2>&1 | tee plans/blua32-redesign-reports/R2/validation/bios-regression/bios-regression.log
```

## Raw evidence

`R2/validation/bios-regression/bios-regression.log` is the directly captured
stdout/stderr from this single completed process, including its command and
the full individual results.

- Size: **15,632 bytes**.
- SHA-256: `6e79ad9ce46a83f52bc8ba621d129b674d0fdec92a73c1a9202d1f7cad561b97`.
- Runner summary: `tests 258`, `pass 258`, `fail 0`, `cancelled 0`, `skipped 0`,
  `todo 0`, `duration_ms 115495.845817`.

The test process has exited. This gate performs functional regression
validation; product benchmarks and cold compilation measurements belong to
their own measurement records.
