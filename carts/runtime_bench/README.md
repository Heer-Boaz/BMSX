# Runtime Bench

One cartridge for interpreter/native and host/renderer comparisons. It boots
through the BIOS and uses cartlib's input and World schedule.

## Controls and modes

| Control | Keyboard | Controller |
| --- | --- | --- |
| Previous/next mode | Left/right arrow | D-pad left/right |
| Larger/smaller population | Up/down arrow | D-pad up/down |
| Restart selected run | X | A |

The initial selection is **WORLD DRAW, 16 rows**. Populations are 16, 128 and
512. Each selection or restart starts a deterministic **256-update run**, then
holds its final state.

1. **LUA TABLES:** nested tables, numeric and indexed fields, eight-slot
   histories and row replacement, without World actors or event dispatch.
2. **WORLD NO DRAW:** prefab-created WorldObjects, Registry identity and tag
   changes, object-method calls, scoped event subscriptions and structural
   admission/disposal.
3. **WORLD DRAW:** the same simulation as mode 2, plus a retained visual
   component and text submitted by `world:render()`.

Every eighth update broadcasts a pulse; every sixteenth replaces one row or
object. Modes 1 and 2 draw only the selection card at reset, and mode 3 stops
drawing once the run has finished, so an average over a whole timeline
includes idle time.

## Reading the result

The guest state table `runtime_bench` has the fields `mode`, `size_index`,
`count`, `generation`, `steps`, `target_steps`, `work`, `checksum`, `events`,
`replacements` and `finished`. A completed run has:

| Rows | Steps | Work | Events | Replacements | Checksum |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16 | 256 | 4096 | 512 | 16 | 1726556469 |
| 128 | 256 | 32768 | 4096 | 16 | 1659401335 |
| 512 | 256 | 131072 | 16384 | 16 | 831473187 |

Compare interpreter and native with the same ROM, mode, population and
completed work; the modes execute different guest code. Report setup, active
work and the idle time after completion separately.

## Build and run

Build with `-O3`; for the release cartridge:

```sh
npm run build:cart -- runtime_bench -O3
```

See [Building and running a cart](../README.md).
