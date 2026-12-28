# Repository agent instructions

## Design

- Performance is mandatory on every supported target, not just the development host. Cost follows the data an operation needs: no needless allocation, copying, scanning or repeated work.
- Remove responsibilities rather than reorganize them. Do not reimplement what the framework already provides.
- Trust our own code: no defensive checks, fallbacks, wrappers or normalization without a proven need.
- Every interface accepts exactly one representation of a value. Convert only where the other representation is actually used.
- No shims, compatibility paths or temporary code. When a contract changes, change every owner and consumer and delete the old one in the same change.
- Keep TypeScript and C++ alike in files, names, data structures, algorithms and control flow. Diverge only for a concrete backend constraint.
- Existing code, plans and tests do not justify a bad design. Fix it at its  owner. If a prerequisite is missing, stop and report it.
- Before finishing, review the whole subsystem: what can be removed or simplified?
- Emulate BMSX's hardware contract, not the insides of a console: use the coarsest stepping that keeps what a guest can observe the same (values, timing, ordering, side effects). Do not step per word, cycle or line when the guest sees only the result.
- A cart author owns their mistakes. The hardware and cartlib keep their own state correct and report what a cart cannot know, such as a texture that cartlib evicted. They do not validate, repair or track how a cart uses them.
- A helper isn't spec just because several packages use it.
- The machine doesn't know its tools. Never add or expose anything in `machine/` because Studio, a host or a tool wants it; read what the machine already offers, or stop and report what is missing.

## Read when relevant

- Optimizing host performance: read [PERFORMANCE.md](PERFORMANCE.md) for lessons from the GX renderer and measurements on the SNES Mini.
- Adopting a reference implementation, or changing tables, allocation, GC or the interpreter: read [machine/tips.md](machine/tips.md) first.
- Changing the language, a compiler (including the BIOS compiler) or opcodes: read [toolchain/tips.md](toolchain/tips.md) first.
- Working under `studio/`: read [studio/tips.md](studio/tips.md) first.

## Tests and docs

- Run tests only through `npm test -- <suite or files>` or
  `npm run test:exec -- <command>`; on Windows use `scripts/test-windows.ps1`.
  Never bypass or raise the memory limit.
- Run the tests that own the changed contract and say which ran.
- Test observable behavior. Do not add production state or APIs for tests.
- Do not edit the manuals in `docs/` unless asked; they may be outdated.
