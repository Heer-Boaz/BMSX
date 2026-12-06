local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local ball<const> = require('game/ball')
local claim<const> = require('game/set_piece_actor').claim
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

local windup<const> = function(m,g)
	local a<const>,b<const>,c<const> = g.actor,m.ball,m.tracking
	local v<const> = g.variant
	local pc=v==0 and 0 or 35
	c.lock=a;c.locked=true
	b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535);b.parked=true
	if v==2 then
		-- 106fe/10718: the aura grows around the standing player before
		-- cb0c advances the two three-tick jump poses. Position changes
		-- here are real; the launch heading is computed from the new spot.
		a.facing=a.side==0 and 128 or 0
		a.z=0;g.spin=0
		for n=0,40 do
			g.aura=n;g.graphic=0x1654+(g.spin>>8);m.chroma=(m.chroma+1)%31
			wait();g.spin=(g.spin+0x24)%0x318
		end
		g.aura=nil;focus(g)
		local dx<const>,dy<const> = geo.vector(a.facing,64)
		local vz=18
		for i=0,5 do
			a.z=a.z+vz;vz=vz-3;a.x=a.x+dx//131072;a.y=a.y+dy//131072
			g.field_pose=true;g.graphic=(i<3 and 0x54f or 0x557)+(((a.facing+16)&255)>>5)
			wait()
		end
		g.field_pose=false;a.z=a.z+0x100
		b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535)
	else
		focus(g)
		a.z=v==0 and 0x50 or 0
		if v==1 then c.offset_y=0x50 end
		pc=strip(g,pc)
	end
	-- 10c6e/7c/9a: a separate ball task drops towards the boot. The
	-- freeze stops BOTH tasks, so a three-tick strip retains height 0120.
	g.boot=true;g.drop=0
	if v~=0 then b.x=b.x+((a.side==0 and -0xa0 or 0xa0)<<16) end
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
	g.still=false;g.boot=false;g.released=true;g.out_tick=0;m.phase=1
	b.flags=b.flags|(v==2 and 0x300 or 0x100)
	claim(m,a)
	local h<const> = geo.polar((a.side==0 and -0x1a00 or 0x1a00)-a.x,0xe00-a.y)
	sound.play(v==2 and 0x5d or 0x5e)
	b.parked=false;ball.release(m,a,h,64,0)
	if v==2 then
		c.offset_y=0;c.lock=nil;c.locked=false;g.hud=true
		for i=1,21 do
			g.graphic=0x1642+(g.spin>>8);wait()
			g.spin=(g.spin+0x24)%0x318;a.x=a.x+(a.side==0 and -32 or 32)
		end
	else strip(g,pc) end
	a.z=0;a.draw_z=0;g.graphic=0
	g.hud=true;c.offset_y=0;c.lock=nil;c.locked=false;g.done=true
end

-- a9be -> d1fe/d266. 'WITHOUT' disables the purchased command, NOT
-- this last-seconds captain rule. The two latches are independent.
local on_pass<const> = function(m,a)
	local s<const> = m.score
	if m.phase~=1 or s.minutes~=0 or s.seconds<5 or s.seconds>20 then return end
	local t<const> = m.field_clock+m.tick
	local hyper<const> = s.goals[0]~=0 and s.goals[0]==s.goals[1] and not m.hyper_used and t&15==0
	if not hyper and m.super_used then return end
	local r<const> = m.landing[a.side][1]
	if r==a or not r.captain or r.sent_off or r.reaction or r.duel or r.held_by or r.sliding or r.aerial~=0 or r.action~=0 or r.set_task then return end
	if (a.side==0 and r.x<= -0x1200) or (a.side~=0 and r.x>=0x1200) or math.abs(r.x)>=0x1980 or r.y<=0x100 or r.y>=0x1900 or a~=m.owner then return end
	local dx<const>,dy<const> = r.x-m.ball.land_x,r.y-m.ball.land_y
	if dx*dx+dy*dy>=0x510000 then return end
	local v<const> = hyper and 2 or (t&1)
	if hyper then m.hyper_used=true else m.super_used=true end
	m.phase=8
	m.special={actor=r,variant=v,graphic=0,costume=costumes[(v==1 and 8 or 0)+r.captain.member],
		caption=0,light=128,run=coroutine.wrap(windup)}
end

-- 10c2c and 1089e are independent camera tasks. Leave the regular
-- field-camera task in charge of the actual pan and projection.
local advance<const> = function(m)
	local g<const>,c<const> = m.special,m.tracking
	if not g.done then g.run(m,g) end
	if g.released then
		local n<const> = g.out_tick
		c.height=math.min(120,32+3*(n+1));g.light=math.min(128,(n+1)*8);g.out_tick=n+1
		if g.done and c.height==120 then m.special=nil end
	elseif g.zoom_tick then
		local n<const> = g.zoom_tick
		if n>=15 then c.height=math.max(32,120-6*(n-14)) end
		if g.variant==2 then c.offset_y=math.min(112,4*n) end
		g.light=math.max(0,math.min(128,(30-n)*8));g.zoom_tick=n+1
		if g.boot and not g.still then
			local z<const> = math.max(g.variant==2 and 0x120 or (g.variant==0 and 0xe0 or 0x60),
				(g.variant==2 and 0x1c0 or 0x160)-32*g.drop)
			m.ball.z=(z<<16)|(m.ball.z&65535);g.drop=g.drop+1
		end
	end
end
-- 972 freezes the last submitted sprites, not a framebuffer and not the
-- camera registers. Retain the two projected commands across the caption.
local publish<const> = function(m)
	local g<const> = m.special
	if g.still or g.graphic==0 then return end
	local a<const> = g.actor
	g.scale,g.col,g.row=camera.project(m,a.x,a.y,a.z)
	if g.boot then
		local b<const> = m.ball
		g.bs,g.bcol,g.brow=camera.project(m,b.x//65536,b.y//65536,b.z//65536)
	end
end
return {on_pass=on_pass,advance=advance,publish=publish}
