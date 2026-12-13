/* Power Goal2.5O keeper state6, original1daac..1dd96 and reached recovery
 *1d914..1da62. See docs/keeper-state6.md and keeper-state6/routine-map.json. */
#include "recovered_keeper_state6.h"
#include "recovered_keeper_animation.h"
#include "recovered_movement.h"

#define BASE UINT32_C(0x400000)
#define BALL UINT32_C(0x413b48)
static uint16_t r16(const uint8_t *p){return (uint16_t)((uint16_t)p[0]*256u+p[1]);}
static uint32_t r32(const uint8_t *p){return (uint32_t)r16(p)*65536u+r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<0x8000u?(int32_t)v:(int32_t)v-65536;}
static int64_t s32(uint32_t v){return v<UINT32_C(0x80000000)?(int64_t)v:(int64_t)v-INT64_C(4294967296);}
static uint32_t asr32(uint32_t v,unsigned n){return (v>>n)|((v&UINT32_C(0x80000000))?(UINT32_MAX<<(32u-n)):0u);}
static uint8_t asr8(uint8_t v){return (uint8_t)((v>>1)|(v&0x80u));}
static uint16_t abs16(uint16_t v){return s16(v)<0?(uint16_t)(0u-v):v;}
static uint16_t quantize(uint16_t v){return (uint16_t)(((v&0xff00u)|(uint8_t)(v+16u))>>5);}
static uint8_t *ptr(uint8_t *ram,uint32_t address){return ram+address-BASE;}
static void reset_animation(uint8_t *a){w16(a+0x58,0xffff);w16(a+0x5a,0);}
static void continuation(uint8_t *a,uint32_t entry){w32(a+0xde,entry);}
static void change(uint8_t *a,uint16_t state,uint32_t entry){w16(a+0xe2,state);continuation(a,entry);}
static void sequence(const uint8_t *ram,uint8_t *a,uint32_t near,uint32_t middle,uint32_t far)
{uint16_t lod=r16(ram+0xfc48);w32(a+0xe6,lod==0?near:(lod==1?middle:far));}

static void emit(powergoal_keeper_state6_result *out,uint16_t kind,uint16_t id)
{
    powergoal_keeper_event *e=&out->keeper.events[out->keeper.event_count++];
    e->kind=kind;e->id=id;
}
static void render(powergoal_keeper_state6_result *out,const uint8_t *a,uint32_t address,
                   powergoal_keeper_render image)
{
    if(!image.requested)return;
    unsigned index=out->keeper.event_count++;
    powergoal_keeper_event *e=&out->keeper.events[index];
    e->kind=POWERGOAL_KEEPER_RENDER;e->id=image.graphic_id;e->p1=image.render_word;
    e->p2=image.projected_x;e->p3=image.projected_y;e->p4=image.draw_word_50;e->address=image.sort_word_52;
    out->draw_sources[index]=(powergoal_keeper_state6_draw_source){address,r16(a+6),r16(a+8),r16(a+10),0};
}
static int animation(powergoal_keeper_state6_result *out,uint8_t *a,uint32_t address,
                     const uint8_t *rom,int plain)
{
    uint16_t before=r16(a+0x5a);
    powergoal_keeper_render image=plain?powergoal_keeper_animation_plain_tick(a,rom):powergoal_keeper_animation_tick(a,rom);
    render(out,a,address,image);
    /* Original N after the interpreter, including its zero terminator. */
    return (!before&&r16(a+0x58)==0xffffu)||s16(r16(a+0x5a))<0;
}
static void match5(uint8_t *ram,powergoal_keeper_state6_result *out)
{
    emit(out,POWERGOAL_KEEPER_TASK_STOP,0x1f);
    if(!r16(ram+0x10090)){
        w16(ram+0x106ea,0);w16(ram+0x10090,5);emit(out,POWERGOAL_KEEPER_MATCH_WAKE,0x21);
    }
}
static int near_goal(uint16_t x,uint16_t y)
{return abs16(x)>=0x1864u&&abs16(x)<=0x1c00u&&s16(y)>=0xc9c&&s16(y)<=0x1364;}

