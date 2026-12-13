/* Taito Power Goal 2.5O: task25 (829a), task7 effects (8858/8878),
 * font/tilemap helpers5d5e/5daa/3664. Original integer widths and wait gates. */
#include "recovered_announcement.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)((uint16_t)p[0]*256u+p[1]);}
static uint32_t r32(const uint8_t *p){return (uint32_t)r16(p)*65536u+r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int32_t sb(uint8_t v){return v<128u?(int32_t)v:(int32_t)v-256;}
static uint8_t *at(uint8_t *ram,uint32_t a){return ram+((a-0x400000u)&0x1ffffu);}
static const uint8_t *read_at(const uint8_t *ram,const uint8_t *rom,uint32_t a){
    return a<0x100000u?rom+a:ram+((a-0x400000u)&0x1ffffu);
}
static powergoal_announcement_event *event(powergoal_announcement_result *r,uint16_t kind){
    if(r->count>=320u){r->external_entry=0xffffffffu;return &r->events[319];}
    powergoal_announcement_event *e=&r->events[r->count++];e->kind=kind;return e;
}
static void write_video(powergoal_announcement_result *r,uint32_t a,uint32_t v,uint16_t size,uint16_t count){
    powergoal_announcement_event *e=event(r,POWERGOAL_ANNOUNCEMENT_VIDEO_WRITE);e->address=a;e->value=v;e->size=size;e->count=count;
}
static void queue(powergoal_announcement_result *r,uint32_t entry,uint32_t a,uint32_t v,uint16_t count,int accepted){
    powergoal_announcement_event *e=event(r,POWERGOAL_ANNOUNCEMENT_VIDEO_QUEUE);e->entry=entry;e->address=a;e->value=v;e->count=count;e->accepted=(uint8_t)!!accepted;
}
static void task(powergoal_announcement_result *r,uint16_t kind,uint16_t id,uint32_t entry,uint32_t value){
    powergoal_announcement_event *e=event(r,kind);e->id=id;e->entry=entry;e->value=value;
}
static void draw_record(powergoal_announcement_result *r,const uint8_t *ram,const uint8_t *rom,uint32_t dest,uint32_t record,uint16_t style){
    const uint8_t *p=read_at(ram,rom,record);uint16_t xmax=p[0],ymax=p[1],tile=0;uint32_t pos=record+2u;int32_t run=0;int mode=0;
    int32_t dx=(style&0x4000u)?-4:4,dy=(style&0x8000u)?-128:128;
    if(!(style&0x4000u))dest-=(uint32_t)xmax*4u;
    if(!(style&0x8000u))dest-=(uint32_t)ymax*128u;
    for(uint16_t y=0;y<=ymax;y++){
        uint32_t a=dest;
        for(uint16_t x=0;x<=xmax;x++){
            run--;
            if(run<0){uint16_t command=r16(read_at(ram,rom,pos));pos+=2u;
                if(command&0x8000u){run=command&0x0fffu;mode=(int)((command>>12)&3u)-3;tile=r16(read_at(ram,rom,pos));pos+=2u;}
                else{tile=command;run=0;mode=0;}
            }else if(mode>=0)tile++;
            write_video(r,a,((uint32_t)style<<16)|tile,4,1);a+=(uint32_t)dx;
        }
        dest+=(uint32_t)dy;
    }
}
powergoal_announcement_result powergoal_announcement_draw_record(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t *program,uint32_t dest,uint32_t record,uint16_t style){
    powergoal_announcement_result r={0};draw_record(&r,ram,program,dest,record,style);return r;
}
static void glyph(powergoal_announcement_result *r,const uint8_t *ram,const uint8_t *rom,uint32_t a,uint8_t ch,uint16_t style){
    uint16_t index=(uint16_t)((uint16_t)sb(ch)&0xff00u);index|=(uint8_t)(ch-0x20u);
    uint8_t mapped=rom[0x5d1eu+(uint32_t)sw(index)];
    if(mapped&0x80u){write_video(r,a,0,4,1);write_video(r,a-128u,0,4,1);write_video(r,a-256u,0,4,1);}
    else{index=(index&0xff00u)|mapped;draw_record(r,ram,rom,a,r32(rom+0x5c7eu+(uint32_t)sw(index)*4u),style);}
}
static void number(powergoal_announcement_result *r,const uint8_t *ram,const uint8_t *rom,uint32_t a,uint16_t value,uint16_t style){
    if(value&0x8000u){draw_record(r,ram,rom,a,0x48948,style);return;}
    if(value>99u)value=99;
    if(value>=10u){draw_record(r,ram,rom,a,r32(rom+0x5d82u+(value/10u)*4u),style);a-=16u;}
    draw_record(r,ram,rom,a,r32(rom+0x5d82u+(value%10u)*4u),style);
}
static void incoming(powergoal_announcement_result *r,uint8_t *ram,const uint8_t *rom,uint8_t *c){
    uint16_t style=(uint16_t)(0xc600u+r16(ram+0x10166));int32_t direction=sb(c[0x32]),step=direction*4;
    for(uint16_t i=0;i<=r16(c+0x30);i++){
        uint32_t a=r32(c+i*4u),p=r32(c+0x10u+i*4u);uint8_t ch=*read_at(ram,rom,p);
        if(ch){p+=(uint32_t)direction;w32(c+0x10u+i*4u,p);
            if(ch==0x20u||ch==0x49u){
                glyph(r,ram,rom,a+(step<0?(uint32_t)step:0u),ch,style);
                a-=(uint32_t)step;w32(c+i*4u,a);ch=*read_at(ram,rom,p);
                if(ch){p+=(uint32_t)direction;w32(c+0x10u+i*4u,p);
                    if(ch==0x20u||ch==0x49u){if(step<0)a+=(uint32_t)step;}
                    else w32(c+i*4u,r32(c+i*4u)-(uint32_t)step);
                    glyph(r,ram,rom,a,ch,style);
                }
            }else{w32(c+i*4u,r32(c+i*4u)-(uint32_t)step);glyph(r,ram,rom,a,ch,style);}
        }
        w32(c+i*4u,r32(c+i*4u)-(uint32_t)step);
    }
}
static void erase_text(powergoal_announcement_result *r,powergoal_announcement_state *s){
    const uint8_t *c=s->context+76;uint32_t a=s->erase_cursor;
    for(uint16_t i=0;i<=r16(c+0x30);i++)for(unsigned j=0;j<3;j++){
        write_video(r,a,0,4,1);a-=4u;write_video(r,a,0,4,1);a-=124u;
    }
    s->erase_cursor+=(c[0x32]&0x80u)?8u:(uint32_t)-8;
}
static int scroll(powergoal_announcement_result *r,powergoal_announcement_state *s,int accept){
    uint8_t *c=s->context+76;uint16_t value=(uint16_t)(r16(c+0x2c)+r16(c+0x2a));w16(c+0x2c,value);value^=0x3fu;
    queue(r,0x35f0,r32(c+0x24),(uint32_t)value*65537u,(uint16_t)(r16(c+0x28)+1u),accept);
    if(!accept){r->external_entry=0x8640;return 0;}return 1;
}
static void palette_flags(uint8_t *ram,uint16_t group,uint16_t extra,uint8_t value){
    for(uint16_t i=0;i<=extra;i++)*at(ram,0x40f548u+group+i)=value;
}
/* Original38f8 allocation and38dc flags; task3 is separately scheduled. */
static void palette_start(powergoal_announcement_result *r,uint8_t *ram,uint16_t style,uint32_t source,uint32_t timing){
    palette_flags(ram,style&0x1ffu,(style>>9)&3u,255);
    for(unsigned i=0;i<9;i++){
        uint32_t address=0x40f748u+i*10u;uint8_t *p=at(ram,address);
        if(!r32(p)){w32(p,timing);w16(p+4,style);w32(p+6,source);w16(ram+0xf546,(uint16_t)(r16(ram+0xf546)+1u));task(r,POWERGOAL_ANNOUNCEMENT_TASK_ALLOC,3,0xa8a,address);return;}
    }
}
static void finish(powergoal_announcement_result *r,uint8_t *ram,powergoal_announcement_state *s){
    w16(ram+0x10162,0);w16(ram+0x10164,0);s->entry=0x8488;s->finished=1;r->finished=1;
}
void powergoal_announcement_begin(powergoal_announcement_state *s,uint32_t storage_address){memset(s,0,sizeof(*s));s->entry=0x829a;s->storage_address=storage_address;}
powergoal_announcement_result powergoal_announcement_resume(uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_announcement_state *s,const uint8_t *rom,int accept,int complete){
    powergoal_announcement_result r={0};uint8_t *c=s->context+76;
    if(s->finished){r.finished=1;return r;}
    for(;;)switch(s->entry){
    case 0x829a:{
        w16(ram+0x10166,0x16c);uint16_t raw=r16(ram+0x10162);
        if(!raw){s->finished=1;r.finished=1;return r;}
        s->id=(raw&0x8000u)?(uint16_t)-raw:raw;c[0x32]=(raw&0x8000u)?255:1;c[0x33]=ram[0x810b]^c[0x32];
        w16(c+0x2a,(c[0x33]&0x80u)?0x200:(uint16_t)-0x200);w16(ram+0x8134,0);w16(ram+0x812c,0);
        uint32_t record=0x820au+(uint32_t)s->id*2u;record+=(uint32_t)sw(r16(rom+record));
        w16(ram+0x10164,r16(rom+record));uint16_t rows=r16(rom+record+2);w16(c+0x30,rows);record+=4u;
        uint32_t text=0x61104cu+((raw&0x8000u)?(uint32_t)-0x48:0u)+(uint32_t)sw(r16(rom+0x827eu+rows*2u));w32(c+0x20,text);
        uint32_t cfg=r32(rom+0x8286u+rows*4u);w16(c+0x28,(uint16_t)(((uint16_t)cfg>>1)-1u));w32(c+0x24,0x62a200u+(uint32_t)sw(r16(ram+0x810c))+(uint32_t)sw((uint16_t)(cfg>>16)));w16(c+0x2e,0);
        if(s->id==30){write_video(&r,0x610000,0,2,2048);write_video(&r,0x62a000,0,2,256);w32(ram+0x8124,0);w32(ram+0x811c,0);s->entry=0x86b2;r.wait_ticks=1;return r;}
        if(s->id!=34)for(uint16_t i=0;i<=rows;i++){
            w32(c+i*4u,text);text-=0x180u;uint32_t last=record+(uint32_t)sw(r16(rom+record));w32(c+0x10u+i*4u,(raw&0x8000u)?last:record+3u);record=(last+3u)&~1u;
        }
        w16(c+0x2c,(c[0x33]&0x80u)?0xb000:0x5000);s->entry=0x838e;
        break;}
    case 0x838e:
        queue(&r,0x35f0,r32(c+0x24),(uint32_t)r16(c+0x2c)*65537u,(uint16_t)(r16(c+0x28)+1u),accept);
        r.wait_ticks=accept?2:1;if(accept)s->entry=0x839e;return r;
    case 0x839e:
        if(s->id==34){s->entry=0x8498;break;}
        if(s->id==32||s->id==33||s->id==19||s->id==35)w16(ram+0x10166,0xfe62);
        s->counter=39;s->entry=0x83de;break;
    case 0x83fe:
        if(--s->counter!=0xffffu){s->entry=0x83de;break;}
        if(!(r16(ram+0x10164)&0x8000u))task(&r,POWERGOAL_ANNOUNCEMENT_SOUND,r16(ram+0x10164),0x1886,0);
        if(s->id==28||s->id==35){finish(&r,ram,s);return r;}
        s->entry=0x843c;
        if(s->id!=32&&s->id!=33&&s->id!=19){r.wait_ticks=60;return r;}break;
    case 0x83de:{
        uint16_t v=(uint16_t)(r16(c+0x2e)-0x200u);w16(c+0x2e,v);
        if(sw(v)<=0){incoming(&r,ram,rom,c);w16(c+0x2e,(uint16_t)(v+0x800u));}
        if(!scroll(&r,s,accept))return r;
        s->entry=0x83fe;r.wait_ticks=1;return r;}
    case 0x843c:s->erase_cursor=r32(c+0x20);s->counter=39;w16(c+0x2e,0x800);s->entry=0x844a;break;
    case 0x844a:{
        if(!scroll(&r,s,accept))return r;
        uint16_t v=(uint16_t)(r16(c+0x2e)-0x200u);w16(c+0x2e,v);
        if(sw(v)<=0){erase_text(&r,s);w16(c+0x2e,(uint16_t)(v+0x800u));}
        s->entry=0x846a;r.wait_ticks=1;return r;}
    case 0x846a:
        if(--s->counter!=0xffffu){s->entry=0x844a;break;}
        queue(&r,0x35f0,r32(c+0x24),0,(uint16_t)(r16(c+0x28)+1u),accept);erase_text(&r,s);finish(&r,ram,s);return r;
    case 0x8498:{
        uint16_t a=r16(ram+0x139ca),b=r16(ram+0x13a4a),ea=sw(a)>=10?16:0,eb=sw(b)>=10?16:0;unsigned idx=(ea&&eb)?2:(ea||eb)?1:0;
        uint32_t offsets=r32(rom+0x848cu+idx*4u);int negative=(c[0x32]&0x80u)!=0;w16(c+0x30,1);
        s->score_first=negative?b:a;s->score_second=negative?a:b;s->score_extra_first=negative?eb:ea;s->score_extra_second=negative?ea:eb;s->erase_step=negative?-16:16;
        s->erase_cursor=0x611000u+(negative?(offsets>>16)+s->score_extra_first:(offsets&0xffffu));
        number(&r,ram,rom,s->erase_cursor,s->score_first,(uint16_t)(0xc600u+r16(ram+0x10166)));s->erase_cursor-=(uint32_t)s->erase_step;if(!negative)s->erase_cursor-=s->score_extra_first;
        s->counter=11;s->entry=0x850c;break;}
    case 0x850c:if(!scroll(&r,s,accept))return r;s->entry=0x851a;r.wait_ticks=1;return r;
    case 0x851a:
        if(--s->counter!=0xffffu){s->entry=0x850c;break;}
        number(&r,ram,rom,s->erase_cursor,0xffff,(uint16_t)(0xc600u+r16(ram+0x10166)));s->erase_cursor-=(uint32_t)s->erase_step;if(c[0x32]&0x80u)s->erase_cursor+=s->score_extra_second;
        s->counter=7;s->entry=0x853c;break;
    case 0x853c:if(!scroll(&r,s,accept))return r;s->entry=0x854a;r.wait_ticks=1;return r;
    case 0x854a:
        if(--s->counter!=0xffffu){s->entry=0x853c;break;}
        number(&r,ram,rom,s->erase_cursor,s->score_second,(uint16_t)(0xc600u+r16(ram+0x10166)));s->counter=21;s->entry=0x8562;break;
    case 0x8562:if(!scroll(&r,s,accept))return r;s->entry=0x8570;r.wait_ticks=1;return r;
    case 0x8570:if(--s->counter!=0xffffu){s->entry=0x8562;break;}s->entry=0x843c;break;
    case 0x86b2:task(&r,POWERGOAL_ANNOUNCEMENT_TASK_ALLOC,7,0xaf8,0x8878);s->entry=0x86d2;r.wait_ticks=1;return r;
    case 0x86d2:
        task(&r,POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK,7,0xb8a,0);draw_record(&r,ram,rom,0x6105c4,0x4923e,0xc448);palette_flags(ram,0x48,1,255);s->entry=0x3860;break;
    case 0x3860:
        queue(&r,0x35f0,0x441200,0,32,accept);if(!accept){r.wait_ticks=1;return r;}
        palette_start(&r,ram,0x248,0x467b2,0x40010);palette_flags(ram,0x48,1,0);s->entry=0x8714;break;
    case 0x8714:
        if(r16(ram+0xf546)){r.wait_ticks=1;return r;}palette_flags(ram,0x48,1,255);s->entry=0x37f8;break;
    case 0x37f8:
        queue(&r,0x363e,0x441200,0x3c40,32,accept);r.wait_ticks=1;if(accept)s->entry=0x3818;return r;
    case 0x3818:
        if(!complete){r.wait_ticks=1;return r;}
        palette_start(&r,ram,0x248,0x467b2,0x20010);palette_flags(ram,0x48,1,0);w16(ram+0x10164,0);task(&r,POWERGOAL_ANNOUNCEMENT_TASK_ALLOC,7,0xaf8,0x8858);s->entry=0x8760;r.wait_ticks=90;return r;
    case 0x8760:{
        palette_start(&r,ram,0x248,0x3bc0,0x80010);palette_flags(ram,0x48,1,0);
        s->line_address=0x62a060u+(uint32_t)sw(r16(ram+0x810c));s->erase_cursor=0x6105cc;s->erase_step=4;s->scroll_step=0x400;
        uint8_t direction=255;if(r16(ram+0x10162)&0x8000u){direction=0;s->erase_cursor-=0x4cu;s->erase_step=-4;}
        if((direction^ram[0x810b])!=0)s->scroll_step=(uint16_t)-s->scroll_step;
        uint32_t storage=0x410000u+(uint32_t)sw(r16(ram+0x10164));
        for(unsigned i=0;i<128;i++){uint16_t seed=(uint16_t)((r16(ram+0xe860)^0x9630u)-0x6553u);seed=(uint16_t)((seed<<2)|(seed>>14));w16(ram+0xe860,seed);s->context[i]=(uint8_t)(seed&3u);w16(at(ram,storage+i*2u),0);}
        s->counter=27;s->scroll_phase=0xf000;s->entry=0x87d0;break;}
    case 0x87d0:{
        uint32_t storage=0x410000u+(uint32_t)sw(r16(ram+0x10164));
        for(unsigned i=0;i<128;i++){s->context[i]--;if(sb(s->context[i])<=0){s->context[i]=0;uint8_t *p=at(ram,storage+i*2u);w16(p,(uint16_t)(r16(p)+s->scroll_step));}}
        for(unsigned i=0;i<128;i++)write_video(&r,s->line_address+i*2u,r16(at(ram,storage+i*2u))^0x3fu,2,1);
        s->entry=0x8810;r.wait_ticks=1;return r;}
    case 0x8810:
        s->scroll_phase=(uint16_t)(s->scroll_phase+(s->scroll_step&0x8000u?(uint16_t)-s->scroll_step:s->scroll_step));
        if(sw(s->scroll_phase)>=0x1000){s->scroll_phase-=0x1000u;for(unsigned y=0;y<8;y++)for(unsigned x=0;x<4;x++)write_video(&r,s->erase_cursor-y*128u-(uint32_t)(s->erase_step*(int32_t)x),0,4,1);s->erase_cursor-=(uint32_t)(s->erase_step*4);}
        if(--s->counter!=0xffffu){s->entry=0x87d0;break;}
        queue(&r,0x35f0,s->line_address,0,112,accept);finish(&r,ram,s);return r;
    default:r.external_entry=s->entry;return r;
    }
}
void powergoal_announcement_effect_begin(powergoal_announcement_effect_state *s,uint32_t entry,uint32_t storage_address){memset(s,0,sizeof(*s));s->entry=entry;s->storage_address=storage_address;}
void powergoal_announcement_effect_signal(powergoal_announcement_effect_state *s){if(s->entry==0x88ce)s->entry=0x88da;}
static void effect_scroll(powergoal_announcement_result *r,powergoal_announcement_effect_state *s,int accept){
    uint16_t opacity=s->opacity;uint16_t upper=(uint16_t)((opacity<<8)|0x80u);queue(r,0x35f0,s->line_address,(uint32_t)upper*65537u,64,accept);
    uint16_t product=(uint16_t)((int32_t)(0x200u-opacity)*sw((uint16_t)s->d6));uint16_t add=(uint16_t)(opacity*6u);
    uint16_t hi=(uint16_t)((product+add-(uint16_t)s->d5)^0x3fu);
    s->d5=(s->d5<<16)|(s->d5>>16);s->d6=(s->d6<<16)|(s->d6>>16);
    product=(uint16_t)((int32_t)(0x200u-opacity)*sw((uint16_t)s->d6));uint16_t lo=(uint16_t)((product+add-(uint16_t)s->d5)^0x3fu);
    queue(r,0x35f0,s->line_address+0x2000u,((uint32_t)hi<<16)|lo,64,accept);
}
powergoal_announcement_result powergoal_announcement_effect_resume(uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_announcement_effect_state *s,int accept){
    powergoal_announcement_result r={0};if(s->finished){r.finished=1;return r;}
    switch(s->entry){
    case 0x8858:w16(ram+0x10164,(uint16_t)(s->storage_address-0x410000u));s->entry=0x886e;r.wait_ticks=1;return r;
    case 0x886e:if(r16(ram+0x10164)){r.wait_ticks=1;return r;}s->finished=1;r.finished=1;return r;
    case 0x8878:{
        task(&r,POWERGOAL_ANNOUNCEMENT_REGISTER,7,0xb7e,0x88da);s->line_address=0x628060u+(uint32_t)sw(r16(ram+0x810c));
        uint16_t first=r16(ram+0x810a)?0:(uint16_t)-320,second=r16(ram+0x810a)?(uint16_t)-320:0;
        s->d5=((uint32_t)(uint16_t)(second<<7)<<16)|(uint16_t)(first<<7);
        s->d6=((uint32_t)(uint16_t)(sw(second)/4)<<16)|(uint16_t)(sw(first)/4);
        s->opacity=255;effect_scroll(&r,s,accept);s->entry=0x88ce;r.wait_ticks=1;return r;}
    case 0x88ce:r.wait_ticks=1;return r;
    case 0x88da:
        if((uint8_t)s->opacity<=4u){s->opacity=0;effect_scroll(&r,s,accept);s->finished=1;r.finished=1;return r;}
        s->opacity=(uint8_t)(s->opacity-4u);effect_scroll(&r,s,accept);r.wait_ticks=1;return r;
    default:r.external_entry=s->entry;return r;
    }
}
