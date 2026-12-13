/* Explicit host adapter for the recovered goal, announcement and kickoff
 * coroutines. It owns finite task slots and a video-memory mirror, not the
 * original global scheduler. Celebration callbacks remain queued until the
 * user invokes the original registered skip callback. */
#define FLOW_EXTRA_COUNT 2u
#define FLOW_STORAGE 0x417400u
#define HOST_VIDEO_BYTES 0x300000u

typedef struct {
    uint32_t address;
    powergoal_player_state control;
    powergoal_receive_state receive;
    uint16_t graphic,word,x,y;
    uint8_t receiving,callback_pending,kickoff_registered;
} flow_actor;
static flow_actor extra[FLOW_EXTRA_COUNT];
static powergoal_match_state match;
static powergoal_kickoff_state kickoff;
static powergoal_announcement_state announcement;
static powergoal_announcement_effect_state announce_effects[4];
static powergoal_fade_state fade;
static uint8_t video[HOST_VIDEO_BYTES],initial_palette[0x8000];
static uint16_t match_wait,announcement_wait,effect_wait[4];
static unsigned match_active,announcement_active,fade_active,effect_active[4];
static unsigned kickoff_active,kickoff_completed,goal_skipped,callback_main;
static unsigned presentation_pending,video_jobs;
static powergoal_palette_state palettes[9];
static unsigned palette_active[9];

static uint8_t *host_memory(uint32_t address,unsigned length)
{
    if(address>=0x400000u && address<0x440000u){
        unsigned offset=(address-0x400000u)&0x1ffffu;
        if(offset+length<=POWERGOAL_WORKRAM_BYTES)return ram+offset;
    }else if(address>=0x440000u && address-0x400000u+length<=HOST_VIDEO_BYTES)
        return video+address-0x400000u;
    unsupported(address,5);return 0;
}
static const uint8_t *host_source(uint32_t address,unsigned length)
{
    if(address+length<=0x100000u)return program+address;
    return host_memory(address,length);
}
static void video_fill(uint32_t address,uint32_t value,unsigned width,unsigned count)
{
    uint8_t *p=host_memory(address,width*count);if(!p)return;
    for(unsigned i=0;i<count;i++){
        if(width==4)w32(p+i*4u,value);else w16(p+i*2u,(uint16_t)value);
    }
    video_jobs++;
}
static void video_palette_copy(uint32_t address,uint32_t source,unsigned count)
{
    uint8_t *to=host_memory(address,count*4u);const uint8_t *from=host_source(source,count*2u);
    if(to&&from){
        for(unsigned n=0;n<count;n++)w32(to+n*4u,powergoal_palette_expand_word(program,r16(from+n*2u)));
        video_jobs++;
    }
}
static int wait_ready(uint16_t *wait){if(*wait){--*wait;if(*wait)return 0;}return 1;}
static flow_actor *flow_actor_at(uint32_t address)
{for(unsigned i=0;i<FLOW_EXTRA_COUNT;i++)if(extra[i].address==address)return &extra[i];return 0;}
static uint64_t callback_mask(void)
{
    uint64_t mask=UINT64_C(1)<<r16(ram+ACTOR_OFFSET+0x22);
    if(mode==2)for(unsigned i=0;i<FLOW_EXTRA_COUNT;i++)mask|=UINT64_C(1)<<r16(ram+extra[i].address-0x400000u+0x22);
    return mask;
}
static void flow_render(flow_actor *actor,uint32_t table,uint16_t offset,uint16_t facing,uint16_t x,uint16_t y)
{
    facing=(uint16_t)((facing&0xff00u)|(uint8_t)(facing+16u));
    actor->graphic=(uint16_t)(r16(program+table+4)+offset+(facing>>5));
    actor->word=r16(ram+actor->address-0x400000u+0x20);actor->x=x;actor->y=y;
}
static void flow_palette_reset(void)
{memset(palettes,0,sizeof(palettes));memset(palette_active,0,sizeof(palette_active));}
static void flow_palette_start(uint32_t descriptor)
{
    unsigned slot=0;while(slot<9&&palette_active[slot])slot++;
    if(slot==9 || !powergoal_palette_begin(ram,program,0x100000,&palettes[slot],descriptor)){
        unsupported(0x394c,5);return;
    }
    palette_active[slot]=1;
}
static void flow_palette_tick(void)
{
    for(unsigned slot=0;slot<9;slot++)if(palette_active[slot]){
        powergoal_palette_state *s=&palettes[slot];uint8_t rgb[192];
        uint8_t *source=host_memory(s->video_address,s->color_count*4u);if(!source)return;
        for(unsigned n=0;n<s->color_count;n++)memcpy(rgb+n*3u,source+n*4u+1u,3);
        powergoal_palette_event e=powergoal_palette_tick(ram,s,1,0,rgb);
        if(e.queue_requested){
            if(e.operation==POWERGOAL_PALETTE_WRITE_RGB){
                unsigned colors=(unsigned)e.count_minus_one+1u;
                uint8_t *to=host_memory(e.video_address,colors*4u);if(!to)return;
                for(unsigned n=0;n<colors;n++){to[n*4u]=0;memcpy(to+n*4u+1u,e.rgb+n*3u,3);}
            }
            video_jobs++;
        }
        if(e.finished)palette_active[slot]=0;
    }
}