typedef struct {uint32_t scale;uint16_t x,y;} projection;
/* Original45fa and its4580 height-zero branch. All arithmetic is guest
 * word/long arithmetic; the two original sentinels are preserved. */
static projection project(const uint8_t *ram,uint16_t x,uint16_t y,uint16_t z)
{
    uint16_t dx=(uint16_t)(x-(uint16_t)((uint16_t)(r16(ram+0x8144)-r16(ram+0xfc4c))<<4));
    uint16_t dy=(uint16_t)(y-(uint16_t)((r16(ram+0x813c)-r16(ram+0xfc4e)+16u)<<4));
    uint32_t numerator,product,scale;uint16_t denominator,row;int32_t sum;
    if(!z){
        numerator=(uint32_t)(s16(r16(ram+0xfc20))*s16(dy));
        product=(uint32_t)(s16(dy)*s16(r16(ram+0xfc24)));
        sum=(int32_t)s32(asr32((uint32_t)s16((uint16_t)(product>>16)),3))+s16(r16(ram+0xfc2c));
        denominator=(uint16_t)sum;
        if(sum<=0)return (projection){0,dx,0xff00};
        uint32_t quotient=(uint32_t)(s32(numerator)/s16(denominator));
        uint32_t projected_row=asr32(quotient,4);row=(uint16_t)projected_row;
        if(s16(row)>=0&&s32(projected_row)<0)return (projection){0,dx,0xff00};
        if(s16(row)>=0&&row<224u)scale=r32(ram+0xf820+row*4u);
        else scale=(uint32_t)(s16(row)*s16(r16(ram+0xfc28)))+r32(ram+0xf820);
    }else{
        numerator=(uint32_t)r16(ram+0xfc24)*z+(uint32_t)(s16(r16(ram+0xfc26))*s16(dy));
        numerator=asr32(numerator,3);
        numerator=(uint32_t)(s16((uint16_t)(numerator>>16))*s16(r16(ram+0xfc2e)));
        product=(uint32_t)(s16(r16(ram+0xfc24))*s16(dy));
        sum=s16((uint16_t)(asr32(product,3)>>16))+s16(r16(ram+0xfc2c));
        denominator=(uint16_t)sum;
        if(sum<=0)return (projection){0,dx,0xff00};
        row=(uint16_t)(s32(numerator)/s16(denominator));
        scale=r32(ram+0xfc2e)/(uint32_t)s16(denominator);
    }
    int64_t product_x=(int64_t)s16(dx)*s32(scale);
    if(product_x<INT64_C(-2147483648)||product_x>INT64_C(2147483647))
        return (projection){0,(uint16_t)(uint32_t)product_x,256};
    uint16_t px=(uint16_t)(asr32((uint32_t)product_x,4)>>16);
    if(z)scale+=((uint32_t)(r16(ram+0xfc26)>>8)*z)>>2;
    return (projection){scale,px,(uint16_t)(row+16u)};
}
/* Original4730..47a2, including signed camera-word tests and ASR.B. */
static uint16_t draw_word(const uint8_t *ram,uint32_t scale)
{
    uint16_t word=(uint16_t)(((UINT32_C(0x40000)-scale)<<6)>>16);
    if(s16(word)<0)return 0;
    uint8_t base=(uint8_t)word;
    int32_t angle=s16(r16(ram+0xfc2a));
    if(!angle||angle>=80)return (uint16_t)((uint16_t)base*257u);
    uint8_t adjust=(uint8_t)((angle<40?40:80)-angle);
    int32_t height=s16(r16(ram+0xfc2c));
    if(height>159)adjust=asr8(adjust);
    else if(height>111){adjust=asr8(adjust);adjust=(uint8_t)(adjust+asr8(adjust));}
    return (uint16_t)((uint16_t)(uint8_t)(base+adjust)*256u+base);
}
/* Original21380. MOVEM.W sign-extends the opponent's height into D4.L;
 *45fa leaves D4 unchanged. The write to +54 is that height, NOT D0's scale.
 * There is no helper-level visibility test before the31a0 request. */
