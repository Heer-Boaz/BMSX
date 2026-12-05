local plan=dofile("mame/scenarios/enter-match-2.lua")
plan.name="Italy-Iraq: player1 right held90frames"
plan.end_frame=3230
plan.save_frame=3228
plan.capture_ranges={{first=3070,last=3220,step=1}}
local events={}
for _,event in ipairs(plan.events) do if event.frame<=plan.end_frame then events[#events+1]=event end end
plan.events=events
return plan
