# R1 — BIOS, image admission and TypeScript save/replay

## Recovery provenance

This component was rebuilt from the assignment-00 baseline
`573e333502073c295e62ef3f09c10a12d8241858` after the previous transient workspace
was lost. It does not claim byte identity with the lost final R1 commit.
Literal recovery fragments are preserved separately in
`R1-recovery-source/`, including their historical source revisions and known
limitations. Two restored production files have independently verified original
Git blob identities:

- `machine/bios/kernel/gc_table_trace.lua`: `55e20b6bfb32529a84c5db9ef62a610777481785`.
- `machine/ts/machine/runtime/save_state.ts`: `47ca2b59c92bf65d1f57d6a64aa095a501e44179`.

The other BIOS record/admission owners are new reconstructions of the frozen
contract. Their execution gates below were rerun in the recovered workspace.

## Production owners

`kernel/managed_record.reserve(type_id, body_bytes)` returns an unpublished raw
address and a `roots_published` flag. All argument checks, GC assistance and
allocation recovery precede a successful reservation. The compiler evaluates
and roots constructor inputs first, preflights its physical call extent, and
emits fixed initialization stores before calling
`publish(address, type_id, roots_published)`. Publication writes the complete
16-byte kind13 header, publishes the allocator inventory link and object count,
and only then permits `gc_step.finish_result` to complete pending atomic work
with the returned Record rooted. `barrier(owner, edge_kind, word, tag)` uses the
existing strong-owner barrier. There is one object reservation and one logical
body charge per record.

The BIOS mark, trace, sweep, weak-liveness, dead-key, type and stringify consumers
recognize Record13. Tracing reads only the immutable flattened edge list and
persists the edge cursor in the existing RAM frontier. An object visit costs
one work word, a static reference (including zero) one, and an explicit Value
pair two. Records are black before partial scanning. The normal Changed and
MarkAgain policies remain in force.

The current image header is 116 bytes, with no format version or magic change.
The guest checks exact natural payload alignment, field offsets, active R1
TypeRefs, complete edge lists, zero reserved fields, own-domain metadata ranges,
canonical UTF-8 names, duplicate names, finite inline graphs and exact manifest
contracts. System pointers remain ordinary System-ROM addresses. Cartridge
pointers must already contain the physical socket qualification.

Cart imports include their complete private System schema dependencies. A
private import must be reachable through nominal field references from an
imported public System export and match the physical System descriptor's exact
contract. Unreachable private imports and missing dependencies are rejected.
TypeDescriptor constants are admitted only for own or explicitly bound System
descriptors. They remain a separate namespace from live Record13 values.

Hot resume requires unchanged descriptor addresses and the exact transitive
metadata bytes, including names. TS checkpoints and portable save states bind
to the exact mounted System and two physical socket image byte sequences.
Restore validation precedes RAM writes and history mutation. The save signature
is unchanged; there is one current payload layout and no compatibility decoder.

## Repeated component gates

All commands below ran through the repository's approved 8 GiB runner:

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
  npm test -- <listed test files>
```

| Files | Result | Observed behavior |
| --- | --- | --- |
| `tests/machine/runtime_media_binding.test.ts`, `runtime_save_state_codec.test.ts`, `ram_history.test.ts` | 17/17 passed | Exact media codec roundtrip; equal content in different immutable buffers; different System/slot bytes and swapped sockets reject before RAM, CPU or retained history changes. |
| `tests/conformance/heap_allocator/managed_record_admission.test.ts`, `managed_record_gc.test.ts` | 64/64 passed | O0/O3: 30 metadata cases per optimization level and their parent tests, plus two GC tests. Physical/logical/object accounting is unchanged on every admission outcome. Three ordinary constructors charge 88 bytes and three objects; tracing clocks 1/1/1/2/1 work, nullable zero consumes its slot, weak liveness and compiler stores obey both barrier modes, and sweep retires the three bodies exactly once. |
| `tests/conformance/heap_allocator/managed_record_import_admission.test.ts` | 50/50 passed | O0/O3 and both sockets: public/private closure, missing dependencies, private-only/unrelated imports, contract/name/domain/duplicate failures, and bound/unbound TypeDescriptor constants. Malformed manifests are independently assembled and sent directly to the guest validator. |
| `tests/conformance/heap_allocator/managed_record_root_lifetimes.test.ts` | 2/2 passed | Ordinary guest constructors and public APIs preserve records in closed mutable captures, suspended coroutine frames, resumed results and protected error payloads across full collections. Actual weak Tables retire unreferenced record keys/values. No host root or color mutation participates in this gate. |

The metadata and GC component gates were captured at `b786c314f295451810b5a6692ab67d4f085b0b39`,
the private-import gate at `8e3a945032dc09374d1154b0cc758ce78a75f8c5`.
The final ordinary-root gate is committed with this report. Native parity,
production-cart oracles, whole-project typechecks and final performance gates
belong to the integration report; this component report makes no claim that
those broader gates have completed.

## Browser compilation and execution gate

`tests/conformance/managed_records/browser.test.ts` bundles the production
`buildBlua32Image` compiler/linker and runtime into real headless Chromium. Node
supplies the same repository source texts to both hosts; Chromium parses and
compiles them itself. The test compares every byte of the independently produced
System and cartridge ROMs, including type descriptors, manifests, symbols and
diagnostic sources. No browser compiler, runtime or media API is mocked.

The fixture imports a public System record with a private inline struct and
private nullable record dependency, plus cartridge-local exported record and
inline types. Ordinary `setglobal`/`getglobal` transport a boxed System record
into the cartridge. Constructors, inline copies, swaps, bool/f32 fields, explicit
Value fields, nullable boxing, UTF-8 strings and a history Table survive a real
full collection. The runtime verifies the exact immutable descriptor addresses
in the resulting Record13 headers in both physical sockets. No host-injected
root, object or collector color participates.

The gate passed on source base `15340bd556914d281497e6e70a48e1b81af5169c`
with the two browser test owners committed alongside this report. Chromium
reported `158.0.8127.0`; its package was `@sparticuz/chromium@158.0.0`, installed
outside the repository because the environment's `/usr/bin/chromium` wrapper
pointed to a missing executable. Repository dependency and lock files were not
changed. This is a correctness gate, not a host-performance measurement.

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
  env BMSX_CHROMIUM_EXECUTABLE=/tmp/chromium npm test -- \
  tests/conformance/managed_records/browser.test.ts
```

`BMSX_CHROMIUM_EXECUTABLE` may point to a normal installed Chromium; when omitted,
Playwright uses its installed browser. The memory cap remains 8 GiB.

| Optimization | System ROM bytes | Cartridge ROM bytes | Boot cycles, each socket | Execution cycles, socket 0 / 1 |
| --- | ---: | ---: | ---: | ---: |
| O0 | 3,121,662 | 11,998 | 732,977 | 513,085 / 514,275 |
| O3 | 4,429,334 | 10,602 | 322,682 | 247,861 / 247,553 |

Result: **3/3 tests passed** (two optimization cases and their parent), with
byte-exact ROM and guest-cycle parity. A focused TypeScript check of both new
owners under `tsconfig.base.json`, also through `npm run test:exec`, reported
**zero owner diagnostics and zero imported diagnostics**.
