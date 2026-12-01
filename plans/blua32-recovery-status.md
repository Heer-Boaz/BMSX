# BLua32 recovery status

Date: 1 December 2026.

| Item | Status |
| --- | --- |
| Active architecture | Lua-aware host runtime; heap state in guest RAM, Table/allocator/GC algorithms in TS/C++ |
| Product baseline | `c6ce4c19cade0466a6879e2d218d0e53e15b7e83` |
| Implementation plan | [blua32-recovery-plan.md](blua32-recovery-plan.md) |
| Selected core repairs | [blua32-host-baseline-audit.md](blua32-host-baseline-audit.md) |
| Implementation | In progress; baseline worktree established, owner repairs pending |
| Recovery worktree / integration owner | `recovery/host-runtime-20261201`; `/workspace/scratch/5cdf710b31b8/BMSX-recovery`; integration lead `/root` |
| Production tree | Unchanged by the planning/documentation work |
| Publication | No requirement to publish to `origin/master`; use only available, authorized write access |
| Recovery builds/tests/replay/measurements | Not run |

## Execution registration

- Fresh master basis: `80e0db15dc9b7ee895ea7404bb9c497f25b2164f`; fetched before reading the plan.
- Baseline worktree starts at C. The pre-existing master worktree was clean and is preserved; existing worktrees and branches remain untouched.
- Owners: compiler agent — `toolchain/ts/lua/compiler/` and matching compiler tests; native agent — `machine/cpp/jit/` and native JIT tests; runtime agent — TS/C++ interpreter, memory, Table and GC owners and their tests; integration lead — product/IDE, debug-symbol codec/readers, tooling, test registration and final integration.
- Each agent uses a separate C-based worktree. Shared headers or test registrations require coordination with the integration lead.
- Final delivery will be a forward commit on an integration branch based on a fresh master, not a merge or reset of the C-based worktree.

## Next action

Execute the complete recovery plan from C, including the applicable independent
repairs, product/tooling improvements, matching consumers and validation. Maintain
this status with real branch/checkpoint SHAs, completed work and remaining work.

The reusable prompt for a new conversation is
[blua32-recovery-prompt.md](blua32-recovery-prompt.md).
