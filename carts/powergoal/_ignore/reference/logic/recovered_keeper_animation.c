/* Original Power Goal 2.5O sequence interpreters, not a fixed-rate host loop. */
#include "recovered_keeper_animation.h"

static uint16_t r16(const uint8_t *p) { return (uint16_t)(((uint16_t)p[0]<<8)|p[1]); }
static uint32_t r32(const uint8_t *p) { return ((uint32_t)r16(p)<<16)|r16(p+2); }
static void w16(uint8_t *p,uint16_t v) { p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v; }
static void w32(uint8_t *p,uint32_t v) { w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v); }
static int32_t s16(uint16_t v) { return v<0x8000u ? (int32_t)v : (int32_t)v-65536; }

static powergoal_keeper_render advance(uint8_t *a,const uint8_t *program,int directional)
{
    powergoal_keeper_render event={0};
    const uint8_t *sequence=program+(r32(a+0xe6)&0xffffffu);
    uint16_t index=r16(a+0x58),countdown=r16(a+0x5a);
    uint16_t draw_index=(index&0x8000u) ? 0 : index;
    if ((uint16_t)(r16(a+0x4c)+0xe0u)<0x1c0u &&
        (uint16_t)(r16(a+0x4e)+0x70u)<0x170u) {
        event.requested=1;
        event.graphic_id=r16(sequence+4u*draw_index+2u);
        event.render_word=r16(a+0x20);
        if (directional) {
            event.graphic_id=(uint16_t)(event.graphic_id+r16(a+0xec));
            if (s16(r16(a+10))>=10) event.render_word=(a[0]&1u) ? 0x32u : 0x31u;
        }
        event.projected_x=r16(a+0x4c);event.projected_y=r16(a+0x4e);
        event.draw_word_50=r16(a+0x50);event.sort_word_52=r16(a+0x52);
    }
    w16(a+0x5a,(uint16_t)(countdown-1u));
    if (countdown) return event;
    index=(uint16_t)(index+1u);w16(a+0x58,index);
    uint16_t graphic=r16(sequence+4*s16(index)+2);
    if (graphic==0) {
        w16(a+0x5a,0);w16(a+0x58,0xffffu);
    } else if (graphic==0xffffu) {
        w16(a+0x58,0);w16(a+0x5a,r16(sequence));
    } else w16(a+0x5a,r16(sequence+4*s16(index)));
    return event;
}

powergoal_keeper_render powergoal_keeper_animation_tick(uint8_t actor[256],const uint8_t *program)
{
    return advance(actor,program,1);
}
powergoal_keeper_render powergoal_keeper_animation_plain_tick(uint8_t actor[256],const uint8_t *program)
{
    return advance(actor,program,0);
}

powergoal_keeper_render powergoal_keeper_ball_overlay(const uint8_t actor[256],const uint8_t *program)
{
    powergoal_keeper_render event={0};
    const uint8_t *table=program+(r32(actor+0xf6)&0xffffffu);
    uint16_t index=r16(actor+0x58);
    if (index&0x8000u) index=0;
    event.requested=1;
    event.graphic_id=(uint16_t)(r16(table+2u*index)+r16(actor+0xec));
    event.projected_x=r16(actor+0x4c);event.projected_y=r16(actor+0x4e);
    event.draw_word_50=r16(actor+0x50);event.sort_word_52=r16(actor+0x52);
    return event;
}

powergoal_keeper_render powergoal_keeper_ball_plain_overlay(const uint8_t actor[256],const uint8_t *program)
{
    powergoal_keeper_render event=powergoal_keeper_ball_overlay(actor,program);
    event.graphic_id=(uint16_t)(event.graphic_id-r16(actor+0xec));
    return event;
}

int powergoal_keeper_select_animation(uint8_t actor[256],uint32_t entry,uint16_t lod)
{
    unsigned team=actor[0]&1u;
    uint32_t body,ball=0;
    switch(entry){
    case 0x20ab8:body=team?0x2235c:0x22394;ball=team?0x225d0:0x225ea;break;
    case 0x20b6a:body=team?0x223cc:0x223ec;ball=team?0x22604:0x22612;break;
    case 0x20c1c:body=team?0x2240c:0x22414;ball=team?0x22620:0x22622;break;
    case 0x20cce:body=team?0x2241c:0x2242c;break;
    case 0x20312:{
        /* Dispatch uses EC, not facing. Ambiguous buckets 0/4 choose a
         * neighboring explicit-pose sequence from the sign of F1, then
         * overwrite EC with that sequence's original direction literal. */
        static const uint8_t groups[8]={0,0,1,2,2,3,4,5};
        static const uint8_t directions[6]={1,2,3,5,6,7};
        unsigned index=r16(actor+0xec)&7u,group=groups[index];
        if(!(actor[0xf1]&0x80u)){
            if(index==0)group=5;
            else if(index==4)group=3;
        }
        body=(team?0x22044u:0x21fccu)+group*0x14u+(lod<=1?0u:0xf0u);
        ball=0x22720u+team*0x30u+group*8u;
        w16(actor+0xec,directions[group]);
        break;
    }
    case 0x20800:{
        /* ADD.B preserves the incoming facing word's high byte before LSR.W.
         * The stored EC word is not the masked eight-way dispatch index. */
        uint16_t facing=r16(actor+0x5e);
        uint16_t direction=(uint16_t)(((facing&0xff00u)|((facing+16u)&255u))>>5);
        static const uint8_t groups[8]={0,0,1,2,2,3,4,5};
        static const uint32_t sequences[2][2][6]={
            {{0x21fcc,0x221ac,0x21ff4,0x22008,0x221c0,0x22030},
             {0x220bc,0x221d4,0x220e4,0x220f8,0x221e8,0x22120}},
            {{0x22044,0x221ac,0x2206c,0x22080,0x221c0,0x220a8},
             {0x22134,0x221fc,0x2215c,0x22170,0x22210,0x22198}}
        };
        unsigned index=direction&7u,group=groups[index];
        if(!(actor[0xf1]&0x80u)){
            if(index==0)group=5;
            else if(index==4)group=3;
        }
        w16(actor+0xec,direction);
        body=sequences[team][lod<=1?0:1][group];
        break;
    }
    case 0x20d2c:
    case 0x20ec8:{
        uint8_t facing=actor[0x5f];
        unsigned second=(facing&0x80u)!=0;
        if(facing==(team?0u:0x80u))second=(actor[0xf1]&0x80u)==0;
        if(entry==0x20d2c){
            body=0x22224u+team*0x30u+second*0x18u;
            ball=0x226f8u+team*0x14u+second*0xau;
        }else body=(team?0x222a4u:0x22284u)+second*0x10u;
        break;
    }
    case 0x1fd42:
    case 0x2002a:
    case 0x21098:{
        static const uint8_t groups[8]={0,1,6,2,3,4,6,5};
        unsigned group=groups[r16(actor+0xec)&7u];
        if(group==6)group=team?0:3;
        if(entry==0x1fd42){body=(lod<=1?0x21b04u:0x21bacu)+group*0x1cu;ball=0x22624u+group*0xcu;}
        else if(entry==0x2002a){body=(lod<=1?0x21c54u:0x21d74u)+group*0x30u;ball=0x2266cu+group*0x16u;}
        else{body=0x22528u+group*0x1cu;ball=0x22794u+group*0xcu;}
        break;
    }
    default:return 0;
    }
    w32(actor+0xe6,body);
    if(ball)w32(actor+0xf6,ball);
    return 1;
}
