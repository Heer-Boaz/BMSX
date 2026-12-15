#ifndef POWERGOAL_RECOVERED_AI_SUPPORT_H
#define POWERGOAL_RECOVERED_AI_SUPPORT_H

#include "recovered_ai.h"

/* ROM 33002..33234, including formation tables and transforms33374..333c6.
 * Updates actor+cc/+ce from the original match, possession and team fields.
 * Team number, actor roster index and all referenced records must be valid.
 * No player movement, rendering, scheduling or fabricated input occurs. */
typedef struct { uint16_t d2,d3; } powergoal_ai_anchor;
powergoal_ai_anchor powergoal_ai_formation_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,const int16_t cosine_q14[256],
    powergoal_ai_anchor incoming);

/* ROM 33236..33372: formation movement through the first original idle,
 * renderer or contact boundary. Includes exact facing, bounds and50f0.
 * 17aa4 has its contact selector in d0;32ddc/32e78 are original render paths. */
powergoal_ai_action powergoal_ai_formation_move(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const int16_t cosine_q14[256],const int16_t cosine_q15[256],
    const uint8_t atan_table[513]);

/* ROM3127e..3180e: opponent-last-side/defensive decision continuations.
 * Decisions live in the original actor+bc/+be/+ba fields. Returned actions
 * preserve the exact boundary and its live low-word arguments; a selected
 * tackle/turn is not represented as a successful completed action. */
powergoal_ai_action powergoal_ai_defend(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,const int16_t cosine_q14[256],
    const int16_t cosine_q15[256],uint16_t formation_d2);

#endif
