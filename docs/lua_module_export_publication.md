# Publish the module's first result, including a factory call

Baseline `4bb58154c`. A concrete compiler bug found while verifying the source
query's imported-constructor contract. This is not a new runtime module loader.

## Evidence and ownership, before the fix

`return make_definition()` at the module's export statement leaves the module's
export slot nil at both O0 and O3, although the factory returned a table. The
semantic producer retains that call result as the module's value. A source editor
must not paper over this mismatch by only supporting inline constructors.

The live owners are `compiler/passes/module_contract.ts` (the final, single-
expression module export) and `compiler.ts::compileReturn` /
`compileRequireExpression` (publish and consume the existing export slot).
`compileReturn` skipped publication when that expression could return multiple
results. But `require` consumes one exported value; additional expression results
do not turn into extra module exports.

The production reference is Lua 5.4.8's
[loader result adjustment](https://github.com/lua/lua/blob/v5.4.8/loadlib.c#L648-L676):
its loader call requests one result before publishing it. BMSX keeps its own
compile/link-time module contract, not Lua's package table, loader search or
nil-to-true policy. In particular, BMSX unshaped modules yield true, while an
explicit exported nil stays nil. Both behaviors were checked on the real CPU.

The export statement therefore requests exactly one value from its expression,
publishes that value through the existing relocation/store and returns one
value. Ordinary function returns retain their existing multi-result behavior.
No second scratch bank, serializer, host intervention or runtime validation is
needed. This is TypeScript tooling that emits the shared BLua ISA, not a mirrored
TS/C++ device-state edit.

The probe also found that an early return can bypass a later runtime export,
leaving its slot nil. That is **not** a reason to merge every module `return`
as if BMSX had Lua's runtime loader. The future source-query producer must retain
the actual module-export boundary and publication uncertainty. That broader
source-evidence work, B03 reparenting and B06 authoring remain open.
