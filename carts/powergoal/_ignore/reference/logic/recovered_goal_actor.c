/* Original Power Goal2.5O goal actor callbacks, movement and formation.
 * Renderer, scheduler and still-unported action branches stay explicit. */
#include "recovered_goal_actor.h"
#include "recovered_ai_animation.h"
#include "recovered_keeper.h"
#include <string.h>

static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t*p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int sb(uint8_t v){return v<128u?(int)v:(int)v-256;}
static uint16_t addb(uint16_t v,int d){return (uint16_t)((v&0xff00u)|(uint8_t)(v+d));}
static uint32_t swap(uint32_t v){return (v<<16)|(v>>16);}
static uint8_t*at(uint8_t*r,uint32_t a){return r+a-0x400000u;}
static void word(uint32_t*v,uint16_t w){*v=(*v&0xffff0000u)|w;}
static int turn(uint16_t target,uint16_t facing){uint8_t d=(uint8_t)(target-facing);return d?(d&128u)?-1:1:0;}
static uint16_t random_word(uint8_t*r){uint16_t v=(uint16_t)((r16(r+0xe860)^0x9630u)-0x6553u);v=(uint16_t)((v<<2)|(v>>14));w16(r+0xe860,v);return v;}
static void event(powergoal_match_result*out,uint16_t kind,uint16_t id,uint32_t entry,uint32_t a,uint32_t b,uint32_t c){out->events[out->count++]=(powergoal_match_event){kind,id,entry,a,b,c};}
static void task(powergoal_match_result*out,uint16_t kind,uint16_t id,uint32_t entry,uint32_t arg){event(out,kind,id,entry,arg,0,0);}
static void sound(powergoal_match_result*out,uint16_t id){task(out,POWERGOAL_MATCH_SOUND,id,0x1886,0);}
static void stop_sound(powergoal_match_result*out,uint16_t id){task(out,POWERGOAL_MATCH_SOUND_STOP,id,0x1a4e,0);}
static int callback(powergoal_match_result*out,uint8_t*r,uint32_t actor,uint64_t mask){uint16_t id=actor==0x413ac8?0x24:r16(at(r,actor)+0x22);int ok=id<64u&&(mask&(UINT64_C(1)<<id));event(out,POWERGOAL_MATCH_CALLBACK,id,0xb8a,actor,(uint32_t)ok,0);return ok;}
static void registration(powergoal_match_result*out,uint32_t entry){task(out,POWERGOAL_MATCH_REGISTER,0,0xb7e,entry);}
static void camera(uint8_t*r,powergoal_match_result*out,int normal){if(normal)task(out,POWERGOAL_MATCH_TASK_RESTART,0x36,0xa80,0);w16(r+0x10138,normal?0x68:0x78);w16(r+0x1013a,normal?0x58:0x30);r[0x1013e]|=64;}
static void call(powergoal_goal_actor_state*s,uint32_t entry,uint32_t next){s->return_pc[s->depth++]=next;s->entry=entry;}
static void ret(powergoal_goal_actor_state*s){s->entry=s->depth?s->return_pc[--s->depth]:0;}
static uint16_t component(int16_t q,uint16_t n){return (uint16_t)(((uint32_t)((int64_t)q*sw(n))*4u)>>16);}
static void move(uint8_t*a,const int16_t*q){uint16_t angle=r16(a+0x5c),speed=r16(a+0x88);w16(a+4,speed);w16(a+6,(uint16_t)(r16(a+6)+component(q[(uint8_t)angle],speed)));w16(a+8,(uint16_t)(r16(a+8)+component(q[(uint8_t)(angle+192u)],speed)));}
static powergoal_keeper_polar geometry(uint8_t*r,uint8_t*a,uint32_t target,const uint8_t*p,const int16_t*q){return powergoal_keeper_geometry(r,(uint16_t)(target-r16(a+6)),(uint16_t)((target>>16)-r16(a+8)),p,q);}
static uint16_t stopping_distance(uint16_t speed){uint16_t n=(uint16_t)(speed+1u),half=n>>1,byte_next=addb(n,1);return (uint16_t)((uint32_t)byte_next*half+((n&1u)?half+1u:0));}
static void animate_start(powergoal_goal_actor_state*s,const uint8_t*p,uint32_t sequence){s->sequence=sequence;word(&s->d7,r16(p+s->sequence));s->sequence+=2;}
/* Cyclic count/pose pairs. Negative count is the original relative rewind;
 * its target reload is followed by the real initial SUBQ.W/BGT. */
