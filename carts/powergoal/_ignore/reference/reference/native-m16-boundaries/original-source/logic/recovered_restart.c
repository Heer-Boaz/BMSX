/* Supplied Power Goal2.5O state4 rule controller and complete corner action.
 * Original task scheduling, camera projection and video workers are explicit
 * event boundaries. All game decisions/counters retain their guest widths. */
#include "recovered_restart.h"
#include "recovered_keeper.h"
#include "recovered_ball_launch.h"
#include "recovered_ai_animation.h"
#include <string.h>
static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t*p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int s8(uint8_t v){return v<128u?(int)v:(int)v-256;}
static uint8_t *at(uint8_t*r,uint32_t a){return r+a-0x400000u;}
static void emit(powergoal_restart_result*r,uint16_t kind,uint16_t id,uint32_t entry,uint32_t a,uint32_t b,uint32_t c){r->match.events[r->match.count++]=(powergoal_match_event){kind,id,entry,a,b,c};}
static void sound(powergoal_restart_result*r,uint16_t id){emit(r,POWERGOAL_MATCH_SOUND,id,0x1886,0,0,0);}
static void stop_sound(powergoal_restart_result*r,uint16_t id){emit(r,POWERGOAL_MATCH_SOUND_STOP,id,0x1a4e,0,0,0);}
static void task(powergoal_restart_result*r,uint16_t kind,uint16_t id,uint32_t entry,uint32_t a){emit(r,kind,id,entry,a,0,0);}
static void cb(powergoal_restart_result*r,uint32_t actor,uint16_t id,uint64_t mask){emit(r,POWERGOAL_MATCH_CALLBACK,id,0xb8a,actor,id<64u?(uint32_t)((mask>>id)&1u):0,0);}
static uint16_t component(int16_t q,uint16_t length){return (uint16_t)(((uint32_t)((int64_t)q*s16(length))*4u)>>16);}
static void vector(uint16_t angle,uint16_t length,const int16_t*q,uint16_t*x,uint16_t*y){*x=component(q[(uint8_t)angle],length);*y=component(q[(uint8_t)(angle+192u)],length);}
static uint16_t rnd(uint8_t*r){uint16_t v=(uint16_t)((r16(r+0xe860)^0x9630u)-0x6553u);v=(uint16_t)((v<<2)|(v>>14));w16(r+0xe860,v);return v;}
static int turn(uint16_t target,uint16_t facing){uint8_t d=(uint8_t)(target-facing);return !d?0:(d&128u)?-1:1;}
static void camera(uint8_t*r,powergoal_restart_result*out,int normal){
 if(normal)task(out,POWERGOAL_MATCH_TASK_RESTART,0x36,0xa80,0);
 w16(r+0x10138,normal?0x68:0);w16(r+0x1013a,normal?0x58:0x100);r[0x1013e]|=64;
}
static uint32_t nearest(uint8_t*r,uint32_t pool,uint16_t x,uint16_t y){
 uint16_t best=0xffff;uint32_t selected=pool;
 for(unsigned i=0;i<10;i++){
  uint8_t*a=at(r,pool+i*0x100u);uint16_t d=0xffff;
  if(r16(a)){int32_t dx=s16((uint16_t)(r16(a+6)-x)),dy=s16((uint16_t)(r16(a+8)-y));d=(uint16_t)(((uint32_t)(dx*dx)+(uint32_t)(dy*dy))>>16);}
  w16(a+0x86,d);
  if(i<9&&s16(r16(a))>0&&best>d){best=d;selected=pool+i*0x100u;}
 }
 return selected;
}
void powergoal_restart_match_begin(powergoal_restart_match_state*s){memset(s,0,sizeof(*s));s->entry=0x557c;}
powergoal_restart_result powergoal_restart_match_tick(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_restart_match_state*s,const uint8_t*p,uint64_t mask){
 powergoal_restart_result out={0};if(s->finished){out.match.finished=1;return out;}
 for(;;)switch(s->entry){
 case 0x557c:{uint16_t state=r16(r+0x10090);s->entry=s16(state)>=8?0xb18:r32(p+0x555c+(uint32_t)s16(state)*4u);break;}
 case 0xd160:
  if(!(r[0x13b49]&0x60u)){s->entry=0xb18;break;}
  w16(r+0x106d6,0);if(r[0xf7b5]&16u)sound(&out,0xa8);
  r[0x1033b]=0;r[0x1015e]=255;r[0x1015d]=255;
  powergoal_release_ball(r,r32(r+0x11b8a));r[0x13b48]|=8;
  s->position=r32(r+0x13b4e);s->entry=0x8276;break;
 case 0x8276:
  if(r16(r+0x10162)){out.match.wait_ticks=1;return out;}
  w16(r+0x106dc,(uint16_t)(r16(r+0x106dc)+1u));
  if(r[0x1011d]&128u){
   if(r16(r+0x106dc)>=40u&&!(r16(r+0xe860)&3u)){s->entry=0xd1b6;break;}
   w32(r+0x106e6,r32(r+0x1014c));w16(r+0x106ea,0);
  }
  w32(r+0x106e6,s->position);
  if(!(r[0x13b49]&32u)){s->entry=0xd35e;break;}
  if((uint8_t)(r[0x106e6]^((r[0x13b48]&64u)?255u:0u))&128u){s->entry=0xd218;break;}
  w16(r+0x106d6,1);w16(r+0x1077a,0);
  s->pool=(r[0x13b48]&64u)?0x4123c8:0x412ec8;
  {uint8_t*t=at(r,r32(at(r,s->pool)+0x66));w16(t+14,(uint16_t)(r16(t+14)+1u));}
  s->x=0x1bc0;if(r[0x106e6]&128u){s->x=(uint16_t)(0u-s->x);w16(r+0x1077a,1);}
  w16(r+0x106e6,s->x);s->y=0x1d40;
  if(s16(r16(r+0x106e8))<=0x1000){s->y=0x2c0;w16(r+0x1077a,(uint16_t)(r16(r+0x1077a)+2u));}
  w16(r+0x106e8,s->y);s->entry=0xd300;out.match.wait_ticks=1;return out;
 case 0xd300:
  s->actor=nearest(r,s->pool,s->x,s->y);
  if(s16(r16(at(r,s->actor)))<=0){out.match.wait_ticks=1;return out;}
  w32(r+0x106d8,s->actor);sound(&out,0x71);s->entry=0xd31e;out.match.wait_ticks=30;return out;
 case 0xd31e:w32(r+0x1012a,s->actor);r[0x1013e]|=128;s->entry=0xd400;break;
 case 0xd400:{uint8_t*a=at(r,s->actor);
  if((a[0]&128u)||s16(r16(a+10))>0){out.match.wait_ticks=1;return out;}
  a[0x3d]|=1;w16(a+0x3e,5);cb(&out,s->actor,r16(a+0x22),mask);
  r[0x13ac8]|=2;cb(&out,0x413ac8,0x24,mask);s->entry=0xb18;break;}
 case 0xb18:s->finished=1;out.match.finished=1;task(&out,POWERGOAL_MATCH_TASK_EXIT,0,0xb18,0);return out;
 default:out.match.external_entry=s->entry;return out;
 }
}
static void body_anchor(powergoal_restart_result*out,const uint8_t*a,uint32_t helper){
 out->render_helper=helper;out->player.rendering=1;out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);out->player.render_facing=r16(a+0x5e);out->render_word=r16(a+0x20);
}
static void draw_walk(uint8_t*r,uint8_t*a,const uint8_t*p,uint32_t helper,powergoal_restart_result*out){
 powergoal_ai_animation_result image=powergoal_ai_restart_walk_tick(a,p,helper,r16(r+0xfc48),0,0);
 body_anchor(out,a,helper);out->direct_graphic=1;out->graphic_id=image.images[0].graphic_id;
}
static void draw_idle(uint8_t*a,powergoal_restart_result*out){
 uint16_t timer=r16(a+0xb0),pose=0;uint32_t table;
 if((a[0xb0]&128u)||s16(timer)<0xe0){
  a[0xb0]&=127;timer=(uint16_t)(r16(a+0xb0)+1u);w16(a+0xb0,timer);if(s16(timer)<0x160)a[0xb0]|=128;
  if(a[0xab])a[0xab]--;else{a[0xab]=18;a[0xaa]=(uint8_t)((a[0xaa]+8u)&8u);}
  table=0x15564;pose=a[0xaa];
 }else{if(s16(timer)<=0x180)w16(a+0xb0,(uint16_t)(timer+1u));uint16_t id=r16(a+0x22);table=(id==0x13||id==0x1e)?0x15508:0x15500;}
 w16(a+0x88,0);w16(a+4,0);body_anchor(out,a,0x179d0);out->player.render_table=table;out->player.pose_offset=pose;
}
static void move(uint8_t*a,const int16_t*q){uint16_t x,y;w16(a+4,r16(a+0x88));vector(r16(a+0x5c),r16(a+0x88),q,&x,&y);w16(a+6,(uint16_t)(r16(a+6)+x));w16(a+8,(uint16_t)(r16(a+8)+y));}
static void aim_start(uint8_t*r,powergoal_restart_result*out){
 uint16_t n=(uint16_t)(r16(r+0x10778)/12u);w16(r+0x1079a,n);w16(r+0x10796,n);w16(r+0x10798,12);r[0x1079d]=255;r[0x1079c]=255;w16(r+0x10794,0);task(out,POWERGOAL_MATCH_TASK_ALLOC,7,0xa8a,0x1091a);
}
static void face_start(uint8_t*a){int d=turn(r16(a+12),r16(a+0x5e));if(d){a[0x5f]=(uint8_t)(a[0x5f]+d*4);w16(a+0x5c,r16(a+0x5e));}}
static void kick(uint8_t*r,uint32_t actor,const uint8_t*p,const int16_t*q,powergoal_restart_result*out){
 uint8_t*a=at(r,actor);uint32_t entry=0x2b01e;
 if(s16(r16(a+0x6e))<0){if(s8(r[0xe860])>=0)entry=s16(rnd(r))<0?0x2b004:0x2b00c;}
 else{uint16_t angle=r16(p+0xdd5c+(r16(a+0x28)&15u)*2u);if(s16(angle)>=0){int d=s8((uint8_t)(angle-r16(r+0x10788)));if(d&&(uint16_t)(d+0x60)<0xc1u)entry=d<0?0x2b004:0x2b00c;}}
 a[0]|=32;uint16_t angle=r16(r+0x10788),distance=r16(r+0x1078a),speed=r16(r+0x1078c);sound(out,s16(distance)>0x800?0x60:0x52);
 out->match.fault_entry=entry==0x2b01e?powergoal_kick_to_distance(r,actor,angle,distance,speed,q):powergoal_curved_kick_to_distance(r,actor,angle,distance,speed,entry==0x2b004?255:1,q);
 out->released=1;out->player.kicked=1;
}
void powergoal_corner_begin(powergoal_corner_state*s,uint32_t actor){memset(s,0,sizeof(*s));s->entry=0xe810;s->actor=actor;}
powergoal_restart_result powergoal_corner_tick(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_corner_state*s,const uint8_t*p,const int16_t q[256],const int16_t q15[256]){
 powergoal_restart_result out={0};uint8_t*a=at(r,s->actor);if(s->finished){out.match.finished=1;out.match.external_entry=0x14ba8;return out;}
 for(;;)switch(s->entry){
 case 0xe810:s->announcement=(a[0]&1u)?(uint16_t)-11:11;s->entry=0x8256;break;
 case 0x8256:
  if(r16(r+0x10162)){out.match.wait_ticks=1;return out;}
  w16(r+0x10162,s->announcement);task(&out,POWERGOAL_MATCH_TASK_RESTART,0x25,0xa80,0);
  r[0x1015d]=0;task(&out,POWERGOAL_MATCH_TASK_ALLOC,7,0xa8a,0xe438);a[0]&=191;r[0x13b48]|=8;
  w32(r+0x13b4e,r32(r+0x106e6));w16(r+0x13b52,0);w16(r+0x13b6a,0);w32(r+0x13b74,0);
  {uint16_t index=r16(r+0x1077a);w32(r+0x10134,r32(p+0xe7f8+index*4u));r[0x1013e]|=32;
   uint16_t angle=r16(p+0xe808+index*2u),x,y;w16(a+12,angle);vector((uint8_t)(angle+128u),128,q,&x,&y);x=(uint16_t)(x+r16(r+0x106e6));y=(uint16_t)(y+r16(r+0x106e8));s->target=((uint32_t)y<<16)|x;}
  w16(a+0x88,16);w16(r+0x1077c,32);w16(r+0x1077e,16);s->entry=0x10ae6;break;
 case 0x10ae6:case 0x10afe:{
  powergoal_keeper_polar d=powergoal_keeper_geometry(r,(uint16_t)(s->target-r16(a+6)),(uint16_t)((s->target>>16)-r16(a+8)),p,q15);
  if(s->entry==0x10ae6){w16(a+0x5e,d.angle);}w16(a+0x5c,d.angle);w16(a+14,d.distance);
  uint16_t d2=(uint16_t)(r16(a+0x88)+1u),d3=d2;d2=(uint16_t)((d2&0xff00u)|(uint8_t)(d2+1u));d3>>=1;
  uint16_t extra=((r16(a+0x88)+1u)&1u)?(uint16_t)(d3+1u):0;d2=(uint16_t)((uint32_t)d2*d3+extra);
  uint16_t speed;
  if(s16(d.distance)>s16(d2)){speed=(uint16_t)(r16(a+0x88)+1u);if(s16(r16(r+0x1077c))<=s16(speed))speed=r16(r+0x1077c);}
  else{speed=(uint16_t)(r16(a+0x88)-1u);if(s16(speed)<=s16(r16(r+0x1077e)))speed=r16(r+0x1077e);}
  w16(a+0x88,speed);
  if(s16(d.distance)>32){move(a,q);draw_walk(r,a,p,0x10d7c,&out);s->entry=0x10afe;out.match.wait_ticks=1;return out;}
  w16(a+6,(uint16_t)s->target);w16(a+8,(uint16_t)(s->target>>16));w16(a+0x88,0);w16(a+4,0);
  w32(r+0x1012a,0x413b48);r[0x1013e]|=128;camera(r,&out,0);(void)powergoal_claim_ball(r,s->actor);out.claimed=1;r[0x13b48]|=8;
  w16(a+0x5e,r16(a+0x5e)&0xfcu);w16(r+0x1077a,r16(a+12));w16(r+0x10778,at(r,r32(a+0x66))[0x16]?180:60);w32(r+0x1078e,r32(r+0x106e6));s->entry=0xe8da;break;}
 case 0xe8da:
  if(r16(r+0x10162)){face_start(a);draw_idle(a,&out);out.match.wait_ticks=1;return out;}
  aim_start(r,&out);r[0x1079e]=0;
  if(s16(r16(a+0x6e))<0){powergoal_polar d=powergoal_release_target(r,s->actor,p,q15);w16(a+12,d.angle&0xfeu);w16(r+0x1078a,d.distance);}
  s->entry=0xe908;break;
 case 0xe908:
  if(r[0x11fea]){draw_idle(a,&out);out.match.wait_ticks=1;return out;}
  if(s16(r16(a+0x6e))>=0){s->buttons=(uint16_t)(((a[0x29]>>4)&3u)^3u);if(s->buttons){draw_idle(a,&out);s->entry=0xea18;out.match.wait_ticks=1;return out;}}
  {uint16_t angle;if(s16(r16(a+0x6e))<0){angle=r16(a+12);w32(a+0x28,0xffffff00u);}else angle=r16(p+0xdd5c+(a[0x29]&15u)*2u);
   int can_turn=s16(r16(a+0x6e))<0||s16(angle)>=0;int d=can_turn?turn(angle,r16(r+0x1077a)):0;r[0x1077b]=(uint8_t)(r[0x1077b]+d);
   if(can_turn&&s16(r16(a+0x6e))<0&&s16(r16(r+0x10778))<=0&&!d){r[0x1079c]=0;r[0x1079e]=255;r[0x107a0]=2;s->sequence=0xe3be;s->entry=0xea58;break;}
   int clamped=0;if(can_turn){uint8_t delta=(uint8_t)(r[0x1077b]-a[13]);int change=31;if(delta&128u){delta=(uint8_t)(0u-delta);change=-31;}if(s8(delta)>31){r[0x1077b]=(uint8_t)(a[13]+change);clamped=1;}}
   if(!clamped&&d){uint16_t x,y;w16(a+0x5e,r16(r+0x1077a));a[0x5f]=(uint8_t)(a[0x5f]+(d<0?64:-64));vector((uint8_t)(r16(r+0x1077a)+128u),128,q,&x,&y);w16(a+6,(uint16_t)(x+r16(r+0x106e6)));w16(a+8,(uint16_t)(y+r16(r+0x106e8)));w16(a+0x88,16);draw_walk(r,a,p,0x10d24,&out);}
   else{w16(a+0x5e,r16(r+0x1077a));draw_idle(a,&out);}
   s->entry=0xe9e6;out.match.wait_ticks=1;return out;}
 case 0xe9e6:
  if(r[0x1079d]){s->entry=0xe908;break;}
  {uint16_t before=r16(r+0x10778);w16(r+0x10778,(uint16_t)(before-1u));if(before||s16(r16(a+0x6e))<0){s->entry=0xe908;break;}}
  r[0x1079e]++;r[0x1079f]=0;r[0x1079c]=0;r[0x1079e]=255;r[0x107a0]=1;s->sequence=0xe3ec;s->entry=0xea58;break;
 case 0xea18:r[0x1079e]++;r[0x1079f]=0;r[0x1079c]=0;r[0x107a0]=(uint8_t)s->buttons;s->entry=0xea28;break;
 case 0xea28:
  if((a[0x2b]>>4)&3u){r[0x1079e]=(uint8_t)(0u-r[0x1079e]);r[0x1079f]=0;s->sequence=0xe3ec;s->entry=0xea58;break;}
  draw_idle(a,&out);s->entry=0xea3c;out.match.wait_ticks=1;return out;
 case 0xea3c:r[0x1079f]++;if(s8(r[0x1079f])<=5){s->entry=0xea28;break;}r[0x1079f]=(uint8_t)(r[0x1079f]-5u);s->sequence=r[0x1079f]?0xe3be:0xe3ec;s->entry=0xea58;break;
 case 0xea58:
  r[0x11fe9]=0;emit(&out,POWERGOAL_MATCH_PRESENTATION,0,0x3a1f6,0,0,0);w32(r+0x10782,0xe3b8);w16(a+0x88,4);w16(a+0x5e,r16(r+0x1077a));w16(a+0x5c,r16(r+0x1077a));w16(a+12,r16(r+0x1077a));s->remaining=r16(p+s->sequence);s->sequence+=2;s->entry=0xea7e;break;
 case 0xea7e:
  if(s8(r[0x1079e])>0){if((a[0x2b]>>4)&3u)r[0x1079e]=(uint8_t)(0u-r[0x1079e]);r[0x1079f]++;if(s8(r[0x1079f])>30)r[0x1079f]=30;}
  /* SUBQ.W/BGT uses N xor V:8000->7fff still takes the advance. */
  {int keep=s16(s->remaining)>1;s->remaining=(uint16_t)(s->remaining-1u);
  if(!keep){s->sequence+=2;s->remaining=r16(p+s->sequence);s->sequence+=2;
   if(!s->remaining){a[0]&=223;w16(a+0x5e,r16(a+12));w16(a+0x5c,r16(a+12));w16(a+0x88,0);s->entry=0x14ba8;s->finished=1;out.match.finished=1;out.match.external_entry=0x14ba8;return out;}
   if(s16(s->remaining)<0){s->remaining=(uint16_t)s8((uint8_t)s->remaining);r[0x1015e]=0;r[0x13b48]&=247;a[0x3d]&=254;w16(a+0x3e,0);w16(r+0x10090,0);w32(r+0x1012a,0);w32(r+0x10134,0);r[0x1013e]|=0xa0;camera(r,&out,1);task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x168d6);w16(r+0x10788,r16(r+0x1077a));
    unsigned mode=r[0x107a0];if(!mode)mode=1;w16(r+0x1078c,r16(p+0xe288+mode*2u));if(s16(r16(a+0x6e))>=0)w16(r+0x1078a,r16(p+r32(p+0xe290+mode*4u)+r[0x1079f]*2u));
    kick(r,s->actor,p,q,&out);if(out.match.fault_entry)return out;stop_sound(&out,0xa8);r[0x1033b]=255;
   }
  }
  }
  move(a,q);{uint16_t base=(uint16_t)(r16(p+r32(r+0x10782)+r16(r+0xfc48)*2u)+r16(p+s->sequence));powergoal_ai_animation_result image=powergoal_ai_restart_body(a,base,0,0);body_anchor(&out,a,0x10dd6);out.direct_graphic=1;out.graphic_id=image.images[0].graphic_id;out.player.pose_offset=r16(p+s->sequence);out.player.render_table=r32(r+0x10782);}
  out.match.wait_ticks=1;return out;
 default:out.match.external_entry=s->entry;return out;
 }
}
void powergoal_restart_worker_begin(powergoal_restart_worker_state*s,uint32_t entry){memset(s,0,sizeof(*s));s->entry=entry;}
powergoal_restart_result powergoal_restart_worker_tick(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_restart_worker_state*s,const int16_t q[256]){
 powergoal_restart_result out={0};if(s->finished){out.match.finished=1;return out;}
 for(;;)switch(s->entry){
 case 0xe438:s->entry=0xe442;out.match.wait_ticks=1;return out;
 case 0xe442:
  if(r16(r+0x10162)){out.match.wait_ticks=1;return out;}
  if((r[0xf7b5]&8u)&&(r[0x1011d]&128u)){r[0x11fe9]=255;r[0x11fea]=0;r[0x11feb]=0;w16(r+0x11fec,0);emit(&out,POWERGOAL_MATCH_PRESENTATION,0,0x1f8a,0x62a200u+(uint32_t)s16(r16(r+0x810c)),0x1c0,0);}
  s->entry=0xb18;break;
 case 0x1091a:s->controller=r16(at(r,r32(r+0x11b8a))+0x6e);s->entry=0x10922;break;
 case 0x10922:
  if(r[0x1079c]||!(r[0x8115]&1u)){
   if(r[0x1079c])w16(r+0x10792,r16(r+0x1077a));
   uint16_t dx,dy,x=r16(r+0x1078e),y=r16(r+0x10790);vector(r16(r+0x10792),r16(r+0x10794),q,&dx,&dy);
   for(unsigned i=1;i<=12;i++){
    x=(uint16_t)(x+dx);y=(uint16_t)(y+dy);uint16_t controller=s->controller;
    if(s16(controller)<0)s->controller=r16(at(r,r32(r+0x11b8a))+0x6e);
    uint16_t id=(uint16_t)((controller&0xff00u)|(uint8_t)(controller*2u));id=(uint16_t)(id+((int32_t)i<=s16(r16(r+0x10798))?0x223u:0x224u));
    emit(&out,POWERGOAL_MATCH_RENDER,id,0x1098e,0,((uint32_t)x<<16)|y,0);
   }
   if(r[0x1079c]){w16(r+0x10794,(uint16_t)(r16(r+0x10794)+4u));if(s16(r16(r+0x10794))>128){w16(r+0x10794,128);r[0x1079d]=0;}}
   else{int done=s16(r16(r+0x10794))<=4;w16(r+0x10794,(uint16_t)(r16(r+0x10794)-4u));if(done){s->entry=0xb18;break;}}
  }else{int done=s16(r16(r+0x10794))<=4;w16(r+0x10794,(uint16_t)(r16(r+0x10794)-4u));if(done){s->entry=0xb18;break;}}
  if(!r[0x1079d]&&!r[0x11fea]){int expired=s16(r16(r+0x1079a))<=1;w16(r+0x1079a,(uint16_t)(r16(r+0x1079a)-1u));if(expired){w16(r+0x1079a,r16(r+0x10796));int last=s16(r16(r+0x10798))<=1;w16(r+0x10798,(uint16_t)(r16(r+0x10798)-1u));if(last)r[0x1079c]=0;}}
  out.match.wait_ticks=1;return out;
 case 0xb18:s->finished=1;out.match.finished=1;task(&out,POWERGOAL_MATCH_TASK_EXIT,0,0xb18,0);return out;
 default:out.match.external_entry=s->entry;return out;
 }
}
