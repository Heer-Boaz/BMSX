/* Supplied Power Goal2.5O ROM cdf0. Original task21 control flow; no CPU,
 * scheduler, actor worker or presentation engine is hidden behind this API. */
#include "recovered_foul.h"
#include "recovered_ball_control.h"
#include <string.h>
static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t*p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint8_t*at(uint8_t*r,uint32_t a){return r+a-0x400000u;}
static void word(powergoal_foul_state*s,unsigned i,uint16_t v){s->regs.d[i]=(s->regs.d[i]&0xffff0000u)|v;s->regs.d_known[i]|=65535u;}
static void full(powergoal_foul_state*s,unsigned i,uint32_t v){s->regs.d[i]=v;s->regs.d_known[i]=0xffffffffu;}
static void addr(powergoal_foul_state*s,unsigned i,uint32_t v){s->regs.a[i]=v;s->regs.a_known[i]=0xffffffffu;}
static void increment(uint8_t*p){w16(p,(uint16_t)(r16(p)+1u));}
static void push(powergoal_foul_state*s,uint32_t v,unsigned n){memmove(s->stack+n,s->stack,s->stack_used);if(n==4)w32(s->stack,v);else w16(s->stack,(uint16_t)v);s->stack_used=(uint16_t)(s->stack_used+n);}
static uint32_t pop(powergoal_foul_state*s,unsigned n){uint32_t v=n==4?r32(s->stack):r16(s->stack);s->stack_used=(uint16_t)(s->stack_used-n);memmove(s->stack,s->stack+n,s->stack_used);memset(s->stack+s->stack_used,0,n);return v;}
static void call(powergoal_foul_state*s,uint32_t target,uint32_t ret){push(s,ret,4);s->entry=target;}
static void returned(powergoal_foul_state*s){s->entry=pop(s,4);}
static void wait_at(powergoal_foul_state*s,powergoal_match_result*out,uint32_t ret,uint16_t ticks){push(s,ticks,2);push(s,ret,4);s->entry=ret;s->wait_ticks=ticks;out->wait_ticks=ticks;}
static void emit(powergoal_match_result*out,uint16_t kind,uint16_t id,uint32_t pc,uint32_t a,uint32_t b,uint32_t c){out->events[out->count++]=(powergoal_match_event){kind,id,pc,a,b,c};}
static void sound(powergoal_match_result*out,uint16_t id){emit(out,POWERGOAL_MATCH_SOUND,id,0x1886,0,0,0);}
static void stop_sound(powergoal_match_result*out,uint16_t id){emit(out,POWERGOAL_MATCH_SOUND_STOP,id,0x1a4e,0,0,0);}
static void callback(powergoal_match_result*out,uint32_t actor,uint16_t id,uint64_t mask){emit(out,POWERGOAL_MATCH_CALLBACK,id,0xb8a,actor,id<64u?(uint32_t)((mask>>id)&1u):0,0);}
static void reaction(uint8_t*r,powergoal_match_result*out,uint32_t actor,uint16_t action,uint64_t mask){uint8_t*a=at(r,actor);a[0x3d]|=1;w16(a+0x3e,action);callback(out,actor,r16(a+0x22),mask);}

/*503a writes every roster distance, including actors with a negative flag
 * WORD. Only WORD zero skips the signed, wrapping coordinate subtraction. */
static void distances(uint8_t*r,powergoal_foul_state*s,uint32_t pool){
 for(unsigned i=0;i<10;i++){
  uint8_t*a=at(r,pool+i*256u);uint16_t distance=65535;
  if(r16(a)){
   int32_t x=sw((uint16_t)(r16(a+6)-(uint16_t)s->regs.d[2]));
   int32_t y=sw((uint16_t)(r16(a+8)-(uint16_t)s->regs.d[3]));
   uint32_t yy=(uint32_t)(y*y),sum=(uint32_t)(x*x)+yy;
   full(s,0,(sum<<16)|(sum>>16));full(s,1,yy);distance=(uint16_t)s->regs.d[0];
  }
  w16(a+0x86,distance);
 }
}
/*5098 retains D6/D7/A2/A3 through its real MOVEM, but returns D0.high=ffff,
 * D1=ffffffff and A1 one-past the ten actors. A0 is the last selected actor.
 * D0 input2 is DBRA: THREE selections, not two. */
