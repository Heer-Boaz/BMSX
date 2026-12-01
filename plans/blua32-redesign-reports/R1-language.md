# R1 — Source language, concrete type proofs and production consumers

## Scope and activation

R1 adds managed records to the existing production compiler and call pipeline.
It uses one current image/runtime contract. Producers and consumers are rebuilt
together; there is no ABI version, magic change, capability negotiation or old
decoder. This report describes the source component and its acceptance gates.
The [BIOS report](R1-bios.md) owns allocation, tracing, admission and ordinary
root-lifetime evidence. Final production ROM, gameplay and performance results
belong to the integration report.

blua source names remain **lowercase**. The lexer and cart linter retain the
existing uppercase prohibition; R1 adds no naming exemption. The production
types are `row`, `velocity` and `stats`, and the builtins are `i32`, `f32`, `bool`,
`string`, `table`, `thread` and `value`.

| Source form | Active R1 behavior |
| --- | --- |
| `record row ... end`, `export record row ... end` | A nominal managed type with fixed declared fields; module scope only. |
| `struct point ... end`, `export struct point ... end` | An inline payload schema when used by a managed record; an exported nominal schema is module-only. Existing lexical raw structs retain their prior scope behavior. |
| `import type { row, row as alias } from 'model'` | A separate type namespace and a source dependency. It creates no runtime Table, slot, closure, call or module initializer. |
| `local current<const>: row = ...` | A concrete declaration annotation. The existing `local pointer: *raw_type` representation remains separate. |
| `function(current: row, count: i32): row` | Present parameter/result annotations are enforced. Result tuples use `:(row, i32)`; zero results use `:()`. |
| `row { x = 1, ... }` | The nominal constructor syntax. Every declared field must occur exactly once, with a matching concrete type. Dynamic/positional/unknown fields are rejected. |
| `row({...})` | An ordinary runtime call; it does not select the type namespace. |
| `box(x)`, `unbox<row>(v)` | Explicit dynamic boundaries. Unbox checks the exact tag and, for records, nominal TypeId. |
| `row?`, `table?`, `string?`, `thread?` | Nullable references; scalar nullable annotations are rejected. Field access requires a nonnullable proof through checked unbox. |

Normal runtime bindings can shadow ordinary `box`, `i32` and `f32` calls. The
typed `unbox<type>(...)` syntax is an intrinsic. Type declarations/imports have
no runtime binding and cannot accidentally become lexical captures or global
lookups. Source navigation, semantic dependency discovery, AST traversal,
incremental statement summaries and reusable function-body semantics retain
the new forms. The owning frontend tests are
[`managed_type_frontend.test.ts`](../../tests/studio/managed_type_frontend.test.ts).

Annotations remain optional where L1 has not activated mandatory signatures.
R1 does not activate signature/effect descriptors, typed callable/cell types,
general unsigned source arithmetic, packed managed fields or typed arrays.
`u32` record fields and array type annotations are rejected instead of becoming
`value` or `table`. `history` remains an ordinary Table.

## Complete consumer validation and module initialization

[`RecordTypes`](../../toolchain/ts/lua/static/record_types.ts) validates the
entire semantic source closure whenever the managed type feature is active.
A consumer need not contain its own record declaration or annotation. For
example, both of these unannotated consumers are rejected when `owner.make()`
returns `owner.row{x:i32}` and `owner.take` accepts that record:

```lua
local m = require('owner')
local r = m.make()
r.x = 'wrong'
```

```lua
local m = require('owner')
return m.take({ x = 1 })
```

The positive gate uses an unannotated consumer that constructs the imported
record, assigns an integer field and passes it back to the typed export. The
runtime observes the resulting integer through the normal System entry.

Nominal identity uses the defining module and declared name. A structurally
identical record from another declaration is a different type. Module-private
types do not become globally visible through the existing raw-struct registry.
Type-only cycles containing nullable record references are accepted; recursive
inline layouts are rejected. System-owned external types must bind the exact
public descriptor contract, including its transitive private schema closure.

Source selection and runtime initialization have separate dependency graphs.
The type owner and its source dependencies are available for layout and checking,
but type-only reachability does not run their initializers. The O0/O3 runtime
gate proves this transitively: an imported type owner requires a second module,
both modules contain visible global side effects, and neither side effect runs
when the entry only imports the type. The entry still constructs and reads the
imported record. Actual runtime `require` dependencies and explicit System
runtime roots retain their initialization behavior.

Typed calls validate expanded result tuples, argument counts and method
receivers. A final unparenthesized call can supply multiple arguments/results;
parenthesized and nonfinal calls retain the existing Lua result boundaries.
Explicit dynamic vararg tails remain available. Declared result tuples must
match every return and every completing path; a declared nonempty result cannot
fall through. No new runtime signature ABI is introduced.

