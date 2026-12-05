/* Power Goal2.5O: original result tasks2b/9dda and2c/4324c. */
#include "recovered_goal_result.h"
#include <string.h>

static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t*p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<0x8000u?(int32_t)v:(int32_t)v-65536;}
static int32_t sb(uint8_t v){return v<0x80u?(int32_t)v:(int32_t)v-256;}
static uint8_t*at(uint8_t*r,uint32_t a){return r+((a-0x400000u)&0x1ffffu);}
static const uint8_t*source(const uint8_t*r,const uint8_t*p,uint32_t a){return a<0x100000u?p+a:r+((a-0x400000u)&0x1ffffu);}
static powergoal_announcement_event*emit(powergoal_announcement_result*out,uint16_t kind){
    if(out->count>=320u){out->external_entry=0xffffffffu;return &out->events[319];}
    powergoal_announcement_event*e=&out->events[out->count++];e->kind=kind;return e;
}
static void video_write(powergoal_announcement_result*out,uint32_t a,uint32_t v,unsigned size){
    powergoal_announcement_event*e=emit(out,POWERGOAL_ANNOUNCEMENT_VIDEO_WRITE);e->address=a;e->value=v;e->size=(uint16_t)size;e->count=1;
}
/* Reads see preceding direct writes in this same original interval. This
 * matters for the actual copy/clear instruction order, even though the two
 * reached375e rectangles are separated by1000hex and cannot overlap. */
static uint8_t video_byte(const uint8_t*video,const powergoal_announcement_result*out,uint32_t a){
    for(unsigned i=out->count;i>0;i--){const powergoal_announcement_event*e=&out->events[i-1];
        if(e->kind==POWERGOAL_ANNOUNCEMENT_VIDEO_WRITE && a>=e->address && a-e->address<e->size)
            return (uint8_t)(e->value>>(8u*(e->size-1u-(a-e->address))));
    }
    return video[a-0x400000u];
}
static uint32_t video_long(const uint8_t*v,const powergoal_announcement_result*out,uint32_t a){
    uint32_t x=0;for(unsigned i=0;i<4;i++)x=(x<<8)|video_byte(v,out,a+i);return x;
}
static void queue(powergoal_announcement_result*out,uint32_t entry,uint32_t destination,uint32_t value,uint16_t count,int accepted){
    powergoal_announcement_event*e=emit(out,POWERGOAL_ANNOUNCEMENT_VIDEO_QUEUE);e->entry=entry;e->address=destination;e->value=value;e->count=count;e->accepted=(uint8_t)!!accepted;
}
static void task(powergoal_announcement_result*out,uint16_t kind,uint16_t id,uint32_t entry,uint32_t value,uint64_t mask){
    powergoal_announcement_event*e=emit(out,kind);e->id=id;e->entry=entry;e->value=value;
    if(kind==POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK)e->accepted=(uint8_t)!!(mask&(UINT64_C(1)<<id));
}
static void draw(powergoal_announcement_result*out,const uint8_t*r,const uint8_t*p,uint32_t destination,uint32_t record,uint16_t style){
    powergoal_announcement_result other=powergoal_announcement_draw_record(r,p,destination,record,style);
    if(other.external_entry || out->count+other.count>320u){out->external_entry=other.external_entry?other.external_entry:0xffffffffu;return;}
    memcpy(out->events+out->count,other.events,other.count*sizeof(other.events[0]));out->count=(uint16_t)(out->count+other.count);
}
static void clear_tiles(powergoal_announcement_result*out,uint32_t a){
    for(unsigned y=0;y<8;y++)for(unsigned x=0;x<7;x++)video_write(out,a-y*128u-x*4u,0,4);
}
static void move_tiles(powergoal_announcement_result*out,const uint8_t*video,uint32_t a,uint16_t displacement){
    for(unsigned y=0;y<8;y++)for(unsigned x=0;x<7;x++){
        uint32_t from=a-y*128u-x*4u;video_write(out,from+(uint32_t)sw(displacement),video_long(video,out,from),4);video_write(out,from,0,4);
    }
}
static void lines(powergoal_announcement_result*out,powergoal_goal_result_state*s,int accepted){
    uint16_t a=r16(s->context+8)^0x3fu,b=r16(s->context+10)^0x3fu;
    queue(out,0x35f0,s->plane_address,(uint32_t)a*65537u,64,accepted);
    queue(out,0x35f0,s->plane_address-0x200u,(uint32_t)b*65537u,64,accepted);
}
/* Originala4ae. Both signed word indexing and the teambyte-selected style
 * are preserved; the existing3664 decoder emits actual tile writes. */