static void select_three(uint8_t*r,powergoal_foul_state*s){
 uint32_t pool=s->regs.a[1];unsigned count=0;w16(r+0xfc92,9);distances(r,s,pool);
 for(unsigned pass=0;pass<3;pass++){
  uint16_t best=65535;uint32_t actor=pool;
  for(unsigned i=0;i<10;i++){
   uint8_t*a=at(r,pool+i*256u);
   if(sw(r16(a))>0&&best>r16(a+0x86)){actor=pool+i*256u;best=r16(a+0x86);}
  }
  if(sw(r16(at(r,actor)))>0){w32(r+0xfc66+count*4u,actor);count++;}
  w16(at(r,actor)+0x86,65535);addr(s,0,actor);
 }
 addr(s,1,pool+2560u);full(s,0,0xffff0000u|count);full(s,1,0xffffffffu);w16(r+0xfc92,(uint16_t)count);
}
/*5070 calculates ten distances but tests only nine eligible actors. Its
 * final TST.W(A0), rather than D0, supplies the caller's signed BLE flags. */
static int nearest(uint8_t*r,powergoal_foul_state*s){
 uint32_t pool=s->regs.a[1],actor=pool;uint16_t best=65535;distances(r,s,pool);
 for(unsigned i=0;i<9;i++){
  uint8_t*a=at(r,pool+i*256u);
  if(sw(r16(a))>0&&best>r16(a+0x86)){actor=pool+i*256u;best=r16(a+0x86);}
 }
 addr(s,0,actor);full(s,0,0xffff0000u|best);full(s,1,65535);return sw(r16(at(r,actor)))>0;
}
/*52be: sixteen32-byte slots; first zero LONG wins. DBEQ leaves the original
 * D1 count (then MOVEQ0 on success), and A0 is one-past the pool on failure.
 * The complete incoming D4 remains explicit; its low WORD is copied as-is. */
static int effect(uint8_t*r,powergoal_foul_state*s,const uint8_t*p){
 for(unsigned i=0;i<16;i++)if(!r32(r+0xfc96+i*32u)){
  uint32_t a=0x40fc96u+i*32u;addr(s,0,a);
  w32(at(r,a),r32(p+0x52e4+(uint32_t)(uint16_t)s->regs.d[0]*4u));
  for(unsigned j=0;j<3;j++)w16(at(r,a)+4+j*2u,(uint16_t)s->regs.d[j+2]);
  full(s,1,0);return 1;
 }
 addr(s,0,0x40fe96);full(s,1,65535);return 0;
}
static void announce(powergoal_foul_state*s,uint16_t id,uint32_t ret,uint8_t side){full(s,0,id);if(side&1u)word(s,0,(uint16_t)(0u-id));call(s,0x8256,ret);}

