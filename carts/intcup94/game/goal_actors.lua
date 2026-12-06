local step<const> = require('game/celebration_motion')
local geo<const> = require('game/geometry')
local stand<const> = require('game/player').stand
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local divs<const> = require('game/words').divs
local offsets<const>: *u16 = step.offsets
local jitter<const>: *u16 = step.blob+offsets[10]
local row_x<const>: *u16 = step.blob+offsets[8]
local quartet<const>: *u16 = step.blob+offsets[9]
local cosine<const>: *u16 = geo.cosine
local wait<const> = coroutine.yield

-- 2505c / 2501c: release the group; task 7 now moves the ball record
-- (the camera subject) towards the centre while the players run home.
local finish<const> = function(m,a,reset_lens)
	local g<const>,c<const> = m.restart,m.tracking
	g.active=false;g.back=64;g.wide=0
	if reset_lens then c.angle,c.focal=192,600 end
	m.ball.parked=true
	-- 2556e..255a8: 64 divides the Q16 numerators exactly.
	g.from_angle,g.from_focal=c.angle<<16,c.focal<<16
	g.from_x,g.from_y=a.x<<16,a.y<<16
	g.step_x,g.step_y=(-a.x)<<10,(0xe80-a.y)<<10
	g.step_angle,g.step_focal=(128-c.angle)<<10,(344-c.focal)<<10
	c.lock=m.ball;c.locked=true
end

-- 24f2a: first the scorer, THEN the other nine actors in scheduler
-- order. Every participant reaches his own mark before the group poses.
local row<const> = function(m,a)
	local g<const> = m.restart
	local x<const> = s16(row_x[g.row])*(a.side==0 and 1 or -1)
	g.row=g.row+1;g.barrier=g.barrier+1
	step.line(m,a,x,0x100,28,false)
	repeat stand(a,((a.facing+16)&255)>>5);wait();step.turn(a,192) until a.facing==192
	g.barrier=g.barrier-1;a.x,a.y=x,0x100;stand(a,6)
	local n=68
	if x~=0 then n=n+(rng(m)&7) end
	repeat wait();if g.barrier==0 then n=n-1 end until n==0
	step.sequence(a,0x140f,3,0)
	if x==0 then finish(m,a,false) end
end

local hold_group<const> = function(g,a,base,skip)
	a.graphic=base
	repeat wait() until g.barrier==0
	step.sequence(a,base,1,skip)
end

-- 247b6/248ac: gait, hand prop and airborne pose have DIFFERENT cursors.
local lap<const> = function(a,dx,jump)
	if jump then
		repeat
			a.x=a.x+dx;step.stride(a,28,0xb9,80);wait()
		until a.scene_step==8
	end
	local index<const> = jump and 6 or 5
	local frames<const>: *u8 = step.blob+offsets[index]
	local i,age,dz=0,0,16
	while frames[i+1]~=255 do
		if jump then
			a.z=a.z+dz
			if a.z<0 then a.z=0;a.draw_z=0;break end
			a.draw_z=a.z;dz=dz-1
		end
		a.x=a.x+dx
		if jump then a.graphic=0x1c1+(dz< -1 and 16 or 8)+(((a.facing+16)&255)>>5)
		else step.stride(a,28,0x1c1,80) end
		a.prop=(jump and (dx<0 and 0x6ff or 0x6f9) or 0x6f3)+frames[i+1]
		a.prop_mirror=not jump and dx<0
		wait()
		age=age+1;if age==frames[i] then age=0;i=i+2 end
	end
	a.prop=nil
	if jump then a.scene_frac=0;a.scene_step=16 end
end

