/* Native task slots for the original goal controller and actor callbacks.
 * These slots preserve actual registrations and waits; they do not supply
 * result-task or official readiness on behalf of unexecuted programs. */
#define TEAM_GOAL_WORKERS 8u
static powergoal_goal_worker_state team_goal_workers[TEAM_GOAL_WORKERS];
static uint16_t team_goal_worker_wait[TEAM_GOAL_WORKERS];
static uint8_t team_goal_worker_active[TEAM_GOAL_WORKERS];
static uint32_t team_goals_started,team_last_goal_tick,team_goal_actor_callbacks;
static uint32_t team_goal_scorer,team_goal_pending_presentations;
static team_actor team_goal_official;
static uint32_t team_goal_official_draws,team_goal_official_arrivals;
static powergoal_goal_result_state team_goal_result[2]; /*2b,2c; actual slots run2c first. */
static uint16_t team_goal_result_wait[2];
static uint8_t team_goal_result_active[2],team_goal_result_queue_complete[2];
static uint32_t team_goal_result_jobs,team_goal_result_callbacks;

static uint64_t team_goal_result_callback_mask(void)
{
    uint64_t mask=0;
    for(unsigned i=0;i<2;i++)if(team_goal_result_active[i]&&team_goal_result[i].registered_callback)
        mask|=UINT64_C(1)<<(0x2bu+i);
    return mask;
}
static void team_goal_result_events(unsigned owner,powergoal_announcement_result result)
{
    if(result.external_entry){team_stop(0,result.external_entry,5);return;}
    for(unsigned i=0;i<result.count&&!external_entry;i++){
        powergoal_announcement_event e=result.events[i];
        if(e.kind==POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK&&(e.id==0x2b||e.id==0x2c)){
            unsigned target=e.id-0x2bu;
            if(e.accepted){
                if(!team_goal_result_active[target]||!powergoal_goal_result_signal(&team_goal_result[target])){
                    team_stop(0,0xb8a,5);return;
                }
                /*The callback replaces the recipient's wait at its next
                 *actual slot. A later slot can still run this same update. */
                team_goal_result_wait[target]=0;team_goal_result_callbacks++;
            }
        }else{
            powergoal_announcement_result one={0};one.count=1;one.events[0]=e;
            announcement_events(one);
            if(e.kind==POWERGOAL_ANNOUNCEMENT_VIDEO_QUEUE&&e.accepted&&!external_entry){
                /*The actual host fill/palette-copy above has completed.
                 *The original blocking routine still performs its yield. */
                team_goal_result_queue_complete[owner]=1;team_goal_result_jobs++;
            }
        }
    }
}
static void team_goal_result_step(unsigned slot)
{
    if(!team_goal_result_active[slot]||!wait_ready(&team_goal_result_wait[slot]))return;
    powergoal_announcement_result r=powergoal_goal_result_resume(ram,&team_goal_result[slot],program,video,
        1,team_goal_result_queue_complete[slot],team_goal_result_callback_mask());
    team_goal_result_events(slot,r);team_goal_result_wait[slot]=r.wait_ticks;
    if(r.finished){
        team_goal_result_active[slot]=0;team_goal_pending_presentations&=~(1u<<slot);
    }
}

static uint64_t team_goal_callback_mask(void)
{
    uint64_t mask=team_callback_mask();
    if(team_goal_official.callback_entry)mask|=UINT64_C(1)<<0x24;
    return mask;
}

