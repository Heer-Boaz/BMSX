/* Power Goal 2.5O presentation tasks 4 (0x3ad6) and 3 (0x394c). */
#include "recovered_presentation.h"
#include <string.h>

enum { UPDATE_NIBBLES, RETRY_QUEUE, AFTER_DELAY_YIELD, AFTER_FINAL_YIELD, FINISHED };
static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<0x8000u?(int32_t)v:(int32_t)v-65536;}

uint32_t powergoal_fade_request(uint8_t ram[0x20000],uint32_t argument)
{
    w16(ram+0xf546,(uint16_t)(r16(ram+0xf546)+1u));
    return argument^0x04000000u;
}

void powergoal_fade_begin(const uint8_t ram[0x20000],powergoal_fade_state *s,
                         uint32_t argument,uint16_t word)
{
    memset(s,0,sizeof(*s));
    s->video_address=(uint32_t)(0x626200+s16(r16(ram+0x810c)));
    s->value=word;s->interval=(uint16_t)argument;
    s->control=(uint8_t)(argument>>24);s->remaining=(uint8_t)(argument>>16);
}

powergoal_fade_event powergoal_fade_tick(uint8_t ram[0x20000],powergoal_fade_state *s,uint8_t accepted)
{
    powergoal_fade_event event={0};
    if(s->phase==FINISHED){event.finished=1;return event;}
    if(s->phase==AFTER_FINAL_YIELD){
        w16(ram+0xf546,(uint16_t)(r16(ram+0xf546)-1u));
        s->phase=FINISHED;event.finished=1;return event;
    }
    if(s->phase==AFTER_DELAY_YIELD){
        uint16_t old=s->accumulator;
        s->accumulator=(uint16_t)(old-16u);
        /* Signed BGT after SUBI.W, including its overflow flag. */
        if(s16(old)>16){event.yielded=1;return event;}
        s->phase=UPDATE_NIBBLES;
    }
    if(s->phase==UPDATE_NIBBLES){
        for(unsigned n=0;n<4;n++){
            s->value=(uint16_t)((s->value<<4)|(s->value>>12));
            if(s->control&(1u<<(3u-n))){
                unsigned value=s->value&15u;
                if(s->control&0x80u){if(value<15)value++;}
                else if(value)value--;
                s->value=(uint16_t)((s->value&0xfff0u)|value);
            }
        }
        /* DBRA leaves D3.low=ffff, so the subsequent TST.L/BEQ is not
         * an early-exit test for an unchanged/saturated video word. */
        s->accumulator=(uint16_t)(s->accumulator+s->interval);
        s->phase=RETRY_QUEUE;
    }
    event.queue_requested=1;event.video_address=s->video_address;
    event.value=s->value;event.count_minus_one=223;
    if(!accepted){
        s->accumulator=(uint16_t)(s->accumulator-16u);
        event.yielded=1;return event;
    }
    uint8_t old=s->remaining;
    s->remaining=(uint8_t)(old-1u);
    /* BGT after SUBQ.B: 0x80 -> 0x7f has signed overflow and does not
     * continue, despite the positive result byte. */
    if(old>=2u && old<=0x7fu){
        if(s16(s->accumulator)<0)s->accumulator=0;
        s->phase=AFTER_DELAY_YIELD;
    }else s->phase=AFTER_FINAL_YIELD;
    event.yielded=1;return event;
}

enum { PAL_READ, PAL_AFTER_READ, PAL_UPDATE, PAL_WRITE, PAL_AFTER_WRITE,
       PAL_INTERVAL, PAL_FINISHED };
static int source_word(const uint8_t *ram,const uint8_t *program,uint32_t size,uint32_t address,uint16_t *value)
{
    if(address>=0x400000u && address<=0x41fffeu){*value=r16(ram+address-0x400000u);return 1;}
    if(address<size && size-address>=2u){*value=r16(program+address);return 1;}
    return 0;
}
uint32_t powergoal_palette_expand_word(const uint8_t *program,uint16_t word)
{
    uint32_t red=program[0x34f8+(((word>>11)&30u)|((word>>3)&1u))];
    uint32_t green=program[0x34f8+(((word>>7)&30u)|((word>>2)&1u))];
    uint32_t blue=program[0x34f8+(((word>>3)&30u)|((word>>1)&1u))];
    return (red<<16)|(green<<8)|blue;
}
static int decode_colors(const uint8_t *ram,const uint8_t *program,uint32_t size,
                         uint32_t address,uint8_t *target,unsigned count)
{
    for(unsigned i=0;i<count;i++){
        uint16_t word;if(!source_word(ram,program,size,address+2u*i,&word))return 0;
        uint32_t color=powergoal_palette_expand_word(program,word);
        target[3u*i]=(uint8_t)(color>>16);target[3u*i+1]=(uint8_t)(color>>8);target[3u*i+2]=(uint8_t)color;
    }
    return 1;
}