-- 24ac6: direct branches of the original scorer task, not a length
-- attached to the GOAL overlay. m.owner is the *last touch*, even on an own goal.
local scorer<const> = function(m,a)
	local g<const>,s<const>,c<const> = m.restart,m.score,m.tracking
	local kind<const>,sign<const> = s.kind,a.side==0 and 1 or -1
	c.lock=a;c.locked=true;c.offset_y=48;g.wide=1
	g.tune=0x54 -- 24ae6: overwritten only by the following scorer branches
	if kind==7 then g.tune=0x79;row(m,a);return end
	if kind==1 then
		g.tune=0x79 -- 24ec6
		local left<const> = ((a.facing+64)&255)>=128
		a.facing=left and 160 or 224
		local times<const>: *u16 = step.blob+offsets[7]
		local i=0
		while times[i]~=65535 do
			a.graphic=(left and 0x724 or 0x719)+i
			for n=0,times[i] do wait() end
			i=i+1
		end
	elseif kind==2 then
		g.x,g.y=-512*sign,0x1400
		local vx,fx,fy=step.line(m,a,g.x,g.y,28,false)
		-- 24dde overwrites A4 with the animation PC. 24e0a really
		-- pushes the advanced program address as signed Q16 Y velocity.
		local vy=0x24d92
		local base<const> = vx<0 and 0x70f or 0x705
		a.facing=vx<0 and 64 or 32
		local p<const>: *u8 = step.blob+offsets[4]
		local t=0;local i=0
		while p[i+1]~=255 do
			for n=1,p[i] do
				if t<48 then
					fx,fy=fx+vx,fy+vy;vx,vy=vx-vx//32,vy-vy//32;a.x,a.y=fx//65536,fy//65536
				else g.raised=true end
				g.x,g.y=a.x,a.y;a.graphic=base+p[i+1]
				if n~=p[i] or p[i+3]~=255 then wait() end
				t=t+1
			end
			i=i+2
		end
		g.raised=false
	elseif kind==3 then
		g.x,g.y=0,0x1600
		local vx<const> = step.line(m,a,g.x,g.y,28,false)
		step.sequence(a,vx<0 and 0x6e2 or 0x6db,0,0)
	else
		-- 24b28..24b82: a non-captain may pick the next eligible teammate.
		if kind~=4 then
			g.wide=2
			if not a.captain and (m.tick+m.field_clock)&1~=0 then
				for i=a.side*11+a.slot+2,a.side*11+10 do
					local mate<const> = m.players[i]
					if not mate.captain and not mate.sent_off then g.partner=mate;break end
				end
				if g.partner then wait() end
			end
		end
		g.x,g.y=-0xc00*sign,0x1a80
		step.line(m,a,g.x,g.y,28,false)
		step.line(m,a,-0xb00*sign,0x1b60,28,false);g.raised=true
		if kind==4 then
			g.x,g.y=0x100*sign,0x1a00
			step.line(m,a,0x100*sign,0x1b60,28,false)
			g.barrier=g.barrier+1;hold_group(g,a,a.x<0 and 0x6ee or 0x6e9,2)
		else
			g.x,g.y=0xb00*sign,0x1980
			local vx<const> = step.line(m,a,-0xa00*sign,0x1b60,28,false)
			for i=1,(kind==5 and 3 or 4) do lap(a,vx//65536,kind==5) end
		end
		if kind~=6 then step.line(m,a,0xa00*sign,0x1b60,28,false) end
		local mate<const> = g.partner
		g.pair_wait=false
		if mate and g.pair_ready then
			g.tune=0x79 -- 24c88: the partner actually reached the mark
			local x<const>,y<const> = mate.x,mate.y
			step.curved(m,a,x+(a.x<0 and 0x1e0 or -0x1e0),y+0x1a0,0x30a,28,false,false)
			local base<const> = a.x<0 and 0x1625 or 0x1620
			local fx,fy=(a.x+(a.x<0 and -128 or 128))<<16,(a.y-128)<<16
			local vx<const>,vy<const> = divs((x<<16)-fx,24),divs((y<<16)-fy,24)
			local z,vz=0,0xd0000
			for i=1,24 do
				fx,fy,z=fx+vx,fy+vy,z+vz;vz=vz-0xe000
				a.x,a.y,a.z=fx//65536,fy//65536,z//65536;a.draw_z=a.z;a.graphic=base;wait()
			end
			a.x,a.y,a.z,a.draw_z=x,y,0,0
			g.paired=true;step.sequence(a,base,2,0)
			a.facing=192;mate.facing=x<0 and 160 or 96
			g.paired=false
		end
	end
	finish(m,a,true)
end

-- 252d4 / 25336. The partner raising 27d3 also sends the
-- remaining runners through this orbit, with a fresh pair of offsets.
local orbit<const> = function(m,a,kind,dx,dy)
	local g<const>,side<const> = m.restart,a.side
	local radius<const> = 0xd80+(rng(m)&511)
	local x<const>,y<const> = g.x+dx,g.y+dy
	local speed<const> = (kind==2 and 20 or 26)+(rng(m)&7)
	local ctrl<const> = kind==2 and 0x308 or 2
	repeat
		local h<const> = geo.polar(x-a.x,y-a.y)+(side==(kind==2 and 0 or 1) and -64 or 64)
		local face<const> = geo.polar(g.x+s16(cosine[h&255])*radius//65536-a.x,g.y+s16(cosine[(h+192)&255])*radius//65536-a.y)
		step.bend(a,face,ctrl,speed,0x63b,40,true,true)
	until not g.active
end

-- 251c6: the scorer's pose and the movements of his teammates
-- synchronize on a byte, not on camera position or render refresh.
local teammate<const> = function(m,a)
	local g<const>,kind<const>,side<const> = m.restart,m.score.kind,a.side
	local sign<const> = side==0 and 1 or -1
	if kind==7 then row(m,a);return end
	if a==g.partner then
		step.line(m,a,0x1100*sign,0x1500,32,false)
		if g.pair_wait then
			g.pair_ready=true;g.x,g.y=a.x,a.y
			a.graphic=a.x<0 and 0x1626 or 0x1621
			repeat wait() until g.paired or not g.active
			while g.paired do wait() end
		end
		return
	end
	if kind==4 and a.role%3==0 then
		local i<const> = 2*(3-a.role//3)
		g.barrier=g.barrier-1
		step.line(m,a,quartet[i]*sign,quartet[i+1],25,false)
		g.barrier=g.barrier+1
		hold_group(g,a,a.x>0x100*sign and 0x6ee or 0x6e9,0);return
	end
	local r<const> = rng(m)
	local dx,dy=((r&255)~128)-128,((r>>8)~128)-128
	if kind==1 then
		local x<const>,y<const> = a.x+(a.x<0 and r&255 or -(r&255)),a.y-(r>>8)
		repeat
			step.pursue(a,x,y,0x306,30+s16(jitter[rng(m)&15]))
		until not g.active
	elseif kind==2 or kind==3 then
		if kind==2 then
			repeat step.pursue(a,g.x+dx*2,g.y+dy,0x306,25+s16(jitter[rng(m)&15])) until g.raised
			repeat step.pursue(a,g.x+dx*2,g.y+dy,0x306,25+s16(jitter[rng(m)&15]))
			until not g.raised or math.abs(g.x-a.x)+math.abs(g.y-a.y)<0x300
		else dx=dx*2;dy=(((r>>7)&511)~256)-256 end
		orbit(m,a,kind,dx,dy)
	else
		dy=(((r>>7)&511)~256)-256-0x180
		local speed<const> = 31+s16(jitter[rng(m)&15])
		repeat
			step.pursue(a,g.x+dx,g.y+dy,0x307,speed)
			if not g.active then return end
		until g.pair_wait and g.pair_ready
		local z<const> = rng(m)
		orbit(m,a,3,(((z&255)~128)-128)*2,(((z>>7)&511)~256)-256)
	end
end

-- 173d4..174d0: disappointment, return run and exact target facing;
-- the losing team does NOT use the winning side's spline/waypoint script.
local defeated<const> = function(m,a)
	local g<const> = m.restart
	local oct<const> = ((a.facing+16)&255)>>5
	if a==m.owner then m.tracking.lock=a;m.tracking.locked=true end
	stand(a,oct)
	for i=0,12+(rng(m)&31) do wait() end
	a.layer2=0;a.layer3=0;a.graphic=0x2e1+oct
	for i=1,16 do wait() end
	local task_id<const> = a.side*11+a.slot+9
	a.graphic=0x2d1+oct+(((m.tick+m.field_clock+task_id)&1)<<3)
	if m.owner==a then
		for i=1,420 do wait() end
		g.active=false
	else repeat wait() until not g.active end
	for j=0,1 do
		a.graphic=0x2e1+8*j+oct
		for i=1,8 do wait() end
	end
	if a==m.owner then m.tracking.lock=nil;m.tracking.locked=false;m.tracking.offset_y=0 end
end

local lost_home<const> = function(m,a)
	a.layer2=0;a.layer3=0
	local x<const>,y<const> = step.home(m,a)
	local fx,fy=(a.x<<16)|(a.x<0 and 65535 or 0),(a.y<<16)|(a.y<0 and 65535 or 0)
	local speed<const> = a.walk*2
	while math.abs(x-a.x)>speed or math.abs(y-a.y)>speed do
		local h<const> = geo.polar(x-a.x,y-a.y);a.facing=geo.turn_toward(a.facing,h)
		local vx<const>,vy<const> = geo.vector(h,speed)
		fx,fy=fx+vx,fy+vy;a.x,a.y=fx//65536,fy//65536
		step.stride(a,speed,0xb9,80);wait()
	end
	a.x,a.y=x,y
	local h<const> = (geo.polar(x,y-0xe80)+128)&255
	while ((h-a.facing+8)&255)>16 do
		a.facing=(a.facing+(((h-a.facing)&255)<128 and 8 or -8))&255
		stand(a,((a.facing+16)&255)>>5);wait()
	end
	a.facing=h
end

local run<const> = function(m,a)
	local g<const> = m.restart
	a.scene_frac=0;a.scene_step=0;a.layer2=0;a.layer3=0;a.draw_z=0
	if a.side~=m.score.side then
		if m.score.kind~=-1 or a==m.owner then defeated(m,a)
		else -- 174dc: the other players on the conceding side wait standing.
			stand(a,((a.facing+16)&255)>>5)
			repeat wait() until not g.active
		end
		lost_home(m,a)
	else
		if m.score.kind==-1 then
			-- 25426: a fresh target and DBRA count for each group of runs.
			repeat
				local n<const> = (rng(m)&15)+8
				local r<const> = rng(m)
				local x<const>,y<const> = s16(r)//128,a.y+(((r&255)~128)-128)
				for i=0,n do
					step.pursue(a,x,y,0x50c,30+s16(jitter[rng(m)&15]))
					if not g.active then break end
				end
			until not g.active
		elseif m.owner==a then scorer(m,a)
		else teammate(m,a) end
		local x<const>,y<const> = step.home(m,a)
		a.scene_step=0;a.scene_frac=0
		if m.score.kind==7 then step.line(m,a,x,y,28,true)
		else step.curved(m,a,x,y,0x308,28,true,a~=m.owner) end
		a.x,a.y=x,y
		local h<const> = (geo.polar(m.ball.x//65536-x,m.ball.y//65536-y)+16)&0xe0
		repeat step.turn(a,h);stand(a,((a.facing+16)&255)>>5);wait() until a.facing==h
	end
	-- 9d9e: re-enter the player's task, not a new exhibition record.
	a.z=0;a.draw_z=0;a.task=0;a.play=0;a.remaining=0;a.place=0;a.pursuing=false;a.gait=0;a.side_gait=0
	a.boost=0;a.new_turn=true;a.target=a.facing;a.last_face=a.facing;a.held_ticks=0;a.has_ball=false
	a.stride=0;a.idle=0;a.moving=false;a.overlay=0;a.kick_graphic=0;a.approach=false
	a.goal_task=nil;g.pending=g.pending-1
end
return {run=run}
