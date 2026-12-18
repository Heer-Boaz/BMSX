local plan=dofile("mame/scenarios/enter-match-2.lua")
plan.name="Italy-Iraq: early player1 right input"
plan.end_frame=2630
plan.save_frame=2628
plan.capture_ranges={{first=2480,last=2620,step=1}}
local events={}
for _,event in ipairs(plan.events) do
    if event.frame<=plan.end_frame and event.control~="right" then events[#events+1]=event end
end
events[#events+1]={frame=2500,control="right",value=1}
events[#events+1]={frame=2590,control="right",value=0}
plan.events=events
return plan
