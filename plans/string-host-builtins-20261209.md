# string.find, string.match and string.format as host builtins (2026-12-09)

Decision of 2026-12-09 ("host-builtins met een vast tarief"). The BIOS
implementations cost 30-70 thousand host instructions for one ordinary call
and dominated the Pietious startup frames
([host-work-prices-20261208.md](host-work-prices-20261208.md), BIOS string
library 9.3% of guest words).

## Contract

| Lua | owner | notes |
|---|---|---|
| `string.find`, `string.match` | `__bmsx_string_find`, `__bmsx_string_match` | one primitive each, no Lua wrapper |
| `string.gmatch`, `string.gsub` | BIOS `string/pattern.lua` over `__bmsx_string_search` | they call Lua per match |
| `string.format` | BIOS `string/format.lua` wrapper over `__bmsx_string_format` | resumes after `__tostring` |

- The matcher keeps the former BIOS matcher's structure, depth bound (200),
  capture limit (32) and messages; that one was adapted from LuaJIT
  `lib_string.c`. TS: `machine/ts/machine/cpu/string_pattern.ts`; C++:
  `machine/cpp/machine/cpu/string_pattern.{h,cpp}`. One reusable matcher per
  CPU; subject and pattern are views of immutable string records, so a match
  allocates nothing until it publishes captures.
- `__bmsx_string_search(subject, pattern, init, anchored, previous_end)`
  returns nil, or the 1-based start, the exclusive end, whether every capture
  closed, and the match's Lua results (the whole match without captures,
  `false` for an unfinished capture). gsub keeps Lua's lazy errors: an
  unfinished or out-of-range capture fails only when the template, lookup or
  function uses it.
- The formatter keeps the former BIOS spec parser, messages and the exact
  binary32 decimal conversion (musl `fmt_fp`: exact digits, one decimal
  rounding, base-10000 limbs). TS: `string_format.ts`; C++:
  `string_format.{h,cpp}`. Output goes to the CPU's concat buffer.
- `__bmsx_string_format(template, position, consumed, buffer, converted,
  ...values)`. When a `%s` value's metatable has `__tostring`, the primitive
  saves the bytes so far in a JoinBuffer and returns `(buffer, method, value,
  position, consumed)`. The BIOS wrapper calls the method and resumes at that
  specifier with the converted text. This is the TableJoin protocol.

### LuaJIT reference and the departure

- `lib_string.c str_find_aux`: find and match are one C function; plain
  search (`lj_str_haspattern`, `lj_str_find`) when the fourth argument is
  true or the pattern has no magic byte. Same split here.
- `lib_string.c string_format` / `lj_strfmt.c lj_strfmt_putarg`: `%s` calls
  `__tostring` with `lua_call` from C and then *restarts* the whole format
  (`retry`). A BMSX builtin cannot re-enter the interpreter: guest work is
  accounted per guest instruction and a builtin pays one fixed tariff, so
  the primitive returns to Lua and *resumes* instead. The saved prefix is
  rooted by the caller's stack slot (JoinBuffer).
- LuaJIT's gmatch and gsub are C functions that call Lua for function
  replacements. Here they stay in BIOS Lua and step the primitive search, for
  the same reason.

Removed: `machine/bios/string/pattern_match.lua`, the body of
`machine/bios/string/format.lua`, `machine/bios/number/format.lua` (only the
formatter used it).

## Prices

Method of [host-work-prices-20261208.md](host-work-prices-20261208.md):
executed ARM instructions with the QEMU count plugin on the interpreter-only
Thumb-2 runner (`build-arm-interp`, `bmsx_luajit_compare_runner`), one
measured invocation of 64 calls after 8 warm-ups, the same loop without the
call subtracted. The guest instructions around the builtin (CALL, argument
setup, and for format the Lua wrapper with its VARARG, loop and return) are
already charged by their own prices; they are removed at 8.5 host
instructions per cycle:

`price = Δinstructions / 8.5 - (Δcycles - placeholder price)`, per call.

| case (64 calls) | Δ instructions per call | builtin host cycles |
|---|---:|---:|
| `string.byte(s, 1)` (check against the table: 39) | 526 | 40 |
| `find(s, 'needle', 1, true)`, 6-11 byte subjects | 1031 | 99 |
| `find(s, '\n', 1, true)`, 2-63 byte lines | 1246 | 120 |
| `find(s, '%.n')` | 1890 | 205 |
| `match(s, '^(%a+)%.(%a+)$')`, matches | 2665 | 291 |
| `match(s, '^(%w+)=(%w+)$')`, matches | 2594 | 283 |
| `match(s, '%d')`, no match | 2049 | 219 |
| `__bmsx_string_search(s, '%a+', 1, false, nil)` | 1837 | 184 |
| `format('%s.%d', s, i)` | 3509 | 324 |
| `format('%.2f', i / 7)` | 3557 | 328 |
| `format('%s_%03d_%02d', s, i, 7)` | 4051 | 386 |

Fixed prices, for the typical work in carts (cart `find` calls are plain line
or separator searches; cart formats have one to three numeric fields):

| builtin | price |
|---|---:|
| StringFind | 120 |
| StringMatch | 290 |
| StringSearch | 185 |
| StringFormat | 330 |

`BUILTIN_CYCLES` became 16-bit in both backends, since 290 and 330 do not fit
in a byte. Existing prices are unchanged.

For comparison, the former BIOS route on the same runner: one plain find plus
one two-capture match 73,320 instructions per pair (now 3,696), one
`format('%s.%d')` 39,080 instructions (now 3,509 including the wrapper).

## Checks run

- `npm run typecheck`: clean apart from the unused `EMPTY_CALL_ARGS` import in
  `machine/ts/machine/runtime/runtime.ts`, which is already on master.
- `npm test -- tests/machine/bios_format32.test.ts tests/machine/bios_time32.test.ts
  tests/machine/firmware_load_globals.test.ts`: pass (229 exact binary32
  references, rejects, `%s` with `__tostring` through the resume wrapper).
- `npm test -- frame-evaluation-parity --case pattern_matches`: pass (TS and
  C++ at O0/O3, including suspended scope restore).
- `npm test -- machine`: pass. `ctest --test-dir build-cpp-tests`: 107 of 107.
- `npm run build:bios`: pass.

## Reverted: back in BIOS Lua (2026-12-09)

The builtins were removed again: a fixed price does not follow the length of
the subject or output. SNES Mini, master 6f2a3e61a against the same code with
find, match and format in BIOS Lua, the same cart ROMs, three alternating
rounds (worker on):

| Measure | builtins | BIOS Lua |
|---|---:|---:|
| Pietious startup, frames 48-96, sum ms | 553 / 555 / 555 | 555 / 551 / 551 |
| Nemesis S startup, frames 48-80, sum ms | 310 / 315 / 316 | 316 / 315 / 314 |
| Pietious gameplay, avg ms | 6.40 / 6.38 / 6.40 | 6.39 / 6.39 / 6.37 |
| Nemesis S gameplay, avg ms | 5.75 / 5.49 / 5.50 | 5.75 / 5.74 / 5.78 |

Host time per frame is the same: the frame's cycle budget bounds the work on
both routes. A sampler profile of the Pietious startup frames (worker off)
shows the same split on both, strings 4.7% against 4.6%. Not measured: how
many frames the guest's startup takes on each route.
