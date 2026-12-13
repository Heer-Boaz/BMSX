/* Original16142 action suspended inside one of the three defensive30336
 * calls. The core owns body/contact/foul writes. This adapter schedules
 * callbacks, preserves caller returns, and displays the actual image request.
 * It is not an unrestricted original CPU/scheduler emulation. */
static void team_near_events(team_actor *h,powergoal_near_action_events result)
{
    uint8_t *a=ram+h->address-0x400000u;
    for(unsigned n=0;n<result.event_count && !external_entry;n++){
        powergoal_near_action_event e=result.events[n];
        if(e.kind==POWERGOAL_NEAR_CALLBACK){
            team_actor *target=team_actor_at(e.actor);
            if(!target){team_stop(h,0xb8a,6);return;}
            /*B8A only replaces an actually registered callback. It does
             *not recursively run the recipient from this actor's slot.*/
            if(target->callback_entry){
                if(target->callback_entry!=0x168d6u){team_stop(target,target->callback_entry,6);return;}
                (void)team_begin_reaction(e.actor);
            }
        }else if(e.kind==POWERGOAL_NEAR_MATCH_WAKE){
            if(e.id!=0x21u){team_stop(h,0xaee,6);return;}
            /*5514 has already committed matchstate3. The later task21
             *slot runs the real557c dispatch. Its not-yet-recovered CDF0
             *foul controller remains an explicit boundary if reached.*/
            powergoal_restart_match_begin(&team_restart_match);
            team_restart_active=1;team_restart_wait=0;
        }else if(e.kind==POWERGOAL_NEAR_SOUND)sound_request(e.id);
        else if(e.kind==POWERGOAL_NEAR_RENDER){
            uint16_t x=result.player.render_x,y=result.player.render_y;
            if(result.render_helper==0x17188u){
                team_projection p=team_project(x,y,0);
                /*171ca/171e0 write4c/4e/50 on both clip outcomes;
                 *54/52 update only on the visible path. As elsewhere,
                 *4730's scale word is a documented display abstraction.
                 *The full-field display opens only the read-only clip.*/
                (void)team_cache_projection(h,x,y,0,0);
                powergoal_ai_high_ball_image_result image=powergoal_near_action_images(
                    a,program,result.player.pose_offset,2,p.scale,0,0);
                if(image.external_entry){team_stop(h,image.external_entry,6);return;}
                if(image.body_visible){h->graphic=image.body_graphic_id;h->word=image.body_render_word;}
                h->x=x;h->y=y;h->z=0;h->overlay=-1;h->shadow=-1;
            }else if(result.render_helper==0x179d0u){
                team_table_render(h,result.player.render_table,result.player.pose_offset,
                    result.player.render_facing,x,y,0);
            }else{team_stop(h,result.render_helper,6);return;}
        }
    }
}
static int team_near_step(team_actor *h)
{
    h->phase=15;
    powergoal_near_action_events r=powergoal_near_action_tick(
        ram,h->address,&h->near_action,program,q14,q15);
    h->live_d6=(uint16_t)h->near_action.d6;h->live_d6_known=1;
    team_near_events(h,r);
    if(external_entry)return 1;
    if(r.player.external_entry){team_stop(h,r.player.external_entry,6);return 1;}
    if(r.yielded)return 1;
    if(!r.finished){team_stop(h,r.continuation,6);return 1;}
    h->near_active=0;
    if(r.continuation==0x14ba8u){(void)team_reset_actor(h);return 0;}
    if(r.continuation!=0x1619cu ||
       (h->near_return_pc!=0x313c8u && h->near_return_pc!=0x31496u && h->near_return_pc!=0x31644u)){
        team_stop(h,r.continuation,6);return 1;
    }
    /*1619c RTS ->3035e MOVEQ0,D0 ->30360 RTS ->the saved return.
     *Its BNE is not taken, then RTS returns to the defensive outer loop.
     *None of these instructions writes RAM, resets choices or adds a wait.
     *The caller continues its AI work in this SAME actor update.*/
    return 0;
}
/* Read-only native coroutine adapter. D7.known_mask explicitly records
 * unknown high bits; inactive data is historical, not a live CPU context. */
int powergoal_demo_near_context(uint32_t actor,uint32_t out[16])
{
    memset(out,0,16u*sizeof(*out));if(mode!=4)return 0;
    team_actor *h=team_actor_at(actor);if(!h)return 0;
    const powergoal_near_action_state *s=&h->near_action;
    out[0]=h->address;out[1]=h->near_active;out[2]=s->entry;out[3]=s->continuation;
    out[4]=s->sequence;out[5]=s->counts;out[6]=s->d6;out[7]=s->d7;out[8]=s->d7_known_mask;
    out[9]=h->near_return_pc?0x3035eu:0;out[10]=h->near_return_pc;out[11]=s->finished;
    out[12]=h->live_d6;out[13]=h->live_d6_known;out[14]=h->callback_entry;out[15]=h->phase;
    return 1;
}
