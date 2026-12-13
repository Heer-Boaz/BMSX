/* Full-roster experiment around the recovered original tasks. Scenario setup,
 * explicit coroutine slots and fixed display LOD are host choices. Decisions,
 * control transfers, projection arithmetic and task ordering below are tied
 * to the ROM addresses in build/pwrgoal/team-host/routine-map.json. */
#define TEAM_ACTORS 22u
#define TEAM_RESTART_WORKERS 4u
#define TEAM_RESTART_INDICATORS (TEAM_RESTART_WORKERS*12u)

typedef struct {
    uint32_t address;
    uint32_t callback_entry;
    powergoal_player_state control;
    powergoal_receive_state receive;
    powergoal_ai_actions_state action;
    powergoal_aerial_state aerial;
    powergoal_ground_action_state ground;
    powergoal_player_reaction_state reaction;
    powergoal_special_state special;
    powergoal_contact_action_state contact_action;
    powergoal_high_ball_state high_ball;
    powergoal_field_action_state field_action;
    powergoal_front_ball_state front_ball;
    powergoal_near_action_state near_action;
    powergoal_corner_state corner;
    powergoal_goal_actor_state goal;
    powergoal_keeper_state6_state keeper_state6;
    powergoal_ai_anchor anchor;
    uint16_t graphic,word,x,y,z;
    int32_t overlay;
    int32_t shadow;
    uint16_t shadow_x,shadow_y;
    uint16_t overlay_word;
    uint16_t corner_wait;
    uint16_t goal_wait,live_d6;
    uint32_t goal_pending;
    uint32_t near_return_pc;
    int16_t overlay_dx,overlay_dy;
    uint8_t ai_started,receiving,action_active,aerial_active,aerial_caller,ground_active,ground_caller,reaction_active,contact_active,contact_caller,dispatch,phase;
    uint8_t corner_active,restart_pending,high_ball_active,high_ball_caller;
    uint8_t field_action_active,field_action_caller;
    uint8_t front_ball_active,front_ball_caller;
    uint8_t near_active;
    uint8_t goal_active,task_stopped,live_d6_known;
} team_actor;
typedef struct { uint32_t scale;uint16_t x,y; } team_projection;
static team_actor roster[TEAM_ACTORS];
static powergoal_kickoff_state team_kickoff;
static uint32_t team_external_actor,team_selection_changes,team_last_selected;
static unsigned team_kickoff_active,team_kickoffs_completed;
static uint8_t team_pose_ram[POWERGOAL_WORKRAM_BYTES];
static powergoal_restart_match_state team_restart_match;
static powergoal_restart_worker_state team_restart_workers[TEAM_RESTART_WORKERS];
static uint16_t team_restart_wait,team_restart_worker_wait[TEAM_RESTART_WORKERS];
static uint8_t team_restart_active,team_restart_worker_active[TEAM_RESTART_WORKERS];
static uint32_t team_restarts_started,team_corners_completed,team_last_out_tick;
static uint32_t team_official_callbacks,team_official_accepted,team_restart_callbacks;
static powergoal_match_event team_restart_indicators[TEAM_RESTART_INDICATORS];
static unsigned team_restart_indicator_count;
static powergoal_foul_state team_foul;
static uint16_t team_foul_wait;
static uint8_t team_foul_active;
static uint32_t team_fouls_started;
static void team_foul_begin(void);
static void team_foul_step(void);
static void team_goal_tasks(void);
static void team_goal_reset(void);
static int team_goal_actor_step(team_actor *h);
static void team_goal_official_step(void);
static void team_camera_settle_tick(void);

static int32_t team_s32(uint32_t value)
{return value<UINT32_C(0x80000000)?(int32_t)value:(int32_t)((int64_t)value-INT64_C(4294967296));}
static uint32_t team_asr32(uint32_t value,unsigned n)
{return (value>>n)|((value&UINT32_C(0x80000000))?(UINT32_MAX<<(32u-n)):0u);}

/* ROM4580..45f8/45fa..466e. Camera coefficients and the row-scale table use
 * captured values before the first goal, then actual task8/6 updates; arithmetic and
 * both invalid/overflow sentinels are original. */
static team_projection team_project(uint16_t x,uint16_t y,uint16_t z)
{
    uint16_t dx=(uint16_t)(x-(uint16_t)((uint16_t)(r16(ram+0x8144)-r16(ram+0xfc4c))<<4));
    uint16_t dy=(uint16_t)(y-(uint16_t)((r16(ram+0x813c)-r16(ram+0xfc4e)+16u)<<4));
    uint32_t numerator,product,scale;uint16_t denominator,row;int32_t denominator_sum;
    if(!z){
        numerator=(uint32_t)(signed_word(r16(ram+0xfc20))*signed_word(dy));
        product=(uint32_t)(signed_word(dy)*signed_word(r16(ram+0xfc24)));
        denominator_sum=team_s32(team_asr32((uint32_t)(int32_t)signed_word((uint16_t)(product>>16)),3))+signed_word(r16(ram+0xfc2c));
        denominator=(uint16_t)denominator_sum;
        /*BLE follows ADD.W directly: N xor V tests the signed sum before
         * truncation, while the subsequent divisor is sign-extended .w. */
        if(denominator_sum<=0)return (team_projection){0,dx,0xff00};
        uint32_t quotient=(uint32_t)(team_s32(numerator)/signed_word(denominator));
        uint32_t projected_row=team_asr32(quotient,4);row=(uint16_t)projected_row;
        if(signed_word(row)>=0 && team_s32(projected_row)<0)return (team_projection){0,dx,0xff00};
        if(signed_word(row)>=0 && row<224u)scale=r32(ram+0xf820+row*4u);
        else scale=(uint32_t)(signed_word(row)*signed_word(r16(ram+0xfc28)))+r32(ram+0xf820);
    }else{
        numerator=(uint32_t)r16(ram+0xfc24)*z+
            (uint32_t)(signed_word(r16(ram+0xfc26))*signed_word(dy));
        numerator=team_asr32(numerator,3);
        numerator=(uint32_t)(signed_word((uint16_t)(numerator>>16))*signed_word(r16(ram+0xfc2e)));
        product=(uint32_t)(signed_word(r16(ram+0xfc24))*signed_word(dy));
        denominator_sum=signed_word((uint16_t)(team_asr32(product,3)>>16))+signed_word(r16(ram+0xfc2c));
        denominator=(uint16_t)denominator_sum;
        if(denominator_sum<=0)return (team_projection){0,dx,0xff00};
        row=(uint16_t)(team_s32(numerator)/signed_word(denominator));
        scale=r32(ram+0xfc2e)/(uint32_t)(int32_t)signed_word(denominator);
    }
    int64_t projected=(int64_t)signed_word(dx)*team_s32(scale);
    if(projected<INT64_C(-2147483648) || projected>INT64_C(2147483647))
        return (team_projection){0,(uint16_t)(uint32_t)projected,256};
    uint16_t px=(uint16_t)(team_asr32((uint32_t)projected,4)>>16);
    if(z)scale+=((uint32_t)(r16(ram+0xfc26)>>8)*z)>>2;
    return (team_projection){scale,px,(uint16_t)(row+16u)};
}
static int team_visible(team_projection p)
{return (uint16_t)(p.x+224u)<448u && (uint16_t)(p.y+128u)<384u;}
static int team_cache_projection(team_actor *h,uint16_t x,uint16_t y,uint16_t z,int keeper)
{
    uint8_t *a=ram+h->address-0x400000u;team_projection p=team_project(x,y,z);
    w16(a+0x4c,p.x);w16(a+0x4e,p.y);
    /*4730 sprite scaling is a display boundary. The atlas host draws fixed
     * LOD2 at its own scale; decisions use the exact projected X/Y above. */
    w16(a+0x50,0);
    if(keeper || team_visible(p)){w32(a+0x54,p.scale);w16(a+0x52,y);}
    h->anchor=(powergoal_ai_anchor){p.x,p.y};
    return team_visible(p);
}
/* Original frame prefix662 and RNG helper1fbe. It is intentionally used only
 * in the roster scenario so existing isolated fixed-seed experiments retain
 * their documented initial conditions. */
