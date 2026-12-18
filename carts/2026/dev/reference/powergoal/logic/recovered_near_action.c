/* Supplied Power Goal2.5O16142 proximity action and real contact/foul path.
 * Original address/table bindings: near-action/routine-map.json. */
#include "recovered_near_action.h"
#include "recovered_keeper.h"
#include <string.h>
static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t*p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint8_t*at(uint8_t*r,uint32_t a){return r+a-0x400000u;}
static void word(uint32_t*v,uint16_t n){*v=(*v&0xffff0000u)|n;}
static uint16_t component(int16_t q,uint16_t n){return (uint16_t)(((uint32_t)((int64_t)q*sw(n))*4u)>>16);}
static void event(powergoal_near_action_events*out,uint16_t kind,uint16_t id,uint32_t actor)
{out->events[out->event_count++]=(powergoal_near_action_event){kind,id,actor};}

powergoal_near_action_events powergoal_near_action_contact(
    uint8_t r[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t kind,uint16_t forward,uint16_t half_x,
    uint16_t half_y,const int16_t q[256])
{
    powergoal_near_action_events out={0};uint8_t*a=at(r,actor);
    if(sw(r16(a+0x78))<0)return out;
    uint8_t angle=(uint8_t)(r16(a+0x7e)-r16(a+0x5e));uint16_t distance=r16(a+0x80);
    uint16_t x=(uint16_t)(component(q[angle],distance)-forward+half_x);
    if(x>(uint16_t)(half_x*2u))return out;
    uint16_t y=(uint16_t)(component(q[(uint8_t)(angle+192u)],distance)+half_y);
    if(y>(uint16_t)(half_y*2u))return out;
    uint32_t target=r32(a+0x7a);uint8_t*o=at(r,target);if(o[1]&32u)return out;
    if(!(kind&0x8000u)){
        uint16_t facing=r16(a+0x5e);w16(o+0x5c,facing);
        w16(o+0x5e,(uint16_t)((facing&0xff00u)|(uint8_t)(facing+128u)));
    }
    w16(o,(uint16_t)(r16(o)|0xc000u));
    w16(o+0x3c,(uint16_t)(r16(o+0x3c)|(UINT32_C(1)<<((kind&0x7fffu)&31u))));
    w32(o+0x82,actor);out.callback_requested=1;out.original_result=0xffff;
    out.callback=(powergoal_near_action_callback){target,r16(o+0x22),0};
    event(&out,POWERGOAL_NEAR_CALLBACK,out.callback.id,target);return out;
}
static uint16_t random_word(uint8_t*r)
{uint16_t n=(uint16_t)((r16(r+0xe860)^0x9630u)-0x6553u);n=(uint16_t)((n<<2)|(n>>14));w16(r+0xe860,n);return n;}
/* Carry from7d64 is the borrow of its final in-range subtraction. */
static int penalty_area(const uint8_t*o)
{
    uint16_t x=(uint16_t)(r16(o+6)+(sw(r16(o+6))<0?0x1c00u:0xec00u));
    return x<0x800u && (uint16_t)(r16(o+8)+0xf900u)<0x1200u;
}
powergoal_near_action_events powergoal_near_action_foul(
    uint8_t r[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint32_t target,const uint8_t*p,const int16_t q15[256])
{
    powergoal_near_action_events out={0};out.original_result=0xffff;
    uint8_t*a=at(r,actor),*o=at(r,target);
    if(r16(r+0x10090)||r[0x10126]||(r[0x13b48]&1u)||(a[1]&32u))return out;
    if((uint16_t)(r16(o+0x4c)+0xc0u)>=0x180u ||
       (uint16_t)(r16(o+0x4e)+0x50u)>=0x150u ||
       (uint16_t)(r16(r+0x13af0)+0xc0u)>=0x180u ||
       (uint16_t)(r16(r+0x13af2)+0x40u)>=0x140u ||r[0x10150])return out;
    if((uint16_t)(r16(o+6)+0x1c00u)>=0x3800u ||
       (uint16_t)(r16(o+8)+0xfd80u)>=0x1b00u)return out;
    powergoal_keeper_polar geo=powergoal_keeper_geometry(r,
        (uint16_t)(r16(o+6)-r16(r+0x13ace)),(uint16_t)(r16(o+8)-r16(r+0x13ad0)),p,q15);
    if(sw(geo.distance)>0x600)return out;
    uint8_t delta=(uint8_t)(geo.angle-r[0x13af5]);
    int signed_delta=delta<128u?(int)delta:(int)delta-256;
    if((uint16_t)(signed_delta+0x48)>=0x90u)return out;
    if((at(r,r32(a+0x66))[0x5f]&16u) && (random_word(r)&63u))return out;
    r[0x107a2]=0;w16(r+0x106d6,0);
    if(penalty_area(o)){
        uint8_t xsign=a[6],side=(a[0]&1u)?0xffu:0;
        uint8_t flag=((side^xsign)&128u)?0:0xffu;
        r[0x107a2]=flag;r[0x106d6]=flag;r[0x107a3]=xsign;
    }
    w32(r+0x10140,sw(r16(a+0x6e))<0?0xffffffffu:r32(a+0x6a));
    w32(r+0x10144,actor);w32(r+0x10148,target);
    w16(r+0x1014c,r16(o+6));w16(r+0x1014e,r16(o+8));
    /*5514: the earlier guard guarantees state0; wake task21 after state3. */
    w16(r+0x106ea,0);w16(r+0x10090,3);out.match_wake=1;out.original_result=0;
    event(&out,POWERGOAL_NEAR_MATCH_WAKE,0x21,0);return out;
}
static void append(powergoal_near_action_events*out,const powergoal_near_action_events*part)
{
    if(part->callback_requested){out->callback_requested=1;out->callback=part->callback;}
    out->match_wake|=part->match_wake;
    for(unsigned i=0;i<part->event_count;i++)out->events[out->event_count++]=part->events[i];
}
/*2c7ba writes the opposite team byte6c, not the contacted actor's team. */
static void team_contact(uint8_t*r,const uint8_t*a)
{
    uint8_t*t=r+((a[0]&1u)?0x139c8u:0x13a48u);
    uint16_t n=(uint16_t)((r16(r+0x11b9c)>>1)+r16(t+0x1a));t[0x6c]=(uint8_t)(0x2au-n);
}
static void render(powergoal_near_action_events*out,const uint8_t*a,uint32_t helper,uint32_t table,uint16_t pose)
{
    out->render_helper=helper;out->player.rendering=1;out->player.render_table=table;
    out->player.pose_offset=pose;out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);
    out->player.render_facing=r16(a+0x5e);out->yielded=1;event(out,POWERGOAL_NEAR_RENDER,0,0);
}
/* Direct15510, deliberately without14cdc's ball-distance idle selection. */
static void idle(uint8_t*a,powergoal_near_action_state*s,powergoal_near_action_events*out)
{
    uint32_t table;uint16_t pose=0,timer=r16(a+0xb0);
    if((a[0xb0]&128u)||sw(timer)<0xe0){
        a[0xb0]&=127u;timer=(uint16_t)(r16(a+0xb0)+1u);w16(a+0xb0,timer);
        if(sw(timer)<0x160)a[0xb0]|=128u;
        if(a[0xab])a[0xab]--;else{a[0xab]=18;a[0xaa]=(uint8_t)((a[0xaa]+8u)&8u);}
        table=0x15564;pose=a[0xaa];s->continuation=0x155c0;
    }else{
        if(sw(timer)<=0x180)w16(a+0xb0,(uint16_t)(timer+1u));
        uint16_t id=r16(a+0x22);table=(id==0x13||id==0x1e)?0x15508u:0x15500u;s->continuation=0x15560;
    }
    w16(a+0x88,0);w16(a+4,0);render(out,a,0x179d0,table,pose);
}
void powergoal_near_action_begin(powergoal_near_action_state*s,uint32_t entry,uint32_t d7,uint32_t known)
{memset(s,0,sizeof(*s));s->entry=entry;s->continuation=entry;s->d7=d7;s->d7_known_mask=known;}
powergoal_near_action_events powergoal_near_action_tick(
    uint8_t r[POWERGOAL_WORKRAM_BYTES],uint32_t actor,powergoal_near_action_state*s,const uint8_t*p,const int16_t q[256],const int16_t q15[256])
{
    powergoal_near_action_events out={0};uint8_t*a=at(r,actor);
    if(s->finished){out.finished=1;out.continuation=s->continuation;return out;}
    for(;;)switch(s->continuation){
    case 0x16142:
        a[0]|=0xa0u;w16(a+0x88,0);w16(a+10,1);w16(a+0x5e,r16(a+0x5c));
        s->sequence=0x161a8;s->counts=0x1619e;s->d6=3;w16(a+0x96,0);
        word(&s->d7,r16(p+s->counts));s->d7_known_mask|=0xffffu;s->counts+=2;
        w16(a+0x58,0);s->continuation=0x1783a;break;
    case 0x1783a:
        render(&out,a,0x17188,0x1613a,(uint16_t)(r16(p+s->sequence)+(r16(a+0x5c)?3u:0u)));
        s->continuation=0x17858;goto done;
    case 0x17858:
        if(r16(a+0x58)==2 && !a[0x96]){
            powergoal_near_action_events contact=powergoal_near_action_contact(r,actor,(uint16_t)s->d6,0xe0,0xe0,0xa0,q);
            append(&out,&contact);
            if(contact.original_result){
                uint32_t target=contact.callback.actor;w32(a+0xa6,target);a[0x96]=0xff;
                if(at(r,target)[1]&64u)team_contact(r,a);
                powergoal_near_action_events foul=powergoal_near_action_foul(r,actor,target,p,q15);append(&out,&foul);
                out.player.sound_commands[out.player.sound_count++]=0x6c;event(&out,POWERGOAL_NEAR_SOUND,0x6c,0);
            }
        }
        word(&s->d7,(uint16_t)(s->d7-1u));
        if((uint16_t)s->d7==0xffffu){
            w16(a+0x58,(uint16_t)(r16(a+0x58)+1u));s->sequence+=2;
            word(&s->d7,r16(p+s->counts));s->counts+=2;
            if(sw((uint16_t)s->d7)<0){s->d6=6;idle(a,s,&out);goto done;}
        }
        s->continuation=0x1783a;break;
    case 0x15560:case 0x155c0:
        word(&s->d6,(uint16_t)(s->d6-1u));
        if((uint16_t)s->d6!=0xffffu){idle(a,s,&out);goto done;}
        if(a[0x96]){powergoal_near_action_events foul=powergoal_near_action_foul(r,actor,r32(a+0xa6),p,q15);append(&out,&foul);}
        a[0]&=0x5fu;w16(a+10,0);s->continuation=a[0x9e]?0x14ba8u:0x1619cu;
        s->finished=1;out.finished=1;goto done;
    default:out.player.external_entry=s->continuation;goto done;
    }
done:out.continuation=s->continuation;return out;
}
powergoal_ai_high_ball_image_result powergoal_near_action_images(
    const uint8_t a[256],const uint8_t*p,uint16_t pose,uint16_t lod,uint32_t scale,uint16_t x,uint16_t y)
{
    powergoal_ai_high_ball_image_result out={0};
    if(lod>2){out.external_entry=0x17188;return out;}
    out.scale_for_conversion=scale;
    if((uint16_t)(x+224u)>=448u || (uint16_t)(y+128u)>=384u)return out;
    if(lod && scale<0x20000u){lod=3;out.scale_for_conversion=scale*2u;}
    out.body_graphic_id=(uint16_t)(r16(p+0x1613a+lod*2u)+pose);out.body_render_word=r16(a+0x20);
    out.body_visible=1;return out;
}
