# L1 sources and generated programs

Status: in progress, not integrated. Base:
`d4b12b97c7798c2d0fc07a2db1500e5089292442`. Owner:
`/root/l1_migration_audit`, branch `redesign/l1-sources`.

## Reviewed source contracts

`L1-source-contracts.json` is an offline review ledger. Each entry records the
source preimage, concrete parameters/results/effects and the reason for that
contract. Explicit `value` entries additionally explain the actual dynamic API.
The migration command never fills missing types or effects.

The first source checkpoint adds the R1/R2 model's complete effect declarations,
preserves integer-only utility arithmetic, declares bool01's deliberately dynamic
input, and gives the binary32 rounding kernels signed bit-pattern contracts.
Raw constant-pool string fields in game text and shell metadata now use
`const_string_index`. These are source changes for the shared L1 implementation;
they are not independently accepted product changes.

`scripts/migrations/blua32_l1_sources.mjs` applies only reviewed AST-addressed
edits, checks source hashes and exact replacement counts, and validates every
selected edit before writing any file. Missing reviews remain unresolved in its
inventory. It has no production import or runtime inference role.

## Recorded verification

The bounded source inventory command completed on the unchanged source basis:
8 reviewed function contracts, 4,568 unresolved functions, one pre-existing
`cpu_values_manual` parse failure. This is a migration census, not a compilation
or test acceptance count. The complete current-source census is in
`L1/source-inventory.json`.

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
  npm run test:exec -- node --import tsx scripts/migrations/blua32_l1_sources.mjs \
  --inventory plans/blua32-redesign-reports/L1/source-inventory.json
```

Apply reviewed edits from their recorded preimages with `--apply`, optionally
selecting comma-separated paths with `--files`. `--syntax-root` can select the
shared frontend worktree while the L1 components remain separate. Full source
compilation awaits the shared frontend/runtime integration. No L1 runtime test,
product build or performance acceptance is claimed by this checkpoint.

## Generated callable contracts

The generator checkpoint describes all 19 emitted functions and 12 emitted root
chunks in 13 cartlib owners. Factory calls use the exact current API arity: 56
call expressions and 201 local declarations. The descriptor lists are ordinary
Lua table literals. The factory API consumes actual type/effect data because it
constructs syntax; these descriptors do not become source-level conversion
operations.

The bounded `--verify-generators` AST pass checked those counts and all reviewed
factory arities; its output is `L1/generator-arity.log`. It does not execute the
generated code or establish compiler acceptance.

## Natural source boundary correction

The revised L1 source contract removes source `box`, `unbox`, `dynamic_call` and
`value.truthy` operations. Declared locals, parameter/result types, record fields
and array elements supply the compiler's conversion context. A real dynamic
read narrowed to a concrete type remains checked; a known compatible typed
value has no redundant box/check round trip. Ordinary Lua conditions and
short-circuit selection preserve their behavior.

All wrappers added by the first two source checkpoints have been removed. The
existing R2 wrappers in runtime_bench actor, simulation, presentation and entry
are also removed. Their authored typed local declarations and model signatures
remain the conversion owners. `bool01` uses the ordinary `if input then` form.
The implementation and fixture migration must follow that same contract.

## Source ergonomics audit

| Existing source form | Required meaning | Source contract |
| --- | --- | --- |
| `local row: row = unbox<row>(box(rows[index]))` | Nullable row checked at a concrete assignment | `local row: row = rows[index]`; the assignment owns narrowing. |
| `model.pulse(unbox<row>(self.state), unbox<i32>(payload.pulse))` | Dynamic fields enter known parameters | `model.pulse(self.state, payload.pulse)`; parameter declarations own the checks. |
| `if value.truthy(input) then` | Ordinary Lua truthiness, including true numeric zero | `if input then`; no source representation helper. |
| Boxing strings/types in syntax-factory descriptor lists | Dynamic AST tables contain ordinary values | Ordinary table literals; factory signatures carry the type context. |
| Generated callable result from `compile_syntax` | A runtime-created callable has an actual signature | A declared local/result `fn(...)` context, or deliberate `value` call for shape-polymorphic dispatch. No unbox keyword. |
| `call_expression(callee, args, nil, nil)` | AST distinguishes a method and generic type argument | The current exact factory contract is valid but verbose. Empty AST fields are API design, not representation requirements; a future API change must alter its owner and all consumers together. |
| `buffer.resize(samples, 3, u32(7))` | Length and fill have known declared types | `buffer.resize(samples, 3, 7)` when those contexts determine both literals. Checked runtime numeric conversion remains distinct from boxing. |
| High-bit GPU colors, command words and addresses | Raw word bits and numeric values have different semantics | Supply actual `word`/`addr`/`u32` context where required. Do not add casts merely to compensate for lost field or parameter type information. |
| `*u8`/`*u32` loads and raw narrowing | Signedness, address range and truncation are observable | Concrete raw storage types and explicit semantic numeric conversions remain necessary. No implicit unknown type or dynamic escape. |
| `const_string_index` in raw ROM structs | Stored pool index differs from a managed string reference | The storage type is necessary; the existing string literal initializer remains ordinary source. |

## Open work

The remaining BIOS/cartlib/cart function contracts, generated-callable consumers,
embedded positive fixtures and consumer validation remain in progress. The
offline whole-source usage graph derives review evidence, not production
inference. Unresolved inventory entries are real remaining work and cannot be
integrated as a complete L1 migration.