static void animate_cycle(powergoal_goal_actor_state*s,const uint8_t*p){
 for(;;){int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));if(keep)return;
  s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;
  if(sw((uint16_t)s->d7)>=0)return;
  s->sequence=(uint32_t)(s->sequence+sw((uint16_t)s->d7));word(&s->d7,r16(p+s->sequence));s->sequence+=2;
 }
}
static powergoal_goal_actor_render*render_record(powergoal_goal_actor_result*out,const uint8_t*a,uint32_t helper,uint16_t graphic,uint16_t renderword,uint8_t cache,uint8_t layer){
 powergoal_goal_actor_render*g=&out->renders[out->render_count++];g->helper=helper;g->graphic=graphic;g->render_word=renderword;g->x=r16(a+6);g->y=r16(a+8);g->height=0;g->facing=r16(a+0x5e);g->phase=r16(a+0x58);g->cache_projection=cache;g->layer=layer;g->event_index=out->match.count;
 event(&out->match,POWERGOAL_MATCH_RENDER,graphic,helper,renderword,((uint32_t)g->x<<16)|g->y,g->height);return g;
}
static void draw_walk(uint8_t*r,uint8_t*a,powergoal_goal_actor_state*s,const uint8_t*p,uint32_t helper,powergoal_goal_actor_result*out){
 powergoal_ai_animation_result image=powergoal_ai_restart_walk_tick(a,p,helper,r16(r+0xfc48),0,0);
 powergoal_goal_actor_render*g=render_record(out,a,helper,image.images[0].graphic_id,image.render_word,POWERGOAL_GOAL_CACHE_PLAYER,POWERGOAL_GOAL_BODY);g->table=helper==0x10d52?0x10d4c:0x10d70;
 uint16_t phase=r16(a+0x58);s->d6=(uint16_t)(((phase&0xff00u)|(phase&0xf8u))>>2);
}
static void draw_pose(uint8_t*r,uint8_t*a,const uint8_t*p,uint32_t helper,uint32_t table,uint16_t pose,uint16_t extra,uint16_t renderword,int offset,uint8_t cache,powergoal_goal_actor_result*out){
 uint16_t base=(uint16_t)(r16(p+table+r16(r+0xfc48)*2u)+pose+extra);uint16_t graphic=base;
 if(helper==0x10dd6){powergoal_ai_animation_result image=powergoal_ai_restart_body(a,base,0,0);graphic=image.images[0].graphic_id;renderword=image.render_word;}
 powergoal_goal_actor_render*g=render_record(out,a,helper,graphic,renderword,cache,offset?POWERGOAL_GOAL_OVERLAY:POWERGOAL_GOAL_BODY);g->table=table;g->base=base;g->pose=pose;g->contact_offset=(uint8_t)offset;
}
static void batch13(uint8_t*r,uint32_t actor,uint64_t mask,powergoal_match_result*out){for(unsigned side=0;side<2;side++)for(unsigned i=0;i<10;i++){uint32_t address=0x4123c8+side*0xb00+i*256;uint8_t*a=at(r,address);if(address==actor||sw(r16(a))<=0)continue;a[0x3d]|=1;w16(a+0x3e,13);(void)callback(out,r,address,mask);}}
static int formation_claim(uint8_t*r,uint32_t actor){uint8_t*a=at(r,actor),*t=at(r,r32(a+0x66));uint32_t cursor=r32(t+0x4c);uint16_t ordinal=0;while(cursor!=actor){if(at(r,cursor)[1]&1u)ordinal++;if(ordinal>=2)break;cursor+=256;}return ordinal==0&&(uint8_t)(r[0x11b9e]^t[0x17])==0;}
static int effect_condition(uint8_t*r,const uint8_t*a){r[0x107a1]=0;uint16_t x=r16(r+0x139ca),y=r16(r+0x13a4a);if(!x||!y)return 0;if(a[0]&1u){uint16_t z=x;x=y;y=z;}uint16_t diff=(uint16_t)(x-y);if(x<=y)return 0;return diff<2u;}
/* Original15510/1556c, without the distinct14cdc distance decision or
 *14cd4 facing smoothing. The internal wait belongs to the caller coroutine. */
static void draw_kickoff_idle(uint8_t*r,uint8_t*a,powergoal_goal_actor_state*s,const uint8_t*p,powergoal_goal_actor_result*out){
 uint32_t table;uint16_t pose=0,timer=r16(a+0xb0);
 if((a[0xb0]&128u)||sw(timer)<0xe0){a[0xb0]&=127;timer=(uint16_t)(r16(a+0xb0)+1u);w16(a+0xb0,timer);if(sw(timer)<0x160)a[0xb0]|=128;
  if(a[0xab])a[0xab]--;else{a[0xab]=18;a[0xaa]=(uint8_t)((a[0xaa]+8u)&8u);}table=0x15564;pose=a[0xaa];
 }else{if(sw(timer)<=0x180)w16(a+0xb0,(uint16_t)(timer+1u));uint16_t id=r16(a+0x22);table=id==0x13||id==0x1e?0x15508:0x15500;}
 w16(a+0x88,0);w16(a+4,0);s->sequence=table;s->d5=pose;
 uint16_t facing=addb(r16(a+0x5e),16);uint16_t graphic=(uint16_t)(r16(p+table+r16(r+0xfc48)*2u)+pose+(facing>>5));
 powergoal_goal_actor_render*g=render_record(out,a,0x179d0,graphic,r16(a+0x20),POWERGOAL_GOAL_CACHE_PLAYER_TABLE,POWERGOAL_GOAL_BODY);g->table=table;g->pose=pose;
}
static int official_look(uint8_t*r,uint8_t*a){
 if(sw(r16(r+0x10158))>30||r16(r+0x10090)||!r16(r+0xfc2a))return 0;
 uint8_t before=a[0x3a];a[0x3a]--;if(before>1)return 0;a[0x3a]=180;return !(random_word(r)&3u);
}
static int draw_official(uint8_t*r,uint8_t*a,powergoal_goal_actor_state*s,const uint8_t*p,uint32_t helper,powergoal_goal_actor_result*out){
 if(helper==0x7b76&&official_look(r,a)){s->entry=0x7ae6;return 0;}
 uint8_t copy[256];memcpy(copy,a,sizeof(copy));powergoal_ai_animation_result image=powergoal_ai_official_tick(copy,p,helper,r16(r+0xfc48),0,0);
 powergoal_goal_actor_render*g=render_record(out,a,helper,image.images[0].graphic_id,0,POWERGOAL_GOAL_CACHE_OFFICIAL,POWERGOAL_GOAL_BODY);g->table=helper==0x7ba2?0x7b94:0x7b66;g->facing=r16(a+0x2c);g->phase=r16(a+0x36);if(helper==0x7ba2)s->d6=80;return 1;
}
static void official_move(uint8_t*a,const int16_t*q){uint16_t angle=r16(a+0x2e),speed=r16(a+0x30);w16(a+6,(uint16_t)(r16(a+6)+component(q[(uint8_t)angle],speed)));w16(a+8,(uint16_t)(r16(a+8)+component(q[(uint8_t)(angle+192u)],speed)));}