## Inline structs have a containing-record context

An inline struct has no independent tagged word representation in R1. Its scalar
leaves and reference edges belong to the containing record descriptor. The
compiler evaluates inline copies before the destination stores, and copies the
leaves into that destination rather than creating a second heap object or an
alias to an independently allocated struct.

| Context | R1 result |
| --- | --- |
| `row { p = point { x = 1 } }` | Accepted: the initializer is embedded in the record payload. |
| `row { p = other.p }` | Accepted: an existing inline payload is copied into the new record. |
| `left.p = right.p`, including parallel swaps | Accepted: direct copy between descriptor-described payload regions. |
| `left.p.x` | Accepted: chained field selection retains the record owner. |
| `local p = point {...}` or `local p = row_value.p` | Rejected: no independent local/alias representation. |
| Passing or returning an inline constructor/field | Rejected, including unannotated calls and inferred closure returns. |
| A declared function result of inline struct type | Rejected in R1. |
| Boxing, a Table field, global or closure escape | Rejected: no dynamic fallback is manufactured. |
| `point { x = 1 }.x` | Rejected: a standalone struct constructor has no containing owner. |

These are source diagnostics before code emission. The negative suite covers
ten distinct escape contexts at O0 and O3. Positive runtime cases cover
constructor copies, ordinary copies, swaps, chained reads and copies containing
managed reference leaves.

## Scalars, raw views and assignment results

The scalar proof follows the actual existing representation. Explicit
`i32(x)`/`f32(x)` operate on concrete numeric inputs. The former uses the existing
checked float-to-integer operation; the latter rounds through the existing
integer-to-binary32 operation. A dynamic input first requires checked unbox.
Mixed `i32`/`f32` arithmetic is not treated as a concrete f32 proof at an R1
boundary: the source must explicitly convert an operand. This does not impose
the later L1 language-wide rules on unrelated untyped Lua code.

Normal binary expressions and compound writes share one result-type classifier.
Checking only the RHS would incorrectly accept `record_i32_field /= 2` because
the RHS is an integer although the operation produces f32. The corrected owner
checks the operation result for record fields, annotated locals and annotated
parameters. `f32_field += i32_rhs` is rejected; `f32_field += f32(i32_rhs)` is
accepted. The same rule applies to normal assignment expressions. Existing
integer arithmetic, floating arithmetic, integer bitwise results, string
concatenation and boolean comparison results retain their concrete categories.
`/` and `^` on matching concrete numeric inputs produce f32, including the
existing integer-input behavior; they cannot be stored back into an i32 field
without an explicit valid conversion.

Raw typed storage is a separate existing facility:

| Raw read | Concrete source proof |
| --- | --- |
| Integer storage, `addr`, `word` | Existing i32 machine-word interpretation; R1 does not activate new unsigned semantics. |
| `f32`, `f64` | f32; `f64` remains the existing binary64 storage codec. |
| `string` | String from the immutable constant-pool view, not an integer payload guess. |
| `value` | Dynamic tagged Value, not a false i32 proof. Its existing System view is read-only. |

These rules apply equally to dereferences, indices and raw struct members.
The positive runtime test reads raw strings through all three forms, reads a
tagged scalar Value and preserves both in a managed record. Negative tests reject
raw Value reads as direct i32 field initializers. Known managed references cannot
be assigned directly to unregistered raw scalar storage. This check does not
claim that the future L1 unsafe/effect system has been implemented. Existing raw
string writes remain forbidden by their owning immutable-storage contract.

## Production runtime_bench migration

[`carts/runtime_bench/model.lua`](../../carts/runtime_bench/model.lua) defines
the actual product records. Offsets below are relative to the payload after the
16-byte managed header; body size includes that header and deterministic padding.

| Type | Payload fields and offsets | Body bytes |
| --- | --- | ---: |
| `velocity` | `x:i32` at 0, `y:i32` at 4 | 24 |
| `stats` | `energy:i32` at 0, `visits:i32` at 4, `pulses:i32` at 8 | 32 |
| `row` | `index:i32` at 0, `x:i32` at 4, `y:i32` at 8, `velocity:velocity` at 12, `stats:stats` at 16, `history:table` at 20 | 40 |

Each record uses one allocation and one body charge. A new product row constructs
the three records plus its separate existing history Table. The public model
functions have concrete boundaries:

```lua
model.new(index: i32, generation: i32): row
model.pulse(row: row, pulse: i32): ()
model.step(row: row, step: i32): i32
```

