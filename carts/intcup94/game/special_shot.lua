local ball_flags<const> = require('rules/ball_flags')
local match_phase<const> = require('rules/match_phase')
local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local ball_physics<const> = require('game/ball')
local claim<const> = require('services/possession').claim_for_restart
local sound<const> = require('game/sound')
local wait<const> = coroutine.yield
local data<const> = require('cartlib/rom_dir').resource('ic_special').addr
local poses<const>: *u16 = data
local costumes<const>: *u8 = data+136

-- 10bfa. Each DBRA pair is followed by another pair or FFFF. A4
-- continues through the second strip and the follow-through after release.
local strip<const> = function(g,pc)
	while poses[pc]~=65535 do
		g.graphic=poses[pc+1]+g.costume
		for i=0,poses[pc] do wait() end
		pc=pc+2
	end
	return pc+1
end

local focus<const> = function(g)
	sound.play(0x61)
	g.zoom_tick=0
end

local windup<const> = function(match,g)
	local footballer<const>,ball<const>,c<const> = g.actor,match.ball,match.tracking
	local v<const> = g.variant
	local pc=v==0 and 0 or 35
	c.lock=footballer;c.locked=true
	ball.x=(footballer.x<<16)|(ball.x&65535);ball.y=(footballer.y<<16)|(ball.y&65535);ball.parked=true
	if v==2 then
		-- 106fe/10718: the aura grows around the standing player before
		-- cb0c advances the two three-tick jump poses. Position changes
		-- here are real; the launch heading is computed from the new spot.
		footballer.facing=footballer.side==0 and 128 or 0
		footballer.z=0;g.spin=0
		for n=0,40 do
			g.aura=n;g.graphic=0x1654+(g.spin>>8);match.chroma=(match.chroma+1)%31
			wait();g.spin=(g.spin+0x24)%0x318
		end
		g.aura=nil;focus(g)
		local dx<const>,dy<const> = geo.vector(footballer.facing,64)
		local vz=18
		for i=0,5 do
			footballer.z=footballer.z+vz;vz=vz-3;footballer.x=footballer.x+dx//131072;footballer.y=footballer.y+dy//131072
			g.field_pose=true;g.graphic=(i<3 and 0x54f or 0x557)+(((footballer.facing+16)&255)>>5)
			wait()
		end
		g.field_pose=false;footballer.z=footballer.z+0x100
		ball.x=(footballer.x<<16)|(ball.x&65535);ball.y=(footballer.y<<16)|(ball.y&65535)
	else
		focus(g)
		footballer.z=v==0 and 0x50 or 0
		if v==1 then c.offset_y=0x50 end
		pc=strip(g,pc)
	end
	-- 10c6e/7c/9a: a separate ball task drops towards the boot. The
	-- freeze stops BOTH tasks, so a three-tick strip retains height 0120.
	g.boot=true;g.drop=0
	if v~=0 then ball.x=ball.x+((footballer.side==0 and -0xa0 or 0xa0)<<16) end
	if v==2 then
		g.spin=0
		for i=1,31 do
			g.graphic=0x1642+(g.spin>>8);wait();g.spin=(g.spin+0x24)%0x318
		end
	else pc=strip(g,pc) end
	g.still=true;sound.play(0x2a)
	for i=1,42 do wait() end
	-- 2399e: 18 in, 10 wait; second row takes 18, both hold for
	-- 52 and leave over 12. Wait for task 31 to clear its command.
	sound.play(v==2 and 0x92 or 0x91)
	for i=1,110 do g.caption=i;wait() end
	g.caption=0
	for i=1,3 do wait() end
	g.still=false;g.boot=false;g.released=true;g.out_tick=0;match.phase=match_phase.open_play
	ball.flags=ball.flags|(v==2 and ball_flags.power_mask or ball_flags.powered)
	claim(match,footballer)
	local h<const> = geo.polar((footballer.side==0 and -0x1a00 or 0x1a00)-footballer.x,0xe00-footballer.y)
	sound.play(v==2 and 0x5d or 0x5e)
	ball.parked=false;ball_physics.release(match,footballer,h,64,0)
	if v==2 then
		c.offset_y=0;c.lock=nil;c.locked=false;g.hud=true
		for i=1,21 do
			g.graphic=0x1642+(g.spin>>8);wait()
			g.spin=(g.spin+0x24)%0x318;footballer.x=footballer.x+(footballer.side==0 and -32 or 32)
		end
	else strip(g,pc) end
	footballer.z=0;footballer.draw_z=0;g.graphic=0
	g.hud=true;c.offset_y=0;c.lock=nil;c.locked=false;g.done=true
