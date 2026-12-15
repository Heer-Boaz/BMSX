# Reference implementation and VM instructions

These rules extend the repository `AGENTS.md`.

## Adopting a reference implementation

When asked to adopt an existing implementation, start from its code. This takes
precedence over the general design rules in `AGENTS.md`.

- First list the BMSX mechanisms it replaces. The adoption is incomplete while
  any remain.
- Preserve its algorithms, data structures, control flow and build-time work.
  Change BMSX to fit; existing BMSX choices are not constraints.
- A temporary slowdown is no reason to abandon the design.
- Finish by comparing the result with the reference code. Report every deviation
  and justify it with a concrete BMSX requirement.

## LuaJIT

LuaJIT (`third_party/luajit/`) is the reference for tables, allocation, GC and
the interpreter. Read the relevant code, data structures and helpers before
changing these. Compare ARM32 results using the
[harness](../tests/benchmarks/luajit_compare/README.md).
