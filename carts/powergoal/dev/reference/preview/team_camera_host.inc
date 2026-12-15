/* Original task8, task6 and task36 in their measured relative slots.
 * This scenario resumes the camera saved in its original starting RAM when
 * the first goal is awarded. Before then its capture camera remains fixed.
 * The full-field browser display is independent of these game coordinates. */
static powergoal_camera_follow_state team_camera_follow;
static powergoal_camera_projection_state team_camera_projection;
static powergoal_camera_settle_state team_camera_settle;
static uint8_t team_camera_active,team_camera_settle_active;
static uint32_t team_camera_updates,team_camera_started_tick;
static uint32_t team_camera_background_requests,team_camera_strip_requests;
static uint32_t team_camera_settle_starts,team_camera_settle_completions;

static void team_camera_reset(void)
{
    memset(&team_camera_follow,0,sizeof(team_camera_follow));
    memset(&team_camera_projection,0,sizeof(team_camera_projection));
    memset(&team_camera_settle,0,sizeof(team_camera_settle));
    team_camera_active=team_camera_settle_active=0;
    team_camera_updates=team_camera_started_tick=0;
    team_camera_background_requests=team_camera_strip_requests=0;
    team_camera_settle_starts=team_camera_settle_completions=0;
}
static void team_camera_begin(void)
{
    if(team_camera_active)return;
    if(!powergoal_camera_import(ram,&team_camera_follow,&team_camera_projection)){
        team_stop(0,0x6dfc,5);return;
    }
    team_camera_active=1;team_camera_started_tick=tick+1;
}
static void team_camera_events(powergoal_camera_result r)
{
    for(unsigned i=0;i<r.event_count;i++){
        powergoal_camera_event e=r.events[i];
        if(e.kind==POWERGOAL_CAMERA_SOUND)sound_request(e.value);
        else if(e.kind==POWERGOAL_CAMERA_SOUND_STOP)
            (void)powergoal_sound_stop(&sound,program,0x100000,e.value);
        else if(e.kind==POWERGOAL_CAMERA_TILE_STRIP)team_camera_strip_requests++;
        else if(e.kind==POWERGOAL_CAMERA_BACKGROUND){
            team_camera_background_requests++;
            /*Its real state/audio prefix runs now. The remaining backdrop
             *tile rendering has no camera feedback and is an explicit
             *presentation boundary of the full-field browser view. */
            team_camera_events(powergoal_camera_background_sound(ram,program));
        }
    }
}
static void team_camera_tick(void)
{
    if(!team_camera_active)return;
    team_camera_events(powergoal_camera_follow_tick(ram,&team_camera_follow,program));
    team_camera_events(powergoal_camera_projection_tick(ram,&team_camera_projection,program,video+0x220000));
    team_camera_updates++;
}
static void team_camera_settle_begin(void)
{
    powergoal_camera_settle_begin(&team_camera_settle);
    team_camera_settle_active=1;team_camera_settle_starts++;
}
static void team_camera_settle_tick(void)
{
    if(!team_camera_settle_active)return;
    powergoal_camera_result r=powergoal_camera_settle_tick(ram,&team_camera_settle);
    team_camera_events(r);
    if(r.finished){team_camera_settle_active=0;team_camera_settle_completions++;}
}
void powergoal_demo_camera_snapshot(int32_t out[32])
{
    memset(out,0,32u*sizeof(*out));if(mode!=4)return;
    out[0]=team_camera_active;out[1]=(int32_t)team_camera_started_tick;
    out[2]=(int32_t)team_camera_updates;out[3]=(int32_t)team_camera_follow.actor;
    out[4]=(int32_t)team_camera_follow.context;
    out[5]=signed_word(r16(ram+0x8144));out[6]=signed_word(r16(ram+0x813c));
    out[7]=r16(ram+0xfc2a);out[8]=r16(ram+0xfc2c);
    out[9]=r16(ram+0x10138);out[10]=r16(ram+0x1013a);
    out[11]=ram[0x1013e];out[12]=(int32_t)r32(ram+0x1012a);
    out[13]=team_camera_settle_active;out[14]=team_camera_settle.remaining;
    out[15]=(int32_t)team_camera_settle_starts;out[16]=(int32_t)team_camera_settle_completions;
    out[17]=(int32_t)team_camera_background_requests;out[18]=(int32_t)team_camera_strip_requests;
    out[19]=r16(ram+0xfc48);out[20]=team_camera_projection.refresh;
    out[21]=ram[0x1033e];out[22]=team_camera_projection.y;out[23]=team_camera_projection.angle;
    out[24]=team_camera_projection.focal;out[25]=team_camera_projection.height;
    out[26]=signed_word(r16(ram+0xfc4c));out[27]=signed_word(r16(ram+0xfc4e));
    out[28]=r16(ram+0xfc2e);
}