`actor.lua`, `simulation.lua`, `presentation.lua` and `entry.lua` changed together
with the model. The actor's dynamic `state` and the plain rows Table carry boxed
record references. Readers use checked nominal unbox before fixed field access.
Dynamic counters/event fields use checked i32 unbox when crossing a concrete
model/actor boundary. History remains a Table with explicit scalar boxing.
The world probe and full gameplay oracle use the same production record readers.

The complete gameplay source is
[`tests/carts/runtime_bench/determinism_assert.lua`](../../tests/carts/runtime_bench/determinism_assert.lua),
SHA256 **`4a1c291534114722b8bd011012d2992891a5db9c2fecbdaf9ecb7f6e85a878d2`**.
It keeps the 16/128/512 cases, all 256 updates per run, 15 compared fields per row,
checksums, replacement events and input timelines. World/draw, world/no-draw,
plain and plain/restart routes remain compared. It observes the existing
published mutation boundary and retains the registry-identity assertion.
The workload-specific harness budgets and pre-reset result-event measurement are
documented in the [probe recipe](../../tests/benchmarks/blua32_redesign/README.md).

The record kernel and retained Table controls preserve every phase and output
check. Both observe the raw addresses of the containing allocating-RHS object
and the coroutine-local object, preventing scalar replacement from deleting the
heap objects that those gates intend to exercise. These observations add no GC
roots. The original Table source remains byte-exact in `kernels-table.lua`.
This component report does not promote earlier kernel or host timing results to
final integration measurements.

## Repeated source acceptance gates

All tests and typechecks ran through the repository's existing bounded runner.
The memory cap remained **8 GiB**. In the environment with an unmounted cgroup,
the actual existing hierarchy was exposed inside the normal unprivileged mount
namespace; its limit was not changed.

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
  npm run test:exec -- node --import tsx --test --test-concurrency=1 \
  tests/machine/managed_record_sources.test.ts \
  tests/machine/managed_record_values.test.ts
```

| Gate | Recorded result |
| --- | --- |
| Consumer-closure, raw-view and inline-context corrections | **86/86 passed**: 84 source tests plus the two existing O0/O3 managed-value tests. |
| Final gate including compound result proofs | **108/108 passed**: 106 source tests plus the same two managed-value tests. |
| Focused TypeScript check of `static/record_types.ts` and `managed_record_sources.test.ts` | **0 owner diagnostics**; **29 imported diagnostics** reported separately. This is not a full-project green claim. |

The runtime cases compile and boot the real linked System and read physical BSS
results. They do not use removed host completion APIs, synthetic host roots,
host-written collector colors or a separate record interpreter. O0/O3 coverage
includes tuple expansion, transitive type-only initialization, explicit dynamic
boundaries, raw representations, inline copies, numeric result categories,
constructor RHS collection and physical zero/padding/scalar encodings.

The focused typecheck can be repeated after the same cgroup prefix with:

```sh
npm run test:exec -- node --input-type=module <<'JS'
import ts from 'typescript';
import path from 'node:path';
const root = path.resolve('.');
const files = ['toolchain/ts/lua/static/record_types.ts',
  'tests/machine/managed_record_sources.test.ts'].map(p => path.resolve(p));
const config = ts.readConfigFile('tsconfig.base.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const all = ts.getPreEmitDiagnostics(ts.createProgram(files,
  {...parsed.options, noEmit: true}));
const own = all.filter(d => d.file && files.includes(path.resolve(d.file.fileName)));
console.log(JSON.stringify({owners: files.length, diagnostics: own.length,
  importedDiagnostics: all.length - own.length}));
if (own.length) {
  console.log(ts.formatDiagnosticsWithColorAndContext(own, {
    getCanonicalFileName: f => f, getCurrentDirectory: () => root,
    getNewLine: () => '\n'}));
  process.exitCode = 1;
}
JS
```

Source hashes at the final component gate:

| Owner | SHA256 |
| --- | --- |
| `toolchain/ts/lua/static/record_types.ts` | `aa824a596e46f96a212dc70542a6e6b722be4b5ba8d5126bad5ceeab8972b670` |
| `tests/machine/managed_record_sources.test.ts` | `9216a29964cb35559f816c073b4c2741daae2fc32a5d334953e8f473d944cca0` |
| `tests/machine/managed_record_values.test.ts` | `2f36c11f4f71c1ec2caf367465dd93b96560c79d1676e34f5c61c385b48c11a8` |
| `carts/runtime_bench/model.lua` | `e4ef74e20599f2e56a085de74ffa44d8b7af59315b8c058d8ad92281ef7417d4` |