void powergoal_goal_actor_begin(powergoal_goal_actor_state*s,uint32_t actor,uint32_t entry,uint32_t live_d6){memset(s,0,sizeof(*s));s->actor=actor;s->entry=entry;s->d6=live_d6;}
powergoal_goal_actor_result powergoal_goal_actor_tick(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_goal_actor_state*s,const uint8_t*p,const int16_t q[256],const int16_t q15[256],uint16_t projected_x,uint64_t mask){
 powergoal_goal_actor_result out={0};uint8_t*a=at(r,s->actor);if(s->finished){out.match.finished=1;out.match.external_entry=s->entry;out.continuation=s->entry;return out;}
 for(;;)switch(s->entry){
 case 0xf550:registration(&out.match,0x168d6);camera(r,&out.match,0);task(&out.match,POWERGOAL_MATCH_TASK_ALLOC,7,0xa8a,0xf4f6);s->entry=0xf570;break;
 case 0xf570:
  if((uint16_t)(projected_x+0x120u)>=0x240u){out.match.wait_ticks=1;goto done;}
  {uint32_t table=0xf476u+(r16(r+0xe860)&0x78u);s->d7=r32(p+table);s->d5=r16(a+0x20);if(a[0]&1u){s->d5|=0x8000u;word(&s->d7,(uint16_t)(0u-s->d7));}s->d5=swap(s->d5);table=r32(p+table+4);uint16_t n=(uint16_t)(((uint32_t)random_word(r)*r16(p+table))>>16);s->sequence=table+2u+n*2u;s->variant=(uint32_t)(s->sequence+sw(r16(p+s->sequence)));s->sequence=s->variant;s->entry=s->variant;break;}
 case 0xf6f2:case 0xf7a0:
  w16(r+0x10786,0xb8);if(effect_condition(r,a)&&sw((uint16_t)(s->d7>>16))>=0x1000){s->entry=0x52be;break;}
  call(s,0x10c06,s->entry==0xf6f2?0xf718:0xf7c6);break;
 case 0xf718:case 0xf7c6:{int second=s->entry==0xf7c6;uint16_t count=second?120:2;if(!r[0x107a1])count=(uint16_t)(count*2u);else r[0x106c2+(a[0]&1u)]=5;w16(r+0x10778,count);animate_start(s,p,second?0xf78e:0xf6e0);s->entry=second?0xf7ec:0xf73e;break;}
 case 0xf73e:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));if(!keep){s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;if(sw((uint16_t)s->d7)<0){uint16_t before=r16(r+0x10778);w16(r+0x10778,(uint16_t)(before-1u));if(sw(before)<=1){s->entry=r[0x107a1]?0xf9f2:0xf5d8;break;}s->sequence=(uint32_t)(s->sequence+sw((uint16_t)s->d7));word(&s->d7,r16(p+s->sequence));s->sequence+=2;break;}}
  move(a,q);draw_walk(r,a,s,p,0x10d52,&out);draw_pose(r,a,p,0x31a0,0xf6da,r16(p+s->sequence),0,(uint16_t)(s->d5>>16),1,0,&out);out.match.wait_ticks=1;goto done;}
 case 0xf7ec:animate_cycle(s,p);move(a,q);draw_walk(r,a,s,p,0x10d52,&out);draw_pose(r,a,p,0x10dd6,0xf788,r16(p+s->sequence),0,r16(a+0x20),1,0,&out);s->entry=0xf820;out.match.wait_ticks=1;goto done;
 case 0xf820:{uint16_t before=r16(r+0x10778);w16(r+0x10778,(uint16_t)(before-1u));s->entry=sw(before)>1?0xf7ec:r[0x107a1]?0xf9f2:0xf5d8;break;}
 /* The ff04 slide has two real A4 callbacks. ffa6 discards its JSR
  * return only on a rewind; ffbc eventually branches into f5f0 without
  * returning. Keep A4 in table and A3/D5/D7 across every original wait. */
 case 0xff04:w16(r+0x10786,0xb8);call(s,0x10b7a,0xff0e);break;
 case 0xff0e:{int direction=(int)((uint8_t)(a[0x5f]+16u)>>5)-2;
  if(!direction)word(&s->d5,6);else if(direction<0)s->d5&=0x7fffffffu;else s->d5|=0x80000000u;
  a[0x5d]=a[0x5f];w16(r+0x10778,30);r[0x1077a]=a[0x89];r[0x1077b]=0;s->table=0xffa6;animate_start(s,p,0xfedc);s->entry=0xff4c;break;}
 case 0xff4c:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));
  if(!keep){s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;
   if(sw((uint16_t)s->d7)<0){
    if(s->table==0xffa6){uint16_t before=r16(r+0x10778);w16(r+0x10778,(uint16_t)(before-1u));if(sw(before)<=1)s->table=0xffbc;else s->sequence=(uint32_t)(s->sequence+sw((uint16_t)s->d7));word(&s->d7,r16(p+s->sequence));s->sequence+=2;break;}
    animate_start(s,p,0xff9c);s->entry=0xffc2;break;
   }
  }
  move(a,q);uint16_t speed=(uint16_t)(r16(r+0x1077a)-0xc0u);if(sw(speed)<0)speed=0;w16(r+0x1077a,speed);a[0x89]=r[0x1077a];
  draw_pose(r,a,p,0x31a0,0xfed6,r16(p+s->sequence),(uint16_t)s->d5,(uint16_t)(s->d5>>16),0,0,&out);out.match.wait_ticks=1;goto done;}
 case 0xffc2:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));if(!keep){s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;if(!(uint16_t)s->d7){s->entry=0xf5f0;break;}}
  draw_pose(r,a,p,0x10dd6,0xff96,r16(p+s->sequence),0,r16(a+0x20),0,0,&out);out.match.wait_ticks=1;goto done;}
 /* 10296 uses a three-pass WORD programme. The initial count is decremented
  * before the first image; subsequent positive counts draw immediately.
  * The phase is read from the high byte BEFORE ADDI.W #02aa. */
 case 0x10296:w16(r+0x10786,0xb8);call(s,0x10c06,0x102a0);break;
 case 0x102a0:w16(a+0x88,24);w16(r+0x1077a,0);w16(r+0x10778,3);s->sequence=0x10262;word(&s->d5,r16(a+0x5c));s->entry=0x102b8;break;
 case 0x102b8:word(&s->d7,r16(p+s->sequence));s->sequence+=2;s->entry=0x102ba;break;
 case 0x1031a:case 0x102ba:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));if(!keep){s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;if(sw((uint16_t)s->d7)<0){uint16_t before=r16(r+0x10778);w16(r+0x10778,(uint16_t)(before-1u));if(sw(before)<=1){s->entry=0x1031e;break;}s->sequence=(uint32_t)(s->sequence+sw((uint16_t)s->d7));s->entry=0x102b8;break;}}s->entry=0x102ce;break;}
 case 0x102ce:{uint8_t phase=r[0x1077a];w16(r+0x1077a,(uint16_t)(r16(r+0x1077a)+0x2aau));uint8_t delta=(uint8_t)(((uint32_t)((int32_t)q15[(uint8_t)(phase+192u)]*64))>>16);w16(a+0x5c,addb((uint16_t)s->d5,(s->d5&0x80000000u)?delta:-delta));
  move(a,q);draw_walk(r,a,s,p,0x10d52,&out);draw_pose(r,a,p,0x31a0,0x1025c,r16(p+s->sequence),0,(uint16_t)(s->d5>>16),1,0,&out);s->entry=0x102ba;out.match.wait_ticks=1;goto done;}
 case 0x1031e:w16(a+0x5c,(uint16_t)s->d5);w16(a+0x88,32);s->entry=0xf5d8;break;
 /* 10118 first offsets its packed target with the 2062 Q14 vector. The
  * shared geometry helper has exactly the 4dce scratch-byte write; its
  * additional distance calculation has no side effects here. */
 case 0x10118:{w16(r+0x10786,0xb8);powergoal_keeper_polar d=geometry(r,a,s->d7,p,q15);uint8_t angle=(uint8_t)(d.angle+128u);uint16_t x=(uint16_t)((uint16_t)s->d7+component(q[angle],0x200)),y=(uint16_t)((s->d7>>16)+component(q[(uint8_t)(angle+192u)],0x200));s->d7=((uint32_t)y<<16)|x;call(s,0x10b7a,0x10148);break;}
 case 0x10148:{int direction=(int)((uint8_t)(a[0x5d]+16u)>>5)-2;if(!direction){s->entry=0xff0e;break;}if(direction<0)s->d5&=0x7fffffffu;else s->d5|=0x80000000u;w16(a+0x88,16);if(s->d5&0x80000000u)word(&s->d5,(uint16_t)(s->d5-1u));s->sequence=0x100b4;s->d6=0;w16(r+0x1077a,0);s->entry=0x1017e;break;}
 case 0x101ec:case 0x1017a:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));s->entry=keep?0x10192:0x1017e;break;}
 case 0x1018c:case 0x1017e:s->d7=r32(p+s->sequence);s->sequence+=4;if(!s->d7){s->entry=0x101f0;break;}if(s->d7&0x80000000u){s->d7&=0x7fffffffu;call(s,s->d7,0x1018c);break;}word(&s->d5,(uint16_t)s->d7);s->d7=swap(s->d7);s->entry=0x10192;break;
 case 0x10192:{r[0x1077b]=(uint8_t)(r[0x1077b]+s->d6);uint16_t height=0;if(r[0x1077b]){height=(uint16_t)q15[(uint8_t)(r[0x1077b]+192u)]>>7;w16(a+10,height);}move(a,q);
  draw_pose(r,a,p,0x31a0,0x100ae,(uint16_t)s->d5,0,(uint16_t)(s->d5>>16),0,0,&out);powergoal_goal_actor_render*g=&out.renders[out.render_count-1];g->height=height;out.match.events[g->event_index].arg2=height;
  render_record(&out,a,0x3220,0x3d5,0,0,POWERGOAL_GOAL_SHADOW);s->entry=0x1017a;out.match.wait_ticks=1;goto done;}
 case 0x101f0:s->entry=0xf5f0;break;
 /* Real tagged-table JSR targets. fd40 sign-extends only D7.word. There is
  * no scheduler yield between these callbacks and the next LONG load. */
 case 0x101f4:w16(a+0x88,16);ret(s);break;
 case 0x101fc:w16(a+0x88,0);ret(s);break;
 case 0x1023a:w16(a+10,0);w16(r+0x1077a,0);s->d6=4;ret(s);break;
 case 0xfd40:word(&s->d7,(uint16_t)sb((uint8_t)s->d7));sound(&out.match,0x89);ret(s);break;
 case 0x10246:sound(&out.match,0x74);w16(a+10,0);w16(r+0x1077a,0);s->d6=0;ret(s);break;
 /* fe08 is a programme of self-relative WORD subsequences. sequence is
  * physical A3, table is callback A4 and d6 is the full cursor exchanged
  * with A0. The callback may consume that same cursor; do not predecode it
  * into a flat animation or confuse it with the walk helper's D6 phase. */
 case 0xfe08:w16(r+0x10786,0xb8);call(s,0x10b7a,0xfe12);break;
 case 0xfe12:call(s,0x10be2,0xfe16);break;
 case 0xfe16:{uint16_t direction=0x40;
  /* CMPI.W/BPL tests the wrapped result's N flag, not signed Y >= 1000. */
  if((uint16_t)(r16(a+8)-0x1000u)&0x8000u){direction=0xc0;word(&s->d5,3);}
  w16(a+0x5e,direction);w16(a+0x5c,direction);
  uint32_t cursor=r32(p+0xfdf8u+(random_word(r)&12u));w16(r+0x10778,r16(p+cursor));s->d6=cursor+2u;
  s->table=0xfe9c;w32(r+0x10782,0xfd4e);s->entry=0xfe5a;break;}
 case 0xfe5a:{uint32_t cursor=s->d6;s->sequence=(uint32_t)(cursor+sw(r16(p+cursor)));s->d6=cursor+2u;s->entry=0xfe4e;break;}
 case 0xfe4e:word(&s->d7,r16(p+s->sequence));s->sequence+=2;s->entry=0xfe50;break;
 case 0xfe94:case 0xfe50:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));
  if(keep){s->entry=0xfe6a;break;}s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;
  if(!(uint16_t)s->d7){s->entry=0xfe5a;break;}
  s->entry=0xfe64;break;}
 case 0xfe64:if(sw((uint16_t)s->d7)<0){word(&s->d7,(uint16_t)sb((uint8_t)s->d7));call(s,s->table,0xfe6a);break;}s->entry=0xfe6a;break;
 case 0xfe6a:draw_pose(r,a,p,0x31a0,r32(r+0x10782),r16(p+s->sequence),(uint16_t)s->d5,(uint16_t)(s->d5>>16),0,0,&out);s->entry=0xfe94;out.match.wait_ticks=1;goto done;
 case 0xfe9c:{sound(&out.match,0x86);uint16_t before=r16(r+0x10778);w16(r+0x10778,(uint16_t)(before-1u));
  if(sw(before)<=1){uint32_t cursor=s->d6;s->table=(uint32_t)(cursor+sw(r16(p+cursor)));s->d6=cursor+2u;}ret(s);break;}
 case 0xfeb6:if(s->depth)s->depth--;s->sequence=0xfc86;s->d7=0;w32(r+0x10782,0xfc56);if((uint16_t)s->d5)word(&s->d5,4);s->table=0xfd40;s->entry=0xfcd4;break;
 /* FEB6 drops the callback's JSR return before this shared WORD loop.
  * FD40 instead returns normally to FCE4. The zero terminator branches
  * straight to F5F0; it does not add the separate F5D8 walking tail. */
 case 0xfcd4:word(&s->d7,r16(p+s->sequence));s->sequence+=2;s->entry=0xfcd6;break;
 case 0xfd10:case 0xfcd6:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));
  if(keep){s->entry=0xfce4;break;}s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;
  if(!(uint16_t)s->d7){s->entry=0xfd14;break;}if(sw((uint16_t)s->d7)<0){call(s,s->table,0xfce4);break;}s->entry=0xfce4;break;}
 case 0xfce4:draw_pose(r,a,p,0x31a0,r32(r+0x10782),r16(p+s->sequence),(uint16_t)s->d5,(uint16_t)(s->d5>>16),0,0,&out);s->entry=0xfd10;out.match.wait_ticks=1;goto done;
 case 0xfe98:case 0xfd14:s->entry=0xf5f0;break;
 case 0xf5d8:s->d7=39;s->entry=0xf5da;break;
 case 0xf5da:move(a,q);draw_walk(r,a,s,p,0x10d7c,&out);s->entry=0xf5ec;out.match.wait_ticks=1;goto done;
 case 0xf5ec:word(&s->d7,(uint16_t)(s->d7-1u));s->entry=(uint16_t)s->d7!=0xffffu?0xf5da:0xf5f0;break;
 case 0xf5f0:stop_sound(&out.match,0x9e);stop_sound(&out.match,0x89);stop_sound(&out.match,0xb8);stop_sound(&out.match,0xbe);stop_sound(&out.match,0xba);task(&out.match,POWERGOAL_MATCH_TASK_ALLOC,7,0xa8a,0xf538);w32(r+0x1012a,0x413b48);r[0x1013e]|=128;s->entry=0xf630;break;
 case 0xf630:r[0x106eb]=0;w16(r+0x13b4e,0);w16(r+0x13b50,0x1000);w16(r+0x13b52,0);w16(r+0x13b6a,0);w32(r+0x13b74,0);task(&out.match,POWERGOAL_MATCH_TASK_WAKE,7,0xaf8,0xf694);r[0x123c2]=0;task(&out.match,POWERGOAL_MATCH_TASK_WAKE,7,0xaf8,0xf682);s->entry=0xf670;break;
 case 0xf670:batch13(r,s->actor,mask,&out.match);w16(a+0x3e,13);s->entry=0x10608;break;
 case 0x10344:a[0]&=127;registration(&out.match,0x168d6);s->d5=(uint8_t)((r16(r+0x8114)&1u)-(r16(a+0x24)&1u));s->table=s->d5?0x10d7c:0x10422;animate_start(s,p,0x10332);s->entry=0x10378;break;
 case 0x10378:{animate_cycle(s,p);uint8_t*owner=at(r,r32(r+0x11b8a));uint16_t x=0,y=0x1000;
  if(!((owner[0]^a[0])&1u)&&sw(r16(a+0x24))<5){uint16_t v=(uint16_t)(r16(a+8)+0xfd80u);s->d6=(s->d6&0xffffff00u)|(v>=0x1b00u?255u:0u);if(v<0x1b00u){x=r16(owner+6);y=r16(owner+8);}}
  powergoal_keeper_polar d=powergoal_keeper_geometry(r,(uint16_t)(x-r16(a+6)),(uint16_t)(y-r16(a+8)),p,q15);if(sw(d.distance)<=0x400)d.angle=addb(d.angle,(uint8_t)s->d5?-64:64);
  int delta=turn(d.angle,r16(a+0x5c));if((uint8_t)s->d6)delta*=8;uint16_t facing=addb(r16(a+0x5c),delta);w16(a+0x5c,facing);w16(a+0x5e,facing);
  uint16_t speed=(uint16_t)(r16(a+0x88)+1u),limit=(uint16_t)(r16(a+0x40)+8u);if(sw(speed)>sw(limit))speed=limit;w16(a+0x88,speed);move(a,q);
  draw_walk(r,a,s,p,s->table==0x10422?0x10d52:0x10d7c,&out);if(s->table==0x10422)draw_pose(r,a,p,0x10dd6,0x1032c,r16(p+s->sequence),0,r16(a+0x20),1,0,&out);out.match.wait_ticks=1;goto done;}
 case 0x10584:{registration(&out.match,(a[1]&32u)?0x1bedc:0x168d6);a[0]&=127;uint32_t table=(a[1]&32u)?0x1057a:0x10560;uint16_t index=(uint16_t)(((uint32_t)random_word(r)*r16(p+table))>>16);table+=2u+index*8u;s->table=r32(p+table+4);animate_start(s,p,r32(p+table));s->entry=0x105c8;break;}
 case 0x105c8:animate_cycle(s,p);draw_pose(r,a,p,0x10dd6,s->table,r16(p+s->sequence),0,r16(a+0x20),0,1,&out);out.match.wait_ticks=1;goto done;
 case 0x10608:if(a[1]&32u){s->entry=0x1bdf8;break;}registration(&out.match,0x168d6);s->entry=0x10620;break;
 case 0x10620:{if(!(a[1]&1u)){s->entry=0x2d662;break;}if(formation_claim(r,s->actor))event(&out.match,POWERGOAL_GOAL_CLAIM,0,0x2b22a,s->actor,0,0);powergoal_match_point target=powergoal_match_formation_position(r,s->actor,p,0,0);s->d7=((uint32_t)target.y<<16)|target.x;powergoal_keeper_polar d=geometry(r,a,s->d7,p,q15);w16(a+12,d.angle);w16(a+14,d.distance);
  int delta=turn(d.angle,r16(a+0x5c));if(delta){delta*=4;if(sw(d.distance)<=0x400){delta*=2;if(sw(d.distance)<=0x100){delta=0;w16(a+0x5e,r16(a+12));}}a[0x5f]=(uint8_t)(a[0x5f]+delta);w16(a+0x5c,r16(a+0x5e));}
  uint16_t speed=(uint16_t)(r16(a+0x88)+1u),limit=(uint16_t)(r16(a+0x40)+16u);if(sw(speed)>sw(limit))speed=limit;w16(a+0x88,speed);move(a,q);draw_walk(r,a,s,p,0x10d7c,&out);s->entry=0x10698;out.match.wait_ticks=1;goto done;}
 case 0x10698:if((uint16_t)(r16(a+0x5c)-r16(a+12)+16u)>=32u){s->entry=0x10620;break;}call(s,0x10ace,0x106b0);break;
 case 0x106b0:w16(r+0x106de,(uint16_t)(r16(r+0x106de)+1u));out.arrived=1;s->entry=s->actor==r32(r+0x11b8a)?0x106be:0x14ba8;break;
 case 0x106be:registration(&out.match,0x10748);w16(r+0x106ea,0);w16(a+12,(a[0]&1u)?0:128);s->d7=((uint32_t)(r16(a+0x20)|((a[0]&1u)?0x8000u:0))<<16)|0x11b8u;a[0x5f]&=252;s->entry=0x106f8;break;
 case 0x106f8:draw_kickoff_idle(r,a,s,p,&out);s->entry=0x106fa;out.match.wait_ticks=1;goto done;
 case 0x106fa:{int delta=turn(r16(a+12),r16(a+0x5e));if(delta){a[0x5f]=(uint8_t)(a[0x5f]+delta*4);w16(a+0x5c,r16(a+0x5e));s->entry=0x106f8;}else s->entry=0x10700;break;}
 case 0x10700:render_record(&out,a,0x31a0,(uint16_t)s->d7,(uint16_t)(s->d7>>16),POWERGOAL_GOAL_CACHE_PLAYER,POWERGOAL_GOAL_BODY);out.match.wait_ticks=1;goto done;
 case 0x10ace:call(s,0x10ada,0x10ad0);break;
 case 0x10ad0:w16(a+0x88,0);w16(a+4,0);ret(s);break;
 case 0x10ada:w16(r+0x1077c,32);w16(r+0x1077e,16);s->entry=0x10ae6;break;
 case 0x10ae6:case 0x10afe:{powergoal_keeper_polar d=geometry(r,a,s->d7,p,q15);if(s->entry==0x10ae6)w16(a+0x5e,d.angle);w16(a+0x5c,d.angle);w16(a+14,d.distance);uint16_t speed;
  if(sw(d.distance)>sw(stopping_distance(r16(a+0x88)))){speed=(uint16_t)(r16(a+0x88)+1u);if(sw(r16(r+0x1077c))<=sw(speed))speed=r16(r+0x1077c);}else{speed=(uint16_t)(r16(a+0x88)-1u);if(sw(speed)<=sw(r16(r+0x1077e)))speed=r16(r+0x1077e);}w16(a+0x88,speed);
  if(sw(d.distance)>32){move(a,q);draw_walk(r,a,s,p,0x10d7c,&out);s->entry=0x10afe;out.match.wait_ticks=1;goto done;}s->d7=swap(s->d7);w32(a+6,s->d7);ret(s);break;}
 case 0x10b7a:case 0x10b94:{powergoal_keeper_polar d=geometry(r,a,s->d7,p,q15);if(s->entry==0x10b7a)w16(a+0x5e,d.angle);w16(a+0x5c,d.angle);w16(a+14,d.distance);uint16_t speed=r16(a+0x88);if(sw(speed)<sw(r16(r+0x1077c))){speed=(uint16_t)(speed+1u);w16(a+0x88,speed);}if(sw(d.distance)>sw(speed)){move(a,q);draw_walk(r,a,s,p,0x10d7c,&out);s->entry=0x10b94;out.match.wait_ticks=1;goto done;}s->d7=swap(s->d7);w32(a+6,s->d7);ret(s);break;}
 case 0x10be2:{uint16_t before=r16(a+0x88);w16(a+0x88,(uint16_t)(before-1u));if(sw(before)>1){move(a,q);draw_walk(r,a,s,p,0x10d7c,&out);out.match.wait_ticks=1;goto done;}w16(a+0x88,0);w16(a+4,0);ret(s);break;}
 case 0x10c06:call(s,0x10b7a,0x10c0a);break;
 case 0x10c0a:w16(a+12,(a[0]&1u)?128:0);w16(a+0x5e,r16(a+0x5e)&0xf8u);s->entry=0x10c20;break;
 case 0x10c20:{int delta=turn(r16(a+12),r16(a+0x5e));if(!delta){ret(s);break;}a[0x5f]=(uint8_t)(a[0x5f]+delta*8);w16(a+0x5c,r16(a+0x5e));move(a,q);draw_walk(r,a,s,p,0x10d7c,&out);out.match.wait_ticks=1;goto done;}
 case 0x7108:{powergoal_keeper_polar d=geometry(r,a,0x12000000u,p,q15);uint16_t maximum=(uint16_t)(d.distance/60u);if(sw(maximum)<16)maximum=16;w16(a+0x32,maximum);s->d7=0x12000000u;call(s,0x7c60,0x713e);break;}
 case 0x7c60:{powergoal_keeper_polar d=geometry(r,a,s->d7,p,q15);w16(a+0x2e,d.angle);w16(a+0x2c,d.angle);w16(a+14,d.distance);uint16_t speed=r16(a+0x30);
  if(sw(d.distance)>sw(stopping_distance(speed))){speed=(uint16_t)(speed+1u);if(sw(r16(a+0x32))<=sw(speed))speed=r16(a+0x32);}else{int positive=sw(speed)>1;speed=(uint16_t)(speed-1u);if(!positive)speed=0;}w16(a+0x30,speed);w16(a+4,speed);
  if(sw(d.distance)>16){official_move(a,q);if(!draw_official(r,a,s,p,0x7ba2,&out))break;out.match.wait_ticks=1;goto done;}s->d7=swap(s->d7);w32(a+6,s->d7);w16(a+4,0);w32(a+0x30,0);ret(s);break;}
 case 0x713e:w16(a+12,0xc0);w16(a+0x2e,r16(a+0x2e)&0xfcu);s->entry=0x714e;break;
 case 0x714e:if(!draw_official(r,a,s,p,0x7b76,&out))break;s->entry=0x7162;out.match.wait_ticks=1;goto done;
 case 0x7162:{int delta=turn(r16(a+12),r16(a+0x2e));if(delta){a[0x2f]=(uint8_t)(a[0x2f]+delta*4);w16(a+0x2c,r16(a+0x2e));s->entry=0x714e;break;}w16(a+0x30,0);w16(a+0x2e,0xc0);w16(r+0x106de,(uint16_t)(r16(r+0x106de)+1u));out.arrived=1;s->entry=0x6fa8;break;}
 case 0x6fa8:s->depth=0;registration(&out.match,0x70e0);r[0x10151]=r[0x10150]=0;w32(a,0);a[0x3b]=0;a[0x3c]=255;w32(a+0x20,0x413b48);s->entry=0x6fd0;break;
 case 0x6fd0:{uint8_t*target=at(r,r32(a+0x20));powergoal_keeper_polar d=powergoal_keeper_geometry(r,(uint16_t)(r16(target+6)-r16(a+6)),(uint16_t)(r16(target+8)-r16(a+8)),p,q15);w16(a+14,d.distance);int delta=turn(d.angle,r16(a+0x2e));if(delta){delta*=2;uint8_t distance=(uint8_t)(r16(a+0x2e)-d.angle);if(distance&128u)distance=(uint8_t)(0u-distance);if(sb(distance)>=delta){a[0x2f]=(uint8_t)(a[0x2f]+delta);a[0x2f]&=254;w16(a+0x2c,r16(a+0x2e));}}
  a[0x3b]=sw(d.distance)>(r16(a+0x30)?0x400:0x500)?255:0;uint32_t helper=0x7b76;
  if(!r16(r+0x10090)){uint16_t speed=r16(a+0x30);if(a[0x3b]){speed=(uint16_t)(speed+1u);if(sw(speed)>16)speed=16;}else{int positive=sw(speed)>1;speed=(uint16_t)(speed-1u);if(!positive)speed=0;}w16(a+0x30,speed);w16(a+4,speed);if(speed){official_move(a,q);helper=0x7ba2;}}
  if(!draw_official(r,a,s,p,helper,&out))break;
  out.match.wait_ticks=1;goto done;}
 case 0x7a64:registration(&out.match,0x70e0);animate_start(s,p,0x7a3e);s->entry=0x7a76;break;
 case 0x7a76:{int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));if(!keep){s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;if(!(uint16_t)s->d7){a[1]&=252;a[0x3c]=255;s->entry=0x6fa8;break;}if(sw((uint16_t)s->d7)<0){word(&s->d7,(uint16_t)sb((uint8_t)s->d7));sound(&out.match,0x71);r[0x107a2]=0;}}
  uint16_t pose=r16(p+s->sequence),base=r16(p+0x7a38u+r16(r+0xfc48)*2u);powergoal_goal_actor_render*g=render_record(&out,a,0x7bd6,(uint16_t)(base+pose),0,POWERGOAL_GOAL_CACHE_OFFICIAL_DIRECT,POWERGOAL_GOAL_BODY);g->table=0x7a38;g->base=base;g->pose=pose;g->facing=r16(a+0x2c);out.match.wait_ticks=1;goto done;}
 case 0x14ba8:case 0x1bdf8:s->finished=1;out.match.finished=1;out.match.external_entry=s->entry;goto done;
 default:out.match.external_entry=s->entry;goto done;
 }
