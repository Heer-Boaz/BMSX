#include "recovered_geometry.h"
static uint8_t octant_angle(uint16_t dx, uint16_t dy, const uint8_t *table,
                            uint16_t *dominant, unsigned *octant)
{
    unsigned q=0;
    if (dx&0x8000u) { dx=(uint16_t)(0u-dx); q=2; }
    if (dy&0x8000u) { dy=(uint16_t)(0u-dy); q++; }
    if (dy>dx) { uint16_t t=dx;dx=dy;dy=t;q+=4; }
    *dominant=dx;*octant=q;
    if (!dx) return 0;
    /* EXT.L, LSL.L #8, ADD.L, DIVU.W. Preserve DIVU overflow's unchanged
     * dividend. Both inputs -32768 produce this original edge case. */
    uint32_t numerator=(dy<0x8000u ? (uint32_t)dy : (uint32_t)dy-65536u)*512u;
    uint32_t quotient=numerator/dx;
    uint16_t index=quotient<=0xffffu ? (uint16_t)quotient : (uint16_t)numerator;
    return table[index];
}
static uint16_t quadrant(uint8_t base, unsigned octant)
{
    switch (octant) {
        case 0:return base;
        case 1:return (uint8_t)(0u-base);
        case 2:return (uint8_t)(0x80u-base);
        case 3:return (uint8_t)(base+0x80u);
        case 4:return (uint8_t)(0x40u-base);
        case 5:return (uint8_t)(base-0x40u);
        case 6:return (uint8_t)(base+0x40u);
        default:return (uint8_t)(0u-base-0x40u);
    }
}
uint16_t powergoal_direction(uint16_t dx, uint16_t dy, const uint8_t atan_table[513])
{
    uint16_t dominant;unsigned octant;
    uint8_t base=octant_angle(dx,dy,atan_table,&dominant,&octant);
    return quadrant(base,octant);
}
powergoal_polar powergoal_distance_direction(uint16_t dx, uint16_t dy,
                                            const uint8_t atan_table[513],
                                            const int16_t cosine_q15[256])
{
    uint16_t dominant;unsigned octant;
    uint8_t base=octant_angle(dx,dy,atan_table,&dominant,&octant);
    powergoal_polar result={quadrant(base,octant),0};
    if (dominant) result.distance=(uint16_t)(((uint32_t)dominant*32768u)/(uint16_t)cosine_q15[base]);
    return result;
}
