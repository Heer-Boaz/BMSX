/* Explicit experiment host around reconstructed Power Goal routines.
 * This coordinator, scenario setup and display camera are new host code.
 * See docs/native-preview.md for original boundaries and remaining scope. */
#include "recovered_input.h"
#include "recovered_player.h"
#include "recovered_ball_control.h"
#include "recovered_geometry.h"
#include "recovered_walk_animation.h"
#include "recovered_sound_commands.h"
#include "recovered_contact.h"
#include "recovered_field.h"
#include "recovered_keeper.h"
#include "recovered_match.h"
#include "recovered_announcement.h"
#include "recovered_presentation.h"
#include "recovered_selection.h"
#include "recovered_ai.h"
#include "recovered_ai_support.h"
#include "recovered_ai_actions.h"
#include "recovered_ai_animation.h"
#include "recovered_aerial.h"
#include "recovered_ground_action.h"
#include "recovered_player_reaction.h"
#include "recovered_contact_action.h"
#include "recovered_restart.h"
#include "recovered_high_ball.h"
#include "recovered_goal_actor.h"
#include "recovered_keeper_state6.h"
#include "recovered_goal_result.h"
#include "recovered_camera.h"
#include "recovered_keeper_route.h"
#include "recovered_field_action.h"
#include "recovered_front_ball.h"
#include "recovered_official_contact.h"
#include "recovered_near_action.h"
#include "recovered_foul.h"
#include <stdint.h>
#include <string.h>

#define ACTOR_ADDRESS 0x4123c8u
#define ACTOR_OFFSET 0x123c8u
#define KEEPER_ADDRESS 0x4138c8u
#define KEEPER_OFFSET 0x138c8u
#define CONTEXT_ADDRESS 0x40c13cu
#define CONTEXT_OFFSET 0xc13cu
#define BALL_OFFSET 0x13b48u

static uint8_t ram[POWERGOAL_WORKRAM_BYTES],initial_ram[POWERGOAL_WORKRAM_BYTES];
static uint8_t keeper_template[256],keeper_context[POWERGOAL_KEEPER_CONTEXT_BYTES];
static uint16_t kick_random_wait,kick_random_target;
static const uint8_t *program;
static int16_t q14[256],q15[256];
static uint16_t net_depth[16];
static powergoal_input_state inputs[4];
static powergoal_player_state player;
static powergoal_receive_state receive;
static powergoal_sound_context sound;
static uint32_t tick,shots,packets,contacts,external_entry;
static uint16_t graphic_id,render_x,render_y,sound_events[64];
static uint16_t keeper_graphic,keeper_word,keeper_render_x,keeper_render_y,keeper_render_z;
static int32_t keeper_overlay;
static int32_t keeper_shadow;
static uint16_t keeper_shadow_x,keeper_shadow_y;
static unsigned sound_count,mode,outcome,outcome_ticks,external_component,own_goal;
static int initialized,receiving,ball_task_stopped;
static int has_keeper(void){return mode==1 || mode==3 || mode==4;}

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t signed_word(uint16_t v){return v<0x8000u?(int32_t)v:(int32_t)v-65536;}
static void relations(void){powergoal_update_ball_relations(ram,program+0x2bcc2,q14,q15);}
static void sound_request(uint16_t id)
{
    if(powergoal_sound_start(&sound,program,0x100000,id)==POWERGOAL_SOUND_EMITTED && sound_count<64)
        sound_events[sound_count++]=id;
}
static void drain_packets(void)
{
    uint8_t packet[256];
    while(powergoal_sound_pop_packet(&sound,packet,sizeof(packet))>0)packets++;
}
static void unsupported(uint32_t entry,unsigned component)
{external_entry=entry;external_component=component;outcome=4;}
static void table_render(uint32_t table,uint16_t offset,uint16_t facing,uint16_t x,uint16_t y)
{
    render_x=x;render_y=y;
    facing=(uint16_t)((facing&0xff00u)|(uint8_t)(facing+16u));
    graphic_id=(uint16_t)(r16(program+table+4)+offset+(facing>>5));
}

#include "match_host.inc"
#include "team_host.inc"

/* Modes are useful isolated experiments, not original match selections:
 * 0 free practice; 1 keeper throw; 2 unguarded goal; 3 keeper kick;
 * 4 full-roster kickoff with original team AI and automatic human selection.
 * Mode3 takes its two fixed random words from a recorded original kick.
 * The original target-distance decision still selects the release action. */
