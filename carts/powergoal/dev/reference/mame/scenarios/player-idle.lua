local plan=dofile("mame/scenarios/player-right.lua")
plan.name="Italy-Iraq: same start, player1 remains idle"
local events={}
for _,event in ipairs(plan.events) do if event.control~="right" then events[#events+1]=event end end
plan.events=events
return plan