static void opponent_render(uint8_t *ram,uint32_t address,powergoal_keeper_state6_result *out)
{
    uint8_t *v=ptr(ram,address);uint16_t x=r16(v+6),y=r16(v+8),z=r16(v+10);
    projection p=project(ram,x,y,z);w32(v+0x54,(uint32_t)s16(z));
    powergoal_keeper_render image={1,(uint16_t)(0x146eu+(r16(v+0x5e)>>5)),r16(v+0x20),p.x,p.y,draw_word(ram,p.scale),y};
    render(out,v,address,image);
}
/* Original1fcda with table1e72c and its negative-X-only clamp. */
static void ball_offset(uint8_t *ram,const uint8_t *a,const uint8_t *rom)
{
    uint8_t *b=ptr(ram,BALL);unsigned index=r16(a+0xec)&7u;
    uint16_t x=(uint16_t)(r16(a+6)+r16(rom+0x1e72c+index*4u));
    w16(b+6,x);w16(b+8,(uint16_t)(r16(a+8)+r16(rom+0x1e72eu+index*4u)));
    if(s16(x)<0){uint16_t mag=abs16(x);if(mag>0x1c00u)mag=0x1c00u;w16(b+6,(uint16_t)(0u-mag));}
}

powergoal_keeper_state6_result powergoal_keeper_state6_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,uint32_t context_address,
    uint32_t entry,powergoal_keeper_state6_state *state,uint32_t callback_mask,
    const uint8_t *rom,const int16_t q15[256])
{
    powergoal_keeper_state6_result out={0};
    uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL),*v;
    out.handled=1;
    switch(entry){
    case 0x1daac:goto initialize;
    case 0x1dae2:goto approaching;
    case 0x1db0c:goto ready_draw;
    case 0x1db50:goto lofted_guard;
    case 0x1db68:goto shot_guard;
    case 0x1db98:change(a,2,0x1dba8);goto finish;
    case 0x1dba8:goto owner_guard;
    case 0x1dbc4:goto match_guard;
    case 0x1dbda:goto distance;
    case 0x1dc02:goto close_guard;
    case 0x1dc18:goto close_owner;
    case 0x1dc46:goto team_guard;
    case 0x1dc62:goto take_owner;
    case 0x1dc96:goto contact_init;
    case 0x1dcce:goto contact_animation;
    case 0x1dd1c:continuation(a,0x1dcce);goto done;
    case 0x1dd26:goto contact_finished;
    case 0x1dd62:goto area_guard;
    case 0x1dd7e:goto approach_move;
    case 0x1d914:goto held_guard;
    case 0x1d96e:goto held_position;
    case 0x1d9ec:goto outside_draw;
    case 0x1da04:goto recovery_init;
    case 0x1da12:goto recovery;
    case 0x1da52:continuation(a,0x0d01e60a);goto finish;
    default:out.handled=0;out.keeper.external_entry=entry;goto done;
    }
initialize:
    a[0]&=0x7f;reset_animation(a);a[0]&=0xdf;state->a3=r32(ram+0x11b8a);
    {
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        w16(c+10,p.angle);w16(a+0xec,quantize(p.angle));
    }
approaching:
    if(!(ram[0x8115]&7u)){
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        w16(c+10,p.angle);w16(a+0xec,quantize(p.angle));
    }
ready_draw:
    sequence(ram,a,0x21930,0x2195c,0x21988);(void)animation(&out,a,actor_address,rom,0);
    if(r16(ram+0x10090)){change(a,1,0x1db50);goto finish;}
lofted_guard:
    if(b[0]&0x20){change(a,12,0x1db68);goto finish;}
