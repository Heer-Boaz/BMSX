local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local stands<const> = require('game/stands')
local actors<const> = require('game/goal_actors')
local field<const> = require('game/field_task')
local player<const> = require('game/player')
local keeper<const> = require('game/keeper')
local save<const> = require('game/keeper_save')
local ball<const> = require('game/ball')
local net<const> = require('game/goal_net')
local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local relations<const> = require('game/relations')
local score<const> = require('game/score')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')

-- 25554: the stopped ball record becomes the camera target. Task 7
-- publishes one of 64 Q16 steps AFTER the field tasks; it is not a kick.
local centre<const> = function(m)
	local g<const>,c<const>,b<const> = m.restart,m.tracking,m.ball
	local i<const> = 65-g.back
	b.x=((g.from_x+i*g.step_x)&0xffff0000)|(b.x&65535)
	b.y=((g.from_y+i*g.step_y)&0xffff0000)|(b.y&65535)
	c.angle,c.focal=(g.from_angle+i*g.step_angle)//65536,(g.from_focal+i*g.step_focal)//65536
	g.back=g.back-1
	if g.back<48 then c.offset_y=g.back end
end

local claim<const> = require('game/controls').claim
local ready<const> = function(m,a)
	a.moving=false;a.stride=0;a.overlay=0
	local h<const>,d<const> = geo.polar(m.ball.x//65536-a.x,m.ball.y//65536-a.y)
	if m.score.command==0 and not a.control then
		-- 2e346 -> 2e712: a CPU field task already waiting at the
		-- whistle faces the nearest octant, NOT the joystick's 8-way step.
		relations.scan(m,a,a.x,a.y)
		a.target=(h+16)&0xe0;player.turn(a,a.target);a.last_face=a.facing
		a.idle=0;if d<=0x400 then player.ready(a) end
	else a.target=h;player.turn(a,h);player.ready(a) end
	player.publish(a)
end

-- Original tasks 1f (camera), 09..1e (players), 22 (ball), then
-- the goal controller. Only the celebration creates actor continuations;
-- the normal-play loop has no coroutine resume per player or per tick.
local advance<const> = function(m)
	local g<const>,s<const>,b<const>,c<const> = m.restart,m.score,m.ball,m.tracking
	local owner<const> = m.owner
	if g.wide==1 then c.angle,c.focal=math.min(192,c.angle+2),math.min(600,c.focal+8)
	elseif g.wide==3 then
		c.angle,c.focal=math.max(128,c.angle-2),math.max(344,c.focal-8)
		if c.angle==128 and c.focal==344 then g.wide=0 end
	end
	if m.shake then m.shake() else camera.follow(m) end
	-- 16c3e uses the previous line table. By 2221a the new pan and
	-- 68e4 coefficients are visible to the bench and field actors.
	camera.latch(c)
	touchline.advance(m)
	goal_line.advance(m)
	local busy=false
	for i=1,22 do
		local a<const> = m.players[i]
		if a.sent_off then goto next_slot end
		if a.after_impact and a.visible then
			-- 12fac..13004 keeps the flattened keeper, the loose cloth
			-- and the shrinking dust until the camera clips him.
			local zoom<const> = math.min(255,((256-math.min(256,(a.scale+1023)//1024))*a.after_impact)>>8)
			if zoom<192 then
				a.layer3=a.graphic-3+((a.after_impact>>4)%3);a.plain=6
				a.dust3=a.after_impact;a.after_impact=a.after_impact+4
			else a.layer3=0 end
		elseif a.after_impact then
			a.after_impact=nil;a.dust3=nil;a.layer2=0;a.layer3=0;a.plain=0
		elseif a.set_task then
			-- A quick goal off the delivery can arrive before the taker
			-- has finished his throw or run-up. Finish that live task
			-- before his queued goal reaction; do not resume it at kickoff.
			a.set_task()
			if a==owner then busy=a.set_task~=nil end
			if a.slot==10 then keeper.publish(a) end
		elseif a.goal_task then
			if a.goal_queued then
				local moving
				if a.slot==10 then
					if a.mode~=0 then moving=save.advance(m,a) end
				else moving=field.resume(m,a) end
				if not moving then a.goal_queued=false;a.goal_task(m,a)
				elseif a.slot==10 then keeper.publish(a) else player.publish(a) end
			else a.goal_task() end
		elseif a.slot~=10 then
			local moving<const> = field.resume(m,a)
			if a==owner then busy=moving end
			if moving then player.publish(a) elseif not (a==owner and s.command==0 and s.wait==-1) then ready(m,a) end
		elseif a.mode~=0 then
			a.motion=0;save.advance(m,a);keeper.publish(a)
		end
		camera.publish_actor(m,a)
		::next_slot::
	end
	if g.wide==2 then
		c.angle,c.focal=math.min(192,c.angle+(m.scroll_y>=196 and 1 or 0)),math.min(600,c.focal+(g.raised and 4 or 0))
	end
	if g.back~=0 then centre(m)
	else
		b.parked=false
		if not g.spotted then ball.advance(b,m.tick+m.field_clock);net.advance(m.net,b) end
	end
	local before<const> = s.command
	score.advance(m,busy)
	if before==0 and s.command~=0 then
		g.active=true
		g.barrier=s.kind==4 and -1 or 0
		for i=1,22 do
			local a<const> = m.players[i]
			if a.slot==10 and a.side~=s.side then
				-- 12eb0 retains the stripped keeper on the pitch until play resumes.
				if not a.hyper_landed then a.goal_task=coroutine.wrap(keeper.concede);a.goal_queued=true end
			elseif not a.sent_off and (a.slot~=10 or a==owner) then
				a.goal_task=coroutine.wrap(actors.run);a.goal_queued=true;g.pending=g.pending+1
			end
		end
		if s.kind~=-1 then owner.goal_queued=false;owner.goal_task(m,owner) end
	end
	if s.command==4 and not g.active then
		if not g.spotted then
			-- 17176..171c2 is before the wait for the scorer behind
			-- the line and before the 60-tick hold. Own goals bypass it.
			if g.delay==-2 then
				if s.kind~=-1 then
					stands.stop(0x2e);stands.stop(0x2d);stands.start(0x6b)
					sound.use_slots(10,11) -- return the PA pair to field effects; eight score voices below
					music.band.start(g.tune==0x79 and music.goal2 or music.goal,apu.sample_sequence())
				end
				g.delay=-1
			end
			if g.delay==-1 then
				if s.kind==-1 or owner.y<=0x1a00 then
					s.info.name=nil -- 171da: scorer has come back from behind the end line
					g.delay=s.kind==-1 and 0 or 60
				end
			elseif g.delay>0 then g.delay=g.delay-1 end
			if g.delay==0 then
				g.extra=g.tune==0x79 and 90 or 0 -- 1724c
				-- 181c6/17210. Do not assign a new last touch or clock.
				b.x,b.y,b.z=b.x&65535,(0xe80<<16)|(b.y&65535),0;b.speed,b.vz,b.vx,b.vy,b.old_speed=0,0,0,0,0
				-- 181d8 calls 85c8 on the holder. A dribbled goal or an
				-- own goal must not carry held possession to the centre.
				ball.drop(m,m.owner)
				b.flags=b.flags&0x641b
				m.cheer=-1 -- 171fa stops task 35 before placing the ball
				g.spotted=true;g.wide=3;c.lock=b;c.locked=true;c.offset_x,c.offset_y=0,0
				relations.rank(m,m.ranks,0,0xe80,true)
				claim(m,m.ranks[1-s.side][1])
			end
		end
		if g.spotted and g.pending==0 then
			if g.extra>0 then g.extra=g.extra-1 else score.kickoff(s) end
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
		stands.resume();m.stand_zone=-1
		b.flags=b.flags&0xf7fd
		relations.rank(m,m.ranks,b.x//65536,b.y//65536,true)
		m.players[(1-s.side)*11+11].hyper_landed=nil
		m.phase=1
	end
	m.tick=m.tick+1
	return true
end
return {advance=advance}