void powergoal_foul_begin(powergoal_foul_state*s,const powergoal_foul_registers*incoming){
 memset(s,0,sizeof(*s));if(incoming)s->regs=*incoming;addr(s,5,0x410000);s->entry=0xcdf0;
}
int powergoal_foul_return_external(powergoal_foul_state*s,const powergoal_foul_registers*returned_regs){
 if(!returned_regs||s->entry!=0xd458||!s->external_call||s->stack_used<4||r32(s->stack)!=0xcfb8)return 0;
 s->regs=*returned_regs;s->external_call=0;returned(s);return 1;
}
int powergoal_foul_supply_d4(powergoal_foul_state*s,uint32_t value,uint32_t known_mask){
 if(s->entry!=0x52be||!s->external_call||(known_mask&65535u)!=65535u)return 0;
 s->regs.d[4]=value;s->regs.d_known[4]=known_mask;s->external_call=0;return 1;
}
powergoal_match_result powergoal_foul_tick(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_foul_state*s,const uint8_t*p,uint64_t mask){
 powergoal_match_result out={0};if(s->finished){out.finished=1;return out;}
 if(s->wait_ticks){
  if(s->stack_used<6||r32(s->stack)!=s->entry||r16(s->stack+4)!=s->wait_ticks){out.fault_entry=0x974;return out;}
  (void)pop(s,4);(void)pop(s,2);s->wait_ticks=0;
 }
 for(;;)switch(s->entry){
 case 0xcdf0:
  sound(&out,3);sound(&out,0x87);r[0x1033b]=0;r[0x10151]=0;r[0x1015e]=255;r[0x1015d]=255;r[0x13b48]|=8;
  addr(s,2,r32(r+0x11b8a));powergoal_release_ball(r,s->regs.a[2]);
  addr(s,2,r32(r+0x10144));addr(s,3,r32(r+0x10140));addr(s,0,s->regs.a[2]);call(s,0xd400,0xce32);break;
 case 0xd3fe:case 0xd400:{
  uint8_t*a=at(r,s->regs.a[0]);
  if((a[0]&128u)||sw(r16(a+10))>0){wait_at(s,&out,0xd3fe,1);return out;}
  returned(s);break;}
 case 0xce32:{
  uint8_t*a=at(r,s->regs.a[2]);w32(r+0x1012a,s->regs.a[2]);r[0x1013e]|=128;
  w16(r+0x10138,0x78);w16(r+0x1013a,0x30);r[0x1013e]|=64;
  increment(a+0x30);increment(at(r,r32(a+0x66))+6);full(s,0,s->regs.a[3]);s->regs.d_known[0]=s->regs.a_known[3];
  if(!(s->regs.d[0]&0x80000000u))increment(at(r,s->regs.a[3])+0x16);
  increment(r+0x106dc);call(s,0x8276,0xce5e);break;}
 case 0x8274:case 0x8276:
  if(r16(r+0x10162)){wait_at(s,&out,0x8274,1);return out;}
  returned(s);break;
 case 0x8256:
  if(!(uint16_t)s->regs.d[0]){word(s,0,0);returned(s);break;}
  call(s,0x8276,0x825c);break;
 case 0x825c:
  w16(r+0x10162,(uint16_t)s->regs.d[0]);emit(&out,POWERGOAL_MATCH_TASK_RESTART,0x25,0xa80,0,0,0);returned(s);break;
 case 0xce5e:{
  uint8_t*a=at(r,s->regs.a[2]);r[0x13ac8]|=16;callback(&out,0x413ac8,0x24,mask);
  reaction(r,&out,s->regs.a[2],1,mask);a[0]|=128;addr(s,1,r32(at(r,r32(a+0x66))+0x4c));full(s,0,2);
  full(s,2,(uint32_t)sw(r16(a+6)));full(s,3,(uint32_t)sw(r16(a+8)));select_three(r,s);word(s,7,(uint16_t)s->regs.d[0]);
  s->selected_count=(uint8_t)s->regs.d[7];
  if((uint16_t)s->regs.d[0]){
   addr(s,1,0x40fc66);word(s,0,(uint16_t)(s->regs.d[0]-1u));
   do{addr(s,0,r32(at(r,s->regs.a[1])));addr(s,1,s->regs.a[1]+4u);reaction(r,&out,s->regs.a[0],2,mask);push(s,s->regs.a[0],4);word(s,0,(uint16_t)(s->regs.d[0]-1u));}while((uint16_t)s->regs.d[0]!=65535u);
  }
  emit(&out,POWERGOAL_MATCH_TASK_WAKE,0x2c,0xaee,s->regs.a[2],0,0);
  int under_five=sw(r16(at(r,r32(a+0x66))+10))<5;r[0x10152]=under_five?255:0;
  if(under_five){int severe=sw(r16(a+0x30))>=2;r[0x10152]=severe?255:0;if(severe){s->entry=0xcfd4;break;}}
  wait_at(s,&out,0xcef6,10);return out;}
 case 0xcef6:
  if(r[0x1011d]&128u)sound(&out,0xb4);
  announce(s,13,0xcf18,at(r,s->regs.a[2])[0]);break;
 case 0xcf18:call(s,0x8276,0xcf1e);break;
 case 0xcf1e:announce(s,14,0xcf2e,at(r,s->regs.a[2])[0]);break;
 case 0xcf2e:call(s,0x8276,0xcf34);break;
 case 0xcf34:
  r[0x1015d]=0;callback(&out,0,0x2c,mask);wait_at(s,&out,0xcf4a,120);return out;
 case 0xcf4a:
  r[0x123c2]=0;wait_at(s,&out,0xcf58,1);return out;
 case 0xcf58:
  if(r16(r+0x123c2)){wait_at(s,&out,0xcf58,1);return out;}
  stop_sound(&out,0xb4);
  if(!(r[0x1011d]&128u)||!(r[0xf7b5]&32u)||r16(r+0x106dc)<40u){s->entry=0xd068;break;}
  word(s,0,(uint16_t)(r16(r+0xe860)&3u));if((uint16_t)s->regs.d[0]){s->entry=0xd068;break;}
  r[0x106eb]=255;w32(r+0x106e6,r32(r+0x1014c));full(s,0,13);call(s,0x52be,0xcfa2);break;
 case 0x52be:
  if((s->regs.d_known[4]&65535u)!=65535u){s->external_call=1;out.external_entry=0x52be;return out;}
  s->reserved=(uint8_t)effect(r,s,p);returned(s);break;
 case 0xcfa2:
  if(!s->reserved){s->entry=0xcfca;break;}
  wait_at(s,&out,0xcfac,1);return out;
 case 0xcfac:
  if(r[0x106ea]){call(s,0xd458,0xcfb8);s->external_call=1;break;}
  if(r16(r+0x106dc)){wait_at(s,&out,0xcfac,1);return out;}
  s->entry=0xcfca;break;
 case 0xcfb8:stop_sound(&out,0xbb);s->entry=0xcfca;break;
 case 0xcfca:w32(r+0x1014c,r32(r+0x106e6));s->entry=0xd068;break;
 case 0xcfd4:{
  uint8_t*a=at(r,s->regs.a[2]);increment(a+0x34);increment(at(r,r32(a+0x66))+10);
  full(s,0,s->regs.a[3]);s->regs.d_known[0]=s->regs.a_known[3];if(!(s->regs.d[0]&0x80000000u))increment(at(r,s->regs.a[3])+0x1a);
  wait_at(s,&out,0xcff0,10);return out;}
 case 0xcff0:
  if(r[0x1011d]&128u)sound(&out,0xb4);
  announce(s,13,0xd012,at(r,s->regs.a[2])[0]);break;
 case 0xd012:call(s,0x8276,0xd018);break;
 case 0xd018:announce(s,15,0xd028,at(r,s->regs.a[2])[0]);break;
 case 0xd028:call(s,0x8276,0xd02e);break;
 case 0xd02e:r[0x1015d]=0;wait_at(s,&out,0xd03a,1);return out;
 case 0xd03a:
  if(!r16(r+0x10162)){wait_at(s,&out,0xd03a,1);return out;}
  call(s,0x8276,0xd048);break;
 case 0xd048:callback(&out,0,0x2c,mask);wait_at(s,&out,0xd05a,1);return out;
 case 0xd05a:
  if(r[0x10152]||r16(r+0x123c2)){wait_at(s,&out,0xd05a,1);return out;}
  s->entry=0xd068;break;
 case 0xd068:w16(r+0x106ea,0);call(s,0x8276,0xd072);break;
 case 0xd072:
  if(r[0xf7b5]&16u)sound(&out,0xa8);
  reaction(r,&out,s->regs.a[2],0,mask);word(s,0,(uint16_t)s->regs.d[7]);
  if((uint16_t)s->regs.d[0]){
   word(s,0,(uint16_t)(s->regs.d[0]-1u));
   do{addr(s,0,pop(s,4));reaction(r,&out,s->regs.a[0],0,mask);word(s,0,(uint16_t)(s->regs.d[0]-1u));}while((uint16_t)s->regs.d[0]!=65535u);
  }
  s->selected_count=0;s->entry=0xd0aa;break;
 case 0xd0aa:
  word(s,1,0x1b00);word(s,0,r16(r+0x1014c));
  if(s->regs.d[0]&32768u){word(s,0,(uint16_t)(0u-s->regs.d[0]));word(s,1,(uint16_t)(0u-s->regs.d[1]));}
  if(sw((uint16_t)s->regs.d[0])>0x1c00)w16(r+0x1014c,(uint16_t)s->regs.d[1]);
  word(s,0,r16(r+0x1014e));word(s,1,((uint16_t)(s->regs.d[0]-0x1000u)&32768u)?0x380:0x1c80);
  if(sw((uint16_t)s->regs.d[0])>0x1d80||sw((uint16_t)s->regs.d[0])<0x280)w16(r+0x1014e,(uint16_t)s->regs.d[1]);
  addr(s,3,r32(r+0x10148));if(r[0x107a2]){s->entry=0x10e50;break;}
  addr(s,1,r32(at(r,s->regs.a[3])+0x66));increment(at(r,s->regs.a[1])+0x10);w16(r+0x106d6,0);
  addr(s,1,r32(at(r,s->regs.a[1])+0x4c));full(s,2,(uint32_t)sw(r16(r+0x1014c)));full(s,3,(uint32_t)sw(r16(r+0x1014e)));
  wait_at(s,&out,0xd112,1);return out;
 case 0xd112:
  if(!nearest(r,s)){wait_at(s,&out,0xd112,1);return out;}
  w32(r+0x106d8,s->regs.a[0]);w32(r+0x1012a,s->regs.a[0]);r[0x1013e]|=128;call(s,0xd400,0xd12c);break;
 case 0xd12c:call(s,0x8276,0xd132);break;
 case 0xd132:
  reaction(r,&out,s->regs.a[0],3,mask);r[0x13ac8]|=1;callback(&out,0x413ac8,0x24,mask);s->entry=0xb18;break;
 case 0xb18:
  s->finished=1;out.finished=1;emit(&out,POWERGOAL_MATCH_TASK_EXIT,0,0xb18,0,0,0);return out;
 default:out.external_entry=s->entry;return out;
 }
}