static int panel(powergoal_announcement_result*out,const uint8_t*r,const uint8_t*p,uint32_t destination,uint32_t team,uint16_t pose,uint8_t country){
    uint16_t country_offset=(uint16_t)((uint16_t)sb(country)<<5),offset=(uint16_t)(pose*2u+country_offset);
    uint32_t address=0xa44eu+(uint32_t)sw(offset);
    if(address>0xffffeu){out->external_entry=0xa4ba;return 0;}
    destination+=(uint32_t)sw(r16(p+address));offset=(uint16_t)(country_offset*2u+pose*4u);address=0xa38eu+(uint32_t)sw(offset);
    if(address>0xffffcu){out->external_entry=0xa4d8;return 0;}
    uint32_t record=r32(p+address);if(record>=0x100000u){out->external_entry=0x3664;return 0;}
    draw(out,r,p,destination,record,r[team-0x400000u+0x17]?0x8422:0xc420);return !out->external_entry;
}
static int sequence(powergoal_announcement_result*out,const uint8_t*r,const uint8_t*p,powergoal_goal_result_state*s){
    for(unsigned side=0;side<2;side++){
        uint32_t*pc=side?&s->sequence_second:&s->sequence_first;
        uint16_t count=side?(uint16_t)(s->d7>>16):(uint16_t)s->d7;
        uint16_t old=count;count=(uint16_t)(count-1u);
        if(sw(old)<=1){
            unsigned guard=0;
            for(;;){
                if(*pc>0xffffcu || ++guard>64u){out->external_entry=side?0x9f9c:0x9f78;return 0;}
                count=r16(p+*pc);*pc+=2;
                if(!(count&0x8000u))break;
                *pc+=(uint32_t)sw(count);count=0;
            }
            uint16_t pose=r16(p+*pc);*pc+=2;
            if(!panel(out,r,p,r32(s->context+side*4u),side?0x413a48:0x4139c8,pose,r[0x106c0+side]))return 0;
        }
        if(side)s->d7=(s->d7&0xffffu)|((uint32_t)count<<16);else s->d7=(s->d7&0xffff0000u)|count;
    }
    return 1;
}
static void flags(uint8_t*r,uint16_t group,unsigned extra,uint8_t value){for(unsigned i=0;i<=extra;i++)*at(r,0x40f548u+group+i)=value;}
static void palette(powergoal_announcement_result*out,uint8_t*r){
    flags(r,8,2,255);
    for(unsigned i=0;i<9;i++){
        uint32_t address=0x40f748u+i*10u;uint8_t*q=at(r,address);
        if(!r32(q)){w32(q,0x00040010);w16(q+4,0x0408);w32(q+6,0x4317e);w16(r+0xf546,(uint16_t)(r16(r+0xf546)+1u));task(out,POWERGOAL_ANNOUNCEMENT_TASK_ALLOC,3,0xa8a,address,0);break;}
    }
    flags(r,8,2,0);
}
static uint32_t text(powergoal_announcement_result*out,const uint8_t*r,const uint8_t*p,uint32_t a,uint32_t str,uint16_t*d6){
    for(unsigned i=0;i<256;i++){
        uint8_t c=*source(r,p,str++);*d6=(uint16_t)((*d6&0xff00u)|c);
        if(!c)return a;
        a-=2;video_write(out,a,*d6,2);
    }
    out->external_entry=0x269c;return a;
}
/* Original434be writes up to three low-byte decimal digits, suppressing
 * leading cells entirely, while preserving the caller's D6 word. */