end

-- a9be -> d1fe/d266. 'WITHOUT' disables the purchased command, NOT
-- this last-seconds captain rule. The two latches are independent.
local on_pass<const> = function(match,footballer)
	local s<const> = match.score
	if match.phase~=match_phase.open_play or s.minutes~=0 or s.seconds<5 or s.seconds>20 then return end
	local t<const> = match.field_clock+match.tick
	local hyper<const> = s.goals[0]~=0 and s.goals[0]==s.goals[1] and not match.hyper_used and t&15==0
	if not hyper and match.super_used then return end
	local r<const> = match.landing[footballer.side][1]
	if r==footballer or not r.captain or r.sent_off or r.reaction or r.duel or r.held_by or r.sliding or r.aerial~=0 or r.action~=0 or r.set_task then return end
	if (footballer.side==0 and r.x<= -0x1200) or (footballer.side~=0 and r.x>=0x1200) or math.abs(r.x)>=0x1980 or r.y<=0x100 or r.y>=0x1900 or footballer~=match.owner then return end
	local dx<const>,dy<const> = r.x-match.ball.land_x,r.y-match.ball.land_y
	if dx*dx+dy*dy>=0x510000 then return end
	local v<const> = hyper and 2 or (t&1)
	if hyper then match.hyper_used=true else match.super_used=true end
	match.phase=match_phase.super_shot_cutaway
	match.special={actor=r,variant=v,graphic=0,costume=costumes[(v==1 and 8 or 0)+r.captain.member],
		caption=0,light=128,run=coroutine.wrap(windup)}
end

-- 10c2c and 1089e are independent camera tasks. Leave the regular
-- field-camera task in charge of the actual pan and projection.
local advance<const> = function(match)
	local g<const>,c<const> = match.special,match.tracking
	if not g.done then g.run(match,g) end
	if g.released then
		local n<const> = g.out_tick
		c.height=math.min(120,32+3*(n+1));g.light=math.min(128,(n+1)*8);g.out_tick=n+1
		if g.done and c.height==120 then match.special=nil end
	elseif g.zoom_tick then
		local n<const> = g.zoom_tick
		if n>=15 then c.height=math.max(32,120-6*(n-14)) end
		if g.variant==2 then c.offset_y=math.min(112,4*n) end
		g.light=math.max(0,math.min(128,(30-n)*8));g.zoom_tick=n+1
		if g.boot and not g.still then
			local z<const> = math.max(g.variant==2 and 0x120 or (g.variant==0 and 0xe0 or 0x60),
				(g.variant==2 and 0x1c0 or 0x160)-32*g.drop)
			match.ball.z=(z<<16)|(match.ball.z&65535);g.drop=g.drop+1
		end
	end
end
-- 972 freezes the last submitted sprites, not a framebuffer and not the
-- camera registers. Retain the two projected commands across the caption.
local publish<const> = function(match)
	local g<const> = match.special
	if g.still or g.graphic==0 then return end
	local footballer<const> = g.actor
	g.scale,g.col,g.row=camera.project(match,footballer.x,footballer.y,footballer.z)
	if g.boot then
		local ball<const> = match.ball
		g.bs,g.bcol,g.brow=camera.project(match,ball.x//65536,ball.y//65536,ball.z//65536)
	end
end
return {on_pass=on_pass,advance=advance,publish=publish}
