/* Offline EN bus probe. Sample each oscillator separately before the four
 * stereo buses sum. One row per lifetime, including stops before a restart. */
#include "es_clock.h"
#include <stdio.h>
#include <stdlib.h>

enum { WINDOW=298 }; /* approximately 10 ms at 29761 Hz */
typedef struct {
    Osc osc;
    unsigned began, acc, bank, pitch, peak, running_before;
    unsigned recent[WINDOW];
} Voice;
static Voice voices[32];
static unsigned running, origin, measuring, max_running, max_nonzero, max_signal;
static unsigned time_now, max_starts, starts, impact, busy, loud;

/* ES5505 compute_tables(8,4,4), 20-bit bus input, no board gain. */
static unsigned gain(unsigned reg) {
    return ((16+((reg>>8)&15))<<11)>>(16-(reg>>12));
}

static void finish(Voice *v, const char *why, unsigned until) {
    unsigned last=0;
    for (unsigned i=0;i<WINDOW;++i) {
        if (v->recent[i]>last) last=v->recent[i];
        v->recent[i]=0;
    }
    if (measuring)
        printf("%td,%u,%u,%s,%u,%u,%u,%u,%u,%u\n",v-voices,v->began-origin,
            until-origin,why,v->bank,v->acc,v->pitch,v->running_before,v->peak,last);
    v->peak=0;
    v->osc.running=0;
    --running;
}

static void tick(const unsigned char *rom) {
    unsigned nonzero=0, signal=0;
    if (measuring && running>max_running) max_running=running;
    for (Voice *v=voices;v<voices+32;++v) {
        Osc *o=&v->osc;
        if (!o->running) continue;
        const uint16_t *r=o->reg;
        unsigned l=gain(r[8]), right=gain(r[9]);
        if (l || right) ++nonzero;
        int x=es_sample(o,rom);
        unsigned magnitude=abs((int)(((int64_t)x*(l>right?l:right))>>11));
        if (magnitude>=525) ++signal; /* -60 dBFS peak, either channel */
        v->recent[time_now%WINDOW]=magnitude;
        if (magnitude>v->peak) v->peak=magnitude;
        advance_phase(o,r[0],r[1]/2,(uint32_t)r[2]<<16|r[3],(uint32_t)r[4]<<16|r[5]);
        if (!o->running) finish(v,"end",time_now+1);
    }
    if (measuring) {
        if (time_now==origin+impact) loud=signal;
        if (nonzero>max_nonzero) max_nonzero=nonzero;
        if (signal>max_signal) max_signal=signal;
        if (starts>max_starts) max_starts=starts;
    }
    starts=0;
    ++time_now;
}

int main(int argc, char **argv) {
    if (argc!=2) return 1;
    FILE *bus=fopen(argv[1],"rb");
    static unsigned char rom[4*2*1024*1024];
    if (!bus) { perror(argv[1]); return 1; }
    if (fread(rom,1,sizeof rom,stdin)!=sizeof rom) return 1;
    unsigned char record[8];
    puts("slot,begin,end,reason,bank,acc,pitch,prior,peak,last10ms");
    while (fread(record,1,8,bus)==8) {
        uint32_t at=(uint32_t)record[3]<<24 | record[2]<<16 | record[1]<<8 | record[0];
        while (time_now<at) tick(rom);
        unsigned slot=record[4], reg=record[5], value=record[7]<<8 | record[6];
        if (slot==255) {
            for (Voice *v=voices;v<voices+32;++v)
                if (v->osc.running) finish(v,"capture",at);
            fprintf(stderr,"%u,%u,%u,%u,%u,%u,%u\n",max_running,max_nonzero,
                    max_signal,max_starts,impact,busy,loud);
            return 0;
        }
        if (slot==254) {
            if (!measuring) { origin=at; measuring=1; }
            if (reg==1) { impact=at-origin; busy=running; }
            continue;
        }
        Voice *v=voices+slot;
        Osc *o=&v->osc;
        if (reg>12) {
            /* High-page history, in O4,O3,O3prev,O2,O2prev,O1 order.
             * The second delays shift before the next filter evaluation. */
            static const int pole[]={3,2,-1,1,-1,0};
            int p=pole[reg-13];
            if (p>=0) o->pole[p]=(int16_t)value;
            continue;
        }
        o->reg[reg]=value;
        if (reg==0) {
            if (value&3) {
                if (o->running) finish(v,"stop",at);
            } else if (!o->running) {
                v->began=at;
                v->acc=o->phase;
                v->bank=o->reg[12];
                v->pitch=o->reg[1];
                v->running_before=running++;
                ++starts;
                o->running=1;
            }
            o->reverse=!!(value&64);
        } else if (reg==10) o->phase=(o->phase&65535)|((uint32_t)value<<16);
        else if (reg==11) o->phase=(o->phase&0x1fff0000)|value;
        else if (reg==12) o->bank=(value&3)<<20;
    }
    fputs("ES trace missing end marker\n",stderr);
    return 1;
}