void powergoal_demo_reset(unsigned requested_mode)
{
    if(!initialized)return;
    mode=requested_mode<=4?requested_mode:0;
    memcpy(ram,initial_ram,sizeof(ram));
    memset(&player,0,sizeof(player));memset(&receive,0,sizeof(receive));
    memset(inputs,0xff,sizeof(inputs));
    tick=shots=packets=contacts=external_entry=0;sound_count=0;receiving=0;
    outcome=outcome_ticks=external_component=own_goal=0;ball_task_stopped=0;
    keeper_shadow=-1;keeper_shadow_x=keeper_shadow_y=0;
    if(mode==4){team_reset();return;}
    for(unsigned team=0;team<2;team++)for(unsigned n=0;n<11;n++)
        w16(ram+0x123c8+team*0xb00+n*0x100,0);
    uint8_t *a=ram+ACTOR_OFFSET,*b=ram+BALL_OFFSET,*k=ram+KEEPER_OFFSET;
    memcpy(a,initial_ram+ACTOR_OFFSET,256);
    a[0]&=0x1fu;a[1]=(uint8_t)((a[1]&0x80u)|1u);
    uint16_t start_x=has_keeper()?(uint16_t)-5400:(mode==2?(uint16_t)-5900:0);
    w16(a+6,start_x);w16(a+8,4096);w16(a+10,0);
    w16(a+4,0);w16(a+0x88,0);w16(a+0x58,0);w16(a+0x60,0);
    w16(a+0x5c,128);w16(a+0x5e,128);w16(a+0x6e,0);
    w16(a+0x3c,0);w16(a+0x3e,0);w16(a+0x2c,0);
    memset(a+0x90,0,16);w16(a+0xa4,0);
    w16(a+0x78,0xffff);w16(a+0x80,0xffff);
    memset(b,0,256);w16(b+6,(uint16_t)(start_x-68));w16(b+8,4096);
    w16(b+0x20,128);w16(ram+0x10090,0);
    w16(ram+0x139ca,0);w16(ram+0x13a4a,0);
    w16(ram+0xfc48,0);w16(ram+0xfc4a,0);
    w32(ram+0x13c50,ACTOR_ADDRESS);
    if(mode==3){w16(ram+0x8114,kick_random_wait);w16(ram+0xe860,kick_random_target);}
    if(has_keeper()){
        memcpy(k,keeper_template,sizeof(keeper_template));
        memcpy(ram+CONTEXT_OFFSET,keeper_context,sizeof(keeper_context));
        w16(k+6,(uint16_t)-6656);w16(k+8,4096);w16(k+10,0);
        /* Original normal initializer; captured stats are initialized by it. */
        w32(k+0xde,0x1bf86);w16(k+0xe2,1);w16(k+0xe4,1);
        w16(k+0x4c,0);w16(k+0x4e,0);
    }
    flow_reset();
    (void)powergoal_claim_ball(ram,ACTOR_ADDRESS);relations();
    powergoal_sound_init(&sound);
    sound.guard_408110=ram[0x8110];sound.mode_41011d=ram[0x1011d];
    sound.flags_40f7aa=ram[0xf7aa];sound.guard_40e7cc=ram[0xe7cc];
    graphic_id=(uint16_t)(r16(program+0x156ca+4)+4u);
    render_x=r16(a+6);render_y=r16(a+8);
    keeper_graphic=r16(program+0x218ac+2);keeper_word=5;keeper_overlay=-1;
    keeper_render_x=r16(k+6);keeper_render_y=r16(k+8);keeper_render_z=0;
}