static void team_goal_reset(void)
{
    memset(team_goal_workers,0,sizeof(team_goal_workers));
    memset(team_goal_worker_wait,0,sizeof(team_goal_worker_wait));
    memset(team_goal_worker_active,0,sizeof(team_goal_worker_active));
    team_goals_started=team_last_goal_tick=team_goal_actor_callbacks=0;
    team_goal_scorer=team_goal_pending_presentations=0;
    memset(&team_goal_official,0,sizeof(team_goal_official));
    team_goal_official.address=0x413ac8;team_goal_official.callback_entry=0x70e0;
    team_goal_official.overlay=team_goal_official.shadow=-1;
    team_goal_official_draws=team_goal_official_arrivals=0;
    memset(team_goal_result,0,sizeof(team_goal_result));
    memset(team_goal_result_wait,0,sizeof(team_goal_result_wait));
    memset(team_goal_result_active,0,sizeof(team_goal_result_active));
    memset(team_goal_result_queue_complete,0,sizeof(team_goal_result_queue_complete));
    team_goal_result_jobs=team_goal_result_callbacks=0;
}
static void team_goal_queue(team_actor *target)
{
    uint32_t registered=target->callback_entry;
    target=team_begin_reaction(target->address);
    target->receiving=0;target->goal_pending=registered;
    team_goal_actor_callbacks++;
}
static void team_goal_events(team_actor *owner,powergoal_match_result result)
{
    for(unsigned i=0;i<result.count && !external_entry;i++){
        powergoal_match_event e=result.events[i];
        if(e.kind==POWERGOAL_MATCH_REGISTER){
            if(owner)owner->callback_entry=e.arg0;
            /* Controller c636 registration is already preserved in match. */
        }else if(e.kind==POWERGOAL_MATCH_TASK_RESTART&&e.id==0x36){
            team_camera_settle_begin();
        }else if(e.kind==POWERGOAL_MATCH_CALLBACK){
            if(e.id==0x24){
                team_official_callbacks++;team_official_accepted+=e.arg1;
                if(e.arg1){
                    if(team_goal_official.callback_entry!=0x70e0){team_stop(&team_goal_official,0xb8a,4);return;}
                    team_goal_official.goal_pending=team_goal_official.callback_entry;
                    team_goal_official.callback_entry=0;
                }
            }
            else if(e.arg1){
                team_actor *target=team_actor_at(e.arg0);
                if(!target || !target->callback_entry){team_stop(target,e.entry,4);return;}
                team_goal_queue(target);
            }
        }else if(e.kind==POWERGOAL_MATCH_TASK_ALLOC || (e.kind==POWERGOAL_MATCH_TASK_WAKE && e.id==7)){
            unsigned slot=0;while(slot<TEAM_GOAL_WORKERS&&team_goal_worker_active[slot])slot++;
            if(e.id!=7 || slot==TEAM_GOAL_WORKERS){team_stop(owner,e.arg0?e.arg0:e.entry,4);return;}
            powergoal_goal_worker_begin(&team_goal_workers[slot],e.arg0);
            team_goal_worker_active[slot]=1;team_goal_worker_wait[slot]=0;
        }else if(e.kind==POWERGOAL_MATCH_TASK_WAKE && (e.id==0x2b || e.id==0x2c)){
            unsigned slot=e.id-0x2bu;
            powergoal_goal_result_begin(&team_goal_result[slot],e.id,e.arg0);
            team_goal_result_active[slot]=1;team_goal_result_wait[slot]=0;
            team_goal_result_queue_complete[slot]=0;
            team_goal_pending_presentations|=e.id==0x2b?1u:2u;
        }else if(e.kind==POWERGOAL_MATCH_RENDER){
            /* The matching actor render metadata is consumed below. */
        }else{
            if(e.kind==POWERGOAL_MATCH_TASK_KILL){
                if(e.id==7){
                    memset(team_goal_worker_active,0,sizeof(team_goal_worker_active));
                    memset(team_restart_worker_active,0,sizeof(team_restart_worker_active));
                }else if(e.id==0x2b||e.id==0x2c){
                    unsigned slot=e.id-0x2bu;team_goal_result_active[slot]=0;
                    team_goal_result[slot].registered_callback=0;
                    team_goal_pending_presentations&=~(1u<<slot);
                }
            }
            powergoal_match_result one={0};one.count=1;one.events[0]=e;match_events(one);
        }
    }
}
static void team_goal_draw(team_actor *h,const powergoal_goal_actor_render *g)
{
    /* Core advances the exact phase once. The presentation adapter uses the
     * candidate already returned by it, retaining body/overlay separation. */
    uint16_t graphic=g->graphic;
    if(g->cache_projection==POWERGOAL_GOAL_CACHE_PLAYER){
        uint8_t *a=ram+h->address-0x400000u;
        team_projection p=team_project(g->x,g->y,0);
        w16(a+0x4c,p.x);w16(a+0x4e,p.y);w32(a+0x54,p.scale);
        h->anchor=(powergoal_ai_anchor){p.x,p.y};
    }else if(g->cache_projection==POWERGOAL_GOAL_CACHE_PLAYER_TABLE){
        /*179d0:4c/4e always,54/52 only after the actual clip. As with the
         * pre-existing table renderer,4730/D4 scaling is a display boundary
         * and the native full-field view uses zero scale-word/fixedLOD2 art.
         *15510 already advanced its timers; no phase is advanced here. */
        (void)team_cache_projection(h,g->x,g->y,0,0);
        uint16_t facing=(uint16_t)((g->facing&0xff00u)|(uint8_t)(g->facing+16u));
        graphic=(uint16_t)(r16(program+g->table+4u)+g->pose+(facing>>5));
    }else if(g->cache_projection==POWERGOAL_GOAL_CACHE_OFFICIAL ||
             g->cache_projection==POWERGOAL_GOAL_CACHE_OFFICIAL_DIRECT){
        uint8_t *a=ram+h->address-0x400000u;
        team_projection p=team_project(g->x,g->y,g->height);
        if(g->cache_projection==POWERGOAL_GOAL_CACHE_OFFICIAL){
            /*The core candidate came from a pre-helper copy. Apply phase
             * and visible cache writes exactly once with the real clip. */
            powergoal_ai_animation_result actual=powergoal_ai_official_tick(a,program,g->helper,r16(ram+0xfc48),p.x,p.y);
            if(actual.external_entry){team_stop(h,actual.external_entry,6);return;}
        }else (void)powergoal_official_contact_project(a,p.x,p.y);
        h->anchor=(powergoal_ai_anchor){p.x,p.y};team_goal_official_draws++;
    }
    if(g->layer==POWERGOAL_GOAL_BODY){
        h->graphic=graphic;h->word=g->render_word;
        h->x=g->x;h->y=g->y;h->z=g->height;h->overlay=-1;h->shadow=-1;
    }else if(g->layer==POWERGOAL_GOAL_SHADOW){
        h->shadow=graphic;h->shadow_x=g->x;h->shadow_y=g->y;
    }else{
        h->overlay=graphic;h->overlay_word=g->render_word;
        h->overlay_dx=h->overlay_dy=0;
        if(g->contact_offset)powergoal_ai_contact_offset(program,2,g->facing,g->phase,0,
            &h->overlay_dx,&h->overlay_dy);
    }
}
static int team_goal_actor_step(team_actor *h)
{
    uint8_t *a=ram+h->address-0x400000u;
    if(h->goal_pending){
        uint32_t callback=h->goal_pending;h->goal_pending=0;
        if(callback==0x10748u){
            powergoal_match_kickoff_begin(&team_kickoff,ram,h->address);
            team_kickoff_active=1;h->goal_active=0;h->phase=3;return 0;
        }
        if(callback==0x1bedcu && !(a[0x3d]&1u)){
            /* Original1bedc→1bdf8: state1, previousstate0, registration,
             * then normal keeper outer dispatch in this SAME actor update. */
            w16(a+0xe2,1);w16(a+0xe4,0);h->callback_entry=0x1bedc;
            h->goal_active=0;memset(&h->keeper_state6,0,sizeof(h->keeper_state6));return 0;
        }
        if(callback!=0x168d6u && callback!=0x1bedcu){team_stop(h,callback,4);return 1;}
        powergoal_match_result dispatch={0};
        if(callback==0x1bedcu){
            /* Keeper callback tail-jumps55e0 directly, without the field
             * reaction dispatcher's C000 actor flag writes. */
            a[0x3d]&=0xfeu;dispatch.external_entry=r32(program+0x5590+r16(a+0x3e)*4u);
        }else dispatch=powergoal_match_dispatch_reaction(ram,h->address,program);
        team_goal_events(h,dispatch);
        if(dispatch.external_entry==0x14ba8u){(void)team_reset_actor(h);return 0;}
        if(dispatch.finished && !dispatch.external_entry)return 0;
        if(dispatch.external_entry==0x10344u && !h->live_d6_known){
            team_stop(h,0x10344,4);return 1;
        }
        powergoal_goal_actor_begin(&h->goal,h->address,dispatch.external_entry,h->live_d6);
        h->goal_active=1;h->goal_wait=0;
    }
    if(!h->goal_active)return 0;
    h->phase=12;
    if(!wait_ready(&h->goal_wait))return 1;
    team_projection p=team_project(r16(a+6),r16(a+8),0);
    uint64_t mask=team_goal_callback_mask();uint16_t id=r16(a+0x22);
    if(id<64u)mask&=~(UINT64_C(1)<<id);
    powergoal_goal_actor_result result=powergoal_goal_actor_tick(ram,&h->goal,program,q14,q15,p.x,mask);
    h->live_d6=(uint16_t)h->goal.d6;
    for(unsigned n=0;n<result.render_count;n++)
        if(result.renders[n].helper==0x10d52u || result.renders[n].helper==0x10d7cu ||
           (result.renders[n].layer==POWERGOAL_GOAL_BODY &&
            (result.renders[n].table==0x100aeu ||
             (h->goal.variant==0xfe08u &&
              (h->goal.entry==0xfe94u || h->goal.entry==0xfd10u)))))
            /*10118 can draw directly without a walk-underlay. Its100ae body
             *request is only reached after original MOVEQ #0/#4,D6, so the
             *transported low word is now defined. Incoming unknown state is
             *not promoted merely because a new variant was selected.
             *FE08's first body interval follows FE3E's full D6 program
             *cursor initialization; preserve the cursor in goal.d6. */
            h->live_d6_known=1;
    for(unsigned event=0;event<result.match.count&&!external_entry;event++){
        powergoal_match_result one={0};one.count=1;one.events[0]=result.match.events[event];
        team_goal_events(h,one);
        for(unsigned n=0;n<result.render_count;n++)if(result.renders[n].event_index==event)
            team_goal_draw(h,&result.renders[n]);
    }
    h->goal_wait=result.match.wait_ticks;
    if(result.match.fault_entry){team_stop(h,result.match.fault_entry,4);return 1;}
    if(result.match.finished && result.match.external_entry==0x14ba8u){
        h->goal_active=0;(void)team_reset_actor(h);return 0;
    }
    if(result.match.finished && result.match.external_entry==0x1bdf8u){
        h->goal_active=0;w16(a+0xe2,1);w16(a+0xe4,0);h->callback_entry=0x1bedc;return 0;
    }
    if(result.match.external_entry){team_stop(h,result.match.external_entry,4);return 1;}
    if(result.match.finished){h->goal_active=0;return 0;}
    return 1;
}
static int team_official_contact_entry(uint32_t entry)
{
    switch(entry){
    case 0x71ea:case 0x738a:case 0x73c6:case 0x73f6:case 0x73f8:
    case 0x7404:case 0x7270:case 0x72c4:case 0x72c8:case 0x72e4:
    case 0x7304:case 0x7306:case 0x7318:case 0x7330:case 0x7380:
    case 0x74c4:case 0x74d4:case 0x750e:case 0x7512:return 1;
    default:return 0;
    }
}
static void team_goal_official_step(void)
{
    team_actor *h=&team_goal_official;
    if(h->goal_pending){
        uint32_t callback=h->goal_pending;h->goal_pending=0;
        if(callback!=0x70e0u){team_stop(h,callback,4);return;}
        powergoal_match_result dispatch=powergoal_goal_official_dispatch(ram,program);
        team_goal_events(h,dispatch);
        if(dispatch.external_entry){
            /*A callback changes the task continuation, not its tracked live
             *registers.738a preserves D5/A3 through the spin and may retain
             *D7.high until7404. Their incoming values are not new arguments. */
            uint32_t d5=h->goal.d5,d6=h->goal.d6,d7=h->goal.d7,sequence=h->goal.sequence;
            powergoal_goal_actor_begin(&h->goal,h->address,dispatch.external_entry,d6);
            h->goal.d5=d5;h->goal.d7=d7;h->goal.sequence=sequence;
            h->goal_active=1;h->goal_wait=0;
        }else if(!h->goal_active){
            /*No suspended native official task exists before its first
             * actual goal callback. Preserve that boundary if no flag wins. */
            team_stop(h,0x70e0,4);return;
        }
    }
    if(!h->goal_active || !wait_ready(&h->goal_wait))return;
    for(unsigned handoff=0;handoff<2 && !external_entry;handoff++){
        uint8_t *a=ram+0x13ac8;int contact=team_official_contact_entry(h->goal.entry);
        team_projection p=team_project(r16(a+6),r16(a+8),0);
        powergoal_goal_actor_result result=contact?
            powergoal_official_contact_tick(ram,&h->goal,program,q14):
            powergoal_goal_actor_tick(ram,&h->goal,program,q14,q15,p.x,
                team_goal_callback_mask()&~(UINT64_C(1)<<0x24));
        for(unsigned event=0;event<result.match.count&&!external_entry;event++){
            powergoal_match_result one={0};one.count=1;one.events[0]=result.match.events[event];
            team_goal_events(h,one);
            for(unsigned n=0;n<result.render_count;n++)if(result.renders[n].event_index==event)
                team_goal_draw(h,&result.renders[n]);
        }
        h->goal_wait=result.match.wait_ticks;h->live_d6=(uint16_t)h->goal.d6;
        team_goal_official_arrivals+=result.arrived;
        /*Shared tail6fa8 belongs to the existing normal official core.
         *Publish preceding events, then execute that tail in this SAME slot. */
        if(contact && result.match.external_entry==0x6fa8u &&
           !result.match.fault_entry && !result.match.wait_ticks)continue;
        if(result.match.external_entry||result.match.fault_entry)
            team_stop(h,result.match.fault_entry?result.match.fault_entry:result.match.external_entry,4);
        if(result.match.finished)h->goal_active=0;
        return;
    }
    if(!external_entry)team_stop(h,h->goal.entry,4);
}
static void team_goal_tasks(void)
{
    /* Original measured order: actors, ball, announcement, allocated goal
     * workers, result2c, result2b, controller21. Callback acceptance changes
     * a continuation; only its actual slot executes it. */
    for(unsigned slot=0;slot<TEAM_GOAL_WORKERS&&!external_entry;slot++)
        if(team_goal_worker_active[slot]&&wait_ready(&team_goal_worker_wait[slot])){
            powergoal_match_result r=powergoal_goal_worker_tick(ram,&team_goal_workers[slot],team_goal_callback_mask());
            team_goal_events(0,r);team_goal_worker_wait[slot]=r.wait_ticks;
            if(r.external_entry || r.fault_entry){team_stop(0,r.fault_entry?r.fault_entry:r.external_entry,4);return;}
            if(r.finished)team_goal_worker_active[slot]=0;
        }
    if(!external_entry)team_goal_result_step(1);
    if(!external_entry)team_goal_result_step(0);
    if(match_active && !external_entry && wait_ready(&match_wait)){
        if(!team_goal_scorer)team_goal_scorer=match.actor;
        powergoal_match_result r=powergoal_match_resume(ram,&match,program,team_goal_callback_mask());
        team_goal_events(0,r);match_wait=r.wait_ticks;
        if(r.external_entry||r.fault_entry)team_stop(team_actor_at(match.actor),r.fault_entry?r.fault_entry:r.external_entry,4);
        if(r.finished)match_active=0;
    }
}
void powergoal_demo_goal_snapshot(int32_t out[208])
{
    memset(out,0,208u*sizeof(*out));if(mode!=4)return;
    unsigned active=0,pending=0,workers=0;
    for(unsigned i=0;i<TEAM_GOAL_WORKERS;i++)workers+=team_goal_worker_active[i];
    for(unsigned i=0;i<TEAM_ACTORS;i++){
        team_actor *h=&roster[i];active+=h->goal_active;pending+=h->goal_pending!=0;
        int32_t *r=out+32+i*8u;r[0]=(int32_t)h->address;r[1]=(int32_t)h->goal.entry;
        r[2]=(int32_t)h->goal.variant;r[3]=h->live_d6;r[4]=h->goal_wait;
        r[5]=h->task_stopped;r[6]=(int32_t)h->callback_entry;r[7]=h->live_d6_known;
    }
    out[0]=match_active||active||pending||workers;out[1]=(int32_t)team_goals_started;
    out[2]=(int32_t)team_last_goal_tick;out[3]=(int32_t)team_goal_scorer;
    out[4]=(int32_t)active;out[5]=(int32_t)pending;out[6]=r16(ram+0x106de);
    out[7]=r16(ram+0x106d2);out[8]=r16(ram+0x106c4);out[9]=(int32_t)workers;
    out[10]=(int32_t)team_goal_pending_presentations;out[11]=(int32_t)team_goal_actor_callbacks;
    out[12]=team_goal_official.goal_active;out[13]=(int32_t)team_goal_official.goal.entry;
    out[14]=team_goal_official.goal_wait;out[15]=team_goal_official.graphic;out[16]=team_goal_official.word;
    out[17]=signed_word(team_goal_official.x);out[18]=signed_word(team_goal_official.y);
    out[19]=signed_word(team_goal_official.z);out[20]=(int32_t)team_goal_official.callback_entry;
    out[21]=(int32_t)team_goal_official.goal_pending;out[22]=(int32_t)team_goal_official_draws;
    out[23]=(int32_t)team_goal_official_arrivals;
    team_actor *scorer=team_actor_at(team_goal_scorer);
    out[24]=scorer&&scorer->goal_active&&scorer->goal.entry==0xf570u;
    out[25]=(int32_t)team_goal_result[0].entry;out[26]=(int32_t)team_goal_result[1].entry;
    out[27]=team_goal_result_wait[0];out[28]=team_goal_result_wait[1];
    out[29]=(int32_t)team_goal_result_jobs;out[30]=(int32_t)team_goal_result_callbacks;
    out[31]=(team_goal_result_active[0]?1:0)|(team_goal_result_active[1]?2:0);
}
/*Separate public transport preserves the existing208-int goal ABI. The
 *official reaction has independent ground-shadow and paired-image layers. */
