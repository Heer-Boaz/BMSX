/* Private asset compiler only. Render the oscillators of ONE authored EN key,
 * never an EN sequence. See MAME es5506.cpp: generate_pcm, apply_filters,
 * check_for_end_forward/reverse; on the 5505 LP3/LP4 are bits 10/11. */
#include <stdint.h>
#include <stddef.h>

#include "es_clock.h"

static unsigned render(Osc *o, const unsigned char *rom, int32_t *dst, unsigned frames) {
    unsigned ctrl = o->reg[0], step = o->reg[1]/2;
    uint32_t start = (uint32_t)o->reg[2]<<16 | o->reg[3], end = (uint32_t)o->reg[4]<<16 | o->reg[5];
    unsigned f=0;
    for (; f<frames && o->running; ++f, dst+=8) {
        int x=es_sample(o,rom);
        unsigned pair=(ctrl>>8)&3;
        dst[pair*2]+=x*o->gain[0];dst[pair*2+1]+=x*o->gain[1];
        advance_phase(o,ctrl,step,start,end);
    }
    return f;
}

uint32_t es_key(const unsigned char *rom, unsigned bankmask, const uint16_t *gains, const unsigned char *records, size_t count, int32_t *dst) {
    Osc osc[32]={0};
    uint32_t pos=0, last=0;
    for (size_t j=0; j<count; ++j, records+=8) {
        uint32_t t=(uint32_t)records[3]<<24 | records[2]<<16 | records[1]<<8 | records[0];
        unsigned slot=records[4], reg=records[5], value=records[7]<<8 | records[6];
        if (pos<t) {
            for (int i=0;i<32;++i) if (osc[i].running) {
                uint32_t end=pos+render(osc+i,rom,dst+8*pos,t-pos);
                if (end>last) last=end;
            }
            pos=t;
        }
        if (slot==255) break;
        Osc *o=osc+slot;
        o->reg[reg]=value;
        switch (reg) {
        case 0:
            o->running=!(value&3);o->reverse=!!(value&64);
            break;
        case 8: case 9:
            o->gain[reg-8]=gains[value>>8];
            break;
        case 11:
            o->phase=(uint32_t)o->reg[10]<<16 | value;
            break;
        case 12:
            o->bank=(value&bankmask)<<20;
            break;
        }
    }
    return last;
}