void powergoal_demo_init(const uint8_t *rom,const uint8_t *capture,const uint8_t *keeper_capture,const uint8_t *kick_capture)
{
    program=rom;memcpy(initial_ram,capture,sizeof(initial_ram));
    memcpy(keeper_template,keeper_capture+KEEPER_OFFSET,256);
    memcpy(keeper_context,keeper_capture+CONTEXT_OFFSET,sizeof(keeper_context));
    kick_random_wait=r16(kick_capture+0x8114);kick_random_target=r16(kick_capture+0xe860);
    for(unsigned i=0;i<256;i++){
        q14[i]=(int16_t)signed_word(r16(rom+0x228a+i*2));
        q15[i]=(int16_t)signed_word(r16(rom+0x208a+i*2));
    }
    for(unsigned i=0;i<16;i++)net_depth[i]=r16(rom+0x2b8ec+i*2);
    initialized=1;powergoal_demo_reset(0);
}
static void player_step(void)
{
    powergoal_input_state current=inputs[0];
    if(receiving){
        powergoal_receive_events e=powergoal_receive_player_tick(ram,ACTOR_ADDRESS,&receive,program,q14);
        if(e.external_entry){unsupported(e.external_entry,2);return;}
        if(e.sound_command)sound_request(e.sound_command);
        if(e.rendering)table_render(e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y);
        if(!e.completed)return;
        receiving=0;memset(&player,0,sizeof(player));memset(&current,0xff,sizeof(current));
    }
    powergoal_player_events e=powergoal_player_tick(ram,ACTOR_ADDRESS,&current,&player,q14,program+0x2bcc2);
    if(e.external_entry){unsupported(e.external_entry,1);return;}
    if(e.kicked)shots++;
    for(unsigned i=0;i<e.sound_count;i++)sound_request(e.sound_commands[i]);
    if(e.rendering){
        if(e.render_table)table_render(e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y);
        else{
            uint8_t *a=ram+ACTOR_OFFSET;uint16_t phase=r16(a+0x58),id=0;
            render_x=e.render_x;render_y=e.render_y;
            graphic_id=powergoal_walk_animation_tick(&phase,r16(a+0x88),e.render_facing,
                r16(program+0x156ca+4),0x50,a[1],ram+0x10842,&id);
            w16(a+0x58,phase);if(id)sound_request(id);
        }
    }
}
static void keeper_step(void)
{
    uint8_t *k=ram+KEEPER_OFFSET;
    uint16_t before_match=r16(ram+0x10090);
    /* Original facing-copy1be94; this preview's camera keeps cached projection
     * inside the original clipping rectangle. World coordinates are rendered
     * separately, without claiming the original45fa/4730 camera. */
    if(!(ram[0xf7b5]&0x40u))w16(k+0x5c,r16(k+0x5e));
    w16(k+0x4c,0);w16(k+0x4e,0);
    keeper_render_x=r16(k+6);keeper_render_y=r16(k+8);keeper_render_z=r16(k+10);
    keeper_overlay=-1;keeper_shadow=-1;
    powergoal_keeper_result result=powergoal_keeper_tick(ram,KEEPER_ADDRESS,CONTEXT_ADDRESS,program,q15);
    for(unsigned i=0;i<result.event_count;i++){
        powergoal_keeper_event e=result.events[i];
        if(e.kind==POWERGOAL_KEEPER_SOUND)sound_request(e.id);
        if(e.kind==POWERGOAL_KEEPER_SOUND_STOP)(void)powergoal_sound_stop(&sound,program,0x100000,e.id);
        if(e.kind==POWERGOAL_KEEPER_TASK_STOP && e.id==0x1f)ball_task_stopped=1;
        if(e.kind==POWERGOAL_KEEPER_TASK_RESUME && e.id==0x1f)ball_task_stopped=0;
        if(e.kind==POWERGOAL_KEEPER_GROUND_SHADOW){keeper_shadow=e.id;keeper_shadow_x=e.p1;keeper_shadow_y=e.p2;}
        if(e.kind==POWERGOAL_KEEPER_RENDER){
            if(e.p1==0)keeper_overlay=e.id;
            else{keeper_graphic=e.id;keeper_word=e.p1;}
        }
    }
    if(result.external_entry){unsupported(result.external_entry,3);return;}
    if(k[0xde]==13 && (k[1]&0x40u) && outcome!=2){outcome=2;outcome_ticks=0;}
    if(before_match==5 && !r16(ram+0x10090) && !(k[1]&0x40u)){
        outcome=0;outcome_ticks=0;
    }
}
static void field_step(void)
{
    powergoal_field_events e=powergoal_field_boundaries(ram,net_depth);
    for(unsigned i=0;i<e.count;i++)if(e.events[i].kind==POWERGOAL_FIELD_SOUND)sound_request(e.events[i].id);
    if(!outcome && e.match_request==2){
        powergoal_goal_award award=powergoal_begin_goal_award(ram);
        own_goal=award.own_goal;outcome=1;outcome_ticks=0;
        goal_begin(&award);
    }else if(!outcome && e.match_request==4){outcome=3;outcome_ticks=0;}
}
void powergoal_demo_advance(uint8_t held,unsigned frames)
{
    sound_count=0;
    for(unsigned frame=0;frame<frames;frame++){
        if(outcome==3 || outcome==4)break;
        if(mode==4){
            uint8_t ports[5]={0xff,0xff,0xff,0xff,0xff};
            ports[2]=(uint8_t)(0xffu-(held&15u));if(held&16u)ports[1]&=0xfeu;
            powergoal_sample_inputs(inputs,ports,1);
            for(unsigned i=0;i<4;i++)memcpy(ram+0x13c48+i*128u,&inputs[i],4);
            team_step();if(external_entry)break;
            (void)powergoal_sound_tick(&sound);drain_packets();
            tick++;if(outcome)outcome_ticks++;
            continue;
        }
        flow_step();actor_callbacks();if(external_entry)break;
        if(!outcome){
            uint8_t ports[5]={0xff,0xff,0xff,0xff,0xff};
            ports[2]=(uint8_t)(0xffu-(held&15u));if(held&16u)ports[1]&=0xfeu;
            powergoal_sample_inputs(inputs,ports,1);memcpy(ram+0x13c48,&inputs[0],4);
            (void)powergoal_latch_player_inputs(ram,0x413c48);
            player_step();if(external_entry)break;
            if(!ball_task_stopped)relations();
        }else if(outcome==1 && player.phase==POWERGOAL_PLAYER_GROUND_FOLLOW && !callback_main && !goal_skipped){
            /* The active shot finishes before its celebration callback is
             * queued; pausing the old follow-through would retain shot flags. */
            player_step();if(external_entry)break;
        }
        extras_step();if(external_entry)break;
        if(has_keeper() && (outcome==0 || outcome==2)){keeper_step();if(external_entry)break;}
        /* Original task table0xcfe maps1f to2a40c; keeper9e4 suspends it.
         * The adapter honors both stop and resume, including holding bounces. */
        if(!ball_task_stopped)(void)powergoal_tick_ball_core(ram,q14);
        if(!ball_task_stopped)relations();
        if(!outcome && !ball_task_stopped){
            powergoal_contact_result c=powergoal_contact_fielder_ball(ram,0,q14);
            contacts+=c.contact_count;
            for(unsigned i=0;i<c.event_count;i++){
                powergoal_contact_event e=c.events[i];
                if(e.kind==POWERGOAL_CONTACT_SOUND)sound_request(e.id);
                else if(e.kind==POWERGOAL_CONTACT_CALLBACK && e.actor_address==ACTOR_ADDRESS){
                    receiving=1;memset(&receive,0,sizeof(receive));
                }else if(e.kind==POWERGOAL_CONTACT_CALLBACK){
                    flow_actor *h=flow_actor_at(e.actor_address);
                    if(h){h->receiving=1;memset(&h->receive,0,sizeof(h->receive));}
                }
            }
            if(c.fault_entry){unsupported(c.fault_entry,2);break;}
        }
        if(!ball_task_stopped)field_step();
        (void)powergoal_sound_tick(&sound);drain_packets();
        tick++;if(outcome)outcome_ticks++;
    }
}

