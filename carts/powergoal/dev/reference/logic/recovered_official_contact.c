/* Power Goal2.5O original71ea/738a official contact reactions.
 * Exact opcode/data/caller links: build/pwrgoal/official-contact/routine-map.json.
 * Native coroutine transport is not an invented original ROM subroutine. */
#include "recovered_official_contact.h"

static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t*p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int sb(uint8_t v){return v<128u?(int)v:(int)v-256;}
static uint16_t addb(uint16_t v,int n){return (uint16_t)((v&0xff00u)|(uint8_t)(v+n));}
static void word(uint32_t*v,uint16_t w){*v=(*v&0xffff0000u)|w;}
static void event(powergoal_match_result*o,uint16_t kind,uint16_t id,uint32_t pc,uint32_t arg0,uint32_t arg1,uint32_t arg2){o->events[o->count++]=(powergoal_match_event){kind,id,pc,arg0,arg1,arg2};}
static void sound(powergoal_match_result*o,uint16_t id){event(o,POWERGOAL_MATCH_SOUND,id,0x1886,0,0,0);}
static void register_callback(powergoal_match_result*o){event(o,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x70e0,0,0);}
/*2062 MULS.W/ASL.L2/SWAP: retain the original32-bit product wrap. */
static uint16_t component(int16_t q,uint16_t speed){return (uint16_t)(((uint32_t)((int64_t)q*sw(speed))*4u)>>16);}
static void move(uint8_t*a,const int16_t*q){
 uint16_t angle=r16(a+0x2e),speed=r16(a+0x30);
 w16(a+6,(uint16_t)(r16(a+6)+component(q[(uint8_t)angle],speed)));
 w16(a+8,(uint16_t)(r16(a+8)+component(q[(uint8_t)(angle+192u)],speed)));
}
static void sequence(powergoal_goal_actor_state*s,const uint8_t*p,uint32_t address){s->sequence=address+2;word(&s->d7,r16(p+address));}
static void next(powergoal_goal_actor_state*s,const uint8_t*p){s->sequence+=2;word(&s->d7,r16(p+s->sequence));s->sequence+=2;}
static int decrement(powergoal_goal_actor_state*s){int keep=sw((uint16_t)s->d7)>1;word(&s->d7,(uint16_t)(s->d7-1u));return keep;}
static void draw(powergoal_goal_actor_result*o,const uint8_t*a,uint32_t helper,
                 uint32_t table,uint16_t base,uint16_t pose,uint16_t graphic,
                 uint16_t height,uint8_t layer){
 powergoal_goal_actor_render*g=&o->renders[o->render_count++];
 g->helper=helper;g->table=table;g->base=base;g->pose=pose;g->graphic=graphic;
 g->x=r16(a+6);g->y=r16(a+8);g->height=height;g->facing=r16(a+0x2c);
 g->phase=r16(a+0x38);g->event_index=o->match.count;g->layer=layer;
 g->cache_projection=layer==POWERGOAL_GOAL_SHADOW?POWERGOAL_GOAL_CACHE_NONE:POWERGOAL_GOAL_CACHE_OFFICIAL_DIRECT;
 event(&o->match,POWERGOAL_MATCH_RENDER,graphic,helper,0,((uint32_t)g->x<<16)|g->y,height);
}
static void draw_sequence(powergoal_goal_actor_result*o,const uint8_t*r,const uint8_t*a,
                          const powergoal_goal_actor_state*s,const uint8_t*p,
                          uint32_t table,uint32_t helper,uint16_t height){
 uint16_t index=(uint16_t)(r16(r+0xfc48)*2u+(s->d5>>16));
 uint16_t base=r16(p+table+sw(index)),pose=r16(p+s->sequence);
 uint16_t graphic=(uint16_t)(base+pose+(uint16_t)s->d5);
 draw(o,a,helper,table,base,pose,graphic,height,POWERGOAL_GOAL_BODY);
}

int powergoal_official_contact_project(uint8_t a[256],uint16_t x,uint16_t y){
 if((uint16_t)(x+224u)>=448u||(uint16_t)(y+112u)>=368u)return 0;
 w16(a+0x28,x);w16(a+0x2a,y);return 1;
}

