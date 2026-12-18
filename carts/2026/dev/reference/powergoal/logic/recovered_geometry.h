#ifndef POWERGOAL_RECOVERED_GEOMETRY_H
#define POWERGOAL_RECOVERED_GEOMETRY_H
#include <stdint.h>
typedef struct { uint16_t angle, distance; } powergoal_polar;
/* ROM 0x2bc3a: octant lookup from original 513-byte table at 0x2bcc2.
 * Raw word inputs encode signed game-coordinate differences. */
uint16_t powergoal_direction(uint16_t dx, uint16_t dy, const uint8_t atan_table[513]);
/* ROM 0x2bc1c, including 0x2bc3a and Q15 cosine helper 0x200e. */
powergoal_polar powergoal_distance_direction(uint16_t dx, uint16_t dy,
                                            const uint8_t atan_table[513],
                                            const int16_t cosine_q15[256]);
#endif
