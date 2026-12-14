/* Shared ES5505 phase clock for offline instruments and voice accounting.
 * Q9: the output sample precedes the strict end comparison. */
#pragma once
#include <stdint.h>

typedef struct {
    uint16_t reg[13];
    uint32_t phase, bank;
    int32_t pole[4], gain[2];
    int running, reverse;
} Osc;

static int word(const unsigned char *rom, unsigned bank, unsigned address) {
    unsigned p = (bank + (address & 0xfffff)) * 2;
    return (int16_t)(rom[p] << 8 | rom[p+1]);
}

static inline int es_sample(Osc *o, const unsigned char *rom) {
    unsigned ctrl=o->reg[0];
    int k1=o->reg[7]>>4, k2=o->reg[6]>>4;
    uint32_t addr = o->phase>>9, frac = o->phase&511;
    int x = (word(rom,o->bank,addr)*(int)(512-frac)+word(rom,o->bank,addr+1)*(int)frac)>>9;
    int last=0;
    for (int i=0; i<4; ++i) {
        int old=o->pole[i];
        if (i<2 || (i==2 && (ctrl&0xc00)) || (i==3 && (ctrl&0x800))) {
            int k=i<2 || (i==2 && (ctrl&0x400)) ? k1 : k2;
            x=old+k*(x-old)/4096;
        } else {
            x=x-last+k2*old/8192+old/2;
        }
        last=old;o->pole[i]=x;
    }
    return x;
}

static inline void advance_phase(Osc *o, unsigned ctrl, unsigned step, uint32_t start, uint32_t end) {
    o->phase=(o->phase+(o->reverse ? -step : step)) & 0x1fffffff;
    if (o->reverse ? o->phase<start : o->phase>end) {
        if (!(ctrl&8)) o->running=0;
        else if (ctrl&16) {
            o->phase=(2*(o->reverse ? start : end)-o->phase)&0x1fffffff;
            o->reverse^=1;
        } else o->phase=(o->phase+(o->reverse ? end-start : start-end))&0x1fffffff;
    }
}