static uint32_t number(powergoal_announcement_result*out,uint32_t a,uint16_t value,uint16_t d6){
    unsigned n=value&255u,started=0;
    for(unsigned divisor=100;divisor;divisor/=10){unsigned digit=n/divisor;n%=divisor;
        if(divisor==1 || digit || started){started=1;a-=2;video_write(out,a,(d6&0xff00u)|((uint8_t)('0'+digit)),2);}
    }
    return a;
}
static uint32_t centered_text(powergoal_announcement_result*out,const uint8_t*r,const uint8_t*p,uint32_t a,uint32_t str,uint16_t*d6){
    if(r16(r+0x10090)){unsigned n=0;while(*source(r,p,str+n) && n<256u)n++;if(n==256u){out->external_entry=0x4196a;return a;}a+=(n&0xff00u)|(n&0xfeu);}
    return text(out,r,p,a,str,d6);
}
static uint32_t player_name(powergoal_announcement_result*out,const uint8_t*r,const uint8_t*p,const uint8_t*a,uint32_t dest,uint16_t*d6){
    uint32_t str;
    if((a[0]&2u) && sw(r16(a+0x10))>=0){uint16_t index=r16(a+0x12);if(index>3u){out->external_entry=0x41956;return dest;}str=r32(p+0x41932+index*4u);}
    else{
        uint16_t country=r16(source(r,p,r32(a+0x66)));
        if(sw(country)>43)str=0x419d2;
        else{
            if(country==25)str=0x41220a;
            else{uint32_t table=0x4197cu+(uint32_t)sw(country)*2u;if(table>0xffffeu){out->external_entry=0x41a0e;return dest;}str=table+(uint32_t)sw(r16(p+table));}
            uint32_t pointer=str+(uint32_t)sw(r16(a+0x24))*2u;str=pointer+(uint32_t)sw(r16(source(r,p,pointer)));
        }
    }
    return centered_text(out,r,p,dest,str,d6);
}
static int details(powergoal_announcement_result*out,uint8_t*r,const uint8_t*p,powergoal_goal_result_state*s){
    const uint8_t*a=at(r,s->actor),*country=source(r,p,r32(a+0x66));uint16_t id=r16(country);uint32_t dest=0x6102b0,display=id;
    int custom=id==25 && r32(r+0x121c7)!=0x4d415800u;
    if(custom || sb(country[0x5e])>=1){dest+=4;if(!custom)display=43;}
    uint16_t bounded=sw((uint16_t)display)>43?0:(uint16_t)display;uint32_t table=0x430b2u+(uint32_t)sw(bounded)*4u;
    if(table>0xffffcu){out->external_entry=0x43174;return 0;}
    uint32_t record=r32(p+table);if(record>=0x100000u){out->external_entry=0x3664;return 0;}
    draw(out,r,p,dest,record,0xc408);s->d6=0x9400;
    if(custom || sb(country[0x5e])>=1){
        uint32_t str=custom?0x4121c7:(country[0x5e]==1?0x433f0:0x4121bc);
        (void)text(out,r,p,0x61c5ae,str,&s->d6);dest=0x61c52e;
        s->d6=(uint16_t)((s->d6&0xff00u)|0x4e);dest-=2;video_write(out,dest,s->d6,2);
        s->d6=(uint16_t)((s->d6&0xff00u)|0x4f);dest-=2;video_write(out,dest,s->d6,2);
    }else{
        uint32_t str=sw(id)>43?0x419d2:0x417ecu+(uint32_t)sw(id)*4u;
        dest=text(out,r,p,0x61c52a,str,&s->d6);
    }
    s->d6=(uint16_t)((s->d6&0xff00u)|0x3a);dest-=2;video_write(out,dest,s->d6,2);
    (void)number(out,dest,r16(a+0x26),s->d6);
    (void)player_name(out,r,p,a,0x61c428,&s->d6);
    dest=text(out,r,p,0x61c32e,s->sequence_second,&s->d6);
    (void)number(out,dest,(uint16_t)(s->d7>>16),s->d6);palette(out,r);
    return !out->external_entry;
}
static void finish(powergoal_announcement_result*out,powergoal_goal_result_state*s){s->finished=1;s->entry=0xb18;s->registered_callback=0;out->finished=1;}

