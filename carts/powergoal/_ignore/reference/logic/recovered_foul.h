#ifndef POWERGOAL_RECOVERED_FOUL_H
#define POWERGOAL_RECOVERED_FOUL_H
#include "recovered_match.h"

/* A native continuation, not a physical CPU/scheduler snapshot. Unknown bits
 * remain explicit. A5 is the verified 410000 RAM base; no A7 is invented. */
typedef struct {
    uint32_t d[8],a[7];
    uint32_t d_known[8],a_known[7];
} powergoal_foul_registers;
typedef struct {
    uint32_t entry;
    powergoal_foul_registers regs;
    /* Original task-owned stack bytes, top first, relative to the entry SP.
     * Includes three selected actor LONGs, nested return LONGs, and the
     * actual974 return LONG + duration WORD while yielded. The pre-existing
     * scheduler/outer stack is deliberately absent. */
    uint8_t stack[64];
    uint16_t stack_used,wait_ticks;
    uint8_t selected_count,finished,external_call,reserved;
} powergoal_foul_state;

/* Begin at cdf0. NULL input means unknown incoming registers, represented
 * by zero with mask0; the match task's D7 is never taken from an actor. */
void powergoal_foul_begin(powergoal_foul_state *state,
    const powergoal_foul_registers *incoming);
/* Run to the next true974 yield, b18 task exit, penalty branch10e50 or
 * untranslated d458 call. Unknown D4.low stops at52be before its slot write.
 * Respect wait_ticks externally. Sound/scheduler/
 * callback bodies are ordered events; their task records are not fabricated.
 * 5098/5070/503a,52be,d400,8256/8276,6e68 andd438 execute here.
 * callback_mask describes actual registered external handlers, not permission
 * to claim their bodies ran. aee/ID2c arg0 is the extra actor stack argument.
 * The native caller must continue the independent16142 actor during d400. */
powergoal_match_result powergoal_foul_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_foul_state *state,
    const uint8_t *program,uint64_t callback_mask);
/* Return ONLY after the external d458 callee was actually supplied/executed.
 * Its actual returned registers are required; resumes original cfb8 and
 * consumes the original return LONG. A direct penalty branch cannot return
 * through this API. Returns1 on accepted d458 return, otherwise0. */
int powergoal_foul_return_external(powergoal_foul_state *state,
    const powergoal_foul_registers *returned);
/* Supply an independently established D4 at the52be input boundary. At least
 * its complete lowWORD must be known. Does not execute or skip the callee. */
int powergoal_foul_supply_d4(powergoal_foul_state *state,
    uint32_t value,uint32_t known_mask);
#endif
