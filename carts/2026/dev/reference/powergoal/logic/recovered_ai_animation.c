#include "recovered_ai_animation.h"
#include "recovered_walk_animation.h"

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static int32_t sw(uint16_t v){return v<0x8000u?(int32_t)v:(int32_t)v-65536;}
static int32_t sb(uint8_t v){return v<0x80u?(int32_t)v:(int32_t)v-256;}
static uint16_t direction(uint16_t facing)
{return (uint16_t)(((facing&0xff00u)|(uint8_t)(facing+16u))>>5);}
static uint8_t *at(uint8_t *ram,uint32_t address){return ram+(address-0x400000u);}

powergoal_ai_high_ball_image_result powergoal_ai_high_ball_images(
    const uint8_t actor[256],const uint8_t *program,uint32_t entry,
    uint16_t lod,uint32_t projected_scale,
    uint16_t projected_x,uint16_t projected_y)
{
    powergoal_ai_high_ball_image_result result={0};
    if(lod>2 || (entry!=0x31e82u && entry!=0x321d0u)){
        result.external_entry=entry;return result;
    }
    if((uint16_t)(projected_x+224u)>=448u ||
       (uint16_t)(projected_y+128u)>=384u)return result;
    uint16_t slot=(uint16_t)(lod+(projected_scale<0x20000u?3u:0u));
    uint16_t facing=r16(actor+0x5e),pose=r16(actor+0x5a),offset;
    uint32_t table;
    if(entry==0x31e82u){
        table=0x31ef2u;offset=(uint16_t)((facing>>4)&12u);
    }else{
        table=0x32252u;offset=r16(program+0x32242u+(uint32_t)(facing>>5)*2u);
    }
    result.scale_for_conversion=projected_scale<0x20000u?projected_scale*2u:projected_scale;
    result.body_graphic_id=(uint16_t)(r16(program+table+(uint32_t)slot*2u)+offset+pose);
    result.body_render_word=r16(actor+0x20);
    result.shadow_graphic_id=0x3d5u;
    result.body_visible=1;result.shadow_requested=1;
    return result;
}

powergoal_ai_animation_result powergoal_ai_restart_body(
    const uint8_t actor[256],uint16_t base,
    uint16_t projected_x,uint16_t projected_y)
{
    powergoal_ai_animation_result result={0};
    result.render_word=r16(actor+0x20);
    if((uint16_t)(projected_x+224u)>=448u ||
       (uint16_t)(projected_y+112u)>=368u)return result;
    uint16_t facing=(uint16_t)((uint8_t)(actor[0x5f]+16u)>>5);
    result.images[0].graphic_id=(uint16_t)(base+facing);
    result.count=1;
    return result;
}

powergoal_ai_animation_result powergoal_ai_restart_walk_tick(
    uint8_t actor[256],const uint8_t *program,uint32_t entry,uint16_t lod,
    uint16_t projected_x,uint16_t projected_y)
{
    if(lod>2 || (entry!=0x10d24u && entry!=0x10d52u && entry!=0x10d7cu)){
        powergoal_ai_animation_result result={0};result.external_entry=entry;
        return result;
    }
    uint32_t table=entry==0x10d24u?0x10d18u:entry==0x10d52u?0x10d4cu:0x10d70u;
    uint16_t index=(uint16_t)(lod+((entry!=0x10d52u && (actor[1]&0x20u))?3u:0u));
    uint16_t speed=r16(actor+0x88);
    uint16_t phase=(uint16_t)(r16(actor+0x58)+(speed>>3));
    if(phase>=0x50u)phase=0;
    w16(actor+0x58,phase);
    uint16_t pose=(uint16_t)((phase&0xff00u)|(phase&0xf8u));
    uint16_t base=(uint16_t)(r16(program+table+(uint32_t)index*2u)+pose);
    w16(actor+4,speed);
    return powergoal_ai_restart_body(actor,base,projected_x,projected_y);
}

