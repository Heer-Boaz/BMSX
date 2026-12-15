# Language and compiler instructions

These rules extend the repository `AGENTS.md`, also for the BIOS compiler in
`machine/bios/compiler/`.

## Language

- Lua 5.5 defines inherited language and library semantics, also where LuaJIT
  differs. Record deliberate extensions and deviations.
- The compiler infers what the source determines. Do not require syntax,
  annotations or conversions for compiler bookkeeping.
- Ordinary Lua code stays dynamic. Never silently weaken an explicit static
  guarantee.
- Pass semantic facts directly; do not turn them into text and parse them back.
- Opcodes and hardware may change when that gives a better design.
