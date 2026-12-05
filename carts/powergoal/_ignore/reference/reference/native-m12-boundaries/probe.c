/* Read-only native-host observation. The included historical source is
 * unchanged. This exposes explicit coroutine slots, not original CPU state. */
#include "original-source/preview/native_demo.c"
void powergoal_m12_task_probe(uint32_t out[22*16])
{
    for(unsigned i=0;i<22;i++){
        team_actor *a=&roster[i];uint32_t *r=out+i*16;
        r[0]=a->address;r[1]=a->callback_entry;r[2]=a->phase;
        r[3]=a->receiving;r[4]=a->action_active;r[5]=a->action.entry;
        r[6]=a->aerial_active;r[7]=a->ground_active;r[8]=a->reaction_active;
        r[9]=a->contact_active;r[10]=a->high_ball_active;
        r[11]=a->high_ball.continuation;r[12]=a->corner_active;
        r[13]=a->corner.entry;r[14]=a->restart_pending;r[15]=a->dispatch;
    }
}