void powergoal_demo_snapshot(int32_t out[49])
{
    uint32_t selected=mode==4?team_selected_actor():ACTOR_ADDRESS;
    const uint8_t *a=ram+(selected?selected-0x400000u:ACTOR_OFFSET),*b=ram+BALL_OFFSET,*k=ram+KEEPER_OFFSET;
    out[0]=(int32_t)tick;out[1]=(int32_t)shots;out[2]=receiving?6:(int32_t)player.phase;
    out[3]=(int32_t)external_entry;out[4]=graphic_id;
    out[5]=signed_word(r16(a+6));out[6]=signed_word(r16(a+8));out[7]=signed_word(r16(a+10));
    out[8]=r16(a+0x88);out[9]=r16(a+0x5e);
    out[10]=signed_word(r16(b+6));out[11]=signed_word(r16(b+8));out[12]=signed_word(r16(b+10));
    out[13]=r16(b+0x22);out[14]=r16(b+0x20);out[15]=selected && (b[0]&0x80u)!=0 && r32(ram+0x11b8a)==selected;
    out[16]=(int32_t)sound_count;out[17]=(int32_t)packets;out[18]=r16(a+0x72);out[19]=r16(b+0x3c);
    out[20]=signed_word(render_x);out[21]=signed_word(render_y);
    out[22]=(int32_t)mode;out[23]=(int32_t)outcome;out[24]=(int32_t)external_component;
    out[25]=r16(ram+0x10090);out[26]=r16(ram+0x139ca);out[27]=r16(ram+0x13a4a);out[28]=(int32_t)own_goal;
    out[29]=has_keeper();out[30]=signed_word(r16(k+6));out[31]=signed_word(r16(k+8));out[32]=signed_word(r16(k+10));
    out[33]=k[0xde]?k[0xde]:r16(k+0xe2);out[34]=ram[(mode==4?0xbf3cu:CONTEXT_OFFSET)+3];out[35]=(int32_t)(r32(k+0xde)&0xffffffu);
    out[36]=has_keeper() && (k[1]&0x40u)!=0;out[37]=keeper_graphic;out[38]=keeper_word;out[39]=keeper_overlay;out[40]=0;
    out[41]=signed_word(keeper_render_x);out[42]=signed_word(keeper_render_y);out[43]=(int32_t)contacts;
    out[44]=receiving;out[45]=r16(b);out[46]=(int32_t)outcome_ticks;out[47]=signed_word(keeper_render_z);out[48]=ball_task_stopped;
}
uint16_t powergoal_demo_sound_event(unsigned index){return index<sound_count?sound_events[index]:0;}
const uint8_t *powergoal_demo_ram(void){return ram;}