static void team_frame_begin(void)
{
    w16(ram+0x8114,(uint16_t)(r16(ram+0x8114)+1u));
    uint16_t value=(uint16_t)((r16(ram+0xe860)^0x9630u)-0x6553u);
    w16(ram+0xe860,(uint16_t)((value<<2)|(value>>14)));
}
static team_actor *team_actor_at(uint32_t address)
{
    if(address<0x4123c8u || address>0x4138c8u || ((address-0x4123c8u)&255u))return 0;
    return &roster[(address-0x4123c8u)>>8];
}
static void team_stop(team_actor *h,uint32_t entry,unsigned component)
{
    team_external_actor=h?h->address:0;
    if(h)h->phase=5;
    unsupported(entry,component);
}
static team_actor *team_begin_reaction(uint32_t address)
{
    team_actor *h=team_actor_at(address);
    if(!h)return 0;
    h->receiving=1;h->action_active=0;h->aerial_active=0;h->aerial_caller=0;
    h->ground_active=0;h->ground_caller=0;
    h->reaction_active=0;h->special.pc=0;
    h->contact_active=0;h->contact_caller=0;
    h->high_ball_active=0;h->high_ball_caller=0;
    h->field_action_active=0;h->field_action_caller=0;
    h->front_ball_active=0;h->front_ball_caller=0;
    h->near_active=0;
    h->corner_active=0;h->restart_pending=0;h->corner_wait=0;
    h->goal_active=0;h->goal_pending=0;h->goal_wait=0;
    h->callback_entry=0;
    memset(&h->receive,0,sizeof(h->receive));
    return h;
}
static uint32_t team_selected_actor(void)
{
    if(r16(ram+0x13c4e)&0x8000u)return 0;
    uint32_t address=r32(ram+0x13c50);
    return team_actor_at(address)?address:0;
}
static void team_table_render(team_actor *h,uint32_t table,uint16_t pose,
                              uint16_t facing,uint16_t x,uint16_t y,uint16_t height)
{
    uint8_t *a=ram+h->address-0x400000u;
    (void)team_cache_projection(h,x,y,height,0);
    facing=(uint16_t)((facing&0xff00u)|(uint8_t)(facing+16u));
    h->graphic=(uint16_t)(r16(program+table+4u)+pose+(facing>>5));
    h->word=r16(a+0x20);h->x=x;h->y=y;h->z=height;h->overlay=-1;h->shadow=-1;
}
static void team_player_events(team_actor *h,powergoal_player_events e)
{
    uint8_t *a=ram+h->address-0x400000u;
    if(e.kicked)shots++;
    for(unsigned i=0;i<e.sound_count;i++)sound_request(e.sound_commands[i]);
    if(!e.rendering)return;
    if(e.render_table)team_table_render(h,e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y,0);
    else{
        int visible=team_cache_projection(h,e.render_x,e.render_y,0,0);
        h->x=e.render_x;h->y=e.render_y;h->z=r16(a+10);h->word=r16(a+0x20);h->overlay=-1;h->shadow=-1;
        if(visible){
            uint16_t phase=r16(a+0x58),id=0;
            h->graphic=powergoal_walk_animation_tick(&phase,r16(a+0x88),e.render_facing,
                r16(program+0x156ca+4),0x50,a[1],ram+0x10842,&id);
            w16(a+0x58,phase);if(id)sound_request(id);
        }
    }
}
static int team_ai_render(team_actor *h,uint32_t entry,uint16_t selector,uint8_t caller)
{
    uint8_t *a=ram+h->address-0x400000u;
    if(entry==0x17aa4u)entry=powergoal_ai_animation_route(ram,h->address,selector,r32(a+0x7a));
    /*17b42/17b78 tail-JMP into the complete contact action. No preliminary
     * drawing, yield or reset belongs between that choice and32bd8. Keep
     * the original caller so RTS32cd6 can resume its own outer dispatch. */
    if(entry==0x32bd8u){
        powergoal_contact_action_begin(&h->contact_action,entry);
        h->contact_active=1;h->contact_caller=caller;return 1;
    }
    int visible=team_cache_projection(h,r16(a+6),r16(a+8),0,0);
    powergoal_ai_animation_result e=powergoal_ai_animation_tick(ram,program,h->address,entry,2,(uint8_t)visible,0,0);
    if(e.external_entry){team_stop(h,e.external_entry,6);return 0;}
    /*15708 and170dc MOVEQ #$50,D6 execute before their body clip. Other
     * renderer endpoints preserve D6. Ordinary AI/caller/geometry modules
     * do not write this register; the selection task has its own D6. */
    if(entry==0x156f0u || entry==0x15634u || entry==0x1563cu){h->live_d6=0x50;h->live_d6_known=1;}
    h->x=r16(a+6);h->y=r16(a+8);h->z=r16(a+10);h->word=e.render_word;h->overlay=-1;h->shadow=-1;
    if(e.sound_command)sound_request(e.sound_command);
    int contact=entry==0x15634u || entry==0x1563cu;
    if(e.count && (!contact || visible))h->graphic=e.images[0].graphic_id;
    if(contact && e.count){
        powergoal_ai_animation_image layer=e.images[e.count-1u];
        h->overlay=layer.graphic_id;h->overlay_word=e.render_word;
        h->overlay_dx=layer.pixel_dx;h->overlay_dy=layer.pixel_dy;
    }
    return 0;
}
static int team_reset_actor(team_actor *h)
{
    powergoal_match_result r=powergoal_match_player_reset(ram,h->address);
    for(unsigned i=0;i<r.count;i++)if(r.events[i].kind==POWERGOAL_MATCH_REGISTER)
        h->callback_entry=r.events[i].arg0;
    memset(&h->control,0,sizeof(h->control));h->ai_started=0;h->action_active=0;h->aerial_active=0;h->aerial_caller=0;
    h->ground_active=0;h->ground_caller=0;h->reaction_active=0;h->special.pc=0;h->dispatch=1;
    h->contact_active=0;h->contact_caller=0;
    h->high_ball_active=0;h->high_ball_caller=0;
    h->field_action_active=0;h->field_action_caller=0;
    h->front_ball_active=0;h->front_ball_caller=0;
    h->near_active=0;
    h->corner_active=0;h->restart_pending=0;h->corner_wait=0;
    h->goal_active=0;h->goal_pending=0;h->goal_wait=0;
    if(r.external_entry==0x168d6u){h->receiving=1;memset(&h->receive,0,sizeof(h->receive));return 1;}
    if(r.external_entry!=0x14bf4u){team_stop(h,r.external_entry,6);return 0;}
    return 1;
}
static int team_action_entry(uint32_t entry)
{
    return entry==0x15442u || entry==0x15790u || entry==0x157a6u || entry==0x157b0u ||
        entry==0x157b8u || entry==0x159d4u || entry==0x159eau || entry==0x159f4u;
}
static int team_aerial_entry(uint32_t entry)
{
    return entry==0x3225eu || entry==0x32266u || entry==0x3226eu || entry==0x32276u;
}
static int team_high_ball_entry(uint32_t entry)
{
    return entry==0x31c52u || entry==0x31c5au || entry==0x31f16u || entry==0x31f1eu;
}
static int team_field_action_entry(uint32_t entry)
{
    return entry==0x3271au || entry==0x32722u;
}
static int team_front_ball_entry(uint32_t entry)
{
    return entry==0x31810u || entry==0x31818u || entry==0x319ceu || entry==0x319d6u;
}
static void team_front_ball_render(team_actor *h,powergoal_front_ball_events e)
{
    uint8_t *a=ram+h->address-0x400000u;
    for(unsigned i=0;i<e.event_count && !external_entry;i++){
        powergoal_front_ball_event event=e.events[i];
        if(event.kind==POWERGOAL_FRONT_BALL_SOUND)sound_request(event.id);
        else if(event.kind==POWERGOAL_FRONT_BALL_RELEASE){if(e.player.kicked)shots++;}
        else if(event.kind==POWERGOAL_FRONT_BALL_BODY){
            if(e.render_helper!=0x31c1au && e.render_helper!=0x31c32u){team_stop(h,e.render_helper,6);return;}
            uint16_t x=e.player.render_x,y=e.player.render_y,z=e.render_height;
            team_projection projected=team_project(x,y,z);
            /*31c1a/31c32 use179d0/179c4: keep real projection/cache writes.
             *The full-field display opens the read-only clip at fixedLOD2,
             *while retaining the original scale-dependent image family. */
            (void)team_cache_projection(h,x,y,z,0);
            powergoal_ai_high_ball_image_result image=powergoal_front_ball_images(
                a,program,2,projected.scale,0,0);
            if(image.external_entry){team_stop(h,image.external_entry,6);return;}
            h->x=x;h->y=y;h->z=z;h->overlay=-1;h->shadow=-1;
            if(image.body_visible){h->graphic=image.body_graphic_id;h->word=image.body_render_word;}
        }else if(event.kind==POWERGOAL_FRONT_BALL_SHADOW){
            /*177fa is requested independently, even when the real body clips. */
            h->shadow=0x3d5;h->shadow_x=e.player.render_x;h->shadow_y=e.player.render_y;
        }
    }
}
static void team_field_action_render(team_actor *h,powergoal_field_action_events e)
{
    uint8_t *a=ram+h->address-0x400000u;
    for(unsigned i=0;i<e.event_count && !external_entry;i++){
        powergoal_field_action_event event=e.events[i];
        if(event.kind==POWERGOAL_FIELD_ACTION_SOUND)sound_request(event.id);
        else if(event.kind==POWERGOAL_FIELD_ACTION_RELEASE){if(e.player.kicked)shots++;}
        else if(event.kind==POWERGOAL_FIELD_ACTION_BODY){
            uint16_t x=e.player.render_x,y=e.player.render_y,z=e.render_height;
            h->x=x;h->y=y;h->z=z;h->overlay=-1;h->shadow=-1;
            if(e.render_helper==0x32924u){
                team_projection projected=team_project(x,y,z);
                /*32924 caches the real projected coordinates even when
                 * clipped;54 only changes on the original visible path.
                 * The full-field display opens only its read-only image
                 * clip, retaining the actual scale-dependent pose family.*/
                w16(a+0x4c,projected.x);w16(a+0x4e,projected.y);
                if(team_visible(projected))w32(a+0x54,projected.scale);
                h->anchor=(powergoal_ai_anchor){projected.x,projected.y};
                powergoal_ai_high_ball_image_result image=powergoal_field_action_images(
                    a,program,2,projected.scale,0,0);
                if(image.external_entry){team_stop(h,image.external_entry,6);return;}
                if(image.body_visible){h->graphic=image.body_graphic_id;h->word=image.body_render_word;}
                if(image.shadow_requested && e.shadow_requested){
                    h->shadow=image.shadow_graphic_id;h->shadow_x=x;h->shadow_y=y;
                }
            }else if(e.render_helper==0x1796eu){
                (void)team_cache_projection(h,x,y,0,0);
                uint16_t facing=(uint16_t)((e.player.render_facing&0xff00u)|
                    (uint8_t)(e.player.render_facing+16u));
                h->graphic=(uint16_t)(e.render_base+(facing>>5));h->word=r16(a+0x20);
            }else{team_stop(h,e.render_helper,6);return;}
        }
    }
}
static void team_high_ball_render(team_actor *h,powergoal_high_ball_events e)
{
    uint8_t *a=ram+h->address-0x400000u;
    /* The event list preserves the original body/shadow, claim, sound and
     * release order. The player summary describes these same requests. */
    for(unsigned i=0;i<e.event_count && !external_entry;i++){
        powergoal_high_ball_event event=e.events[i];
        if(event.kind==POWERGOAL_HIGH_BALL_SOUND)sound_request(event.id);
        else if(event.kind==POWERGOAL_HIGH_BALL_RELEASE){if(e.player.kicked)shots++;}
        else if(event.kind==POWERGOAL_HIGH_BALL_BODY){
            uint16_t x=e.player.render_x,y=e.player.render_y,z=e.render_height;
            h->x=x;h->y=y;h->z=z;h->overlay=-1;h->shadow=-1;
            if(e.render_helper==0x31e82u || e.render_helper==0x321d0u){
                team_projection projected=team_project(x,y,z);
                /* Original custom helpers always write4c/4e, write54 only
                 * when the actual clip passes, and preserve50/52.45fa's
                 * height correction already belongs to projected.scale. */
                w16(a+0x4c,projected.x);w16(a+0x4e,projected.y);
                if(team_visible(projected))w32(a+0x54,projected.scale);
                h->anchor=(powergoal_ai_anchor){projected.x,projected.y};
                /* Full-field atlas presentation explicitly opens the clip
                 * for image candidates, while retaining the real scale
                 * branch and original cached coordinates for game logic. */
                powergoal_ai_high_ball_image_result image=powergoal_ai_high_ball_images(
                    a,program,e.render_helper,2,projected.scale,0,0);
                if(image.external_entry){team_stop(h,image.external_entry,6);return;}
                if(image.body_visible){h->graphic=image.body_graphic_id;h->word=image.body_render_word;}
                if(image.shadow_requested && e.shadow_requested){
                    h->shadow=image.shadow_graphic_id;h->shadow_x=x;h->shadow_y=y;
                }
            }else if(e.render_helper==0x1796eu){
                (void)team_cache_projection(h,x,y,0,0);
                uint16_t facing=(uint16_t)((e.player.render_facing&0xff00u)|
                    (uint8_t)(e.player.render_facing+16u));
                h->graphic=(uint16_t)(e.render_base+(facing>>5));h->word=r16(a+0x20);
            }else{team_stop(h,e.render_helper,6);return;}
        }
        /* Claim and release already changed original RAM in the core.
         * SHADOW is paired with BODY above, in its separate ground layer. */
    }
}
static void team_aerial_render(team_actor *h,powergoal_aerial_events e)
{
    powergoal_player_events effect=e.player;effect.rendering=0;
    team_player_events(h,effect);
    if(!e.player.rendering)return;
    /*3244e draws the body then requests the ground shadow177fa. The full-field
     * atlas view displays both at the original draw-time world position. Its
     * fixed LOD2/body visibility are presentation choices; selection/AI keep
     * the original projected coordinates and clip-dependent cache writes. */
    (void)team_cache_projection(h,e.player.render_x,e.player.render_y,0,0);
    powergoal_ai_aerial_image_result pose=powergoal_ai_aerial_images(ram,program,h->address,2,1,0);
    h->graphic=pose.body_graphic_id;h->word=pose.body_render_word;
    h->x=e.player.render_x;h->y=e.player.render_y;h->z=0;
    h->overlay=-1;h->shadow=e.shadow?(int32_t)pose.shadow_graphic_id:-1;
    h->shadow_x=e.player.render_x;h->shadow_y=e.player.render_y;
}
static uint64_t team_callback_mask(void)
{
    uint64_t mask=0;
    for(unsigned i=0;i<TEAM_ACTORS;i++)if(roster[i].callback_entry){
        uint16_t id=r16(ram+roster[i].address-0x400000u+0x22);
        if(id<64u)mask|=UINT64_C(1)<<id;
    }
    return mask;
}
static void team_restart_events(team_actor *owner,powergoal_match_result result)
{
    for(unsigned i=0;i<result.count && !external_entry;i++){
        powergoal_match_event e=result.events[i];
        if(e.kind==POWERGOAL_MATCH_SOUND)sound_request(e.id);
        else if(e.kind==POWERGOAL_MATCH_SOUND_STOP)(void)powergoal_sound_stop(&sound,program,0x100000,e.id);
        else if(e.kind==POWERGOAL_MATCH_REGISTER && owner)owner->callback_entry=e.arg0;
        else if(e.kind==POWERGOAL_MATCH_CALLBACK){
            if(e.id==0x24){team_official_callbacks++;team_official_accepted+=e.arg1;}
            else if(e.arg1){
                team_actor *target=team_actor_at(e.arg0);
                if(!target || target->callback_entry!=0x168d6u){team_stop(target,e.entry,4);return;}
                target=team_begin_reaction(e.arg0);
                target->receiving=0;target->restart_pending=1;team_restart_callbacks++;
            }
        }else if(e.kind==POWERGOAL_MATCH_TASK_RESTART){
            if(e.id==0x25){powergoal_announcement_begin(&announcement,FLOW_STORAGE);announcement_active=1;announcement_wait=0;}
            else if(e.id==0x36)presentation_pending++;
            else{team_stop(owner,e.entry,4);return;}
        }else if(e.kind==POWERGOAL_MATCH_TASK_ALLOC){
            unsigned slot=0;while(slot<TEAM_RESTART_WORKERS && team_restart_worker_active[slot])slot++;
            if(e.id!=7 || slot==TEAM_RESTART_WORKERS || (e.arg0!=0xe438u && e.arg0!=0x1091au)){
                team_stop(owner,e.arg0?e.arg0:e.entry,4);return;
            }
            powergoal_restart_worker_begin(&team_restart_workers[slot],e.arg0);
            team_restart_worker_active[slot]=1;team_restart_worker_wait[slot]=0;
        }else if(e.kind==POWERGOAL_MATCH_RENDER){
            if(e.entry!=0x1098eu || team_restart_indicator_count==TEAM_RESTART_INDICATORS){team_stop(owner,e.entry,4);return;}
            team_restart_indicators[team_restart_indicator_count++]=e;
        }else if(e.kind==POWERGOAL_MATCH_PRESENTATION)presentation_pending++;
    }
}
static void team_corner_render(team_actor *h,powergoal_restart_result result)
{
    team_restart_events(h,result.match);
    powergoal_player_events effects=result.player;effects.rendering=0;
    team_player_events(h,effects);
    if(!result.player.rendering)return;
    if(result.direct_graphic){
        (void)team_cache_projection(h,result.player.render_x,result.player.render_y,result.render_height,0);
        h->graphic=result.graphic_id;h->word=result.render_word;
        h->x=result.player.render_x;h->y=result.player.render_y;h->z=result.render_height;
        h->overlay=-1;h->shadow=-1;
    }else team_table_render(h,result.player.render_table,result.player.pose_offset,result.player.render_facing,
        result.player.render_x,result.player.render_y,result.render_height);
}
static void team_restart_begin(void)
{
    powergoal_restart_match_begin(&team_restart_match);team_restart_active=1;team_restart_wait=0;
    team_restarts_started++;team_last_out_tick=tick+1;
}
static void team_restart_tasks(void)
{
    /*Measured corner order: ball, announcement25, monitore438, match21.
     * After announcement exits, aim1091a reuses its earlier postball slot.
     * Announcement and aim are not concurrent in this recovered chain. */
    team_goal_official_step();if(external_entry)return;
    flow_step();if(external_entry)return;
    team_camera_settle_tick();if(external_entry)return;
    for(unsigned slot=0;slot<TEAM_RESTART_WORKERS;slot++)if(team_restart_worker_active[slot] && wait_ready(&team_restart_worker_wait[slot])){
        powergoal_restart_result result=powergoal_restart_worker_tick(ram,&team_restart_workers[slot],q14);
        team_restart_events(0,result.match);team_restart_worker_wait[slot]=result.match.wait_ticks;
        if(result.match.external_entry || result.match.fault_entry){
            team_stop(0,result.match.fault_entry?result.match.fault_entry:result.match.external_entry,4);return;
        }
        if(result.match.finished)team_restart_worker_active[slot]=0;
    }
    if(team_restart_active && wait_ready(&team_restart_wait)){
        powergoal_restart_result result=powergoal_restart_match_tick(ram,&team_restart_match,program,team_callback_mask());
        team_restart_events(0,result.match);team_restart_wait=result.match.wait_ticks;
        if(result.match.external_entry==0xcdf0u && !result.match.fault_entry){
            /*557C selected state3. Task21 continues later in this same
             * update, after the fixed result-worker slots, with its OWN
             * registers/stack. No actor state supplies those registers. */
            team_restart_active=0;team_foul_begin();
        }else if(result.match.external_entry || result.match.fault_entry){
            team_stop(team_actor_at(team_restart_match.actor),result.match.fault_entry?result.match.fault_entry:result.match.external_entry,4);return;
        }
        if(result.match.finished)team_restart_active=0;
    }
    if(!external_entry)team_goal_tasks();
    if(!external_entry)team_foul_step();
}
#include "team_camera_host.inc"
#include "team_goal_host.inc"
#include "team_near_host.inc"
#include "team_foul_host.inc"
static void team_fielder_step(team_actor *h)
{
    if(h->task_stopped)return;
    uint8_t *a=ram+h->address-0x400000u;
    for(unsigned spin=0;spin<128u && !external_entry;spin++){
        if(h->goal_pending || h->goal_active){
            if(team_goal_actor_step(h))return;
            if(external_entry)return;
            continue;
        }
        if(h->restart_pending){
            powergoal_match_result result=powergoal_match_dispatch_reaction(ram,h->address,program);
            team_restart_events(h,result);h->restart_pending=0;
            if(result.external_entry!=0xe810u){team_stop(h,result.external_entry,4);return;}
            powergoal_corner_begin(&h->corner,h->address);h->corner_active=1;h->corner_wait=0;
        }
        if(h->corner_active){
            h->phase=10;if(!wait_ready(&h->corner_wait))return;
            powergoal_restart_result result=powergoal_corner_tick(ram,&h->corner,program,q14,q15);
            team_corner_render(h,result);h->corner_wait=result.match.wait_ticks;
            if(external_entry)return;
            if(result.match.fault_entry){team_stop(h,result.match.fault_entry,4);return;}
            if(result.match.finished && result.match.external_entry==0x14ba8u){
                h->corner_active=0;team_corners_completed++;
                if(!team_reset_actor(h))return;
                continue;
            }
            if(result.match.external_entry){team_stop(h,result.match.external_entry,4);return;}
            return;
        }
        if(h->near_active){
            if(team_near_step(h))return;
            if(external_entry)return;
            continue;
        }
        if(h->contact_active){
            h->phase=9;
            powergoal_contact_action_events e=powergoal_contact_action_tick(ram,h->address,&h->contact_action,q14);
            /*The other actor is scheduled through its registered reaction.
             * It does not recursively execute inside the contact action. */
            if(e.callback_requested && !team_begin_reaction(e.callback.actor)){
                team_stop(h,0xb8a,6);return;
            }
            powergoal_player_events effects=e.player;effects.rendering=0;team_player_events(h,effects);
            if(e.player.external_entry){team_stop(h,e.player.external_entry,6);return;}
            if(e.player.rendering){
                (void)team_cache_projection(h,e.player.render_x,e.player.render_y,e.render_height,0);
                powergoal_ai_contact_action_image_result pose=powergoal_ai_contact_action_images(ram,h->address,1);
                h->graphic=pose.body_graphic_id;h->word=pose.body_render_word;
                h->x=e.player.render_x;h->y=e.player.render_y;h->z=e.render_height;
                h->overlay=-1;h->shadow=e.shadow_requested?(int32_t)pose.shadow_graphic_id:-1;
                h->shadow_x=e.player.render_x;h->shadow_y=e.player.render_y;
            }
            if(e.yielded)return;
            if(!e.finished || e.continuation!=0x32cd6u){team_stop(h,e.continuation?e.continuation:h->contact_action.entry,6);return;}
            h->contact_active=0;
            if(h->contact_caller==2){
                /*Human14cce JMP17aa4: RTS returns14c10, then BRA14bf0.
                 * This clears height and dispatches again in this update. */
                memset(&h->control,0,sizeof(h->control));h->dispatch=1;
            }else if(h->contact_caller!=1){team_stop(h,0x32cd6,6);return;}
            /*AI2fab0 JMP17aa4 returns to its outer attack/defense loop.
             * No reset_choices or additional yield occurs on that path. */
        }
        if(h->special.pc){
            h->phase=1;
            powergoal_player_events e=powergoal_player_special_tick(ram,h->address,&h->special,program,q14);
            if(h->special.pc==0x15eb4u){
                for(unsigned i=0;i<e.sound_count;i++)sound_request(e.sound_commands[i]);
                team_table_render(h,e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y,r16(a+10));
                h->shadow=0x3d5;h->shadow_x=e.render_x;h->shadow_y=e.render_y;
                return;
            }
            /*16060 RTS to14c10, then BRA14bf0: transfer, not another wait. */
            h->special.pc=0;memset(&h->control,0,sizeof(h->control));h->dispatch=1;continue;
        }
        if(h->reaction_active){
            h->phase=8;
            powergoal_player_reaction_events e=powergoal_player_reaction_tick(ram,h->address,&h->reaction,program,q14);
            powergoal_player_events effects=e.player;effects.rendering=0;team_player_events(h,effects);
            if(e.player.external_entry){team_stop(h,e.player.external_entry,2);return;}
            if(e.player.rendering){
                /*179c4 uses post-moveXYZ.17a3a and17368 use groundXY;
                 * the latter receives the original pre-move coordinates.
                 * Shadow177fa shares XY but remains on the ground, without
                 * overwriting the body's cached actor projection.*/
                /*1717c receives its direction in the pose itself. The native
                 * atlas preview retains its existing LOD2 presentation. */
                team_table_render(h,e.player.render_table,e.player.pose_offset,
                    e.render_helper==0x1717cu?0:e.player.render_facing,
                    e.player.render_x,e.player.render_y,e.render_height);
                if(e.shadow_requested){h->shadow=(uint16_t)(0x3d5u+e.shadow_offset);h->shadow_x=e.player.render_x;h->shadow_y=e.player.render_y;}
            }
            if(e.yielded)return;
            if(!e.finished || e.continuation!=0x14ba8u){team_stop(h,e.continuation?e.continuation:h->reaction.entry,2);return;}
            h->reaction_active=0;
            if(!team_reset_actor(h))return;
            continue;
        }
        if(h->ground_active){
            h->phase=7;
            powergoal_ground_action_events e=powergoal_ground_action_tick(ram,h->address,&h->ground,program,q14,q15);
            team_player_events(h,e.player);
            for(unsigned i=0;i<e.callback_count;i++){
                if(!team_begin_reaction(e.callbacks[i].actor)){team_stop(h,0xb8a,6);return;}
            }
            if(e.fault_entry || e.player.external_entry){team_stop(h,e.fault_entry?e.fault_entry:e.player.external_entry,6);return;}
            if(e.yielded)return;
            if(!e.finished){team_stop(h,h->ground.entry,6);return;}
            h->ground_active=0;
            if(e.continuation==0x14ba8u){if(!team_reset_actor(h))return;continue;}
            /* Defensive316fa JMPs into15b18. RTS15b94 returns through the
             * original defense caller2f7b8 to2f77e, with no choice reset. */
            if(e.continuation!=0x15b94u || h->ground_caller!=1){team_stop(h,e.continuation,6);return;}
        }
        if(h->front_ball_active){
            h->phase=14;
            powergoal_front_ball_events e=powergoal_front_ball_tick(
                ram,h->address,&h->front_ball,program,q14,program+0x2bcc2);
            h->live_d6=h->front_ball.speed;
            /*Standing preserves D6 and its existing known/unknown status.
             *Jump initialization defines D6 before its first draw/yield. */
            if(h->front_ball.entry==0x319ceu || h->front_ball.entry==0x319d6u)h->live_d6_known=1;
            team_front_ball_render(h,e);
            if(e.fault_entry || e.player.external_entry){team_stop(h,e.fault_entry?e.fault_entry:e.player.external_entry,6);return;}
            if(e.yielded)return;
            if(!e.finished || (e.continuation!=0x3198cu && e.continuation!=0x31baeu)){
                team_stop(h,e.continuation?e.continuation:h->front_ball.continuation,6);return;
            }
            h->front_ball_active=0;
            /*True RTS→2fc2e/2fc24/2fc7a/2fc70→2fe7e. Outer caller
             *2f798/2f79a resets choices; nested3110e/3125e writes its own
             *input/+c2 tail. Both resume the AI in this SAME update. */
            if(h->front_ball_caller==1)powergoal_ai_reset_choices(ram,h->address);
            else if(h->front_ball_caller==2)powergoal_aerial_attack_return(ram,h->address);
            else{team_stop(h,e.continuation,6);return;}
        }
        if(h->field_action_active){
            h->phase=13;
            powergoal_field_action_events e=powergoal_field_action_tick(
                ram,h->address,&h->field_action,program,q14,program+0x2bcc2);
            h->live_d6=h->field_action.speed;h->live_d6_known=1;
            team_field_action_render(h,e);
            if(e.fault_entry || e.player.external_entry){team_stop(h,e.fault_entry?e.fault_entry:e.player.external_entry,6);return;}
            if(e.yielded)return;
            if(!e.finished || e.continuation!=0x32f2eu){
                team_stop(h,e.continuation?e.continuation:h->field_action.continuation,6);return;
            }
            h->field_action_active=0;
            /*3271a/32722 return through2fe4c/2fe32 and2fe7e. The
             * retained outer/nested selector caller resumes this update.*/
            if(h->field_action_caller==1)powergoal_ai_reset_choices(ram,h->address);
            else if(h->field_action_caller==2)powergoal_aerial_attack_return(ram,h->address);
            else{team_stop(h,e.continuation,6);return;}
        }
        if(h->high_ball_active){
            h->phase=11;
            powergoal_high_ball_events e=powergoal_high_ball_tick(
                ram,h->address,&h->high_ball,program,q14,program+0x2bcc2);
            team_high_ball_render(h,e);
            if(e.fault_entry || e.player.external_entry){team_stop(h,e.fault_entry?e.fault_entry:e.player.external_entry,6);return;}
            if(e.yielded)return;
            if(!e.finished || (e.continuation!=0x32ed4u && e.continuation!=0x32f2eu)){
                team_stop(h,e.continuation?e.continuation:h->high_ball.continuation,6);return;
            }
            h->high_ball_active=0;
            /* Both original RTS instructions return through their retained
             * special selector and2fe7e. The nested attacking callers execute
             *3110e/3125e; the outer selector instead resets choices2f98a.
             * Neither route inserts a14ba8 player reset or another yield. */
            if(h->high_ball_caller==1)powergoal_ai_reset_choices(ram,h->address);
            else if(h->high_ball_caller==2)powergoal_aerial_attack_return(ram,h->address);
            else{team_stop(h,e.continuation,6);return;}
        }
        if(h->aerial_active){
            h->phase=6;
            powergoal_aerial_events e=powergoal_aerial_tick(ram,h->address,&h->aerial,program,q14,program+0x2bcc2);
            team_aerial_render(h,e);
            if(e.fault_entry || e.player.external_entry){team_stop(h,e.fault_entry?e.fault_entry:e.player.external_entry,6);return;}
            if(e.yielded)return;
            if(!e.finished || e.continuation!=0x323f4u){team_stop(h,e.continuation?e.continuation:h->aerial.entry,6);return;}
            h->aerial_active=0;
            /*Action RTS323f4 returns through2fe7e with D0=-1. Outer caller
             * 2f79a branches to2f778/reset2f98a; the two nested attack callers
             * instead execute3110e/3125e. Both resume2f77e in the same update. */
            if(h->aerial_caller==1)powergoal_ai_reset_choices(ram,h->address);
            else if(h->aerial_caller==2)powergoal_aerial_attack_return(ram,h->address);
            else{team_stop(h,0x323f4,6);return;}
        }
        if(h->receiving){
            h->phase=2;
            powergoal_receive_events e=powergoal_receive_player_tick(ram,h->address,&h->receive,program,q14);
            if(e.callback_count)h->callback_entry=0x168d6;
            if(e.external_entry==0x16ab2u || e.external_entry==0x16b66u || e.external_entry==0x16cfeu || e.external_entry==0x16c16u){
                /*168d6 already selected this pending callback and set actor
                 * flagsC000. Begin the actual reaction in this same interval.*/
                h->receiving=0;h->reaction_active=1;
                powergoal_player_reaction_begin(&h->reaction,e.external_entry);continue;
            }
            if(e.external_entry){team_stop(h,e.external_entry,2);return;}
            if(e.sound_command)sound_request(e.sound_command);
            if(e.rendering)team_table_render(h,e.render_table,e.pose_offset,e.render_facing,e.render_x,e.render_y,0);
            if(!e.completed)return;
            h->receiving=0;h->ai_started=0;h->dispatch=1;
            memset(&h->control,0,sizeof(h->control));
        }
        if(team_kickoff_active && team_kickoff.actor==h->address){
            h->phase=3;
            powergoal_match_result result=powergoal_match_kickoff_tick(ram,&team_kickoff,program,q14,q15);
            for(unsigned i=0;i<result.count;i++){
                powergoal_match_event e=result.events[i];
                if(e.kind==POWERGOAL_MATCH_SOUND)sound_request(e.id);
                else if(e.kind==POWERGOAL_MATCH_REGISTER)h->callback_entry=e.arg0;
                else if(e.kind==POWERGOAL_MATCH_RENDER){
                    h->graphic=e.id;h->word=(uint16_t)e.arg0;h->x=(uint16_t)(e.arg1>>16);h->y=(uint16_t)e.arg1;h->z=(uint16_t)e.arg2;
                    h->overlay=-1;h->shadow=-1;(void)team_cache_projection(h,h->x,h->y,0,0);
                }
            }
            if(result.fault_entry){team_stop(h,result.fault_entry,6);return;}
            if(!r16(ram+0x10090) && outcome==1){outcome=0;outcome_ticks=0;}
            if(result.finished && result.external_entry==0x14ba8u){
                team_kickoff_active=0;team_kickoffs_completed++;
                if(!team_reset_actor(h))return;
                continue;
            }
            if(result.external_entry){team_stop(h,result.external_entry,6);return;}
            return;
        }
        if(h->action_active){
            powergoal_ai_action_events e=powergoal_ai_actions_tick(ram,h->address,&h->action,program,q14,program+0x2bcc2);
            team_player_events(h,e.player);
            if(e.fault_entry || e.player.external_entry){team_stop(h,e.fault_entry?e.fault_entry:e.player.external_entry,6);return;}
            if(e.yielded)return;
            if(!e.finished){team_stop(h,h->action.entry,6);return;}
            h->action_active=0;
            if(e.continuation==0x14ba8u){if(!team_reset_actor(h))return;continue;}
            if(e.continuation!=0x2f77eu){team_stop(h,e.continuation,6);return;}
        }
        if(h->dispatch){
            /*14bf0..14c12: never equate a bound controller with manual play. */
            w16(a+10,0);h->dispatch=0;
            if(r16(ram+0x10126)){team_stop(h,0x150a8,6);return;}
            if(!(a[1]&0x80u) || r16(ram+0x10090)){
                powergoal_ai_begin(ram,h->address,program);h->ai_started=1;
            }else h->ai_started=0;
        }
        if(!h->ai_started){
            h->phase=1;powergoal_input_state current;memcpy(&current,a+0x28,4);
            powergoal_player_events e=powergoal_player_tick_to_dispatch(ram,h->address,&current,&h->control,q14,program+0x2bcc2);
            team_player_events(h,e);
            if(e.external_entry==0x14ba8u){if(!team_reset_actor(h))return;continue;}
            if(e.external_entry==0x14c26u){
                const uint32_t target=powergoal_player_select_special(ram,h->address,program);
                if(target!=0x15dc4u){team_stop(h,target,1);return;}
                h->special.pc=target;continue;
            }
            if(e.external_entry==0x14bf0u){memset(&h->control,0,sizeof(h->control));h->dispatch=1;continue;}
            if(e.external_entry==0x50f0u || e.external_entry==0x17ac0u || e.external_entry==0x17ad4u){
                uint16_t selector=e.external_entry==0x50f0u?powergoal_ai_contact(ram,h->address,q14):0;
                memset(&h->control,0,sizeof(h->control));h->dispatch=1;
                if(team_ai_render(h,0x17aa4,selector,2))continue;
                return;
            }
            if(e.external_entry){team_stop(h,e.external_entry,1);return;}
            if(h->control.phase==POWERGOAL_PLAYER_NORMAL)h->dispatch=1;
            return;
        }
        h->phase=0;
        if(!r16(ram+0x10090) && (a[1]&0x80u)){
            if(!team_reset_actor(h))return;
            continue;
        }
        powergoal_ai_action choice={0};uint16_t state=r16(ram+0x10090);uint8_t aerial_caller=0,ground_caller=0;
        uint32_t near_return_pc=0;
        if(state==1u || state==2u)choice.entry=0x2fb0a;
        else{
            if(!state){
                choice=powergoal_ai_special(ram,h->address,program,(powergoal_ai_action){0x2fb9a,0,0,h->anchor.d2,0});
                if(team_aerial_entry(choice.entry) || team_high_ball_entry(choice.entry) || team_field_action_entry(choice.entry) || team_front_ball_entry(choice.entry))aerial_caller=1;
            }
            if(!choice.entry){
                /*The preserved-register formation early return belongs to
                 * free-kick/special formations, outside this kickoff pilot. */
                if(a[1]&2u){team_stop(h,0x33002,6);return;}
                h->anchor=powergoal_ai_formation_target(ram,h->address,program,q14,h->anchor);
                if(state>2u)choice.entry=0x33236;
                else if(ram[r32(a+0x66)-0x400000u+0x18]){
                    choice=powergoal_ai_defend(ram,h->address,program,q14,q15,h->anchor.d2);
                    if(choice.entry==0x15b18u)ground_caller=1;
                    if(choice.entry==0x16142u){
                        /*These are the three actual30336 callers in defend.
                         *The original saved strategy identifies which JSR
                         *is suspended; inactive old goal state is irrelevant.*/
                        uint32_t strategy=r32(a+0xbe);
                        if(strategy==0x31372u)near_return_pc=0x313c8u;
                        else if(strategy==0x31454u)near_return_pc=0x31496u;
                        else if(strategy==0x315bau)near_return_pc=0x31644u;
                    }
                }
                else{
                    choice=powergoal_ai_attack(ram,h->address,program,q15);
                    if(team_aerial_entry(choice.entry) || team_high_ball_entry(choice.entry) || team_field_action_entry(choice.entry) || team_front_ball_entry(choice.entry))aerial_caller=2;
                }
            }
        }
        if(!choice.entry)continue;
        if(choice.entry==0x33236u)choice=powergoal_ai_formation_move(ram,h->address,q14,q15,program+0x2bcc2);
        choice=powergoal_ai_move(ram,h->address,choice,q14,q15,program+0x2bcc2);
        if(choice.entry==0x14cd4u){team_player_events(h,powergoal_player_idle(ram,h->address));return;}
        if(choice.entry==0x17aa4u || choice.entry==0x32ddcu || choice.entry==0x32e78u){
            if(team_ai_render(h,choice.entry,choice.d0,1))continue;
            return;
        }
        if(team_action_entry(choice.entry)){
            powergoal_ai_actions_begin(&h->action,choice.entry);h->action_active=1;h->live_d6_known=0;continue;
        }
        if(choice.entry==0x16142u){
            if(!near_return_pc){team_stop(h,choice.entry,6);return;}
            /*Incoming D7.high has not been measured by this adapter.
             *The action defines its low word; the core retains an explicit
             *known-bit mask instead of borrowing the stale goal registers.*/
            powergoal_near_action_begin(&h->near_action,choice.entry,0,0);
            h->near_active=1;h->near_return_pc=near_return_pc;continue;
        }
        if(team_aerial_entry(choice.entry)){
            if(!aerial_caller){team_stop(h,choice.entry,6);return;}
            powergoal_aerial_begin(&h->aerial,choice.entry);h->aerial_active=1;h->aerial_caller=aerial_caller;h->live_d6_known=0;continue;
        }
        if(team_front_ball_entry(choice.entry)){
            if(!aerial_caller){team_stop(h,choice.entry,6);return;}
            /*The host does not claim a known liveD7 for older tasks. Its
             *placeholder is unused by standing; jumping sets D7 itself.
             *The core oracle separately checks exact incoming D6/D7. */
            powergoal_front_ball_begin(&h->front_ball,choice.entry,h->live_d6,0);
            h->front_ball_active=1;h->front_ball_caller=aerial_caller;continue;
        }
        if(team_field_action_entry(choice.entry)){
            if(!aerial_caller){team_stop(h,choice.entry,6);return;}
            powergoal_field_action_begin(&h->field_action,choice.entry);
            h->field_action_active=1;h->field_action_caller=aerial_caller;h->live_d6_known=0;continue;
        }
        if(team_high_ball_entry(choice.entry)){
            if(!aerial_caller){team_stop(h,choice.entry,6);return;}
            powergoal_high_ball_begin(&h->high_ball,choice.entry);
            h->high_ball_active=1;h->high_ball_caller=aerial_caller;h->live_d6_known=0;continue;
        }
        if(choice.entry==0x15b18u && ground_caller){
            powergoal_ground_action_begin(&h->ground,choice.entry);h->ground_active=1;h->ground_caller=ground_caller;h->live_d6_known=0;continue;
        }
        team_stop(h,choice.entry,6);return;
    }
    if(!external_entry)team_stop(h,0x2f77e,6);
}
/* Presentation only. The original game camera can clip a keeper even though
 * the host shows the full field. Replay the same pending interval on disposable
 * RAM with only its render window opened. This retains the original sequence,
 * pre-advance frame index, facing and LOD; no copied decisions, timers, sounds
 * or continuations are committed to the game. The validator compares all
 * non-render events and complete post-RAM outside these two projection words. */
