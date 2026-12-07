local geometry<const> = require('game/geometry')
local state<const> = require('actors/goalkeeper/states')
-- 135c6/135e4/13624: the keeper carries two 16.16 registers even
-- though the other actors read only the published integer halves.
local move<const> = function(goalkeeper,velocity_x,velocity_y)
	goalkeeper.fx,goalkeeper.fy=goalkeeper.fx+velocity_x,goalkeeper.fy+velocity_y;goalkeeper.x,goalkeeper.y=goalkeeper.fx//65536,goalkeeper.fy//65536
end
local inside<const> = function(goalkeeper)
	local x<const> = math.abs(goalkeeper.x)
	return x>=0x1280 and x<0x1980 and goalkeeper.y>=0x600 and goalkeeper.y<0x1500
end
local clamp<const> = function(goalkeeper)
	goalkeeper.x=math.max(0x1280,math.min(0x1980,math.abs(goalkeeper.x)))*(goalkeeper.x<0 and -1 or 1)
	goalkeeper.y=math.max(0x600,math.min(0x1500,goalkeeper.y))
	goalkeeper.fx=(goalkeeper.x<<16)|(goalkeeper.fx&65535);goalkeeper.fy=(goalkeeper.y<<16)|(goalkeeper.fy&65535)
end
local run_to_mark<const> = function(goalkeeper,x,y,speed)
	if not geometry.approach_mark(goalkeeper,x,y,speed) then return false end
	goalkeeper.gait=goalkeeper.gait+8
	goalkeeper.movement=state.movement.running
	return true
end
local face_restart<const> = function(goalkeeper,heading)
	local facing<const> = geometry.turn_toward(goalkeeper.facing,heading)
	if facing==goalkeeper.facing then goalkeeper.facing=heading;return false end
	goalkeeper.facing=facing
	goalkeeper.x,goalkeeper.y=goalkeeper.fx//65536,goalkeeper.fy//65536
	goalkeeper.movement=state.movement.ready
	return true
end
return {run_to_mark=run_to_mark,face_restart=face_restart,step=move,in_penalty_area=inside,stay_in_penalty_area=clamp}