powergoal_ai_animation_result powergoal_ai_official_tick(
    uint8_t actor[256],const uint8_t *program,uint32_t entry,uint16_t lod,
    uint16_t projected_x,uint16_t projected_y)
{
    powergoal_ai_animation_result result={0};
    if(lod>2 || (entry!=0x7b76u && entry!=0x7ba2u)){
        result.external_entry=entry;return result;
    }
    if((uint16_t)(projected_x+224u)>=448u ||
       (uint16_t)(projected_y+112u)>=368u)return result;
    uint16_t pose=0;
    uint32_t table=entry==0x7b76u?0x7b66u:0x7b94u;
    if(entry==0x7b76u)w16(actor+4,0);
    else{
        uint16_t phase=(uint16_t)(r16(actor+0x36)+(r16(actor+0x30)>>3));
        if(phase>=0x50u)phase=0;
        w16(actor+0x36,phase);
        pose=(uint16_t)((phase&0xff00u)|(phase&0xf8u));
    }
    uint16_t facing=(uint16_t)((uint8_t)(actor[0x2d]+16u)>>5);
    result.images[0].graphic_id=(uint16_t)(r16(program+table+(uint32_t)lod*2u)+pose+facing);
    result.count=1;
    w16(actor+0x28,projected_x);w16(actor+0x2a,projected_y);
    return result;
}

powergoal_ai_contact_action_image_result powergoal_ai_contact_action_images(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    uint8_t body_visible)
{
    const uint8_t *a=ram+actor-0x400000u;
    uint16_t pose=r16(a+0x5a);
    powergoal_ai_contact_action_image_result result={0};
    result.body_visible=body_visible;
    if(body_visible){
        uint16_t base=pose?(uint16_t)(0x0f7cu+(uint16_t)(pose<<3)):0x13d1u;
        result.body_graphic_id=(uint16_t)(base+direction(r16(a+0x5e)));
        result.body_render_word=r16(a+0x20);
    }
    if(!pose){
        result.shadow_requested=1;
        result.shadow_graphic_id=0x3d5u;
        result.shadow_render_word=0;
    }
    return result;
}

powergoal_ai_aerial_image_result powergoal_ai_aerial_images(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t *program,
    uint32_t actor,uint16_t lod,uint8_t body_visible,uint8_t enlarged)
{
    const uint8_t *a=ram+actor-0x400000u;
    powergoal_ai_aerial_image_result result={0};
    result.body_visible=body_visible;
    if(body_visible){
        uint32_t table=(a[0x8a]&2u)?0x32472u:0x3247au;
        uint16_t index=(uint16_t)(lod && enlarged?3u:lod);
        uint16_t pose=(uint16_t)(r16(a+0x5a)<<3);
        result.body_graphic_id=(uint16_t)(r16(program+table+(uint32_t)index*2u)+pose+direction(r16(a+0x5e)));
        result.body_render_word=r16(a+0x20);
    }
    result.shadow_graphic_id=0x3d5u;
    result.shadow_render_word=0;
    return result;
}

static uint32_t ordinary_route(uint8_t *a)
{
    uint8_t pending=a[0xfd];
    if(pending){a[0xfd]=0;return pending<0x80u?0x15634u:0x1563cu;}
    if(a[0x60]){a[0x60]--;return 0x32d26u;}
    return 0x156f0u;
}

uint32_t powergoal_ai_animation_route(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                    uint32_t actor,uint16_t selector,
                                    uint32_t opponent)
{
    uint8_t *a=at(ram,actor);
    if(selector==0)return ordinary_route(a);
    if(selector==1){
        uint8_t sector=(uint8_t)((uint8_t)(r16(a+0x7e)-a[0x5f]+16u)>>5);
        if(sector==0 || sector==4)return ordinary_route(a);
        return sector<4?0x15634u:0x1563cu;
    }
    if(selector!=2 && selector!=3)return 0x17aa4u;
    uint8_t *team=at(ram,r32(a+0x66)),*other=at(ram,opponent);
    if(team[0x19])return 0x32bd8u;
    if(sw(r16(ram+0x13b84))>24){
        int32_t value=sb(other[0x48]);
        int32_t half=value>=0?value/2:-((-value+1)/2);
        uint8_t strength=(uint8_t)(half+other[0x46]);
        uint8_t roll=(uint8_t)(r16(ram+0x8114)&(selector==2?31u:15u));
        roll=(uint8_t)(roll+(selector==2?4u:2u)+a[0x46]);
        if(roll>strength)return 0x32bd8u;
    }
    uint8_t opposite=(uint8_t)(r16(a+0x7e)+0x80u-other[0x5f]);
    other[0xfd]=(uint8_t)(opposite<0x80u?1u:0xffu);
    uint8_t relative=(uint8_t)(r16(a+0x7e)-a[0x5f]);
    return relative<0x80u?0x15634u:0x1563cu;
}

static int16_t scaled(int32_t value,uint8_t factor)
{
    if(factor){
        value*=factor;
        value=value>=0?value/256:-((-value+255)/256);
    }
    return (int16_t)value;
}