done:out.continuation=s->entry;out.variant=s->variant;return out;
}

void powergoal_goal_worker_begin(powergoal_goal_worker_state*s,uint32_t entry){memset(s,0,sizeof(*s));s->entry=entry;}
powergoal_match_result powergoal_goal_worker_tick(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_goal_worker_state*s,uint64_t mask){
 powergoal_match_result out={0};if(s->finished){out.finished=1;return out;}
 for(;;)switch(s->entry){
 /* PEA0(PC) really pushes cd66/cd78, inside the PEA instruction. MAME
  * independently confirms these addresses. Keep that post-yield RTS target
  * external; do not silently replace the original bytes with a retry loop. */
 case 0xcd64:case 0xcd76:{int second=s->entry==0xcd76;uint16_t n=r16(r+(second?0x10734:0x106f0)),remaining=n;uint32_t list=second?0x410736:0x4106f2;s->entry=second?0xcd78:0xcd66;if(sw(n)<0){s->entry=0xb18;break;}
  for(uint32_t i=0;i<=(uint32_t)n;i++){uint32_t actor=r32(at(r,list+i*6u));uint16_t action=r16(at(r,list+i*6u+4u));if(!action)continue;uint8_t*a=at(r,actor);if(sw(r16(a))<=0||r16(a+10))continue;a[0x3d]|=1;w16(a+0x3e,action);if(callback(&out,r,actor,mask)){uint16_t old=remaining;remaining=(uint16_t)(remaining-1u);if(sw(old)<=1){s->entry=0xb18;break;}}}
  if(s->entry==0xb18)break;
  out.wait_ticks=1;return out;}
 case 0xf4f6:if((uint16_t)(r16(r+0x139ca)+r16(r+0x13a4a)-1u)==0)w16(r+0x10786,0xbe);if(r[0x106ed])w16(r+0x10786,0xbe);if(r[0x106ec])w16(r+0x10786,0xba);s->entry=0xf52a;out.wait_ticks=15;return out;
 case 0xf52a:sound(&out,r16(r+0x10786));s->entry=0xb18;break;
 case 0xf538:s->entry=0xf542;out.wait_ticks=1;return out;
 case 0xf542:sound(&out,0xb1);s->entry=0xb18;break;
 case 0xf682:s->entry=0xf68c;out.wait_ticks=60;return out;
 case 0xf68c:camera(r,&out,1);s->entry=0xb18;break;
 case 0xf694:r[0x13ac8]|=128;if(callback(&out,r,0x413ac8,mask)){s->entry=0xb18;break;}out.wait_ticks=1;return out;
 case 0xb18:s->finished=1;out.finished=1;task(&out,POWERGOAL_MATCH_TASK_EXIT,0,0xb18,0);return out;
 default:out.external_entry=s->entry;return out;
 }
}
powergoal_match_result powergoal_goal_official_dispatch(uint8_t r[POWERGOAL_WORKRAM_BYTES],const uint8_t*p){powergoal_match_result out={0};uint8_t*a=r+0x13ac8;uint16_t flags=r16(a);unsigned index=0;if(flags){while(!(flags&0x8000u)){flags=(uint16_t)(flags<<1);index++;}if(a[0x3c]!=index){r[0x10150]=0;a[0x3c]=(uint8_t)index;out.external_entry=r32(p+0x70a0+index*4u);return out;}}registration(&out,0x70e0);out.finished=1;return out;}