static void announcement_events(powergoal_announcement_result result)
{
    if(result.external_entry){unsupported(result.external_entry,5);return;}
    for(unsigned i=0;i<result.count;i++){
        powergoal_announcement_event e=result.events[i];
        if(e.kind==POWERGOAL_ANNOUNCEMENT_VIDEO_WRITE)video_fill(e.address,e.value,e.size,e.count);
        else if(e.kind==POWERGOAL_ANNOUNCEMENT_VIDEO_QUEUE && e.accepted){
            if(e.entry==0x35f0)video_fill(e.address,e.value,4,e.count);
            else if(e.entry==0x363e)video_palette_copy(e.address,e.value,e.count);
            else unsupported(e.entry,5);
        }else if(e.kind==POWERGOAL_ANNOUNCEMENT_SOUND)sound_request(e.id);
        else if(e.kind==POWERGOAL_ANNOUNCEMENT_TASK_ALLOC){
            if(e.id==3)flow_palette_start(e.value);
            else if(e.id==7){
                unsigned slot=0;while(slot<4&&effect_active[slot])slot++;
                if(slot==4){unsupported(e.value,5);return;}
                powergoal_announcement_effect_begin(&announce_effects[slot],e.value,FLOW_STORAGE);
                effect_active[slot]=1;effect_wait[slot]=0;
            }else unsupported(e.entry,5);
        }else if(e.kind==POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK && e.id==7){
            for(unsigned slot=0;slot<4;slot++)if(effect_active[slot])powergoal_announcement_effect_signal(&announce_effects[slot]);
        }
    }
}
static void begin_fade(uint32_t argument)
{
    uint32_t address=(uint32_t)(0x626200+signed_word(r16(ram+0x810c)));
    uint8_t *word=host_memory(address,2);if(!word)return;
    powergoal_fade_begin(ram,&fade,argument,r16(word));fade_active=1;
}
static void match_events(powergoal_match_result result)
{
    for(unsigned i=0;i<result.count;i++){
        powergoal_match_event e=result.events[i];
        if(e.kind==POWERGOAL_MATCH_SOUND)sound_request(e.id);
        else if(e.kind==POWERGOAL_MATCH_SOUND_STOP)(void)powergoal_sound_stop(&sound,program,0x100000,e.id);
        else if(e.kind==POWERGOAL_MATCH_SCORE_DRAW)
            announcement_events(powergoal_announcement_draw_record(ram,program,e.arg0,e.arg1,e.id));
        else if(e.kind==POWERGOAL_MATCH_CALLBACK && e.arg1){
            if(e.arg0==ACTOR_ADDRESS)callback_main=1;
            flow_actor *actor=flow_actor_at(e.arg0);if(actor)actor->callback_pending=1;
        }else if(e.kind==POWERGOAL_MATCH_TASK_RESTART){
            if(e.id==0x25){powergoal_announcement_begin(&announcement,FLOW_STORAGE);announcement_active=1;announcement_wait=0;}
            else if(e.id==4)begin_fade(e.arg0);
        }else if(e.kind==POWERGOAL_MATCH_TASK_KILL){
            if(e.id==0x25)announcement_active=0;
            else if(e.id==4)fade_active=0;
            else if(e.id==3)flow_palette_reset();
            else if(e.id==7)memset(effect_active,0,sizeof(effect_active));
        }else if(e.kind==POWERGOAL_MATCH_PRESENTATION)presentation_pending++;
    }
}
static void flow_reset(void)
{
    memset(&match,0,sizeof(match));memset(&kickoff,0,sizeof(kickoff));
    memset(&announcement,0,sizeof(announcement));memset(&fade,0,sizeof(fade));
    memset(extra,0,sizeof(extra));memset(announce_effects,0,sizeof(announce_effects));
    memset(effect_active,0,sizeof(effect_active));memset(effect_wait,0,sizeof(effect_wait));
    memset(video,0,sizeof(video));memcpy(video+0x40000,initial_palette,sizeof(initial_palette));
    match_wait=announcement_wait=0;match_active=announcement_active=fade_active=0;
    kickoff_active=kickoff_completed=goal_skipped=callback_main=presentation_pending=video_jobs=0;
    flow_palette_reset();
    if(mode==2)for(unsigned i=0;i<FLOW_EXTRA_COUNT;i++){
        flow_actor *h=&extra[i];h->address=0x412ec8u+i*0x100u;
        uint8_t *a=ram+h->address-0x400000u;
        memcpy(a,initial_ram+h->address-0x400000u,256);
        a[0]&=0x1fu;a[1]=(uint8_t)((a[1]&0x80u)|1u);
        w16(a+4,0);w16(a+10,0);w16(a+0x88,0);w16(a+0x58,0);w16(a+0x60,0);
        w16(a+0x5c,0);w16(a+0x5e,0);w16(a+0x3c,0);w16(a+0x3e,0);w16(a+0x2c,0);
        memset(a+0x90,0,16);w16(a+0xa4,0);w32(a+0x28,0xffffffffu);
        w16(a+0x78,0xffff);w16(a+0x80,0xffff);
        flow_render(h,0x15500,0,0,r16(a+6),r16(a+8));
    }
}
void powergoal_demo_init_palette(const uint8_t *palette){memcpy(initial_palette,palette,sizeof(initial_palette));}
static void goal_begin(const powergoal_goal_award *award)
{powergoal_match_goal_begin(&match,ram,award);match_active=1;match_wait=0;goal_skipped=0;kickoff_completed=0;}
int powergoal_demo_continue_goal(void)
{
    if(outcome!=1 || !match_active || !powergoal_match_request_goal_skip(&match))return 0;
    goal_skipped=1;match_wait=0;return 1;
}
static void flow_step(void)
{
    /* The team task21 occupies its measured slot after announcement/workers.
     * The isolated three-actor experiment retains its documented ordering. */
    if(mode!=4 && match_active && wait_ready(&match_wait)){
        powergoal_match_result r=powergoal_match_resume(ram,&match,program,callback_mask());
        match_events(r);match_wait=r.wait_ticks;
        if(r.external_entry||r.fault_entry)unsupported(r.external_entry?r.external_entry:r.fault_entry,4);
        if(r.finished)match_active=0;
    }
    if(announcement_active && wait_ready(&announcement_wait)){
        powergoal_announcement_result r=powergoal_announcement_resume(ram,&announcement,program,1,1);
        announcement_events(r);announcement_wait=r.wait_ticks;if(r.finished)announcement_active=0;
    }
    for(unsigned i=0;i<4;i++)if(effect_active[i]&&wait_ready(&effect_wait[i])){
        powergoal_announcement_result r=powergoal_announcement_effect_resume(ram,&announce_effects[i],1);
        announcement_events(r);effect_wait[i]=r.wait_ticks;if(r.finished)effect_active[i]=0;
    }
    flow_palette_tick();
    if(fade_active){
        powergoal_fade_event e=powergoal_fade_tick(ram,&fade,1);
        if(e.queue_requested)video_fill(e.video_address,e.value,2,(unsigned)e.count_minus_one+1u);
        if(e.finished)fade_active=0;
    }
}
static void reset_control_after_original(uint32_t address)
{
    powergoal_match_result r=powergoal_match_player_reset(ram,address);match_events(r);
    if(r.external_entry!=0x14bf4){unsupported(r.external_entry,4);return;}
    if(address==ACTOR_ADDRESS){memset(&player,0,sizeof(player));receiving=0;render_x=r16(ram+ACTOR_OFFSET+6);render_y=r16(ram+ACTOR_OFFSET+8);}
    else{flow_actor *h=flow_actor_at(address);if(h){memset(&h->control,0,sizeof(h->control));h->receiving=0;h->word=r16(ram+address-0x400000u+0x20);h->x=r16(ram+address-0x400000u+6);h->y=r16(ram+address-0x400000u+8);}}
}
static void dispatch_callback(uint32_t address,unsigned *pending)
{
    if(!*pending)return;
    flow_actor *h=flow_actor_at(address);uint8_t *a=ram+address-0x400000u;
    if(h && h->kickoff_registered && match.finished){
        powergoal_match_kickoff_begin(&kickoff,ram,address);kickoff_active=1;h->kickoff_registered=0;*pending=0;return;
    }
    uint16_t action=r16(a+0x3e);
    /* Acceptance queues the original requested celebration; completion is
     * not claimed and no arrival counter is incremented. Original skip
     * placement subsequently replaces these requests with actions0/14. */
    if(action==9 || action==10 || action==11 || action==12)return;
    powergoal_match_result r=powergoal_match_dispatch_reaction(ram,address,program);match_events(r);*pending=0;
    if(r.external_entry==0x14ba8)reset_control_after_original(address);
    else if(r.external_entry==0x106be && h){
        match_events(powergoal_match_kickoff_register(ram,address));h->kickoff_registered=1;
        h->x=r16(a+6);h->y=r16(a+8);
    }else if(r.external_entry)unsupported(r.external_entry,4);
}
static void actor_callbacks(void)
{
    dispatch_callback(ACTOR_ADDRESS,&callback_main);
    for(unsigned i=0;i<FLOW_EXTRA_COUNT;i++)if(mode==2){
        unsigned pending=extra[i].callback_pending;
        dispatch_callback(extra[i].address,&pending);extra[i].callback_pending=(uint8_t)pending;
    }
}
static void extras_step(void)
{
    if(mode!=2)return;
    for(unsigned i=0;i<FLOW_EXTRA_COUNT;i++){
        flow_actor *h=&extra[i];uint8_t *a=ram+h->address-0x400000u;
        if(kickoff_active && kickoff.actor==h->address){
            powergoal_match_result r=powergoal_match_kickoff_tick(ram,&kickoff,program,q14,q15);match_events(r);
            for(unsigned n=0;n<r.count;n++)if(r.events[n].kind==POWERGOAL_MATCH_RENDER){
                powergoal_match_event e=r.events[n];h->graphic=e.id;h->word=(uint16_t)e.arg0;h->x=(uint16_t)(e.arg1>>16);h->y=(uint16_t)e.arg1;
            }
            if(!r16(ram+0x10090)&&outcome==1){outcome=0;outcome_ticks=0;}
            if(r.fault_entry){unsupported(r.fault_entry,4);return;}
            if(r.finished && r.external_entry==0x14ba8){
                kickoff_active=0;kickoff_completed++;reset_control_after_original(h->address);
                if(external_entry)return;
                /* 14bf4 is a continuation, not another original yield. */
            }else if(r.external_entry){unsupported(r.external_entry,4);return;}
            else continue;
        }
        if(outcome || h->kickoff_registered || h->callback_pending)continue;
        if(h->receiving){
            powergoal_receive_events e=powergoal_receive_player_tick(ram,h->address,&h->receive,program,q14);
            if(e.external_entry){unsupported(e.external_entry,2);return;}
            if(e.sound_command)sound_request(e.sound_command);
            if(e.rendering)flow_render(h,e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y);
            if(!e.completed)continue;
            h->receiving=0;memset(&h->control,0,sizeof(h->control));
        }
        powergoal_input_state neutral={255,255,255,255};
        powergoal_player_events e=powergoal_player_tick(ram,h->address,&neutral,&h->control,q14,program+0x2bcc2);
        if(e.external_entry){unsupported(e.external_entry,1);return;}
        for(unsigned n=0;n<e.sound_count;n++)sound_request(e.sound_commands[n]);
        if(e.rendering){
            if(e.render_table)flow_render(h,e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y);
            else{
                uint16_t phase=r16(a+0x58),id=0;
                h->graphic=powergoal_walk_animation_tick(&phase,r16(a+0x88),e.render_facing,r16(program+0x156ca+4),0x50,a[1],ram+0x10842,&id);
                w16(a+0x58,phase);h->x=e.render_x;h->y=e.render_y;if(id)sound_request(id);
            }
        }
    }
}
void powergoal_demo_flow_snapshot(int32_t out[24])
{
    memset(out,0,sizeof(int32_t)*24u);
    out[0]=(int32_t)match_active;out[1]=(int32_t)match.entry;out[2]=match_wait;
    out[3]=outcome==1&&match_active&&match.registered_skip;out[4]=(int32_t)goal_skipped;
    out[5]=(int32_t)kickoff_active;out[6]=(int32_t)kickoff_completed;out[7]=kickoff.phase;
    out[8]=(int32_t)kickoff.actor;out[9]=(int32_t)announcement_active;out[10]=(int32_t)fade_active;
    out[11]=(int32_t)presentation_pending;out[12]=mode==2;
    for(unsigned i=0;i<2;i++){
        out[13+i*4]=extra[i].graphic;out[14+i*4]=extra[i].word;
        out[15+i*4]=signed_word(extra[i].x);out[16+i*4]=signed_word(extra[i].y);
    }
    out[21]=(int32_t)r32(ram+0x11b8a);out[22]=(int32_t)video_jobs;
    out[23]=(int32_t)(callback_main+extra[0].callback_pending+extra[1].callback_pending);
}

const uint8_t *powergoal_demo_video(void){return video;}