void powergoal_ai_contact_offset(const uint8_t *program,uint16_t lod,
                                uint16_t facing,uint16_t phase,
                                uint16_t projected_scale,
                                int16_t *pixel_dx,int16_t *pixel_dy)
{
    uint32_t table=r32(program+0xdac8u+(uint32_t)lod*4u);
    uint16_t rounded=(uint16_t)((facing&0xff00u)|(uint8_t)(facing+16u));
    uint16_t row=(uint16_t)((rounded>>3)&0x1cu);
    uint32_t samples=r32(program+table+row);
    uint16_t sample=(uint16_t)(((phase&0xff00u)|(phase&0xf8u))>>2);
    *pixel_dx=scaled(sb(program[samples+sample]),(uint8_t)projected_scale);
    *pixel_dy=scaled(sb(program[samples+sample+1u]),(uint8_t)(projected_scale>>8));
}

powergoal_ai_animation_result powergoal_ai_animation_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t *program,
    uint32_t actor,uint32_t entry,uint16_t lod,
    uint8_t body_visible,uint8_t enlarged,uint16_t projected_scale)
{
    powergoal_ai_animation_result result={0};uint8_t *a=at(ram,actor);
    result.render_word=r16(a+0x20);result.wait_ticks=1;
    if(lod>2){result.external_entry=entry;return result;}
    uint16_t base=0,phase=r16(a+0x58),facing=r16(a+0x5e),speed=r16(a+0x88);
    if(entry==0x156f0u || entry==0x15634u || entry==0x1563cu){
        if(entry==0x156f0u){
            if((a[1]&0x80u) && r16(a+0xb0))w16(a+0xb0,(uint16_t)(r16(a+0xb0)-1u));
            uint16_t index=(uint16_t)(lod && enlarged?3u:lod);
            uint32_t table=(r16(a+0x22)==0x13u || r16(a+0x22)==0x1eu)?0x156d2u:0x156cau;
            base=r16(program+table+(uint32_t)index*2u);
        }else base=r16(program+0x1562cu+(uint32_t)lod*2u);
        if(body_visible){
            uint16_t sound;
            uint16_t id=powergoal_walk_animation_tick(&phase,speed,facing,base,0x50u,
                                                     a[1],ram+0x10842,&sound);
            w16(a+0x58,phase);result.sound_command=sound;
            result.images[result.count++].graphic_id=id;
        }
        if(entry!=0x156f0u){
            uint16_t remaining=r16(a+0xb2);
            if(!remaining){
                remaining=12;
                if(!a[0xae])a[0xaf]=0xff;
                else if(a[0xae]&2u)a[0xaf]=0;
                a[0xae]=(uint8_t)(a[0xae]+(a[0xaf]?1:-1));
            }
            w16(a+0xb2,(uint16_t)(remaining-1u));
            uint32_t table=entry==0x15634u?0x1561cu:0x15624u;
            powergoal_ai_animation_image *overlay=&result.images[result.count++];
            overlay->graphic_id=(uint16_t)(r16(program+table+(uint32_t)lod*2u)+a[0xae]*8u+direction(facing));
            powergoal_ai_contact_offset(program,lod,facing,phase,projected_scale,
                                       &overlay->pixel_dx,&overlay->pixel_dy);
        }
    }else if(entry==0x32d26u || entry==0x32ddcu){
        if(body_visible){
            uint16_t step,index;
            if(entry==0x32d26u){
                uint16_t eighth=(uint16_t)(speed>>3);
                step=(uint16_t)(speed-eighth-(eighth>>1));
                if(step<10u)step=10;
                step>>=3;index=(uint16_t)(lod+(enlarged?3u:0u));
                base=r16(program+0x32dd0u+(uint32_t)index*2u);
            }else{
                step=(uint16_t)(speed>>2);if(!step)step=1;
                base=r16(program+0x32e6cu+(uint32_t)lod*2u);
            }
            phase=(uint16_t)(phase+step);
            if(phase>=(entry==0x32d26u?0x40u:0x50u))phase=0;
            w16(a+0x58,phase);
            result.images[result.count++].graphic_id=(uint16_t)(base+(phase&0x78u)+direction(facing));
        }
    }else if(entry==0x32e78u){
        if(body_visible)result.images[result.count++].graphic_id=(uint16_t)(r16(program+0x32e94u+(uint32_t)lod*2u)+direction(facing));
    }else{result.external_entry=entry;result.wait_ticks=0;}
    return result;
}
