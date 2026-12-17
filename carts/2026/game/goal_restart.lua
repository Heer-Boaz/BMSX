local clock<const> = require('cartlib/clock')
local camera<const> = require('video/camera')
local goal_camera<const> = require('video/goal_camera')
local controls<const> = require('game/controls')
local positioning<const> = require('actors/footballer/positioning')
local relations<const> = require('game/relations')
local regroup<const> = require('game/formation').regroup
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')

local ready<const> = function(match,footballer,pending)
	footballer.moving=false;footballer.stride=0;footballer.overlay=0
	local positioning_task<const> = footballer.positioning
	if positioning_task.current_id=='watch_ball' then
		positioning_task:update()
	elseif pending and not footballer.control then
		-- 2e346 -> 2e712 reads the last published bearing, before ball travel.
		footballer.idle,footballer.boost=0,0
		positioning.stand(footballer)
		footballer:animate(match)
	else
		positioning_task:transition_to('/watch_ball')
		positioning_task:update()
	end
	footballer:publish_pose()
end

-- Original tasks 1f (camera), 09..1e (players), 22 (ball), then
-- the goal controller. The scorer gets the first turn immediately.
local advance<const> = function(match)
	local celebration<const>,ball<const>,owner<const> = match.restart,match.ball,match.owner
	goal_camera.before_field(match)
	match.referee.state_machines:update_clock(clock.gameplay)
	touchline.advance(match)
	goal_line.advance(match)
	local pending<const> = match:has_tag('goal_pending')
	-- D754 keeps polling the ranked players as each returns to formation.
	controls.steer(match,match.keys,true)
	for index=1,22 do
		local footballer<const> = match.players[index]
		local part<const> = footballer.celebration
		if footballer.sent_off then goto next_slot end
		local running=false
		if footballer.is_goalkeeper then
			footballer.state_machines:update_clock(clock.gameplay)
			if footballer:has_tag('finishing_action') then footballer:publish_pose() end
			if part and part.role then footballer.state_machines:dispatch('perform') end
		elseif footballer.assignment then
			footballer.restart_director:update()
		elseif part and part.role then
			if footballer:resume_action() then footballer:publish_pose()
			else footballer.state_machines:dispatch('perform') end
		elseif part and part.director.active_frame_work then
			part.director:update()
			running=footballer.moving
			-- 174d0 -> 9d9e: the field task resumes before the next yield.
			if not part.director.active_frame_work then ready(match,footballer,pending) end
		else
			local recovering<const> = footballer.duel.active_frame_work
			local moving<const> = footballer:resume_action()
			if moving then
				footballer:publish_pose()
			elseif pending and (footballer.place==1 or footballer.place==2) then
				-- 13650: goal mode is nonzero, so task 08 keeps running.
				footballer.moving=false
				regroup(match,footballer)
				running=footballer.moving
				if not running then footballer:publish_pose() end
			elseif not (pending and footballer==owner and match:has_tag('scorer_released')) then
				ready(match,footballer,pending and not recovering)
			end
		end
		camera.publish_actor(match,footballer)
		-- C73E: only a visible field run advances the gait.
		if running then
			footballer:animate(match)
			footballer:publish_pose()
		end
		::next_slot::
	end
	-- 25554 suspends the ball task, including its 80D0 ranking pass.
	if not celebration.pan then
		relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true)
		ball.parked=false
		if not celebration.spotted then
			local tick<const> = match.tick+match.field_clock
			ball:advance(tick)
			match.net:advance(ball)
			ball:animate(match,tick)
		end
	end
	goal_camera.after_field(match)
	match.state_machines:update_clock(clock.gameplay)
end
return {advance=advance}
