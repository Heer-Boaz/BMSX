# Repository agent instructions

## Design

- Performance is mandatory on every supported target, not just the development
  host. Cost follows the data an operation needs: no needless allocation,
  copying, scanning or repeated work.
- Remove responsibilities rather than reorganize them. Do not reimplement what
  the framework already provides.
- Trust our own code: no defensive checks, fallbacks, wrappers or normalization
  without a proven need.
- No shims, compatibility paths or temporary code. When a contract changes,
  change every owner and consumer and delete the old one in the same change.
- Keep TypeScript and C++ alike in files, names, data structures, algorithms
  and control flow. Diverge only for a concrete backend constraint.
- Existing code, plans and tests do not justify a bad design. Fix it at its
  owner. If a prerequisite is missing, stop and report it.
- Before finishing, review the whole subsystem: what can be removed or
  simplified?

## Adopting a reference implementation

When asked to adopt an existing implementation, start from its code. This takes
precedence over the general design rules above.

- First list the BMSX mechanisms it replaces. The adoption is incomplete while
  any remain.
- Preserve its algorithms, data structures, control flow and build-time work.
  Change BMSX to fit; existing BMSX choices are not constraints, but you must report and justify every deviation.
- A temporary slowdown is no reason to abandon the design.
- Finish by comparing the result with the reference code. Justify every
  deviation with a concrete BMSX requirement.

LuaJIT (`third_party/luajit/`) is the reference for tables, allocation, GC and
the interpreter. Read the relevant code, data structures and helpers before
changing these. Compare ARM32 results using the
[harness](tests/benchmarks/luajit_compare/README.md).

## Language

- Lua 5.5 defines inherited language and library semantics, also where LuaJIT
  differs. Record deliberate extensions and deviations.
- The compiler infers what the source determines. Do not require syntax,
  annotations or conversions for compiler bookkeeping.
- Ordinary Lua code stays dynamic. Never silently weaken an explicit static
  guarantee.
- Pass semantic facts directly; do not turn them into text and parse them back.
- Opcodes and hardware may change when that gives a better design.

## Tests and docs

- Run tests only through `npm test -- <suite or files>` or
  `npm run test:exec -- <command>`; on Windows use `scripts/test-windows.ps1`.
  Never bypass or raise the memory limit.
- Run the tests that own the changed contract and say which ran.
- Test observable behavior. Do not add production state or APIs for tests.
- Do not edit the manuals in `docs/` unless asked; they may be outdated.
