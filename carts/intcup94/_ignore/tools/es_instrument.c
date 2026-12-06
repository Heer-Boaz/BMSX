/* Private asset compiler only. Render the oscillators of ONE authored EN key,
 * never an EN sequence. See MAME es5506.cpp: generate_pcm, apply_filters,
 * check_for_end_forward/reverse; on the 5505 LP3/LP4 are bits 10/11. */
#include <stdint.h>
#include <stddef.h>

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

static unsigned render(Osc *o, const unsigned char *rom, int32_t *dst, unsigned frames) {
    unsigned ctrl = o->reg[0], step = o->reg[1]/2;
    uint32_t start = (uint32_t)o->reg[2]<<16 | o->reg[3], end = (uint32_t)o->reg[4]<<16 | o->reg[5];
    int k1 = o->reg[7]>>4, k2 = o->reg[6]>>4;
    unsigned f=0;
    for (; f<frames && o->running; ++f, dst+=8) {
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
        unsigned pair=(ctrl>>8)&3;
        dst[pair*2]+=x*o->gain[0];dst[pair*2+1]+=x*o->gain[1];
        o->phase=(o->phase+(o->reverse ? -step : step)) & 0x1fffffff;
        if (o->reverse ? o->phase<start : o->phase>end) {
            if (!(ctrl&8)) o->running=0;
            else if (ctrl&16) {
                o->phase=(2*(o->reverse ? start : end)-o->phase)&0x1fffffff;
                o->reverse^=1;
            } else o->phase=(o->phase+(o->reverse ? end-start : start-end))&0x1fffffff;
        }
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
