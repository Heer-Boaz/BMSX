#ifndef POWERGOAL_RECOVERED_KEEPER_ROUTE_H
#define POWERGOAL_RECOVERED_KEEPER_ROUTE_H

#include "recovered_keeper.h"

/* Original state5, 1d85e..1d914 plus 1da62..1daac: face/chase a loose
 * ball, execute its original contact guard, and request the genuine next
 * state. The original state5 possession/recovery tail 1d914..1da62 is
 * already implemented by recovered_keeper_state6. Entry1d900 writes1d914
 * and returns; that tail must run at the NEXT outer keeper dispatch.
 *
 * Also accepts state7's original clearance-animation interval1dd96..1de34.
 * A2=actor, A5=410000 and A6=context are the only live entry registers.
 * Body projection is supplied by the existing outer keeper task. Each
 * handled interval returns at the original RTS to1bed0. Unknown entries
 * preserve RAM and return external_entry unchanged. Contact's unrecovered
 * launch calls remain explicit with their original D0/D1/D2 arguments. */
powergoal_keeper_result powergoal_keeper_route_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,uint32_t original_entry,
    const uint8_t *program,const int16_t cosine_q15[256]);

#endif
