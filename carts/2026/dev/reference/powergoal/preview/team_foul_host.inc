/* Native task21 adapter for original CDF0. The independent actor roster,
 * announcement and result tasks advance at their own established slots.
 * Unknown match-task registers retain masks; no physical A7 is invented. */
static void team_foul_begin(void)
{
    /*557C has executed MOVE.W [410090],D0 before its table JMP. Only
     *that low word is known; no former task/actor register is borrowed.*/
    powergoal_foul_registers incoming={0};
    incoming.d[0]=r16(ram+0x10090);incoming.d_known[0]=0xffffu;
    powergoal_foul_begin(&team_foul,&incoming);team_foul_active=1;team_foul_wait=0;
    team_fouls_started++;
}
static void team_foul_events(powergoal_match_result result)
{
    for(unsigned n=0;n<result.count && !external_entry;n++){
        powergoal_match_event e=result.events[n];
        if(e.kind==POWERGOAL_MATCH_CALLBACK && e.id==0x2cu){
            if(e.arg1){
                if(!team_goal_result_active[1] || !powergoal_goal_result_signal(&team_goal_result[1])){
                    team_stop(0,0xb8a,4);return;
                }
                team_goal_result_wait[1]=0;team_goal_result_callbacks++;
            }
        }else{
            powergoal_match_result one={0};one.count=1;one.events[0]=e;
            if((e.kind==POWERGOAL_MATCH_CALLBACK && e.id==0x24u) ||
               (e.kind==POWERGOAL_MATCH_TASK_WAKE && e.id==0x2cu) ||
               (e.kind==POWERGOAL_MATCH_TASK_RESTART && e.id==0x36u)){
                team_goal_events(0,one);
            }else if(e.kind==POWERGOAL_MATCH_TASK_EXIT){
                /*The actual B18 exit is reflected by result.finished.*/
            }else if(e.kind==POWERGOAL_MATCH_SOUND || e.kind==POWERGOAL_MATCH_SOUND_STOP ||
                     e.kind==POWERGOAL_MATCH_CALLBACK ||
                     (e.kind==POWERGOAL_MATCH_TASK_RESTART && e.id==0x25u)){
                team_restart_events(0,one);
            }else{
                team_stop(0,e.entry,4);return;
            }
        }
    }
}
static void team_foul_step(void)
{
    if(!team_foul_active || !wait_ready(&team_foul_wait))return;
    uint64_t callbacks=team_goal_callback_mask()|team_goal_result_callback_mask();
    powergoal_match_result r=powergoal_foul_tick(ram,&team_foul,program,callbacks);
    team_foul_events(r);team_foul_wait=r.wait_ticks;
    if(external_entry)return;
    if(r.fault_entry || r.external_entry){team_stop(0,r.fault_entry?r.fault_entry:r.external_entry,4);return;}
    if(r.finished)team_foul_active=0;
}
/* Read-only native task21 context. Header9, D8/A7, known masksD8/A7,
 * then64 top-first original stack bytes as16 big-endian LONGs. Word55 is
 * the host start count;56..63 are zero. No source claims physical A7. */
int powergoal_demo_foul_context(uint32_t out[64])
{
    memset(out,0,64u*sizeof(*out));if(mode!=4)return 0;
    out[0]=1;out[1]=team_foul_active;out[2]=team_foul.entry;out[3]=team_foul_wait;
    out[4]=team_foul.wait_ticks;out[5]=team_foul.stack_used;out[6]=team_foul.selected_count;
    out[7]=team_foul.finished;out[8]=team_foul.external_call;
    for(unsigned i=0;i<8;i++){out[9+i]=team_foul.regs.d[i];out[24+i]=team_foul.regs.d_known[i];}
    for(unsigned i=0;i<7;i++){out[17+i]=team_foul.regs.a[i];out[32+i]=team_foul.regs.a_known[i];}
    for(unsigned i=0;i<16;i++)out[39+i]=r32(team_foul.stack+i*4u);
    out[55]=team_fouls_started;return 1;
}