void powergoal_demo_official_layers_snapshot(int32_t out[8])
{
    memset(out,0,8u*sizeof(*out));out[0]=out[4]=-1;if(mode!=4)return;
    out[0]=team_goal_official.overlay;out[1]=team_goal_official.overlay_word;
    out[2]=team_goal_official.overlay_dx;out[3]=team_goal_official.overlay_dy;
    out[4]=team_goal_official.shadow;out[5]=signed_word(team_goal_official.shadow_x);
    out[6]=signed_word(team_goal_official.shadow_y);
}
/*Read-only native coroutine context for reproducible boundary handoff.
 *sequence/table are adapter fields, not an unqualified physical A3/A4 dump.
 *M17 f570 now retains the selected action entry after the original ADDA.W
 *atf5c8. Historical M16 fixtures retain the earlier table-word adapter.
 *No original CPU register context is manufactured by this transport. */
void powergoal_demo_goal_context(uint32_t actor,uint32_t out[20])
{
    memset(out,0,20u*sizeof(*out));if(mode!=4)return;
    team_actor *h=actor==0x413ac8u?&team_goal_official:team_actor_at(actor);
    if(!h)return;
    out[0]=h->address;out[1]=h->goal_active;out[2]=h->goal.entry;
    out[3]=h->goal.sequence;out[4]=h->goal.table;
    out[5]=h->goal.d5;out[6]=h->goal.d6;out[7]=h->goal.d7;
    out[8]=h->goal.variant;out[9]=h->goal.depth;
    for(unsigned i=0;i<4;i++)out[10+i]=h->goal.return_pc[i];
    out[14]=h->goal.finished;out[15]=h->goal_wait;out[16]=h->goal_pending;
    out[17]=h->callback_entry;out[18]=h->live_d6;out[19]=h->live_d6_known;
}