shot_guard:
    if((b[0]&0x10)&&abs16(r16(b+6))<=0x1c00u){
        powergoal_keeper_plan(ram,actor_address,context_address,rom,q15);
        if(c[3]==0x48u)change(a,10,0x1db98);else change(a,2,0x1dba8);
        goto finish;
    }
owner_guard:
    state->a3=r32(ram+0x11b8a);v=ptr(ram,state->a3);
    if(!(v[1]&0x40)){change(a,1,0x1dbc4);goto finish;}
match_guard:
    if(r16(ram+0x10090)){change(a,1,0x1dbda);goto finish;}
distance:
    {
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        w16(a+0x5e,p.angle);if(s16(p.distance)>=0x80)goto area_guard;
    }
    continuation(a,0x1dc02);goto done;
close_guard:
    if(r16(ram+0x10090)){change(a,1,0x1dc18);goto finish;}
close_owner:
    w16(a+4,0);state->a3=r32(ram+0x11b8a);
    if(state->a3==actor_address){match5(ram,&out);continuation(a,0x0d01e600);goto finish;}
team_guard:
    v=ptr(ram,state->a3);
    if((v[0]&1u)==(a[0]&1u)){change(a,1,0x1dc62);goto finish;}
take_owner:
    v=ptr(ram,state->a3);v[1]&=0xbf;emit(&out,POWERGOAL_KEEPER_TASK_STOP,r16(v+0x22));
    powergoal_claim_ball(ram,actor_address);ram[0x1015d]=0xff;b[0]&=0xf7;
    w16(v+8,r16(a+8));w16(v+0x5e,r16(a+0x5e));v[0x5f]=(uint8_t)(v[0x5f]+128u);
contact_init:
    reset_animation(a);sequence(ram,a,0x21f14,0x21f14,0x21f14);c[0x34]=0;
contact_animation:
    if(animation(&out,a,actor_address,rom,0))goto contact_finished;
    if(s16(r16(a+0x58))<2)opponent_render(ram,state->a3,&out);
    if(r16(a+0x58)==2&&!c[0x34]){
        v=ptr(ram,state->a3);v[0x3d]|=4;w32(v+0x82,actor_address);uint16_t id=r16(v+0x22);
        emit(&out,POWERGOAL_KEEPER_TASK_RESUME,id);
        emit(&out,POWERGOAL_KEEPER_STATE6_CALLBACK,id);
        powergoal_keeper_event *event=&out.keeper.events[out.keeper.event_count-1];
        event->p1=(uint16_t)(id<32u?((callback_mask>>id)&1u):0u);event->address=state->a3;
        emit(&out,POWERGOAL_KEEPER_SOUND,0x6c);c[0x34]++;
    }
    continuation(a,0x1dcce);goto done;
contact_finished:
    if(a[0]&1u)b[0]|=0x40;else b[0]&=0xbf;
    w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,0x100);b[0]|=8;
    continuation(a,0x0501d914);goto done;
area_guard:
    if(!near_goal(r16(b+6),r16(b+8))){change(a,9,0x1dd7e);goto finish;}
approach_move:
    v=ptr(ram,state->a3);powergoal_move_actor(a,r16(a+0x5e),(uint16_t)(r16(v+0x42)+8u),q15);
    continuation(a,0x1dae2);goto done;
held_guard:
    if(r16(ram+0x10090)){
        reset_animation(a);sequence(ram,a,0x218ac,0x218bc,0x218cc);(void)animation(&out,a,actor_address,rom,0);
        a[1]&=0xbf;b[0]&=0x7f;change(a,1,0x1d96e);goto finish;
    }
held_position:
    match5(ram,&out);w16(a+10,0);
    if(abs16(r16(a+6))>0x1c00u){
        reset_animation(a);sequence(ram,a,0x21f24,0x21f2c,0x21f2c);w32(a+0xf6,0x226f0);
outside_draw:
        render(&out,a,actor_address,powergoal_keeper_ball_overlay(a,rom));(void)animation(&out,a,actor_address,rom,0);
        continuation(a,0x0201cace);goto finish;
    }
