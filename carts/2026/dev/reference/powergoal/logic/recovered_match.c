/* Supplied Power Goal2.5O match/goal task and kickoff instructions.
 * The scheduler and presentation/actor callbacks are explicit boundaries. */
#include "recovered_match.h"
#include "recovered_keeper.h"
#include "recovered_ball_launch.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int s8(uint8_t v){return v<128u?(int)v:(int)v-256;}
static uint8_t *at(uint8_t *ram,uint32_t a){return ram+a-0x400000u;}
static const uint8_t *cat(const uint8_t *ram,uint32_t a){return ram+a-0x400000u;}
static void emit(powergoal_match_result *r,uint16_t kind,uint16_t id,uint32_t entry,uint32_t a,uint32_t b,uint32_t c){
    r->events[r->count++]=(powergoal_match_event){kind,id,entry,a,b,c};
}
static void sound(powergoal_match_result *r,uint16_t id){emit(r,POWERGOAL_MATCH_SOUND,id,0x1886,0,0,0);}
static void task(powergoal_match_result *r,uint16_t kind,uint16_t id,uint32_t entry,uint32_t arg){emit(r,kind,id,entry,arg,0,0);}
static int callback(powergoal_match_result *r,uint16_t id,uint32_t actor,uint64_t mask){
    int ok=id<64u && ((mask>>id)&1u);emit(r,POWERGOAL_MATCH_CALLBACK,id,0xb8a,actor,ok,0);return ok;
}
static void presentation(powergoal_match_result *r,uint32_t entry,uint32_t d0){emit(r,POWERGOAL_MATCH_PRESENTATION,0,entry,d0,0,0);}
static void merge(powergoal_match_result *r,powergoal_match_result other){
    for(unsigned i=0;i<other.count;i++)r->events[r->count++]=other.events[i];
}

powergoal_match_result powergoal_match_score_draw(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t team,const uint8_t *p){
    powergoal_match_result out={0};if(r16(ram+0x10126))return out;
    const uint8_t *t=cat(ram,team);uint16_t score=r16(t+2);if(score>99)score=99;
    uint8_t tens=p[0x2ca60+score*2],ones=p[0x2ca61+score*2];
    uint32_t destination=t[0x17]?0x611718:0x611734;
    if(tens)emit(&out,POWERGOAL_MATCH_SCORE_DRAW,0xc56c,0x3664,destination,r32(p+0x2ca38+tens*4),0);
    if(!t[0x17] || tens)destination-=4;
    emit(&out,POWERGOAL_MATCH_SCORE_DRAW,0xc56c,0x3664,destination,r32(p+0x2ca38+ones*4),0);
    return out;
}

powergoal_match_point powergoal_match_formation_position(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *p,uint16_t d0,uint16_t d1){
    uint8_t *a=at(ram,actor);powergoal_match_point out={d0,d1};if(!(a[1]&1u))return out;
    uint8_t *team=at(ram,r32(a+0x66));uint32_t cursor=r32(team+0x4c);uint16_t ordinal=0;
    while(cursor!=actor){
        if(cat(ram,cursor)[1]&1u)ordinal++;
        if(ordinal>=2)break;
        cursor+=0x100;
    }
    if(ordinal>=2)ordinal=r16(a+0x24);
    else if(ordinal==0 && (uint8_t)(ram[0x11b9e]^team[0x17])==0){
        (void)powergoal_claim_ball(ram,actor);ram[0x13b48]|=8u;
    }
    uint32_t table=0x2f340u+r16(team)*8u;
    if((uint8_t)(team[0x17]^ram[0x11b9e])!=0)table+=4;
    table=r32(p+table)+ordinal*4u;
    out.x=r16(p+table);out.y=r16(p+table+2);
    if(a[0]&1u){out.x=(uint16_t)(0u-out.x);out.y=(uint16_t)(0u-out.y);}
    out.y=(uint16_t)(out.y+0x1000u);return out;
}