static powergoal_keeper_state6_result team_keeper_original_tick(
    uint8_t input[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint32_t context,
    powergoal_keeper_state6_state *live)
{
    powergoal_keeper_state6_result out={0};
    out.keeper=powergoal_keeper_tick(input,actor,context,program,q15);
    if(out.keeper.external_entry){
        powergoal_keeper_state6_result next=powergoal_keeper_state6_continue(
            input,actor,context,out.keeper.external_entry,live,(uint32_t)team_callback_mask(),program,q15);
        if(!next.handled){
            powergoal_keeper_result route=powergoal_keeper_route_continue(
                input,actor,context,out.keeper.external_entry,program,q15);
            if(route.external_entry!=out.keeper.external_entry){
                next.keeper=route;next.handled=1;
            }
        }
        if(!next.handled){
            powergoal_keeper_result state10=powergoal_keeper_state10_continue(
                input,actor,context,out.keeper.external_entry,program,q15);
            if(state10.external_entry!=out.keeper.external_entry){
                next.keeper=state10;next.handled=1;
            }
        }
        if(next.handled){
            unsigned prefix=out.keeper.event_count;
            if(prefix+next.keeper.event_count>16u){out.keeper.external_entry=0x1daac;return out;}
            for(unsigned n=next.keeper.event_count;n>0;n--){
                next.keeper.events[prefix+n-1u]=next.keeper.events[n-1u];
                if(next.keeper.events[prefix+n-1u].kind==POWERGOAL_KEEPER_RENDER_STATE)
                    next.keeper.events[prefix+n-1u].id=(uint16_t)(next.keeper.events[prefix+n-1u].id+prefix);
                next.draw_sources[prefix+n-1u]=next.draw_sources[n-1u];
            }
            for(unsigned n=0;n<prefix;n++){
                next.keeper.events[n]=out.keeper.events[n];
                memset(&next.draw_sources[n],0,sizeof(next.draw_sources[n]));
            }
            next.keeper.event_count=(uint16_t)(prefix+next.keeper.event_count);out=next;
        }
    }
    return out;
}
static powergoal_keeper_state6_result team_keeper_fullfield_result(
    uint8_t display_ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint32_t context)
{
    memcpy(display_ram,ram,sizeof(ram));
    uint8_t *a=display_ram+actor-0x400000u;
    w16(a+0x4c,0);w16(a+0x4e,0);
    team_actor *h=team_actor_at(actor);
    powergoal_keeper_state6_state live=h?h->keeper_state6:(powergoal_keeper_state6_state){0};
    return team_keeper_original_tick(display_ram,actor,context,&live);
}
static void team_keeper_fullfield_pose(team_actor *h,uint32_t context)
{
    powergoal_keeper_state6_result family=team_keeper_fullfield_result(team_pose_ram,h->address,context);
    powergoal_keeper_result display=family.keeper;
    for(unsigned i=0;i<display.event_count;i++){
        powergoal_keeper_event e=display.events[i];
        if(e.kind==POWERGOAL_KEEPER_RENDER_STATE && e.id==i+1u && e.id<display.event_count){
            /*Full-field presentation uses the actual body-request world
             *anchor. The original sprite projection stays cached in RAM.*/
            h->x=e.p1;h->y=e.p2;h->z=e.p3;
        }
        if(e.kind==POWERGOAL_KEEPER_RENDER && e.p1 &&
           (!family.draw_sources[i].actor || family.draw_sources[i].actor==h->address)){
            h->graphic=e.id;h->word=e.p1;
        }
    }
}
static void team_keeper_step(team_actor *h,unsigned side)
{
    if(h->task_stopped)return;
    if(h->goal_pending || h->goal_active){
        if(team_goal_actor_step(h) || external_entry)return;
    }
    uint8_t *a=ram+h->address-0x400000u;
    h->phase=4;h->x=r16(a+6);h->y=r16(a+8);h->z=r16(a+10);h->overlay=-1;h->shadow=-1;
    (void)team_cache_projection(h,h->x,h->y,h->z,1);
    if(!(ram[0xf7b5]&0x40u))w16(a+0x5c,r16(a+0x5e));
    uint32_t context=side?0x40bf3cu:0x40a73cu;
    if((uint16_t)(r16(a+0x4c)+0xe0u)>=0x1c0u ||
       (uint16_t)(r16(a+0x4e)+0x70u)>=0x170u)
        team_keeper_fullfield_pose(h,context);
    powergoal_keeper_state6_result family=team_keeper_original_tick(ram,h->address,context,&h->keeper_state6);
    powergoal_keeper_result result=family.keeper;
    for(unsigned i=0;i<result.event_count;i++){
        powergoal_keeper_event e=result.events[i];
        if(e.kind==POWERGOAL_KEEPER_SOUND)sound_request(e.id);
        else if(e.kind==POWERGOAL_KEEPER_SOUND_STOP)(void)powergoal_sound_stop(&sound,program,0x100000,e.id);
        else if(e.kind==POWERGOAL_KEEPER_TASK_STOP || e.kind==POWERGOAL_KEEPER_TASK_RESUME){
            int stopped=e.kind==POWERGOAL_KEEPER_TASK_STOP;
            if(e.id==0x1f)ball_task_stopped=stopped;
            else for(unsigned n=0;n<TEAM_ACTORS;n++)if(r16(ram+roster[n].address-0x400000u+0x22)==e.id)
                roster[n].task_stopped=(uint8_t)stopped;
        }else if(e.kind==POWERGOAL_KEEPER_STATE6_CALLBACK && e.p1){
            team_actor *target=team_actor_at(e.address);
            if(!target || !target->callback_entry){team_stop(target,0xb8a,3);return;}
            if(target->callback_entry==0x168d6u)(void)team_begin_reaction(e.address);
            else team_goal_queue(target);
        }
        else if(e.kind==POWERGOAL_KEEPER_GROUND_SHADOW){
            h->shadow=e.id;h->shadow_x=e.p1;h->shadow_y=e.p2;
        }
        else if(e.kind==POWERGOAL_KEEPER_RENDER_STATE){
            if(e.id!=i+1u || e.id>=result.event_count ||
               result.events[e.id].kind!=POWERGOAL_KEEPER_RENDER || !result.events[e.id].p1){
                team_stop(h,e.address,3);return;
            }
            h->x=e.p1;h->y=e.p2;h->z=e.p3;
        }
        else if(e.kind==POWERGOAL_KEEPER_RENDER){
            powergoal_keeper_state6_draw_source source=family.draw_sources[i];
            team_actor *draw=source.actor?team_actor_at(source.actor):h;
            if(!draw){team_stop(h,0x21380,3);return;}
            if(source.actor && source.actor!=h->address){
                draw->graphic=e.id;draw->word=e.p1;draw->x=source.x;draw->y=source.y;draw->z=source.height;
                draw->overlay=-1;draw->shadow=-1;
            }else if(!e.p1){draw->overlay=e.id;draw->overlay_word=0;draw->overlay_dx=draw->overlay_dy=0;}
            else{draw->graphic=e.id;draw->word=e.p1;}
        }
    }
    if(result.external_entry)team_stop(h,result.external_entry,3);
}
static void team_contact_events(powergoal_contact_result result)
{
    contacts+=result.contact_count;
    for(unsigned i=0;i<result.event_count;i++){
        powergoal_contact_event e=result.events[i];
        if(e.kind==POWERGOAL_CONTACT_SOUND)sound_request(e.id);
        else if(e.kind==POWERGOAL_CONTACT_CALLBACK){
            if(e.actor_address==0x413ac8u){
                /*2ac62 B8A consumes task24's real registration. The
                 *contact body then writes24/26 and flags; its callback
                 *executes only at the later official slot this update.*/
                if(team_goal_official.callback_entry){
                    team_goal_official.goal_pending=team_goal_official.callback_entry;
                    team_goal_official.callback_entry=0;
                    team_official_callbacks++;team_official_accepted++;
                }
                continue;
            }
            team_actor *h=team_begin_reaction(e.actor_address);
            if(!h){team_stop(0,0x2ac0e,2);return;}
        }
    }
    if(result.fault_entry)team_stop(team_actor_at(result.contacted_actor),result.fault_entry,2);
}
/* Original ball-task tail2a72c..2a7a8. These are goal relations from the
 * current restart/flight/owner anchor, separate from actor-distance rankings.
 * Offensive AI reads them at2fe88; stale zero distances change decisions. */
static void team_ball_goal_relations(void)
{
    uint8_t *b=ram+BALL_OFFSET;uint16_t x,y,state=r16(ram+0x10090);
    if(state==3u){x=r16(ram+0x1014c);y=r16(ram+0x1014e);}
    else if(state==4u || state==5u){x=r16(ram+0x106e6);y=r16(ram+0x106e8);}
    else if(!(r16(ram+0x11b88)&0x8000u)){x=r16(ram+0x11b84);y=r16(ram+0x11b86);}
    else{
        const uint8_t *anchor=(b[0]&128u)?ram+r32(ram+0x11b8a)-0x400000u:b;
        x=r16(anchor+6);y=r16(anchor+8);
    }
    powergoal_polar p=powergoal_distance_direction((uint16_t)(0xe400u-x),(uint16_t)(0x1000u-y),program+0x2bcc2,q15);
    w16(b+0x84,p.angle);w16(b+0x86,p.distance);
    p=powergoal_distance_direction((uint16_t)(0x1c00u-x),(uint16_t)(0x1000u-y),program+0x2bcc2,q15);
    w16(b+0x88,p.angle);w16(b+0x8a,p.distance);
}
static void team_ball_step(void)
{
    if(ball_task_stopped)return;
    (void)powergoal_tick_ball_core(ram,q14);
    relations(); /*Original2a4ec, before contacts at2a4fc. */
    if(!r16(ram+0x10090)){
        if(ram[BALL_OFFSET]&1u){team_stop(0,0x2aa74,2);return;}
        powergoal_contact_result contact=powergoal_contact_fielder_ball(ram,0,q14);
        team_contact_events(contact);if(external_entry)return;
        if(!contact.original_result){
            /*Only an actual task24 registration accepts B8A. Its queued
             *callback sees the contact writes at the later official slot.*/
            uint8_t carry=team_goal_official.callback_entry?0u:1u;
            contact=powergoal_contact_object_413ac8(ram,carry,program+0x2bcc2,q15,q14);
            team_contact_events(contact);if(external_entry)return;
        }
    }
    if(!r16(ram+0xfc4a)){
        powergoal_field_events e=powergoal_field_boundaries(ram,net_depth);
        for(unsigned i=0;i<e.count;i++)if(e.events[i].kind==POWERGOAL_FIELD_SOUND)sound_request(e.events[i].id);
        if(e.match_request==2){
            powergoal_goal_award award=powergoal_begin_goal_award(ram);
            own_goal=award.own_goal;outcome=1;outcome_ticks=0;
            goal_begin(&award);team_goals_started++;team_last_goal_tick=tick+1;
            team_goal_scorer=award.actor_address;
            team_camera_begin();
        }else if(e.match_request==4)team_restart_begin();
    }
    if(!external_entry)team_ball_goal_relations();
}
static void team_sync_selected(void)
{
    team_actor *h=team_actor_at(team_selected_actor());
    if(!h){receiving=0;graphic_id=render_x=render_y=0;memset(&player,0,sizeof(player));}
    else{graphic_id=h->graphic;render_x=h->x;render_y=h->y;player=h->control;receiving=h->receiving;}
    h=&roster[21];keeper_graphic=h->graphic;keeper_word=h->word;keeper_overlay=h->overlay;
    keeper_render_x=h->x;keeper_render_y=h->y;keeper_render_z=h->z;
}
static void team_step(void)
{
    team_restart_indicator_count=0;
    team_frame_begin();
    team_camera_tick();if(external_entry)goto finish;
    for(unsigned side=0;side<2u;side++){
        powergoal_selection_tick(ram,side?0x413a48u:0x4139c8u,program,q15);
        uint32_t selected=team_selected_actor();
        if(selected!=team_last_selected){team_selection_changes++;team_last_selected=selected;}
        for(unsigned i=0;i<10u;i++){
            team_fielder_step(&roster[side*11u+i]);if(external_entry)goto finish;
        }
        team_keeper_step(&roster[side*11u+10u],side);if(external_entry)goto finish;
    }
    team_ball_step();
    if(!external_entry)team_restart_tasks();
finish:
    team_sync_selected();
}
static void team_reset(void)
{
    memset(roster,0,sizeof(roster));memset(&team_kickoff,0,sizeof(team_kickoff));
    team_external_actor=team_selection_changes=team_last_selected=0;
    team_kickoff_active=team_kickoffs_completed=0;
    memset(&team_restart_match,0,sizeof(team_restart_match));
    memset(team_restart_workers,0,sizeof(team_restart_workers));
    memset(team_restart_worker_wait,0,sizeof(team_restart_worker_wait));
    memset(team_restart_worker_active,0,sizeof(team_restart_worker_active));
    memset(team_restart_indicators,0,sizeof(team_restart_indicators));
    team_restart_active=0;team_restart_wait=0;team_restart_indicator_count=0;
    memset(&team_foul,0,sizeof(team_foul));team_foul_active=0;team_foul_wait=0;team_fouls_started=0;
    team_restarts_started=team_corners_completed=team_last_out_tick=0;
    team_official_callbacks=team_official_accepted=team_restart_callbacks=0;
    team_goal_reset();
    team_camera_reset();
    /*Explicit new scenario, not restoration of the capture's coroutine stacks.
     * Keep all original actor statistics, teams, camera coefficients and A6
     * keeper contexts, but clear pending actions and controller ownership. */
    w16(ram+0x10090,1);w16(ram+0x10126,0);w16(ram+0x1015d,0);
    w16(ram+0x139ca,0);w16(ram+0x13a4a,0);w16(ram+0xfc48,2);w16(ram+0xfc4a,0);
    ram[0x139de]=1;ram[0x13a5e]=0;ram[0x11b9e]=255;
    ram[0x106ea]=ram[0x106eb]=0;
    for(unsigned i=0;i<4;i++){
        uint8_t *c=ram+0x13c48+i*128u;w32(c,UINT32_MAX);w16(c+4,(uint16_t)i);
        w16(c+6,0xffff);w32(c+8,0);w16(c+0x2c,0xffff);
    }
    memset(ram+BALL_OFFSET,0,256);w16(ram+BALL_OFFSET+8,4096);
    for(unsigned i=0;i<TEAM_ACTORS;i++){
        team_actor *h=&roster[i];h->address=0x4123c8u+i*256u;
        uint8_t *a=ram+h->address-0x400000u;
        a[1]&=0x21u;w16(a+0x3c,0);w16(a+0x3e,0);w16(a+0x2c,0);
        memset(a+0x90,0,16);w16(a+0xa4,0);a[0xfd]=0;
        w16(a+0x6e,0xffff);w32(a+0x6a,0);w16(a+0x78,0xffff);w16(a+0x80,0xffff);
        if(!team_reset_actor(h))return;
        powergoal_match_point p=powergoal_match_formation_position(ram,h->address,program,0,0);
        w16(a+6,p.x);w16(a+8,p.y);w16(a+10,0);w16(a+0x58,0);
        h->graphic=r16(program+0x15500+4);h->word=r16(a+0x20);
        h->x=p.x;h->y=p.y;h->z=0;h->overlay=-1;h->shadow=-1;
        (void)team_cache_projection(h,p.x,p.y,0,(i%11u)==10u);
        if((i%11u)==10u){
            w32(a+0xde,0x1bf86);w16(a+0xe2,1);w16(a+0xe4,1);h->phase=4;
            h->callback_entry=0x1bedc;
        }
    }
    /*2d662 claims the kickoff before its caller writes formation coordinates;
     * the scenario places that already-owned ball at its original center. */
    w16(ram+BALL_OFFSET+6,0);w16(ram+BALL_OFFSET+8,4096);
    w16(ram+0x12ec8+0x3c,1);w16(ram+0x12ec8+0x3e,14);
    powergoal_match_result reaction=powergoal_match_dispatch_reaction(ram,0x412ec8,program);
    if(reaction.external_entry!=0x106beu){team_stop(&roster[11],reaction.external_entry,6);return;}
    (void)powergoal_match_kickoff_register(ram,0x412ec8);
    powergoal_match_kickoff_begin(&team_kickoff,ram,0x412ec8);team_kickoff_active=1;roster[11].phase=3;
    /*The explicit kickoff fixture invokes its registered10748 callback.
     * The first actual kickoff interval registers168d6 again. */
    roster[11].callback_entry=0;
    relations();team_ball_goal_relations();
    /*Before the first update show the pending original normal draw at LOD2
     * and the current ball-facing direction, without advancing either keeper. */
    team_keeper_fullfield_pose(&roster[10],0x40a73cu);
    team_keeper_fullfield_pose(&roster[21],0x40bf3cu);
    flow_reset();
    powergoal_sound_init(&sound);
    sound.guard_408110=ram[0x8110];sound.mode_41011d=ram[0x1011d];
    sound.flags_40f7aa=ram[0xf7aa];sound.guard_40e7cc=ram[0xe7cc];
    team_sync_selected();
}
void powergoal_demo_team_snapshot(int32_t out[404])
{
    memset(out,0,404u*sizeof(*out));out[0]=mode==4;out[4]=-1;
    if(mode!=4)return;
    uint32_t selected=team_selected_actor();team_actor *selected_slot=team_actor_at(selected);
    out[1]=(int32_t)team_kickoff_active;out[2]=(int32_t)team_kickoffs_completed;
    out[3]=(int32_t)selected;out[4]=selected_slot?(int32_t)(selected_slot-roster):-1;
    out[5]=(int32_t)team_external_actor;out[6]=(int32_t)team_selection_changes;out[7]=TEAM_ACTORS;
    for(unsigned i=0;i<TEAM_ACTORS;i++){
        team_actor *h=&roster[i];const uint8_t *a=ram+h->address-0x400000u;int32_t *row=out+8+i*18u;
        row[0]=(int32_t)h->address;row[1]=a[0]&1u;row[2]=r16(a+0x24);row[3]=h->graphic;row[4]=h->word;
        row[5]=signed_word(r16(a+6));row[6]=signed_word(r16(a+8));row[7]=signed_word(r16(a+10));
        row[8]=signed_word(h->x);row[9]=signed_word(h->y);row[10]=signed_word(h->z);
        row[11]=h->overlay;row[12]=h->overlay_word;row[13]=h->overlay_dx;row[14]=h->overlay_dy;
        row[15]=h->phase;row[16]=signed_word(r16(a+0x6e));row[17]=(a[1]&128u)!=0;
    }
}

/* Header20 and up to four workers' twelve separate world-space indicator
 * requests. These are ground-plane images, never attached body overlays. */
void powergoal_demo_restart_snapshot(int32_t out[212])
{
    memset(out,0,212u*sizeof(*out));if(mode!=4)return;
    team_actor *actor=team_actor_at(r32(ram+0x106d8));
    unsigned active=0,workers=0,pending=0;
    for(unsigned i=0;i<TEAM_ACTORS;i++){
        active+=roster[i].corner_active;pending+=roster[i].restart_pending;
        if(roster[i].corner_active && (!actor || !actor->corner_active))actor=&roster[i];
    }
    for(unsigned i=0;i<TEAM_RESTART_WORKERS;i++)workers+=team_restart_worker_active[i];
    out[0]=team_restart_active || team_foul_active || active || workers || pending;out[1]=team_restart_active || team_foul_active;
    out[2]=(int32_t)(team_foul_active?team_foul.entry:team_restart_match.entry);out[3]=team_foul_active?team_foul_wait:team_restart_wait;
    if(actor){out[4]=(int32_t)actor->address;out[5]=(int32_t)actor->corner.entry;out[6]=actor->corner_wait;}
    out[7]=(int32_t)team_restarts_started;out[8]=(int32_t)team_corners_completed;
    out[9]=r16(ram+0x106d6);out[10]=(int32_t)team_last_out_tick;
    out[11]=(int32_t)team_official_callbacks;out[12]=(int32_t)team_official_accepted;
    out[13]=(int32_t)team_restart_callbacks;out[14]=(int32_t)workers;out[15]=(int32_t)team_restart_indicator_count;
    out[16]=ram[0x1079d];out[17]=r16(ram+0x10794);out[18]=r16(ram+0x10778);out[19]=(int32_t)pending;
    for(unsigned i=0;i<team_restart_indicator_count;i++){
        powergoal_match_event e=team_restart_indicators[i];int32_t *row=out+20+i*4u;
        row[0]=e.id;row[1]=(int32_t)e.arg0;row[2]=signed_word((uint16_t)(e.arg1>>16));row[3]=signed_word((uint16_t)e.arg1);
    }
}

/* A ground shadow can coexist with a held-ball overlay during a dive catch.
 * Keep its original worldXY in a separate render channel. Every supported
 *177fa/keeper request has render word0 and ground height0. The first triple
 * belongs to the isolated keeper; the following22 triples to the roster. */
void powergoal_demo_shadow_snapshot(int32_t out[69])
{
    memset(out,0,69u*sizeof(*out));
    for(unsigned i=0;i<23;i++)out[i*3]=-1;
    out[0]=keeper_shadow;out[1]=signed_word(keeper_shadow_x);out[2]=signed_word(keeper_shadow_y);
    if(mode!=4)return;
    for(unsigned i=0;i<TEAM_ACTORS;i++){
        team_actor *h=&roster[i];out[3+i*3]=h->shadow;
        out[4+i*3]=signed_word(h->shadow_x);out[5+i*3]=signed_word(h->shadow_y);
    }
}