recovery_init:
    reset_animation(a);(void)powergoal_keeper_select_animation(a,0x21098,r16(ram+0xfc48));
recovery:
    w16(a+4,0);render(&out,a,actor_address,powergoal_keeper_ball_plain_overlay(a,rom));
    if(animation(&out,a,actor_address,rom,1)){continuation(a,0x0d01e60a);goto finish;}
    w16(b+0x22,0);w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+64u));
    ball_offset(ram,a,rom);continuation(a,0x1da12);goto done;
finish:
    out.finished=1;
done:
    out.keeper.next_entry=r32(a+0xde);return out;
}

/* Original state10: body/contact and the complete original wait/guard loop.
 * The goal controller can interrupt this task; matchstate2 alone deliberately
 * does not reset it or manufacture an action-completion timer. */
powergoal_keeper_result powergoal_keeper_state10_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,uint32_t context_address,
    uint32_t entry,const uint8_t *rom,const int16_t q15[256])
{
    powergoal_keeper_state6_result out={0};
    uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    switch(entry){
    case 0x1e006:reset_animation(a);a[0]&=0xdf;a[0]&=0x7f;goto ready;
    case 0x1e018:goto ready;
    case 0x1e066:goto pending;
    case 0x1e07c:goto shot;
    case 0x1e0c0:goto possession;
    case 0x1e0e0:goto match;
    case 0x1e0fa:goto lofted;
    case 0x1e134:goto slow;
    case 0x1e176:goto again;
    default:out.keeper.external_entry=entry;goto done10;
    }
ready:
    sequence(ram,a,0x21894,0x2189c,0x218a4);w16(a+0xec,quantize(r16(a+0x70)));
    (void)animation(&out,a,actor_address,rom,0);
    {
        powergoal_keeper_result contact=powergoal_keeper_contact(ram,actor_address,context_address,rom);
        for(unsigned i=0;i<contact.event_count;i++)out.keeper.events[out.keeper.event_count++]=contact.events[i];
        out.keeper.original_result=contact.original_result;
        if(contact.external_entry){
            out.keeper.external_entry=contact.external_entry;out.keeper.external_d0=contact.external_d0;
            out.keeper.external_d1=contact.external_d1;out.keeper.external_d2=contact.external_d2;goto done10;
        }
        if(contact.original_result){powergoal_claim_ball(ram,actor_address);ram[0x1015d]=0xff;}
    }
pending:
    if(c[0x35]){change(a,7,0x1e07c);goto done10;}
shot:
    if(b[0]&0x10u){
        uint16_t x=abs16(r16(b+6));if(x>0x1c00u||x<0x1400u)goto again;
        powergoal_keeper_plan(ram,actor_address,context_address,rom,q15);
        if(c[3]==0x48u)goto again;
        change(a,2,0x1e0c0);goto done10;
    }
possession:
    if(b[0]&0x20u)goto lofted;
    if(a[1]&0x40u){continuation(a,0x0501d914);goto done10;}
match:
    if(r16(ram+0x10090)==2)goto again;
    change(a,1,0x1e0fa);goto done10;
lofted:
    {
        powergoal_keeper_point p=powergoal_keeper_lofted_plan(ram,actor_address,context_address,q15);
        w16(c+6,p.x);w16(c+8,p.y);
        if(c[3]>=0x10u&&c[3]<0x80u&&abs16(r16(b+6))<=0x1c00u){
            powergoal_keeper_lofted_intercept_plan(ram,actor_address,context_address,rom,q15);
            change(a,2,0x1e134);goto done10;
        }
    }
slow:
    if(s16(r16(b+0x22))>=0x20||s16(r16(ram+0x11b88))>=0||!near_goal(r16(b+6),r16(b+8)))goto again;
    {
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        if(s16(p.distance)>0x600)goto again;
    }
    change(a,5,0x1e176);goto done10;
again:
    continuation(a,0x1e018);
done10:
    out.keeper.next_entry=r32(a+0xde);return out.keeper;
}