void powergoal_match_goal_begin(powergoal_match_state *s,const uint8_t ram[POWERGOAL_WORKRAM_BYTES],const powergoal_goal_award *a){
    memset(s,0,sizeof(*s));s->entry=a->continuation;s->actor=a->actor_address;s->own_goal=a->own_goal;
    unsigned side=cat(ram,s->actor)[0]&1u;
    s->scoring_pool=side?0x412ec8:0x4123c8;s->other_pool=side?0x4123c8:0x412ec8;
}
int powergoal_match_request_goal_skip(powergoal_match_state *s){
    if(!s->registered_skip || s->finished)return 0;
    s->registered_skip=0;s->entry=0xc636;return 1;
}
powergoal_match_result powergoal_match_keeper_possession(void){
    powergoal_match_result out={0};out.finished=1;task(&out,POWERGOAL_MATCH_TASK_EXIT,0,0xb18,0);return out;
}
static int inspect_replay(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint16_t *d0,uint16_t *d1){
    if((ram[0x1011d]&128u) && cat(ram,r32(cat(ram,r32(ram+0x11b8a))+0x66))[0x16]){
        uint32_t offset=r32(ram+0x10832);uint16_t sum=0,left=599;int first=1;
        w32(ram+((0x18000u+offset)&0x1ffffu),0);
        for(;;){
            offset=(offset&0xffff0000u)|(uint16_t)(offset-8u);
            uint32_t index=(0x18000u+offset)&0x1ffffu;uint32_t word=r32(ram+index);
            if((word&0xffffffc0u)!=0 && !(word&0x80000000u))continue;
            if((word&0xffffffc0u)==0){if(sum>=80u){*d0=sum;return 1;}break;}
            uint16_t duration=r16(ram+index+2);
            *d1=duration;
            if(duration&0x8000u)break;
            if(duration && (uint8_t)duration==17u && first){ram[index+2]=255;first=0;}
            sum=(uint16_t)(sum+duration);offset=(offset&0xffff0000u)|(uint16_t)(offset-8u);
            if(left--==0){if(sum>=80u){*d0=sum;return 1;}break;}
        }
    }
    ram[0x1083b]=255;ram[0x10841]=0;return 0;
}
int powergoal_match_inspect_replay(uint8_t ram[POWERGOAL_WORKRAM_BYTES]){
    uint16_t d0=0,d1=0;return inspect_replay(ram,&d0,&d1);
}

static int start_announcement(uint8_t *ram,powergoal_match_state *s,powergoal_match_result *out,uint16_t id,uint32_t next){
    s->announcement=id;s->after_announcement=next;s->entry=0x8256;
    if(r16(ram+0x10162)){out->wait_ticks=1;return 0;}
    if(id){w16(ram+0x10162,id);task(out,POWERGOAL_MATCH_TASK_RESTART,0x25,0xa80,0);}
    s->entry=next;return 1;
}
static uint16_t actor_batch(uint8_t *ram,powergoal_match_result *out,uint32_t pool,uint32_t excluded,uint32_t list,uint16_t action,unsigned count,uint64_t mask){
    uint16_t failures=0;
    for(unsigned i=0;i<count;i++){
        uint32_t address=pool+i*0x100u;uint8_t *a=at(ram,address);
        if(address==excluded || s16(r16(a))<=0 || r16(a+10)!=0)continue;
        a[0x3d]|=1u;w16(a+0x3e,action);
        if(!callback(out,r16(a+0x22),address,mask)){w32(at(ram,list+failures*6u),address);w16(at(ram,list+failures*6u+4u),action);failures++;}
    }
    return (uint16_t)(failures-1u);
}
static void parity(uint8_t *ram,const uint8_t *a,int own){
    uint8_t first=own?3:1,second=own?1:3;
    if(a[0]&1u){uint8_t t=first;first=second;second=t;}
    ram[0x106c2]=(uint8_t)(first+(ram[0x139cb]&1u));ram[0x106c3]=(uint8_t)(second+(ram[0x13a4b]&1u));
}
static void reset_fade(uint8_t *ram,powergoal_match_result *out){
    task(out,POWERGOAL_MATCH_TASK_KILL,3,0x9a2,0);task(out,POWERGOAL_MATCH_TASK_KILL,4,0x9a2,0);
    /* Original3790's DBRA uses D0=0: one zero word, not the unused D1=39. */
    w16(ram+0xf748,0);w16(ram+0xf546,0);
}
static void fade(uint8_t *ram,powergoal_match_result *out,uint32_t value){
    w16(ram+0xf546,(uint16_t)(r16(ram+0xf546)+1u));
    task(out,POWERGOAL_MATCH_TASK_RESTART,4,0xa80,value^0x04000000u);
}
static void place_team(uint8_t *ram,powergoal_match_result *out,uint32_t pool,const uint8_t *p,uint64_t mask,powergoal_match_point *point){
    for(unsigned i=0;i<10;i++){
        uint32_t address=pool+i*0x100u;uint8_t *a=at(ram,address);w16(a,r16(a)&0x7fffu);
        if(!r16(a))continue;
        a[0x3d]|=1u;w16(a+0x3e,0);
        *point=powergoal_match_formation_position(ram,address,p,point->x,point->y);
        w16(a+6,point->x);w16(a+8,point->y);w16(a+10,0);w16(a+0x88,0);
        (void)callback(out,r16(a+0x22),address,mask);
    }
}