int powergoal_palette_begin(const uint8_t ram[0x20000],const uint8_t *program,uint32_t size,
                            powergoal_palette_state *s,uint32_t descriptor)
{
    if(descriptor<0x400000u || descriptor>0x41fff6u || size<0x3518u)return 0;
    const uint8_t *record=ram+descriptor-0x400000u;
    uint16_t group=r16(record+4);
    unsigned count=(((group>>9)&7u)+1u)*16u;
    if(count>64u)return 0;
    memset(s,0,sizeof(*s));s->descriptor_address=descriptor;
    s->video_address=0x440000u+(uint32_t)((group&0x1ffu)<<6);
    s->color_count=(uint16_t)count;s->remaining=record[0]?record[0]:255;
    s->step=record[1]?record[1]:1;s->interval=r16(record+2);
    if(group&0x4000u)return 1;
    uint32_t source=r32(record+6);
    if(group&0x8000u){
        for(unsigned n=0;n<count/16u;n++){
            uint32_t pointer=source+2u*n;uint16_t displacement;
            if(!source_word(ram,program,size,pointer,&displacement) ||
               !decode_colors(ram,program,size,pointer+(uint32_t)s16(displacement),s->target+48u*n,16))return 0;
        }
    }else if(!decode_colors(ram,program,size,source,s->target,count))return 0;
    return 1;
}

static powergoal_palette_event palette_finished(uint8_t *ram,powergoal_palette_state *s)
{
    powergoal_palette_event event={0};
    w16(ram+0xf546,(uint16_t)(r16(ram+0xf546)-1u));
    s->phase=PAL_FINISHED;event.finished=1;return event;
}

powergoal_palette_event powergoal_palette_tick(uint8_t ram[0x20000],powergoal_palette_state *s,
                                               uint8_t accepted,uint8_t busy,const uint8_t *rgb)
{
    powergoal_palette_event event={0};
    if(s->phase==PAL_FINISHED){event.finished=1;return event;}
    if(s->phase==PAL_AFTER_WRITE){
        if(s16(s->accumulator)>0)s->accumulator=(uint16_t)(s->accumulator-16u);
        if(busy && busy<128u){event.yielded=1;return event;}
        if(!s->changed)return palette_finished(ram,s);
        s->remaining=(uint8_t)(s->remaining-1u);
        if(!s->remaining)return palette_finished(ram,s);
        if(s16(s->accumulator)>0){s->phase=PAL_INTERVAL;event.yielded=1;return event;}
        s->accumulator=(uint16_t)(s->accumulator+s->interval);s->phase=PAL_UPDATE;
    }else if(s->phase==PAL_INTERVAL){
        uint16_t old=s->accumulator;s->accumulator=(uint16_t)(old-16u);
        if(s16(old)>16){event.yielded=1;return event;}
        s->accumulator=(uint16_t)(s->accumulator+s->interval);s->phase=PAL_UPDATE;
    }else if(s->phase==PAL_AFTER_READ){
        w32(ram+s->descriptor_address-0x400000u,0);
        s->accumulator=s->interval;s->phase=PAL_UPDATE;
    }
    if(s->phase==PAL_READ){
        event.operation=POWERGOAL_PALETTE_READ_RGB;event.queue_requested=1;
        event.video_address=s->video_address;event.count_minus_one=(uint16_t)(s->color_count-1u);
        event.rgb=s->current;event.yielded=1;
        if(accepted){memcpy(s->current,rgb,3u*s->color_count);s->phase=PAL_AFTER_READ;}
        return event;
    }
    if(s->phase==PAL_UPDATE){
        s->changed=0;
        for(unsigned i=0;i<3u*s->color_count;i++){
            unsigned current=s->current[i],target=s->target[i];
            if(current!=target){
                s->changed=1;
                if(current<target){unsigned value=current+s->step;current=value>target?target:value;}
                else current=current-target<s->step?target:current-s->step;
                s->current[i]=(uint8_t)current;
            }
        }
        s->phase=PAL_WRITE;
    }
    event.operation=POWERGOAL_PALETTE_WRITE_RGB;event.queue_requested=1;
    event.video_address=s->video_address;event.count_minus_one=(uint16_t)(s->color_count-1u);
    event.rgb=s->current;event.yielded=1;
    if(accepted)s->phase=PAL_AFTER_WRITE;
    else if(s16(s->accumulator)>0)s->accumulator=(uint16_t)(s->accumulator-16u);
    return event;
}
