# BLua32 recovery status

Date: 1 December 2026.

| Item | Status |
| --- | --- |
| Active architecture | Lua-aware host runtime; heap state in guest RAM, Table/allocator/GC algorithms in TS/C++ |
| Product baseline | `c6ce4c19cade0466a6879e2d218d0e53e15b7e83` |
| Implementation plan | [blua32-recovery-plan.md](blua32-recovery-plan.md) |
| Selected core repairs | [blua32-host-baseline-audit.md](blua32-host-baseline-audit.md) |
| Implementation | Not started |
| Recovery worktree / integration owner | Register when execution starts |
| Production tree | Unchanged by the planning/documentation work |
| User browser patch | Exact uncommitted backend diff not yet supplied; locate/preserve before browser-bundle integration |
| Recovery builds/tests/replay/measurements | Not run |

## Next action

Execute the complete recovery plan from C, including the applicable independent
repairs, product/tooling improvements, matching consumers and validation. Maintain
this status with real branch/checkpoint SHAs, completed work and remaining work.

The missing local browser diff does not block independent core work. Do not guess
that patch or claim it recovered. Report its concrete absence if it cannot be
obtained when the browser bundle is ready.

The reusable prompt for a new conversation is
[blua32-recovery-prompt.md](blua32-recovery-prompt.md).