powergoal_match_result powergoal_match_resume(uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_match_state *s,const uint8_t *p,uint64_t mask){
    powergoal_match_result out={0};if(s->finished){out.finished=1;return out;}
    uint8_t *a=at(ram,s->actor);uint16_t value;
    for(;;)switch(s->entry){
    case 0xca22:
        merge(&out,powergoal_match_score_draw(ram,r32(a+0x66),p));
        value=r16(a+0x2c);ram[0x106ec]=value==3?1:(value==6?2:(value==9?3:0));
        if(!ram[0x106ec])ram[0x106ec]=(ram[0x13b48]&2u)?255:0;
        ram[0x106ed]=(ram[0x13b48]&1u)?255:0;s->entry=0xca52;
        if(ram[0x106ed]){out.wait_ticks=30;return out;}
        break;
    case 0xca52:
        parity(ram,a,0);sound(&out,0x2a);sound(&out,0x9e);sound(&out,0x89);
        if(!start_announcement(ram,s,&out,(a[0]&1u)?(uint16_t)-30:30,0xca98))return out;
        break;
    case 0xca98:s->entry=0xcaa2;out.wait_ticks=10;return out;
    case 0xcaa2:ram[0x1083b]=0;s->entry=0xcab0;out.wait_ticks=20;return out;
    case 0xcc30:
        merge(&out,powergoal_match_score_draw(ram,(a[0]&1u)?0x4139c8:0x413a48,p));parity(ram,a,1);
        value=(uint16_t)(r16(ram+0x139ca)-r16(ram+0x13a4a));ram[0x106e0]=(uint8_t)value;ram[0x106e1]=(uint8_t)(0u-value);
        if(cat(ram,r32(a+0x66))[0x16]){ram[0x1033b]=0;sound(&out,0x88);}
        if(!start_announcement(ram,s,&out,(a[0]&1u)?31:(uint16_t)-31,0xcc98))return out;
        break;
    case 0xcc98:s->entry=0xcab0;out.wait_ticks=60;return out;
    case 0xcab0:
        w32(ram+0x1012a,s->actor);ram[0x1013e]|=128u;
        value=actor_batch(ram,&out,s->scoring_pool,s->actor,0x4106f2,s->own_goal?12:10,s->own_goal?11:10,mask);
        if(value){w16(ram+0x106f0,value);task(&out,POWERGOAL_MATCH_TASK_ALLOC,7,0xa8a,0xcd64);}
        value=actor_batch(ram,&out,s->other_pool,s->actor,0x410736,s->own_goal?10:12,s->own_goal?10:11,mask);
        if(value){w16(ram+0x10734,value);task(&out,POWERGOAL_MATCH_TASK_ALLOC,7,0xa8a,0xcd76);}
        s->entry=0xcb04;break;
    case 0xcb04:
        if((a[0]&128u) || s16(r16(a+10))>0){out.wait_ticks=1;return out;}
        a[0x3d]|=1u;w16(a+0x3e,s->own_goal?11:9);s->entry=0xcb16;break;
    case 0xcb16:
        if(!callback(&out,r16(a+0x22),s->actor,mask)){out.wait_ticks=1;return out;}
        if(!start_announcement(ram,s,&out,0,s->own_goal?0xcd24:0xcb34))return out;
        break;
    case 0xcb34:
        if(inspect_replay(ram,&s->formation_d0,&s->formation_d1)){
            if(!start_announcement(ram,s,&out,0,0x1466a))return out;
            break;
        }
        ram[0x106eb]=255;
        task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0xc636);s->registered_skip=1;
        task(&out,POWERGOAL_MATCH_TASK_RESTART,0x35,0xa80,0);s->entry=0xcb54;break;
    case 0xcb54:
        if(s8(ram[0x106ec])<=0){
            if(!start_announcement(ram,s,&out,(a[0]&1u)?(uint16_t)-34:34,0xcb6a))return out;
        }else s->entry=0xcb70;
        break;
    case 0xcb6a:if(!start_announcement(ram,s,&out,0,0xcb70))return out;break;
    case 0xcb70:
        if(s8(ram[0x106ec])>0){
            value=r16(p+0xcc02+(ram[0x106ec]-1u)*2u);if(a[0]&1u)value=(uint16_t)(0u-value);
            if(!start_announcement(ram,s,&out,value,0xcb8e))return out;
        }else s->entry=0xcb94;
        break;
    case 0xcb8e:if(!start_announcement(ram,s,&out,0,0xcb94))return out;break;
    case 0xcb94:{
        uint16_t own=r16(ram+0x139ca),other=r16(ram+0x13a4a);if(a[0]&1u){uint16_t t=own;own=other;other=t;}
        int32_t diff=s16((uint16_t)(own-other));unsigned index=diff<=0?0:((unsigned)(diff-1)&1u)+1u;
        value=r16(p+0xcc08+(s8(ram[0x106ec])<0?0:6)+index*2u);
        unsigned byte=0;if(a[0]&1u){value=(uint16_t)((value<<8)|(value>>8));byte=1;}
        w16(ram+0x106c4,value);if(ram[0x106e0+byte]){ram[0x106c4+byte]=4;ram[0x106e0+byte]=0;}
        task(&out,POWERGOAL_MATCH_TASK_WAKE,0x2b,0xaee,0);task(&out,POWERGOAL_MATCH_TASK_WAKE,0x2c,0xaee,s->actor);
        s->entry=0xc904;break;
    }
    case 0xcd24:
        value=r16(cat(ram,r32(cat(ram,s->other_pool)+0x66))+2)&1u;value=r16(p+0xcd60+value*2u);
        if(!(a[0]&1u))value=(uint16_t)((value<<8)|(value>>8));
        w16(ram+0x106c4,value);
        if(!start_announcement(ram,s,&out,(a[0]&1u)?34:(uint16_t)-34,0xcd4c))return out;
        break;
    case 0xcd4c:if(!start_announcement(ram,s,&out,0,0xcd52))return out;break;
    case 0xcd52:task(&out,POWERGOAL_MATCH_TASK_WAKE,0x2b,0xaee,0);s->entry=0xc904;break;
    case 0xc904:ram[0x1083b]=255;s->ready_target=r16(ram+0x106d2);s->entry=0xc916;out.wait_ticks=1;return out;
    case 0xc916:
        if(s16(s->ready_target)>s16(r16(ram+0x106de))){out.wait_ticks=1;return out;}
        s->entry=0xc926;out.wait_ticks=1;return out;
    case 0xc926:if(r16(ram+0x106c4)){out.wait_ticks=1;return out;}s->entry=0xc92c;break;
    case 0xc92c:
        for(unsigned n=0;n<2;n++){
            uint32_t address=0x412dc8u+n*0xb00u;uint8_t *k=at(ram,address);k[0]&=127;k[0x3d]&=254;w16(k+0x3e,0);
            (void)callback(&out,r16(k+0x22),address,mask);
        }
        value=(uint16_t)(r16(ram+0x139ca)-r16(ram+0x13a4a));
        if(value){ram[0x106e0]=s16(value)<0?255:0;ram[0x106e1]=s16(value)>0?255:0;}
        ram[0x1033b]=255;s->actor=r32(ram+0x11b8a);a=at(ram,s->actor);
        if(!start_announcement(ram,s,&out,(a[0]&1u)?(uint16_t)-9:9,0xc98a))return out;
        break;
    case 0xc98a:s->entry=0xc994;out.wait_ticks=80;return out;
    case 0xc994:ram[0x13ac9]|=2u;(void)callback(&out,0x24,0x413ac8,mask);if(!start_announcement(ram,s,&out,0,0xc9aa))return out;break;
    case 0xc9aa:
        if(!callback(&out,r16(a+0x22),s->actor,mask)){out.wait_ticks=1;return out;}
        ram[0x10836]=255;s->finished=1;out.finished=1;task(&out,POWERGOAL_MATCH_TASK_EXIT,0,0xb18,0);return out;
    case 0xc636:{
        static const uint16_t ids[]={0x2a,0xb8,0xbe,0xba,0xb1};
        for(unsigned i=0;i<5;i++)emit(&out,POWERGOAL_MATCH_PRESENTATION,ids[i],0x1be2,0x17,0xffff,0);
        fade(ram,&out,0x8b0f0010);s->entry=0xc6b8;out.wait_ticks=16;return out;
    }
    case 0xc6b8:reset_fade(ram,&out);s->formation_d0=0xffff;s->formation_d1=39;s->entry=0xc6bc;break;
    case 0xc6bc:
        powergoal_release_ball(ram,r32(ram+0x11b8a));
        {powergoal_match_point point={s->formation_d0,s->formation_d1};
        place_team(ram,&out,0x4123c8,p,mask,&point);place_team(ram,&out,0x412ec8,p,mask,&point);}
        w16(at(ram,r32(ram+0x11b8a))+0x3e,14);
        w16(ram+0x13b4e,0);w16(ram+0x13b50,0x1000);w16(ram+0x13b52,0);w16(ram+0x13b6a,0);w32(ram+0x13b74,0);
        w16(ram+0x13ac8,0);w16(ram+0x13af8,0);w16(ram+0x13af4,0xc0);w16(ram+0x13ace,0);w16(ram+0x13ad0,0x1200);
        ram[0x13ac9]|=1u;(void)callback(&out,0x24,0x413ac8,mask);ram[0x106c6]=255;
        presentation(&out,0x2cde,0);presentation(&out,0x2cfe,0);presentation(&out,0x2d66,0);presentation(&out,0x2dbe,0);
        presentation(&out,0x2c76a,0);presentation(&out,0x8204,0);
        task(&out,POWERGOAL_MATCH_TASK_KILL,0x25,0x9a2,0);w16(ram+0x10162,0);
        task(&out,POWERGOAL_MATCH_TASK_KILL,0x2b,0x9a2,0);task(&out,POWERGOAL_MATCH_TASK_KILL,0x2c,0x9a2,0);task(&out,POWERGOAL_MATCH_TASK_KILL,7,0x9a2,0);
        emit(&out,POWERGOAL_MATCH_SOUND_STOP,0x9e,0x1a4e,0,0,0);emit(&out,POWERGOAL_MATCH_SOUND_STOP,0x89,0x1a4e,0,0,0);
        {static const uint16_t ids[]={0x2a,0xb8,0xbe,0xba,0xb1};for(unsigned i=0;i<5;i++)emit(&out,POWERGOAL_MATCH_SOUND_STOP,ids[i],0x1a4e,0,0,0);}
        task(&out,POWERGOAL_MATCH_TASK_KILL,8,0x9a2,0);
        w16(ram+0xfc54,0);w16(ram+0x8144,0);w16(ram+0xfc56,128);w16(ram+0x813c,128);
        w16(ram+0xfc2a,0);w16(ram+0xfc2c,0x100);w32(ram+0x1012a,0x413b48);
        task(&out,POWERGOAL_MATCH_TASK_RESTART,8,0xa80,0);s->entry=0xc7ea;out.wait_ticks=2;return out;
    case 0xc7ea:
        w16(ram+0x10132,2);task(&out,POWERGOAL_MATCH_TASK_RESTART,0x36,0xa80,0);
        w16(ram+0x10138,0x68);w16(ram+0x1013a,0x58);ram[0x1013e]|=64u;
        s->entry=0xc7fe;out.wait_ticks=2;return out;
    case 0xc7fe:reset_fade(ram,&out);fade(ram,&out,0x0b0f0010);s->entry=0x3b74;break;
    case 0x3b74:
        if(r16(ram+0xf546)){out.wait_ticks=1;return out;}
        w16(ram+0x106ea,0);s->entry=0xc92c;break;
    case 0x1466a:ram[0x10841]=255;s->entry=0x14678;out.wait_ticks=1;return out;
    case 0x14678:
        ram[0x10336]=0;ram[0x1033e]=255;
        if(ram[0x10841]){out.wait_ticks=1;return out;}
        ram[0x1083b]=255;s->entry=0xc6bc;break;
    case 0x8256:if(!start_announcement(ram,s,&out,s->announcement,s->after_announcement))return out;break;
    default:out.external_entry=s->entry;return out;
    }
}