void powergoal_goal_result_begin(powergoal_goal_result_state*s,uint16_t id,uint32_t actor){
    memset(s,0,sizeof(*s));s->task_id=id;s->actor=actor;s->entry=id==0x2b?0x9dda:(id==0x2c?0x4324c:0);
}
int powergoal_goal_result_signal(powergoal_goal_result_state*s){
    if(s->finished || !s->registered_callback)return 0;
    s->entry=s->registered_callback;s->registered_callback=0;return 1;
}
powergoal_announcement_result powergoal_goal_result_resume(uint8_t r[POWERGOAL_WORKRAM_BYTES],powergoal_goal_result_state*s,const uint8_t*p,const uint8_t video[POWERGOAL_GOAL_RESULT_VIDEO_BYTES],int accepted,int complete,uint64_t callbacks){
    powergoal_announcement_result out={0};if(s->finished){out.finished=1;return out;}
    for(unsigned guard=0;guard<64;guard++)switch(s->entry){
    case 0x9dda:{
        s->plane_address=0x62a260u+(uint32_t)sw(r16(r+0x810c));w32(s->context,0x611448);w32(s->context+4,0x610414);
        uint16_t dx=0x10,speed=0x1a0,x=0x15f0,y=0xea10;
        if(!r16(r+0x810a)){dx=(uint16_t)(0u-dx);speed=(uint16_t)(0u-speed);uint16_t t=x;x=y;y=t;}
        w16(s->context+14,dx);w16(s->context+12,speed);w16(s->context+8,x);w16(s->context+10,y);
        w16(r+0x8124,0);w16(r+0x811c,0);w16(r+0x8134,0);w16(r+0x812c,0);lines(&out,s,accepted);s->entry=0x9e3e;out.wait_ticks=1;return out;}
    case 0x9e3e:
        if(!r[0x106c4]){s->entry=0x9f4e;break;}
        if(r[0x106c4]>6){out.external_entry=0x9e4c;return out;}s->sequence_first=r32(p+0x9dc2+(r[0x106c4]-1u)*4u);
        if(!r[0x106c5]){s->entry=0x9f4e;break;}
        if(r[0x106c5]>6){out.external_entry=0x9e5c;return out;}s->sequence_second=r32(p+0x9dc2+(r[0x106c5]-1u)*4u);
        w16(s->context+16,26);s->d7=0;s->entry=0x9e6a;break;
    case 0x9ef0:case 0x9e6a:{
        uint16_t speed=r16(s->context+12),n=r16(s->context+16);w16(s->context+8,(uint16_t)(r16(s->context+8)-speed));w16(s->context+10,(uint16_t)(r16(s->context+10)+speed));speed=(uint16_t)(speed-r16(s->context+14));w16(s->context+16,(uint16_t)(n-1u));
        if(sw(n)>=1){w16(s->context+12,speed);lines(&out,s,accepted);if(!sequence(&out,r,p,s))return out;s->entry=0x9ef0;out.wait_ticks=1;return out;}
        w16(s->context+12,0);w16(s->context+8,0);w16(s->context+10,0);lines(&out,s,accepted);
        uint32_t dest=r32(s->context+4)+0x184u;w32(s->context+4,0x611414);move_tiles(&out,video,dest,0x1000);
        s->registered_callback=0x9ef6;task(&out,POWERGOAL_ANNOUNCEMENT_REGISTER,0x2b,0xb7e,0x9ef6,callbacks);task(&out,POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK,0x2c,0xb8a,0,callbacks);s->entry=0x9ecc;break;}
    case 0x9ed8:case 0x9ecc:
        if(!sequence(&out,r,p,s))return out;
        s->entry=0x9ed8;out.wait_ticks=1;return out;
    case 0x9ef6:
        move_tiles(&out,video,r32(s->context+4)+0x184u,0xf000);w32(s->context+4,0x610414);w16(s->context+16,26);w16(s->context+8,0);w16(s->context+10,0);s->entry=0x9f1c;break;
    case 0x9f4a:case 0x9f1c:{
        uint16_t speed=(uint16_t)(r16(s->context+12)+r16(s->context+14)),n=r16(s->context+16);w16(s->context+16,(uint16_t)(n-1u));
        if(sw(n)<1){s->entry=0x9f4e;break;}
        w16(s->context+8,(uint16_t)(r16(s->context+8)+speed));w16(s->context+10,(uint16_t)(r16(s->context+10)-speed));w16(s->context+12,speed);lines(&out,s,accepted);if(!sequence(&out,r,p,s))return out;s->entry=0x9f4a;out.wait_ticks=1;return out;}
    case 0x9f4e:
        clear_tiles(&out,r32(s->context)+0x184u);clear_tiles(&out,r32(s->context+4)+0x184u);w16(r+0x106c4,0);finish(&out,s);return out;
    case 0x4324c:
        s->registered_callback=0x4326c;task(&out,POWERGOAL_ANNOUNCEMENT_REGISTER,0x2c,0xb7e,0x4326c,callbacks);w16(r+0x123c2,0xffff);s->entry=0x43268;out.wait_ticks=1;return out;
    case 0x43268:out.wait_ticks=1;return out;
    case 0x4326c:{
        const uint8_t*a=at(r,s->actor);uint16_t action=r16(a+0x3e);memset(s->context,0,sizeof(s->context));
        if(action==9){
            w32(s->context,0x6104ac);w16(r+0x8124,8);w32(s->context+4,0x40811c);s->d6=18;w16(s->context+8,18);w16(s->context+10,18);w16(s->context+12,1);w16(s->context+14,18);w16(s->context+16,0xab);s->sequence_second=0x43240;
            uint8_t raw=r[0x106c4+(a[0]&1u)];uint16_t index=(uint16_t)((uint16_t)sb(raw)&0xff00u);index|=(uint8_t)(raw>>1);
            if(index>4){out.external_entry=0x432c0;return out;}s->sequence_first=r32(p+0x4322c+index*4u);s->d7=(uint32_t)r16(a+0x2c)<<16;
        }else if(action==1){
            uint32_t dest=0x6104bc;w16(r+0x8124,8);w16(r+0x811c,0);w32(s->context+4,0x408124);w16(s->context+8,15);w16(s->context+10,15);uint16_t d1=0xffff,d2=0xfff1,d3=0xff88;
            if(a[0]&1u){dest-=32;d1=(uint16_t)(0u-d1);d2=(uint16_t)(0u-d2);d3=(uint16_t)(0u-d3);}
            w32(s->context,dest);w16(s->context+12,d1);w16(s->context+14,d2);w16(s->context+16,(uint16_t)(d3+8u));s->sequence_second=0x43246;s->sequence_first=r32(p+0x43238);s->d7=(uint32_t)r16(a+0x30)<<16;
        }else{
            task(&out,POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK,0x2b,0xb8a,0,callbacks);w16(r+0x8124,0);w16(r+0x811c,0);finish(&out,s);return out;
        }
        queue(&out,0x35f0,0x62a000u+(uint32_t)sw(r16(r+0x810c)),0,112,accepted);flags(r,8,2,255);s->copy_source=0x3c40;s->copy_destination=0x440200;s->copy_count=48;s->entry=0x37f8;break;}
    case 0x37f8:
        queue(&out,0x363e,s->copy_destination,s->copy_source,s->copy_count,accepted);out.wait_ticks=1;
        if(accepted)s->entry=0x3816;
        return out;
    case 0x3816:
        if(!complete){out.wait_ticks=1;return out;}
        if(s->copy_source==0x3c40){flags(r,8,2,0);if(!details(&out,r,p,s))return out;s->entry=0x43456;out.wait_ticks=1;return out;}
        s->entry=0x43492;out.wait_ticks=1;return out;
    case 0x43456:
        if(r[0x123c2]){out.wait_ticks=1;return out;}
        video_write(&out,0x6102b4,0,4);video_write(&out,0x6102b0,0,4);video_write(&out,0x6102ac,0,4);
        for(unsigned y=0;y<6;y++)for(unsigned x=0;x<18;x++)video_write(&out,0x61c5bau-y*128u-(x+1u)*2u,0,2);
        w16(r+0x8124,0);w16(r+0x811c,0);flags(r,5,2,0);s->copy_source=0x45f52;s->copy_destination=0x440140;s->copy_count=48;s->entry=0x37f8;break;
    case 0x43492:
        task(&out,POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK,0x2b,0xb8a,0,callbacks);w16(r+0x123c2,0);finish(&out,s);return out;
    default:out.external_entry=s->entry;return out;
    }
    out.external_entry=s->entry;return out;
}
