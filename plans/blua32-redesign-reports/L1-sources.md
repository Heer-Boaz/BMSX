# L1 sources and generated programs

Status: **paused for the user-requested design review; incomplete and not
integrated**. No further production edits or tests are authorized by this
checkpoint. Base:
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

## Paused source checkpoint

Before the explicit pause, three coherent source reviews covered 201 function
boundaries: 15 utility functions, 30 affine functions and 156 generator helper
functions. Their exact preimages, chosen contracts and reasons are retained in
`L1/source-families/`. This includes three utility signatures already present in
the earlier checkpoint; 201 is a reviewed-boundary count, not a count of new
features or accepted tests. Ordinary colon receivers remain in the source.

The generator review distinguishes concrete AST Tables, names, generated symbol
objects, flags, indices and floating constants. Its parameters comprise 295
Tables, 13 nullable Tables, 56 i32 values, 38 bool values, 17 strings, one f32 and
15 deliberate dynamic Values. Dynamic parameters represent literal payloads,
optional scalar protocols and the existing heterogeneous five/six-argument
direction-builder callback. They are not unresolved-type defaults.

`scripts/migrations/blua32_l1_contract_graph.mjs` builds offline body/caller
evidence using the actual binder and callable declarations. It accepts source
overlays for the compiler and runtime owners. It is not part of the production
compiler. The latest successful shared snapshot covered 766 parseable files,
4,612 functions and 22,768 calls; it left 1,226 functions and 178 call targets
unresolved. The 3,386 remaining entries were candidates for review, not compiler
acceptance. One pre-existing non-finite-literal source failed parsing.

The compact `L1/source-graph-evidence.json` retains historical run statistics and
the exact preimages of analyzed function-containing files. The complete derived
dumps remain local analysis products; they are not duplicated in the publication
tree. Every manual source decision is retained in full. `L1/source-paused.json`
records snapshot hashes, graph-tool limitations and the distinction between
historical input evidence and the paused source tree. The final raw/unsigned
diagnostic tightening was not rerun before the pause. No L1 product test, build,
benchmark or integration gate passed in this source workstream; none is
represented as having passed.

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

## Paused work

The remaining BIOS/cartlib/cart function contracts, generated-callable consumers,
embedded positive fixtures and consumer validation remain incomplete and paused. The
offline whole-source usage graph derives review evidence, not production
inference. Unresolved inventory entries are real remaining work and cannot be
integrated as a complete L1 migration.