void powergoal_match_kickoff_prepare(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *p,const int16_t q15[256]){
    uint8_t *a=at(ram,actor);uint32_t pool=r32(cat(ram,r32(a+0x66))+0x4c);
    uint16_t minimum=0xffff;uint32_t target=pool;
    for(unsigned i=0;i<10;i++){
        uint8_t *other=at(ram,pool+i*0x100u);uint16_t distance=0xffff;
        if(r16(other)){
            int32_t dx=s16((uint16_t)(r16(other+6)-r16(a+6))),dy=s16((uint16_t)(r16(other+8)-r16(a+8)));
            distance=(uint16_t)(((uint32_t)(dx*dx)+(uint32_t)(dy*dy))>>16);
        }
        w16(other+0x86,distance);
        if(i<9 && s16(r16(other))>0 && minimum>distance){minimum=distance;target=pool+i*0x100u;}
    }
    const uint8_t *t=cat(ram,target);
    powergoal_keeper_polar direction=powergoal_keeper_geometry(ram,(uint16_t)(r16(t+6)-r16(a+6)),(uint16_t)(r16(t+8)-r16(a+8)),p,q15);
    w16(ram+0x10788,direction.angle);w16(ram+0x1078a,direction.distance);w16(ram+0x1078c,32);
    int backwards=(direction.angle&128u)!=0;w32(ram+0x10782,backwards?0x10730:0x1072a);
    w16(a+8,(uint16_t)(r16(ram+0x13b50)+(backwards?1u:0xffffu)));
}
void powergoal_match_kickoff_begin(powergoal_kickoff_state *s,const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor){
    memset(s,0,sizeof(*s));s->actor=actor;s->render_word=r16(cat(ram,actor)+0x20);
    if(cat(ram,actor)[0]&1u)s->render_word|=0x8000u;
}
powergoal_match_result powergoal_match_kickoff_register(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor){
    powergoal_match_result out={0};uint8_t *a=at(ram,actor);
    task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x10748);w16(ram+0x106ea,0);
    w16(a+12,(a[0]&1u)?0:128);a[0x5f]&=0xfcu;return out;
}
powergoal_match_result powergoal_match_dispatch_reaction(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *p){
    powergoal_match_result out={0};uint8_t *a=at(ram,actor);w16(a,r16(a)|0xc000u);
    uint16_t pending=r16(a+0x3c);
    if(!pending){
        w16(a,r16(a)&0x3fffu);task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x168d6);out.finished=1;return out;
    }
    unsigned bit=15;while(!(pending&(1u<<bit)))bit--;
    if(bit){out.external_entry=r32(p+0x168feu+bit*4u);return out;}
    a[0x3d]&=254u;out.external_entry=r32(p+0x5590+r16(a+0x3e)*4u);return out;
}
powergoal_match_result powergoal_match_player_reset(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor){
    powergoal_match_result out={0};uint8_t *a=at(ram,actor);
    w32(a+0x28,0xffffffffu);w16(a+0xb0,0x200);w16(a+0x88,0);w16(a+0x90,0);w16(a+0x94,0);w16(a+4,0);
    uint16_t pending=r16(a+0x3c);if(!(pending&1u))w16(a+0x3e,0);
    if(pending){out.external_entry=0x168d6;return out;}
    task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x168d6);a[0]&=0x1fu;w16(a+0x60,0);w16(a+10,0);
    out.external_entry=0x14bf4;out.finished=1;return out;
}
powergoal_match_result powergoal_match_kickoff_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_kickoff_state *s,const uint8_t *p,const int16_t q14[256],const int16_t q15[256]){
    powergoal_match_result out={0};uint8_t *a=at(ram,s->actor);
    if(s->phase==2){out.finished=1;out.external_entry=0x14ba8;return out;}
    if(!s->phase){
        task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x168d6);
        powergoal_match_kickoff_prepare(ram,s->actor,p,q15);s->remaining=r16(p+0x10736);s->sequence_index=0;s->phase=1;
    }
    s->remaining=(uint16_t)(s->remaining-1u);
    if(s16(s->remaining)<=0){
        s->sequence_index++;s->remaining=r16(p+0x10736+s->sequence_index*4u);
        if(!s->remaining){s->phase=2;out.finished=1;out.external_entry=0x14ba8;return out;}
        if(s->remaining&0x8000u){
            s->remaining=(uint16_t)s8((uint8_t)s->remaining);a[0]&=127;w16(a+0x3e,0);w16(ram+0x1015d,0);w16(ram+0x10090,0);w32(ram+0x1012a,0);
            ram[0x1013e]|=128;a[0]|=32;sound(&out,0x52);
            out.fault_entry=powergoal_kick_to_distance(ram,s->actor,r16(ram+0x10788),r16(ram+0x1078a),r16(ram+0x1078c),q14);
            if(out.fault_entry)return out;
        }
    }
    uint16_t graphic=(uint16_t)(r16(p+r32(ram+0x10782)+r16(ram+0xfc48)*2u)+r16(p+0x10738+s->sequence_index*4u));
    emit(&out,POWERGOAL_MATCH_RENDER,graphic,0x107e6,s->render_word,((uint32_t)r16(a+6)<<16)|r16(a+8),r16(a+10));out.wait_ticks=1;return out;
}
