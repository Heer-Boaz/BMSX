/* Power Goal2.5O original camera8, projection6 and settling task36.
 * Integer instructions are retained at their original word/long widths.
 * Background strips are explicit external video requests, not camera inputs. */
#include "recovered_camera.h"
#include <stddef.h>

static uint16_t r16(const uint8_t*p){return (uint16_t)((uint16_t)p[0]*256u+p[1]);}
static uint32_t r32(const uint8_t*p){return (uint32_t)r16(p)*65536u+r16(p+2);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int64_t sl(uint32_t v){return v<UINT32_C(0x80000000)?(int64_t)v:(int64_t)v-INT64_C(4294967296);}
static uint32_t asr(uint32_t v,unsigned n){return (v>>n)|((v&UINT32_C(0x80000000))?(UINT32_MAX<<(32-n)):0);}
static uint16_t aw(uint16_t v,unsigned n){return (uint16_t)asr((uint32_t)sw(v),n);}
static uint32_t swap(uint32_t v){return (v<<16)|(v>>16);}
static uint8_t*at(uint8_t*r,uint32_t a){return r+a-0x400000u;}
static void event(powergoal_camera_result*o,uint16_t kind,uint32_t entry,uint16_t value){o->events[o->event_count++]=(powergoal_camera_event){entry,kind,value};}

int powergoal_camera_import(const uint8_t r[0x20000],powergoal_camera_follow_state*f,powergoal_camera_projection_state*p){
    uint32_t sf=0,sp=0;
    for(uint32_t slot=0x8776;slot<0xe776;slot+=0x200){
        if(!(r16(r+slot)&0x8000u))continue;
        uint16_t id=r16(r+slot+6);uint32_t saved=r32(r+slot+2);
        if(saved<0x400000u||saved>0x41ffbcu)continue;
        if(id==8)sf=saved;
        if(id==6)sp=saved;
    }
    if(!sf||!sp)return 0;
    const uint8_t*a=r+sf-0x400000u,*b=r+sp-0x400000u;
    if(r32(a+60)!=0x6dfc||r32(b+60)!=0x445e)return 0;
    uint32_t ctx=r32(a+56);if(ctx<0x400000u||ctx>0x41ffc4u)return 0;
    f->actor=r32(a+40);f->context=ctx;
    p->y=r16(b+10);p->angle=r16(b+14);p->focal=r16(b+18);p->height=r16(b+22);p->refresh=r16(b+66);
    return 1;
}

/* Original6e10..6e58. The ADDQ.B in the stopping threshold must not carry
 * into the high byte; the final comparison is signed at word width. */
static uint16_t follow_acceleration(uint8_t*r,uint8_t*speed,uint8_t*flag,uint16_t distance){
    uint16_t v=r16(speed);
    if(*flag&128u){
        v=(uint16_t)(v+2u);if(sw(r16(r+0x1013c))<sw(v))v=r16(r+0x1013c);w16(speed,v);
        uint16_t d4=(uint16_t)(v+1u),d5=(uint16_t)(d4>>2),extra=(d4&2u)?(uint16_t)(d5+2u):0;
        d4=(uint16_t)((d4&0xff00u)|(uint8_t)(d4+2u));
        uint16_t threshold=(uint16_t)((uint32_t)d4*d5+extra);
        if(sw(distance)<=sw(threshold))*flag=(uint8_t)(0u-*flag);
    }else{
        uint16_t before_distance=distance;distance=(uint16_t)(distance-2u);
        if(sw(before_distance)<=2){*flag=0;w16(speed,0);return 0;}
        uint16_t before_speed=v;v=(uint16_t)(v-2u);if(sw(before_speed)<=2)v=2;w16(speed,v);
    }
    return v;
}

/* Original4bee/4c2e/4c6e/4cae. Only4d72 tile population is external. */
static void camera_clamp(uint8_t*r,powergoal_camera_result*out,int axis,int positive,uint16_t n){
    if(sw(n)>63)n=63;
    unsigned pos=axis?0xfc56:0xfc54,limit=axis?(positive?0xfc5a:0xfc5c):(positive?0xfc5e:0xfc60);
    uint16_t v=(uint16_t)(r16(r+pos)+(positive?n:(uint16_t)(0u-n)));
    if(positive?sw(v)>sw(r16(r+limit)):sw(v)<sw(r16(r+limit)))v=r16(r+limit);
    w16(r+pos,v);
    if((r16(r+0xfc4a)!=0)!=(axis!=0))return;
    uint16_t track=r16(r+0xfc62);
    if(positive){
        if(sw(v)<sw(track))return;
        w16(r+0xfc62,(uint16_t)(track+64u));
        v=(uint16_t)(v+(axis?0xe0u:0x160u));
    }else{
        track=(uint16_t)(track-64u);if(sw(v)>sw(track))return;w16(r+0xfc62,track);
        v=(uint16_t)(v-(axis?0xa0u:0x20u));
    }
    event(out,POWERGOAL_CAMERA_TILE_STRIP,0x4d72,v);
}

static void new_target(uint8_t*r,powergoal_camera_follow_state*s,uint8_t*c){
    c[0x38]=s->actor?0:255;
    if(!s->actor)s->actor=(r16(r+0x13b48)&0x8000u)?r32(r+0x11b8a):0x413b48;
    uint8_t*a=at(r,s->actor);c[0x39]=255;
    uint16_t d=(uint16_t)(r16(a+6)-r16(c+6));c[0x3a]=d?255:0;c[0x36]=(d&0x8000u)?255:0;
    d=(uint16_t)(r16(a+8)-r16(c+8));c[0x3b]=d?255:0;c[0x37]=(d&0x8000u)?255:0;
}

powergoal_camera_result powergoal_camera_follow_tick(uint8_t r[0x20000],powergoal_camera_follow_state*s,const uint8_t p[0x100000]){
    powergoal_camera_result out={0};uint8_t*c=at(r,s->context);
    if(r[0x1083c]){w16(r+0x8144,r16(r+0xfc54));w16(r+0x813c,r16(r+0xfc56));goto background;}
    while(r[0x1013e]){
        uint8_t flag=r[0x1013e];unsigned bit=7;while(!(flag&(1u<<bit)))bit--;
        r[0x1013e]&=(uint8_t)~(1u<<bit);
        if(bit==7){s->actor=r32(r+0x1012a);new_target(r,s,c);continue;}
        if(bit==6){
            w32(c+0x20,0);uint16_t duration=r16(r+0x10132),a=r16(r+0x10138),h=r16(r+0x1013a);
            if(a>192){a=192;w16(r+0x10138,a);}if(h>256){h=256;w16(r+0x1013a,h);}if(h<16){h=16;w16(r+0x1013a,h);}
            int32_t da=sw((uint16_t)(a-r16(r+0xfc2a)))*256,dh=sw((uint16_t)(h-r16(r+0xfc2c)))*256;
            uint16_t va=(uint16_t)(da/sw(duration)),vh=(uint16_t)(dh/sw(duration));
            w16(c+0x24,va);w16(c+0x26,vh);c[0x37]=(vh&0x8000u)?0:255;w16(c+0x28,duration);continue;
        }
        if(bit==5){
            w32(c+0x2a,0);uint16_t duration=r16(r+0x10132);
            uint16_t dx=(uint16_t)(r16(r+0x10134)-r16(r+0x1012e)),dy=(uint16_t)(r16(r+0x10136)-r16(r+0x10130));
            w16(c+0x2e,dx?(uint16_t)(sw(dx)*256/sw(duration)):0);w16(c+0x30,dy?(uint16_t)(sw(dy)*256/sw(duration)):0);w16(c+0x32,duration);continue;
        }
        break; /* Original6936 clears one other command and enters6b54. */
    }
    w16(r+0x10132,30);uint32_t automatic_ball=0;
    if(c[0x38]){
        if(r16(r+0x13b48)&0x8000u)s->actor=r32(r+0x11b8a);
        else{s->actor=0x413b48;automatic_ball=s->actor;}
    }
    w32(r+0x1012a,s->actor);uint8_t*a=at(r,s->actor);
    w16(c+0x1e,r16(c+0x1c));w16(c+0x1c,automatic_ball==s->actor?r16(r+0x13b68):r16(a+0x5c));
    uint16_t speed=automatic_ball==s->actor?r16(r+0x13b6a):r16(a+4);
    if(speed){
        uint8_t angle=(uint8_t)r16(c+0x1c);
        uint32_t dx=(uint32_t)(sw(r16(p+0x228a+(unsigned)angle*2))*sw(speed))*4u;
        uint32_t dy=(uint32_t)(sw(r16(p+0x228a+(unsigned)(uint8_t)(angle+192u)*2))*sw(speed))*4u;
        w16(c+0x18,(uint16_t)(dx>>16));w16(c+0x1a,(uint16_t)(dy>>16));
    }else w32(c+0x18,0);
    c[0x39]=r16(c+0x3a)?255:0;
    if(c[0x39]){
        for(unsigned axis=0;axis<2;axis++){
            unsigned q=axis*2;uint16_t d=(uint16_t)(r16(a+6+q)-r16(c+6+q)),m=(d&0x8000u)?(uint16_t)(0u-d):d;
            uint16_t n=follow_acceleration(r,c+0x14+q,c+0x3a+axis,m);if(d&0x8000u)n=(uint16_t)(0u-n);
            n=(uint16_t)(n+r16(c+0x18+q));w16(c+6+q,(uint16_t)(r16(c+6+q)+n));
        }
    }else w32(c+6,r32(a+6));
    uint32_t xy[2];
    for(unsigned axis=0;axis<2;axis++){
        unsigned q=axis*2;uint16_t n=r16(c+0x14+q);
        if(n&&sw((uint16_t)(r16(a+6+q)-r16(c+6+q)))<0)n=(uint16_t)(0u-n);
        n=(uint16_t)(n+r16(c+0x18+q));xy[axis]=r32(c+0xc+axis*4)+((uint32_t)sw(n)<<12);
        w32(c+0xc+axis*4,xy[axis]);xy[axis]=swap(xy[axis]);
    }
    uint16_t ox,oy,hdelta=(uint16_t)(256u-r16(r+0xfc2c));
    if(256u>r16(r+0xfc2c)){
        oy=(uint16_t)(asr((uint32_t)(sw(hdelta)*sw((uint16_t)(112u-r16(r+0x10130)))),8)+r16(r+0x10130));
        ox=(uint16_t)(r16(r+0x1012e)-(uint16_t)asr((uint32_t)(sw(hdelta)*sw(r16(r+0x1012e))),8));
    }else{ox=r16(r+0x1012e);oy=r16(r+0x10130);}
    uint16_t d[2]={(uint16_t)(xy[0]+ox-r16(r+0xfc54)),(uint16_t)(xy[1]+oy-r16(r+0xfc56))};
    for(unsigned axis=0;axis<2;axis++){
        uint8_t*v=c+0xc+axis*4;uint16_t wanted=aw(r16(c+6+axis*2),4);
        if(axis)wanted=(uint16_t)(wanted+r16(c+0x34));
        uint16_t diff=(uint16_t)(wanted-r16(v));
        if(diff){int step=(diff&0x8000u)?-1:1;d[axis]=(uint16_t)(d[axis]+step);w16(v,(uint16_t)(r16(v)+step));}
        if(d[axis])c[0x36+axis]=(d[axis]&0x8000u)?255:0;
        camera_clamp(r,&out,(int)axis,sw(d[axis])>0,sw(d[axis])>0?d[axis]:(uint16_t)(0u-d[axis]));
    }
    w16(r+0x8144,(uint16_t)(r16(r+0xfc54)+(r16(r+0xfc4a)?r16(r+0xfc4c):0)));
    w16(r+0x813c,(uint16_t)(r16(r+0xfc56)+(r16(r+0xfc4a)?r16(r+0xfc4e):0)));
    if(!r[0x1013f]){
        if(r16(c+0x24)){
            uint16_t v=(uint16_t)(r16(c+0x20)+r16(c+0x24));w16(c+0x20,v&255u);
            uint16_t n=(uint16_t)((v>>8)<128u?(v>>8):(v>>8)-256u),angle=(uint16_t)(r16(r+0xfc2a)+n);
            /* Original ADD.W/BGE uses signed overflow-aware comparison. */
            if(sw(r16(r+0xfc2a))+sw(n)<0)angle=0;
            if(angle>192)angle=192;
            w16(r+0xfc2a,angle);
        }
        if(r16(c+0x26)){
            uint16_t v=(uint16_t)(r16(c+0x22)+r16(c+0x26));w16(c+0x22,v&255u);
            int n=(v>>8)<128u?(int)(v>>8):(int)(v>>8)-256;
            uint16_t height=(uint16_t)(r16(r+0xfc2c)+n);if(height<16)height=16;if(height>256)height=256;w16(r+0xfc2c,height);
            uint16_t timer=r16(c+0x28);w16(c+0x28,(uint16_t)(timer-1u));
            if(!timer){w16(c+0x28,0);w32(c+0x24,0);w16(r+0xfc2a,r16(r+0x10138));w16(r+0xfc2c,r16(r+0x1013a));}
        }
    }
    for(unsigned axis=0;axis<2;axis++)if(r16(c+0x2e + axis*2)){
        uint8_t*v=c+0x2a+axis*2;uint16_t sum=(uint16_t)(r16(v)+r16(c+0x2e + axis*2));w16(v,sum&255u);
        int n=(sum>>8)<128u?(int)(sum>>8):(int)(sum>>8)-256;unsigned off=0x1012e + axis*2;w16(r+off,(uint16_t)(r16(r+off)+n));
    }
    {uint16_t timer=r16(c+0x32);w16(c+0x32,(uint16_t)(timer-1u));if(!timer){w16(c+0x32,0);w32(c+0x2e,0);w32(r+0x1012e,r32(r+0x10134));}}
    if(!r16(c+0x39)){w32(c,r32(a+6));w16(c+4,r16(a+10));}
background:
    event(&out,POWERGOAL_CAMERA_BACKGROUND,0x8dec,0);out.wait_ticks=1;return out;
}

static void vw(uint8_t*v,uint32_t address,uint16_t value){if(v)w16(v+address-0x620000u,value);}
static uint16_t sine(const uint8_t*p,uint16_t a){return r16(p+0x55f0+(unsigned)(uint8_t)a*2);}
static uint16_t cosine(const uint8_t*p,uint16_t a){return r16(p+0x57ee - (unsigned)(uint8_t)a*2);}
static uint32_t coefficients(uint8_t*r,const uint8_t*p){
    uint16_t a=r16(r+0xfc2a),s=sine(p,a),c=cosine(p,a);w16(r+0xfc24,s);w16(r+0xfc26,c);
    uint32_t product=(uint32_t)(sw(c)*sw(r16(r+0xfc2e)))*2u;w32(r+0xfc20,product);return product;
}

/* Original48f4: perspective row source lookup, including the signed long
 * horizon comparison, first-row underflow and final word-width adjustments. */
static uint16_t row_curve(uint8_t*r,uint8_t*v,uint32_t*video_y,uint16_t*last,uint32_t numerator){
    uint16_t row=r16(r+0xfc32),count=(uint16_t)(r16(r+0xfc38)-1u),h=r16(r+0xfc2c),s=r16(r+0xfc24);
    uint32_t hs=(uint32_t)h*row,twice=(uint32_t)sw(s);twice=(twice&0xffff0000u)|(uint16_t)(s+s);
    uint32_t ss=(uint32_t)(uint16_t)twice*row,d0=0,d1=0;
    for(;;){
        d0=hs;hs+=(uint32_t)sw(h);d1=ss;ss+=twice;uint32_t den=numerator-d1;
        if(!den)break;
        d0=(d0<<16)/den;d1=d0+(uint32_t)sw(r16(r+0xfc40))-(uint32_t)sw(r16(r+0xfc46));
        if(sl(d1)>=0)break;
        uint16_t value=(uint16_t)(d0-row),flip=r16(r+0x810a);value=(uint16_t)((value^flip)-flip);
        vw(v,*video_y,value&0x1ffu);*video_y+=2;row=(uint16_t)(row+1u);
        if(!count--){row=(uint16_t)(row-1u);*last=row;return (uint16_t)d0;}
    }
    row=(uint16_t)(row-1u);*last=row;
    return (uint16_t)(d0-d1-row+0x1f0u-r16(r+0xfc46));
}

/* Original47d0..48f2. Writes both Work RAM scale rows and the three F3
 * line-scroll/zoom streams at624400/628400/62a400 (plus active bank offset). */
static void row_tables(uint8_t*r,uint8_t*v,uint32_t numerator){
    uint16_t first=r16(r+0xfc32),last=0,h=r16(r+0xfc2c),s=r16(r+0xfc24);
    uint32_t bank=(uint32_t)sw(r16(r+0x810c)),vy=0x624400u+(uint32_t)sw(first)*2u+bank;
    uint16_t tail=row_curve(r,v,&vy,&last,numerator);w16(r+0xfc3e,last);
    uint32_t den=((uint32_t)sw(h)<<7)+(uint32_t)(sw(s)*2),ratio=numerator/den;
    uint16_t divisor=(uint16_t)(aw(s,6)+h);
    uint32_t focal=r32(r+0xfc2e),base=focal/(uint32_t)sw(h),slope=focal/(uint32_t)sw(divisor)-base;
    slope=(uint32_t)(sl(slope)/sl(ratio));w16(r+0xfc28,(uint16_t)slope);
    uint32_t vx=0x628400u+(uint32_t)sw(first)*2u+bank,vz=vx+0x2000u,scale=base;
    uint16_t zoom=0,offset=0;uint32_t previous=0;
    if(last>=first){
        uint16_t n=(uint16_t)(last-first);if(sw(n)>=sw(r16(r+0xfc38)))n=(uint16_t)(r16(r+0xfc38)-1u);
        scale+=(uint32_t)sw(first)*slope;
        for(unsigned i=0;i<=(unsigned)n;i++){
            w32(r+0xf820+(unsigned)(uint16_t)(first+i)*4u,scale);
            uint32_t inverse=UINT32_C(0x80000000)/scale;
            zoom=(uint16_t)(0u-(uint16_t)(inverse+inverse));zoom=(uint16_t)((zoom&0xff00u)|0x80u);vw(v,vx,zoom);vx+=2;
            if(zoom!=(uint16_t)previous){
                previous=(uint32_t)sw(zoom);uint16_t z=zoom>>8;
                uint32_t x=(uint32_t)(sw((uint16_t)(0x200u-z))*-160);
                offset=(uint16_t)(z*4u+(uint16_t)asr(x,2)+0x5000u);offset^=0x3fu;
            }
            vw(v,vz,offset);vz+=2;scale+=slope;
        }
    }
    uint32_t accum=((uint32_t)tail<<16)|0x8000u,step=UINT32_MAX/scale;
    uint16_t end=(uint16_t)(r16(r+0xfc36)+r16(r+0xfc3c)-1u),remaining=(uint16_t)(end-last);
    if(end>last){
        uint16_t counter=1,flip=r16(r+0x810a);
        for(unsigned i=0;i<=(unsigned)remaining;i++){
            vw(v,vx,(uint16_t)previous);vx+=2;vw(v,vz,offset);vz+=2;
            uint16_t value=(uint16_t)((accum>>16)-counter);value=(uint16_t)(((value^flip)&0x3ffu)|0x200u);
            vw(v,vy,value);vy+=2;accum+=step;counter=(uint16_t)(counter+1u);
        }
    }
    uint32_t starts=r32(r+0xfc32),sizes=r32(r+0xfc38);w32(r+0xfc34,starts);w32(r+0xfc3a,sizes);
}

powergoal_camera_result powergoal_camera_projection_tick(uint8_t r[0x20000],powergoal_camera_projection_state*s,const uint8_t p[0x100000],uint8_t v[0x10000]){
    powergoal_camera_result out={0};out.wait_ticks=1;
    uint16_t a=r16(r+0xfc2a);w16(r+0xfc48,a?(sw(a)<40?1:2):0);w16(r+0xfc44,r16(r+0x813c));
    int changed=s->angle!=a||s->focal!=r16(r+0xfc2e)||s->height!=r16(r+0xfc2c),full=0;
    if(changed){s->refresh=0x200;r[0x1033e]=0;full=1;}
    else if(s->refresh>>8){s->refresh=(uint16_t)(s->refresh-0x100u);full=1;}
    else if(s->y!=r16(r+0xfc44))s->refresh=(uint16_t)((s->refresh&0xff00u)|2u);
    else if((uint8_t)s->refresh)s->refresh=(uint16_t)(s->refresh-1u);
    else return out;
    uint32_t product=coefficients(r,p);
    if(full){r[0x1033e]=255;row_tables(r,v,product);}
    else{
        uint32_t denominator=(uint32_t)sw((uint16_t)(r16(r+0xfc46)-r16(r+0xfc40)));
        uint32_t d0=((uint32_t)r16(r+0xfc2c)<<16)/denominator+(uint32_t)(sw(r16(r+0xfc24))*2);
        uint16_t candidate=(uint16_t)(product/d0),old=r16(r+0xfc3e);
        if(old<223u||candidate<223u){
            if(old<223u&&(candidate>=223u||candidate>old))candidate=old;
            w16(r+0xfc32,candidate);w16(r+0xfc38,(uint16_t)(224u-candidate));row_tables(r,v,product);
            w16(r+0xfc32,0);w16(r+0xfc38,224);
        }
    }
    w16(r+0xfc40,r16(r+0xfc42));s->y=r16(r+0xfc44);w16(r+0xfc42,s->y);
    s->angle=r16(r+0xfc2a);s->focal=r16(r+0xfc2e);s->height=r16(r+0xfc2c);return out;
}

powergoal_camera_result powergoal_camera_background_sound(uint8_t r[0x20000],const uint8_t p[0x100000]){
    powergoal_camera_result out={0};if(!(r[0xf7b5]&16u))return out;
    if(r[0x1033b]){
        uint32_t table=0x8d4a;uint16_t position=r16(r+0xfc54);
        if(r16(r+0xfc4a)){table+=10;position=r16(r+0xfc56);if(position&0x8000u)position=0;}
        uint16_t n=4;
        for(;;){uint16_t d=r16(p+table);table+=2;uint16_t sum=(uint16_t)(position+d),twice=(uint16_t)(d+d);
            if(sum>=twice)break;
            if(n==0){n=0xffff;break;}n--;}
        uint16_t sound=r16(p+0x8d60+sw(n)*2);
        if((uint8_t)sound!=r[0x1033c]){
            if(!r[0x1033c])event(&out,POWERGOAL_CAMERA_SOUND,0x1886,0x98);
            r[0x1033c]=(uint8_t)sound;event(&out,POWERGOAL_CAMERA_SOUND,0x1886,sound);
        }
    }else if(r[0x1033c]){
        for(unsigned i=0;i<6;i++)event(&out,POWERGOAL_CAMERA_SOUND_STOP,0x1a4e,r16(p+0x8d5e + i*2));
        w16(r+0x1033b,0);
    }
    return out;
}

void powergoal_camera_settle_begin(powergoal_camera_settle_state*s){s->remaining=30;s->finished=0;}
powergoal_camera_result powergoal_camera_settle_tick(uint8_t r[0x20000],powergoal_camera_settle_state*s){
    powergoal_camera_result out={0};if(s->finished){out.finished=1;return out;}
    if(r16(r+0xfc2a)==0x68&&r16(r+0xfc2c)==0x58){uint16_t previous=s->remaining;s->remaining=(uint16_t)(previous-1u);if(sw(previous)<=1){r[0x1033e]=255;s->finished=1;out.finished=1;return out;}}
    out.wait_ticks=1;return out;
}