powergoal_goal_actor_result powergoal_official_contact_tick(
 uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_goal_actor_state*s,
 const uint8_t*p,const int16_t q[256]){
 powergoal_goal_actor_result o={0};uint8_t*a=r+s->actor-0x400000u;
 for(;;)switch(s->entry){
 case 0x71ea:{
  r[0x10150]=255;w16(a+0xa,0);w16(a+0x32,0);
  uint16_t speed=r16(a+0x26)>>2;if(speed<8)speed=8;w16(a+0x30,speed);
  uint16_t facing=r16(a+0x24);uint8_t delta=(uint8_t)(facing-a[0x2f]);
  if(delta&128u){delta=(uint8_t)(0u-delta);if(delta==128u)delta=0;}
  s->d5=delta>=64u?0x60000u:0;w16(a+0x2e,facing);
  facing=addb(facing,delta>=64u?-128:0);w16(a+0x2c,facing);
  uint16_t direction=addb(facing,32);direction=(uint16_t)((direction&0xff00u)|((uint8_t)direction>>6));
  word(&s->d5,(uint16_t)((uint32_t)direction*6u));
  const uint8_t*owner=r+r32(r+0x11b8a)-0x400000u;
  uint16_t vertical=r16(p+0x71c4u+((owner[0x4a]>>2)&6u));w16(a+0x32,vertical);
  word(&s->d7,(uint16_t)(65536u/vertical));
  s->d7=(s->d7<<16)|(s->d7>>16);sequence(s,p,0x7192);w16(a+0x38,0);
  s->entry=0x7270;break;
 }
 case 0x738a:{
  r[0x10150]=255;const uint8_t*owner=r+r32(r+0x11b8a)-0x400000u;
  if(sb(owner[0x4a])>32||(r[0x13b48]&1u)){s->entry=0x74c4;break;}
  sound(&o.match,0x80);word(&s->d7,r16(a+0x26));
  /*73b8 is BPL afterCMP.W, not BGE: test wrapped subtraction sign. */
  if((uint16_t)((uint16_t)s->d7-32u)&0x8000u)s->d7=32;
  word(&s->d7,(uint16_t)(s->d7*2u));w16(a+0x38,0);w16(a+0x30,0);
  s->entry=0x73c6;break;
 }
 case 0x73c6:{
  uint16_t base=r16(p+0x7384u+sw((uint16_t)(r16(r+0xfc48)*2u)));
  uint16_t pose=a[0x38]&7u,graphic=addb(base,pose);
  draw(&o,a,0x7bd6,0x7384,base,pose,graphic,0,POWERGOAL_GOAL_BODY);
  s->entry=0x73f6;o.match.wait_ticks=1;goto done;
 }
 case 0x73f6:case 0x73f8:
  w16(a+0x38,(uint16_t)(r16(a+0x38)+(uint16_t)s->d7));word(&s->d7,(uint16_t)(s->d7-1u));
  if(sw((uint16_t)s->d7)>=24){s->entry=0x73c6;break;}
  s->entry=0x7404;break;
 case 0x7404:{
  s->d5=0x60000u;w16(a+0xa,0);w16(a+0x30,6);
  uint16_t direction=(uint8_t)(a[0x38]-1u)&6u;
  word(&s->d5,(uint16_t)(direction*3u));direction=(uint16_t)(direction<<5);
  w16(a+0x2c,direction);w16(a+0x2e,addb(direction,128));w16(a+0x32,16);
  word(&s->d7,4096);s->d7=(s->d7<<16)|(s->d7>>16);
  sequence(s,p,0x7192);w16(a+0x38,0);s->entry=0x7270;break;
 }
 case 0x72c4:case 0x7270:{
  if((uint16_t)s->d7<r16(a+0x38))next(s,p);
  w16(a+0x38,(uint16_t)(r16(a+0x38)+(s->d7>>16)));move(a,q);
  int32_t sum=sw(r16(a+0xa))+sw(r16(a+0x32));w16(a+0xa,(uint16_t)sum);
  /* Original ADD.W/BLE uses N xor V, not just the wrapped result sign. */
  if(sum<=0){s->entry=0x72c8;break;}
  w16(a+0x32,(uint16_t)(r16(a+0x32)-2u));
  draw_sequence(&o,r,a,s,p,0x717a,0x71cc,r16(a+0xa));
  draw(&o,a,0x3220,0,0x3d5,0,0x3d5,0,POWERGOAL_GOAL_SHADOW);
  s->entry=0x72c4;o.match.wait_ticks=1;goto done;
 }
 case 0x72c8:
  sound(&o.match,0x8e);s->sequence+=2;w16(a+0x38,180);w16(a+0xa,0);w16(a+0x32,0);
  word(&s->d7,r16(p+s->sequence));s->sequence+=2;s->entry=0x72e4;break;
 case 0x72e4:
  if(!decrement(s))next(s,p);
  move(a,q);draw_sequence(&o,r,a,s,p,0x717a,0x71cc,0);
  s->entry=0x7304;o.match.wait_ticks=1;goto done;
 case 0x7304:case 0x7306:{
  uint16_t speed=r16(a+0x30);if(sw(speed)>0)w16(a+0x30,(uint16_t)(speed-1u));
  uint16_t count=r16(a+0x38);w16(a+0x38,(uint16_t)(count-1u));
  s->entry=sw(count)>1?0x72e4:0x7318;break;
 }
 case 0x7318:
  w16(a+0x30,0);w16(a+0x2e,r16(a+0x2c));a[0]&=0x9fu;a[0x3c]=255;
  sequence(s,p,0x71aa);s->entry=0x7330;break;
 case 0x7380:case 0x7330:
  if(!decrement(s)){
   next(s,p);if(!(uint16_t)s->d7){s->entry=0x6fa8;break;}
   if((uint16_t)s->d7&0x8000u){word(&s->d7,(uint16_t)sb((uint8_t)s->d7));register_callback(&o.match);r[0x10150]=0;}
  }
  move(a,q);draw_sequence(&o,r,a,s,p,0x7186,0x7bd6,0);
  s->entry=0x7380;o.match.wait_ticks=1;goto done;
 case 0x74c4:
  sound(&o.match,0x94);sequence(s,p,0x743e);s->entry=0x74d4;break;
 case 0x750e:case 0x74d4:{
  if(!decrement(s)){next(s,p);if(!(uint16_t)s->d7){s->entry=0x7512;break;}}
  uint16_t base=r16(p+0x7438u+sw((uint16_t)(r16(r+0xfc48)*2u)));
  uint16_t pose=r16(p+s->sequence),graphic=(uint16_t)(base+pose);
  draw(&o,a,0x7bd6,0x7438,base,pose,graphic,0,POWERGOAL_GOAL_BODY);
  draw(&o,a,0x7bd6,0x7438,base,(uint16_t)(pose+15u),(uint16_t)(graphic+15u),0,POWERGOAL_GOAL_OVERLAY);
  s->entry=0x750e;o.match.wait_ticks=1;goto done;
 }
 case 0x7512:w16(a+0x2c,192);s->d5=18;s->entry=0x7318;break;
 default:o.match.external_entry=s->entry;goto done;
 }
 done:o.continuation=s->entry;o.variant=s->variant;return o;
}
