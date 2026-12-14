local clock<const> = require('cartlib/clock')
local net<const> = require('game/goal_net')
local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local goal_camera<const> = require('video/goal_camera')
local relations<const> = require('game/relations')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')

local ready<const> = function(match,footballer,pending)
	footballer.moving=false;footballer.stride=0;footballer.overlay=0
	local heading<const>,distance<const> = geo.polar(match.ball.x//65536-footballer.x,match.ball.y//65536-footballer.y)
	if pending and not footballer.control then
		-- 2e346 -> 2e712: a CPU field task already waiting at the
		-- whistle faces the nearest octant, NOT the joystick's 8-way step.
		relations.scan(match,footballer,footballer.x,footballer.y)
		footballer.target=(heading+16)&0xe0;footballer:turn_toward(footballer.target);footballer.last_face=footballer.facing
		footballer.idle=0;if distance<=0x400 then footballer:set_ready_stance() end
	else footballer.target=heading;footballer:turn_toward(heading);footballer:set_ready_stance() end
	footballer:publish_pose()
end

-- Original tasks 1f (camera), 09..1e (players), 22 (ball), then
-- the goal controller. The scorer gets the first turn immediately.
local advance<const> = function(match)
	local celebration<const>,ball<const>,owner<const> = match.restart,match.ball,match.owner
	goal_camera.before_field(match)
	touchline.advance(match)
	goal_line.advance(match)
	local pending<const> = match:has_tag('goal_pending')
	local busy=false
	for index=1,22 do
		local footballer<const> = match.players[index]
		local part<const> = footballer.celebration
		if footballer.sent_off then goto next_slot end
		if footballer.is_goalkeeper then
			footballer.state_machines:update_clock(clock.gameplay)
			if footballer:has_tag('finishing_action') then footballer:publish_pose() end
			if footballer==owner then busy=footballer:has_tag('taking_goal_kick') end
			if part and part.role then footballer.state_machines:dispatch('perform') end
		elseif footballer.assignment then
			footballer:advance_assignment(match)
			if footballer==owner then busy=footballer.assignment~=nil end
		elseif part and part.role then
			if footballer:resume_action(match) then footballer:publish_pose()
			else footballer.state_machines:dispatch('perform') end
		elseif part and part.director.active_frame_work then
			part.director:update()
		else
			local moving<const> = footballer:resume_action(match)
			if footballer==owner then busy=moving end
			if moving then footballer:publish_pose() elseif not (pending and footballer==owner and match:has_tag('scorer_released')) then ready(match,footballer,pending) end
		end
		camera.publish_actor(match,footballer)
		::next_slot::
	end
	goal_camera.after_field(match)
	if not celebration.pan then
		ball.parked=false
		if not celebration.spotted then ball:advance(match.tick+match.field_clock);net.advance(match.net,ball) end
	end
	if pending then celebration.scorer_busy=busy end
	match.state_machines:update_clock(clock.gameplay)
	match.tick=match.tick+1
	return true
end
return {advance=advance}
