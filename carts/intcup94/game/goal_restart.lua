local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local stands<const> = require('game/stands')
local actors<const> = require('game/goal_actors')
local field<const> = require('game/field_task')
local player<const> = require('game/player')
local keeper<const> = require('game/keeper')
local save<const> = require('game/keeper_save')
local ball_physics<const> = require('game/ball')
local net<const> = require('game/goal_net')
local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local relations<const> = require('game/relations')
local score<const> = require('game/score')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')

-- 25554: the stopped ball record becomes the camera target. Task 7
-- publishes one of 64 Q16 steps AFTER the field tasks; it is not a kick.
local centre<const> = function(match)
	local celebration<const>,c<const>,ball<const> = match.restart,match.tracking,match.ball
	local i<const> = 65-celebration.back
	ball.x=((celebration.from_x+i*celebration.step_x)&0xffff0000)|(ball.x&65535)
	ball.y=((celebration.from_y+i*celebration.step_y)&0xffff0000)|(ball.y&65535)
	c.angle,c.focal=(celebration.from_angle+i*celebration.step_angle)//65536,(celebration.from_focal+i*celebration.step_focal)//65536
	celebration.back=celebration.back-1
	if celebration.back<48 then c.offset_y=celebration.back end
end

local claim<const> = require('game/controls').claim
local ready<const> = function(match,footballer)
	footballer.moving=false;footballer.stride=0;footballer.overlay=0
	local h<const>,d<const> = geo.polar(match.ball.x//65536-footballer.x,match.ball.y//65536-footballer.y)
	if match.score.command==0 and not footballer.control then
		-- 2e346 -> 2e712: a CPU field task already waiting at the
		-- whistle faces the nearest octant, NOT the joystick's 8-way step.
		relations.scan(match,footballer,footballer.x,footballer.y)
		footballer.target=(h+16)&0xe0;player.turn(footballer,footballer.target);footballer.last_face=footballer.facing
		footballer.idle=0;if d<=0x400 then player.ready(footballer) end
	else footballer.target=h;player.turn(footballer,h);player.ready(footballer) end
	player.publish(footballer)
end

-- Original tasks 1f (camera), 09..1e (players), 22 (ball), then
-- the goal controller. Only the celebration creates actor continuations;
-- the normal-play loop has no coroutine resume per player or per tick.
local advance<const> = function(match)
	local celebration<const>,s<const>,ball<const>,c<const> = match.restart,match.score,match.ball,match.tracking
	local owner<const> = match.owner
	if celebration.wide==1 then c.angle,c.focal=math.min(192,c.angle+2),math.min(600,c.focal+8)
	elseif celebration.wide==3 then
		c.angle,c.focal=math.max(128,c.angle-2),math.max(344,c.focal-8)
		if c.angle==128 and c.focal==344 then celebration.wide=0 end
	end
	if match.shake then match.shake() else camera.follow(match) end
	-- 16c3e uses the previous line table. By 2221a the new pan and
	-- 68e4 coefficients are visible to the bench and field actors.
	camera.latch(c)
	touchline.advance(match)
	goal_line.advance(match)
	local busy=false
	for i=1,22 do
		local footballer<const> = match.players[i]
		if footballer.sent_off then goto next_slot end
		if footballer.after_impact and footballer.visible then
			-- 12fac..13004 keeps the flattened keeper, the loose cloth
			-- and the shrinking dust until the camera clips him.
			local zoom<const> = math.min(255,((256-math.min(256,(footballer.scale+1023)//1024))*footballer.after_impact)>>8)
			if zoom<192 then
				footballer.layer3=footballer.graphic-3+((footballer.after_impact>>4)%3);footballer.plain=6
				footballer.dust3=footballer.after_impact;footballer.after_impact=footballer.after_impact+4
			else footballer.layer3=0 end
		elseif footballer.after_impact then
			footballer.after_impact=nil;footballer.dust3=nil;footballer.layer2=0;footballer.layer3=0;footballer.plain=0
		elseif footballer.set_task then
			-- A quick goal off the delivery can arrive before the taker
			-- has finished his throw or run-up. Finish that live task
			-- before his queued goal reaction; do not resume it at kickoff.
			footballer.set_task()
			if footballer==owner then busy=footballer.set_task~=nil end
			if footballer.slot==10 then keeper.publish(footballer) end
		elseif footballer.goal_task then
			if footballer.goal_queued then
				local moving
				if footballer.slot==10 then
					if footballer.mode~=0 then moving=save.advance(match,footballer) end
				else moving=field.resume(match,footballer) end
				if not moving then footballer.goal_queued=false;footballer.goal_task(match,footballer)
				elseif footballer.slot==10 then keeper.publish(footballer) else player.publish(footballer) end
			else footballer.goal_task() end
		elseif footballer.slot~=10 then
			local moving<const> = field.resume(match,footballer)
			if footballer==owner then busy=moving end
			if moving then player.publish(footballer) elseif not (footballer==owner and s.command==0 and s.wait==-1) then ready(match,footballer) end
		elseif footballer.mode~=0 then
			footballer.motion=0;save.advance(match,footballer);keeper.publish(footballer)
		end
		camera.publish_actor(match,footballer)
		::next_slot::
	end
	if celebration.wide==2 then
		c.angle,c.focal=math.min(192,c.angle+(match.scroll_y>=196 and 1 or 0)),math.min(600,c.focal+(celebration.raised and 4 or 0))
	end
	if celebration.back~=0 then centre(match)
	else
		ball.parked=false
		if not celebration.spotted then ball_physics.advance(ball,match.tick+match.field_clock);net.advance(match.net,ball) end
	end
	local before<const> = s.command
	score.advance(match,busy)
	if before==0 and s.command~=0 then
		celebration.active=true
		celebration.barrier=s.kind==4 and -1 or 0
		for i=1,22 do
			local footballer<const> = match.players[i]
			if footballer.slot==10 and footballer.side~=s.side then
				-- 12eb0 retains the stripped keeper on the pitch until play resumes.
				if not footballer.hyper_landed then footballer.goal_task=coroutine.wrap(keeper.concede);footballer.goal_queued=true end
			elseif not footballer.sent_off and (footballer.slot~=10 or footballer==owner) then
				footballer.goal_task=coroutine.wrap(actors.run);footballer.goal_queued=true;celebration.pending=celebration.pending+1
			end
		end
		if s.kind~=-1 then owner.goal_queued=false;owner.goal_task(match,owner) end
	end
	if s.command==4 and not celebration.active then
		if not celebration.spotted then
			-- 17176..171c2 is before the wait for the scorer behind
			-- the line and before the 60-tick hold. Own goals bypass it.
			if celebration.delay==-2 then
				if s.kind~=-1 then
					stands.stop(0x2e);stands.stop(0x2d);stands.start(0x6b)
					sound.use_slots(10,11) -- return the PA pair to field effects; eight score voices below
					music.band.start(music.goals[celebration.tune],apu.sample_sequence())
				end
				celebration.delay=-1
			end
			if celebration.delay==-1 then
				if s.kind==-1 or owner.y<=0x1a00 then
					s.info.name=nil -- 171da: scorer has come back from behind the end line
					celebration.delay=s.kind==-1 and 0 or 60
				end
			elseif celebration.delay>0 then celebration.delay=celebration.delay-1 end
			if celebration.delay==0 then
				celebration.extra=celebration.tune==0x79 and 90 or 0 -- 1724c
				-- 181c6/17210. Do not assign a new last touch or clock.
				ball.x,ball.y,ball.z=ball.x&65535,(0xe80<<16)|(ball.y&65535),0;ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
				-- 181d8 calls 85c8 on the holder. A dribbled goal or an
				-- own goal must not carry held possession to the centre.
				ball_physics.drop(match,match.owner)
				ball.flags=ball.flags&0x641b
				match.cheer=-1 -- 171fa stops task 35 before placing the ball
				celebration.spotted=true;celebration.wide=3;c.lock=ball;c.locked=true;c.offset_x,c.offset_y=0,0
				relations.rank(match,match.ranks,0,0xe80,true)
				claim(match,match.ranks[1-s.side][1])
			end
		end
		if celebration.spotted and celebration.pending==0 then
			if celebration.extra>0 then celebration.extra=celebration.extra-1 else score.kickoff(s) end
		end
	elseif s.command==6 then
		-- 17a6c clears the stop at the END of this game tick. Let the
		-- existing contact scan award the first live touch on the next.
		c.lock=nil;c.locked=false;c.offset_x,c.offset_y=0,0
		-- 1729a..172da: the kickoff acknowledgement releases the
		-- goal conductors, not the end of GOAL or the last score note.
		if s.kind~=-1 then
			if not s.powered then music.announcer.stop() end
			music.band.stop();sound.use_slots(0,11)
		end
		s.powered=false
		stands.resume();match.stand_zone=-1
		ball.flags=ball.flags&0xf7fd
		relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true)
		match.players[(1-s.side)*11+11].hyper_landed=nil
		match.phase=match_phase.open_play
	end
	match.tick=match.tick+1
	return true
end
return {advance=advance}
