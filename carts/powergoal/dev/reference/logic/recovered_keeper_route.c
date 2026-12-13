/* Power Goal2.5O state5's loose-ball approach/contact and state7's
 * clearance animation. Exact original blocks and proof: keeper-route. */
#include "recovered_keeper_route.h"
#include "recovered_keeper_animation.h"
#include "recovered_movement.h"

#define BASE UINT32_C(0x400000)
#define BALL UINT32_C(0x413b48)
static uint16_t r16(const uint8_t *p){return (uint16_t)((uint16_t)p[0]*256u+p[1]);}
static uint32_t r32(const uint8_t *p){return (uint32_t)r16(p)*65536u+r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<0x8000u?(int32_t)v:(int32_t)v-65536;}
static uint16_t abs16(uint16_t v){return s16(v)<0?(uint16_t)(0u-v):v;}
static uint16_t quantize(uint16_t v){return (uint16_t)(((v&0xff00u)|(uint8_t)(v+16u))>>5);}
static uint8_t *ptr(uint8_t *ram,uint32_t address){return ram+address-BASE;}
static void reset_animation(uint8_t *a){w16(a+0x58,0xffff);w16(a+0x5a,0);}
static void continuation(uint8_t *a,uint32_t entry){w32(a+0xde,entry);}
static void change(uint8_t *a,uint16_t state,uint32_t entry){w16(a+0xe2,state);continuation(a,entry);}
static void sequence(const uint8_t *ram,uint8_t *a,uint32_t near,uint32_t middle,uint32_t far)
{uint16_t lod=r16(ram+0xfc48);w32(a+0xe6,lod==0?near:(lod==1?middle:far));}
static int animation(powergoal_keeper_result *out,uint8_t *a,const uint8_t *rom)
{
    uint16_t before=r16(a+0x5a);
    powergoal_keeper_render image=powergoal_keeper_animation_tick(a,rom);
    if(image.requested){
        powergoal_keeper_event *e=&out->events[out->event_count++];
        e->kind=POWERGOAL_KEEPER_RENDER;e->id=image.graphic_id;e->p1=image.render_word;
        e->p2=image.projected_x;e->p3=image.projected_y;e->p4=image.draw_word_50;e->address=image.sort_word_52;
    }
    return (!before&&r16(a+0x58)==0xffffu)||s16(r16(a+0x5a))<0;
}
/* Original22b32..22bb6. Difficulty's comparison is SIGNED; coordinate
 * magnitude uses word NEG, then UNSIGNED bounds. AI at difficulty>=10 or
 * globalbit6 extends the inclusive X boundary from1800 to1700. */
static int chase_area(const uint8_t *ram,const uint8_t *a,uint16_t x,uint16_t y)
{
    uint16_t minimum=0x1800;
    if((s16(r16(ram+0x11b9c))>=10 && !ram[r32(a+0x66)-BASE+0x16]) || (ram[0xf7b5]&0x40))minimum=0x1700;
    return abs16(x)>=minimum&&abs16(x)<=0x1c00u&&s16(y)>=0x700&&s16(y)<=0x1900;
}

powergoal_keeper_result powergoal_keeper_route_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,uint32_t context_address,
    uint32_t entry,const uint8_t *rom,const int16_t q15[256])
{
    powergoal_keeper_result out={0};
    uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    switch(entry){
    case 0x1d85e:reset_animation(a);a[0]&=0x5f;goto face_ball;
    case 0x1d870:goto face_ball;
    case 0x1d894:goto ready_draw;
    case 0x1d8be:goto draw;
    case 0x1d8d8:goto contact;
    case 0x1d8ea:goto pending;
    case 0x1d900:goto possession;
    case 0x1da62:goto area;
    case 0x1da7e:goto owner;
    case 0x1da96:goto move;
    case 0x1dd96:reset_animation(a);goto clearance;
    case 0x1dda0:goto clearance;
    case 0x1de06:goto clearance_direction;
    case 0x1de14:goto clearance_draw;
    case 0x1de24:change(a,1,0x1de34);goto done;
    default:out.external_entry=entry;goto done;
    }
face_ball:
    {
        /*4dce returns the angle; geometry's extra distance calculation has
         * no RAM effects and does not participate in this original branch. */
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        w16(c+10,p.angle);w16(a+0x5e,p.angle);w16(a+0xec,quantize(p.angle));
    }
ready_draw:
    sequence(ram,a,0x21930,0x2195c,0x21988);
draw:
    (void)animation(&out,a,rom);
    if(r16(ram+0x10090)){change(a,1,0x1d8d8);goto done;}
contact:
    {
        powergoal_keeper_result hit=powergoal_keeper_contact(ram,actor_address,context_address,rom);
        for(unsigned i=0;i<hit.event_count;i++)out.events[out.event_count++]=hit.events[i];
        out.original_result=hit.original_result;
        if(hit.external_entry){out.external_entry=hit.external_entry;out.external_d0=hit.external_d0;
            out.external_d1=hit.external_d1;out.external_d2=hit.external_d2;goto done;}
        if(hit.original_result){powergoal_claim_ball(ram,actor_address);ram[0x1015d]=0xff;}
    }
pending:
    if(c[0x35]){change(a,7,0x1d900);goto done;}
possession:
    if(a[1]&0x40u){continuation(a,0x1d914);goto done;}
area:
    if(!chase_area(ram,a,r16(b+6),r16(b+8))){change(a,9,0x1da7e);goto done;}
owner:
    if(b[0]&0x80u){change(a,6,0x1da96);goto done;}
move:
    powergoal_move_actor(a,r16(a+0x5e),r16(a+0x40),q15);continuation(a,0x1d870);goto done;
clearance:
    if(a[0]&1u){w16(a+0x5e,0);sequence(ram,a,0x21e94,0x21e94,0x21ed4);}
    else{w16(a+0x5e,128);sequence(ram,a,0x21eb4,0x21eb4,0x21ef4);}
clearance_direction:
    w16(a+0xec,quantize(r16(a+0x5e)));
clearance_draw:
    if(animation(&out,a,rom))change(a,1,0x1de34);else continuation(a,0x1dda0);
done:
    out.next_entry=r32(a+0xde);return out;
}
