local ball_flags<const> = require('rules/ball_flags')
local clock<const> = require('cartlib/clock')
local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local stands<const> = require('game/stands')
local actors<const> = require('game/goal_actors')
local net<const> = require('game/goal_net')
local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local relations<const> = require('game/relations')
local presentation<const> = require('game/goal_presentation')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')

-- 25554: the stopped ball record becomes the camera target. Task 7
-- publishes one of 64 Q16 steps AFTER the field tasks; it is not a kick.
local centre<const> = function(match)
	local celebration<const>,tracking<const>,ball<const> = match.restart,match.tracking,match.ball
	local index<const> = 65-celebration.back
	ball.x=((celebration.from_x+index*celebration.step_x)&0xffff0000)|(ball.x&65535)
	ball.y=((celebration.from_y+index*celebration.step_y)&0xffff0000)|(ball.y&65535)
	tracking.angle,tracking.focal=(celebration.from_angle+index*celebration.step_angle)//65536,(celebration.from_focal+index*celebration.step_focal)//65536
	celebration.back=celebration.back-1
	if celebration.back<48 then tracking.offset_y=celebration.back end
end

local claim<const> = require('game/controls').claim
local ready<const> = function(match,footballer)
	footballer.moving=false;footballer.stride=0;footballer.overlay=0
	local heading<const>,distance<const> = geo.polar(match.ball.x//65536-footballer.x,match.ball.y//65536-footballer.y)
	if not match.restart.started and not footballer.control then
		-- 2e346 -> 2e712: a CPU field task already waiting at the
		-- whistle faces the nearest octant, NOT the joystick's 8-way step.
		relations.scan(match,footballer,footballer.x,footballer.y)
		footballer.target=(heading+16)&0xe0;footballer:turn_toward(footballer.target);footballer.last_face=footballer.facing
		footballer.idle=0;if distance<=0x400 then footballer:set_ready_stance() end
	else footballer.target=heading;footballer:turn_toward(heading);footballer:set_ready_stance() end
	footballer:publish_pose()
end

-- The net gets thirty turns of flight. For a regular goal the scorer
-- must finish the current action, then starts celebrating on the next
-- slot pass. An own goal releases both teams on the last net turn.
local advance_sequence<const> = function(match,busy)
	local restart<const> = match.restart
	if restart.started then
		presentation.advance(match)
		return
	end
	local own_goal<const> = match.score.kind==-1
	if restart.net_ticks>0 then
		restart.net_ticks=restart.net_ticks-1
		if restart.net_ticks>0 then return end
		if not own_goal then match.ball.flags=match.ball.flags&~ball_flags.power_mask end
	end
	if not own_goal and not restart.scorer_ready then
		restart.scorer_ready=not busy
		return
	end
	restart.scorer_ready=false
	restart.started=true
	presentation.begin(match)
	return true
end

-- Original tasks 1f (camera), 09..1e (players), 22 (ball), then
-- the goal controller. Only the celebration creates actor continuations;
-- the normal-play loop has no coroutine resume per player or per tick.
local advance<const> = function(match)
	local celebration<const>,scoreboard<const>,ball<const>,tracking<const> = match.restart,match.score,match.ball,match.tracking
	local owner<const> = match.owner
	if celebration.wide==1 then tracking.angle,tracking.focal=math.min(192,tracking.angle+2),math.min(600,tracking.focal+8)
	elseif celebration.wide==3 then
		tracking.angle,tracking.focal=math.max(128,tracking.angle-2),math.max(344,tracking.focal-8)
		if tracking.angle==128 and tracking.focal==344 then celebration.wide=0 end
	end
	camera.follow(match)
	-- 16c3e uses the previous line table. By 2221a the new pan and
	-- 68e4 coefficients are visible to the bench and field actors.
	camera.latch(tracking)
	touchline.advance(match)
	goal_line.advance(match)
	local busy=false
	for index=1,22 do
		local footballer<const> = match.players[index]
		if footballer.sent_off then goto next_slot end
		if footballer.is_goalkeeper then
			footballer.state_machines:update_clock(clock.gameplay)
			if footballer:has_tag('finishing_action') then footballer:publish_pose() end
			if footballer==owner then busy=footballer:has_tag('taking_goal_kick') end
			if footballer.goal_task then footballer.goal_task() end
		elseif footballer.set_task then
			footballer.set_task()
			if footballer==owner then busy=footballer.set_task~=nil end
		elseif footballer.goal_task then
			if footballer.goal_queued then
				if footballer:resume_action(match) then footballer:publish_pose()
				else footballer.goal_queued=false;footballer.goal_task(footballer,match) end
			else footballer.goal_task() end
		else
			local moving<const> = footballer:resume_action(match)
			if footballer==owner then busy=moving end
			if moving then footballer:publish_pose() elseif not (footballer==owner and celebration.scorer_ready) then ready(match,footballer) end
		end
		camera.publish_actor(match,footballer)
		::next_slot::
	end
	if celebration.wide==2 then
		tracking.angle,tracking.focal=math.min(192,tracking.angle+(match.scroll_y>=196 and 1 or 0)),math.min(600,tracking.focal+(celebration.raised and 4 or 0))
	end
	if celebration.back~=0 then centre(match)
	else
		ball.parked=false
		if not celebration.spotted then ball:advance(match.tick+match.field_clock);net.advance(match.net,ball) end
	end
	if advance_sequence(match,busy) then
		celebration.active=true
		celebration.barrier=scoreboard.kind==4 and -1 or 0
		for index=1,22 do
			local footballer<const> = match.players[index]
			if footballer.is_goalkeeper and footballer.side~=scoreboard.side then
				-- 12eb0 retains the stripped keeper on the pitch until play resumes.
				footballer.state_machines:dispatch('conceded')
			elseif not footballer.sent_off and (not footballer.is_goalkeeper or footballer==owner) then
				footballer.goal_task=coroutine.wrap(actors.run);footballer.goal_queued=true;celebration.pending=celebration.pending+1
			end
		end
		if scoreboard.kind~=-1 then owner.goal_queued=false;owner.goal_task(owner,match) end
	end
	local clip<const> = scoreboard.presentation
	if clip and clip.ended and clip.id~='kickoff' and not celebration.active then
		if not celebration.spotted then
			-- 17176..171c2 is before the wait for the scorer behind
			-- the line and before the 60-tick hold. Own goals bypass it.
			if celebration.delay==-2 then
				if scoreboard.kind~=-1 then
					stands.stop(0x2e);stands.stop(0x2d);stands.start(0x6b)
					sound.use_slots(10,11) -- return the PA pair to field effects; eight score voices below
					music.band.start(music.goals[celebration.tune],apu.sample_sequence())
				end
				celebration.delay=-1
			end
			if celebration.delay==-1 then
				if scoreboard.kind==-1 or owner.y<=0x1a00 then
					scoreboard.info.name=nil -- 171da: scorer has come back from behind the end line
					celebration.delay=scoreboard.kind==-1 and 0 or 60
				end
			elseif celebration.delay>0 then celebration.delay=celebration.delay-1 end
			if celebration.delay==0 then
				celebration.extra=celebration.tune==0x79 and 90 or 0 -- 1724c
				-- 181c6/17210. Do not assign a new last touch or clock.
				ball.x,ball.y,ball.z=ball.x&65535,(0xe80<<16)|(ball.y&65535),0;ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
				-- 181d8 calls 85c8 on the holder. A dribbled goal or an
				-- own goal must not carry held possession to the centre.
				match.ball:drop(match.owner,match.owner)
				ball.flags=ball.flags&0x641b
				match.cheer=-1 -- 171fa stops task 35 before placing the ball
				celebration.spotted=true;celebration.wide=3;tracking.lock=ball;tracking.locked=true;tracking.offset_x,tracking.offset_y=0,0
				relations.rank(match,match.ranks,0,0xe80,true)
				claim(match,match.ranks[1-scoreboard.side][1])
			end
		end
		if celebration.spotted and celebration.pending==0 then
			if celebration.extra>0 then celebration.extra=celebration.extra-1 else presentation.kickoff(match) end
		end
	elseif clip and clip.ended and clip.id=='kickoff' then
		-- 17a6c clears the stop at the END of this game tick. Let the
		-- existing contact scan award the first live touch on the next.
		tracking.lock=nil;tracking.locked=false;tracking.offset_x,tracking.offset_y=0,0
		-- 1729a..172da: the kickoff acknowledgement releases the
		-- goal conductors, not the end of GOAL or the last score note.
		if scoreboard.kind~=-1 then
			if not scoreboard.powered then music.announcer.stop() end
			music.band.stop();sound.use_slots(0,11)
		end
		scoreboard.powered=false
		stands.resume();match.stand_zone=-1
		ball.flags=ball.flags&0xf7fd
		relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true)
		for team=0,1 do match.teams[team].goalkeeper.state_machines:dispatch('kickoff') end
		match.phase=match_phase.open_play
	end
	match.tick=match.tick+1
	return true
end
return {advance=advance,advance_sequence=advance_sequence}
