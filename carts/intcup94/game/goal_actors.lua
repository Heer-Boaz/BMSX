local field_kit<const> = require('content/footballer_poses')
local step<const> = require('game/celebration_motion')
local geo<const> = require('game/geometry')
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
local finish<const> = function(match,footballer,reset_lens)
	local celebration<const>,c<const> = match.restart,match.tracking
	celebration.active=false;celebration.back=64;celebration.wide=0
	if reset_lens then c.angle,c.focal=192,600 end
	match.ball.parked=true
	-- 2556e..255a8: 64 divides the Q16 numerators exactly.
	celebration.from_angle,celebration.from_focal=c.angle<<16,c.focal<<16
	celebration.from_x,celebration.from_y=footballer.x<<16,footballer.y<<16
	celebration.step_x,celebration.step_y=(-footballer.x)<<10,(0xe80-footballer.y)<<10
	celebration.step_angle,celebration.step_focal=(128-c.angle)<<10,(344-c.focal)<<10
	c.lock=match.ball;c.locked=true
end

-- 24f2a: first the scorer, THEN the other nine actors in scheduler
-- order. Every participant reaches his own mark before the group poses.
local row<const> = function(match,footballer)
	local celebration<const> = match.restart
	local x<const> = s16(row_x[celebration.row])*(footballer.side==0 and 1 or -1)
	celebration.row=celebration.row+1;celebration.barrier=celebration.barrier+1
	step.line(match,footballer,x,0x100,28,false)
	repeat footballer:stand(((footballer.facing+16)&255)>>5);wait();step.turn(footballer,192) until footballer.facing==192
	celebration.barrier=celebration.barrier-1;footballer.x,footballer.y=x,0x100;footballer:stand(6)
	local n=68
	if x~=0 then n=n+(rng(match)&7) end
	repeat wait();if celebration.barrier==0 then n=n-1 end until n==0
	step.sequence(footballer,0x140f,3,0)
	if x==0 then finish(match,footballer,false) end
end

local hold_group<const> = function(celebration,footballer,base,skip)
	footballer.graphic=base
	repeat wait() until celebration.barrier==0
	step.sequence(footballer,base,1,skip)
end

-- 247b6/248ac: gait, hand prop and airborne pose have DIFFERENT cursors.
local lap<const> = function(footballer,dx,jump)
	if jump then
		repeat
			footballer.x=footballer.x+dx;step.stride(footballer,28,field_kit.run,80);wait()
		until footballer.scene_step==8
	end
	local index<const> = jump and 6 or 5
	local frames<const>: *u8 = step.blob+offsets[index]
	local i,age,dz=0,0,16
	while frames[i+1]~=255 do
		if jump then
			footballer.z=footballer.z+dz
			if footballer.z<0 then footballer.z=0;footballer.draw_z=0;break end
			footballer.draw_z=footballer.z;dz=dz-1
		end
		footballer.x=footballer.x+dx
		if jump then footballer.graphic=0x1c1+(dz< -1 and 16 or 8)+(((footballer.facing+16)&255)>>5)
		else step.stride(footballer,28,0x1c1,80) end
		footballer.prop=(jump and (dx<0 and 0x6ff or 0x6f9) or 0x6f3)+frames[i+1]
		footballer.prop_mirror=not jump and dx<0
		wait()
		age=age+1;if age==frames[i] then age=0;i=i+2 end
	end
	footballer.prop=nil
	if jump then footballer.scene_frac=0;footballer.scene_step=16 end
end

-- 24ac6: direct branches of the original scorer task, not a length
-- attached to the GOAL overlay. m.owner is the *last touch*, even on an own goal.
local scorer<const> = function(match,footballer)
	local celebration<const>,s<const>,c<const> = match.restart,match.score,match.tracking
	local kind<const>,sign<const> = s.kind,footballer.side==0 and 1 or -1
	c.lock=footballer;c.locked=true;c.offset_y=48;celebration.wide=1
	celebration.tune=0x54 -- 24ae6: overwritten only by the following scorer branches
	if kind==7 then celebration.tune=0x79;row(match,footballer);return end
	if kind==1 then
		celebration.tune=0x79 -- 24ec6
		local left<const> = ((footballer.facing+64)&255)>=128
		footballer.facing=left and 160 or 224
		local times<const>: *u16 = step.blob+offsets[7]
		local i=0
		while times[i]~=65535 do
			footballer.graphic=(left and 0x724 or 0x719)+i
			for n=0,times[i] do wait() end
			i=i+1
		end
	elseif kind==2 then
		celebration.x,celebration.y=-512*sign,0x1400
		local vx,fx,fy=step.line(match,footballer,celebration.x,celebration.y,28,false)
		-- 24dde overwrites A4 with the animation PC. 24e0a really
		-- pushes the advanced program address as signed Q16 Y velocity.
		local vy=0x24d92
		local base<const> = vx<0 and 0x70f or 0x705
		footballer.facing=vx<0 and 64 or 32
		local p<const>: *u8 = step.blob+offsets[4]
		local t=0;local i=0
		while p[i+1]~=255 do
			for n=1,p[i] do
				if t<48 then
					fx,fy=fx+vx,fy+vy;vx,vy=vx-vx//32,vy-vy//32;footballer.x,footballer.y=fx//65536,fy//65536
				else celebration.raised=true end
				celebration.x,celebration.y=footballer.x,footballer.y;footballer.graphic=base+p[i+1]
				if n~=p[i] or p[i+3]~=255 then wait() end
				t=t+1
			end
			i=i+2
		end
		celebration.raised=false
	elseif kind==3 then
		celebration.x,celebration.y=0,0x1600
		local vx<const> = step.line(match,footballer,celebration.x,celebration.y,28,false)
		step.sequence(footballer,vx<0 and 0x6e2 or 0x6db,0,0)
	else
		-- 24b28..24b82: a non-captain may pick the next eligible teammate.
		if kind~=4 then
			celebration.wide=2
			if not footballer.captain and (match.tick+match.field_clock)&1~=0 then
				for i=footballer.side*11+footballer.slot+2,footballer.side*11+10 do
					local mate<const> = match.players[i]
					if not mate.captain and not mate.sent_off then celebration.partner=mate;break end
				end
				if celebration.partner then wait() end
			end
		end
		celebration.x,celebration.y=-0xc00*sign,0x1a80
		step.line(match,footballer,celebration.x,celebration.y,28,false)
		step.line(match,footballer,-0xb00*sign,0x1b60,28,false);celebration.raised=true
		if kind==4 then
			celebration.x,celebration.y=0x100*sign,0x1a00
			step.line(match,footballer,0x100*sign,0x1b60,28,false)
			celebration.barrier=celebration.barrier+1;hold_group(celebration,footballer,footballer.x<0 and 0x6ee or 0x6e9,2)
		else
			celebration.x,celebration.y=0xb00*sign,0x1980
			local vx<const> = step.line(match,footballer,-0xa00*sign,0x1b60,28,false)
			for i=1,(kind==5 and 3 or 4) do lap(footballer,vx//65536,kind==5) end
		end
		if kind~=6 then step.line(match,footballer,0xa00*sign,0x1b60,28,false) end
		local mate<const> = celebration.partner
		celebration.pair_wait=false
		if mate and celebration.pair_ready then
			celebration.tune=0x79 -- 24c88: the partner actually reached the mark
			local x<const>,y<const> = mate.x,mate.y
			step.curved(match,footballer,x+(footballer.x<0 and 0x1e0 or -0x1e0),y+0x1a0,0x30a,28,false,false)
			local base<const> = footballer.x<0 and 0x1625 or 0x1620
			local fx,fy=(footballer.x+(footballer.x<0 and -128 or 128))<<16,(footballer.y-128)<<16
			local vx<const>,vy<const> = divs((x<<16)-fx,24),divs((y<<16)-fy,24)
			local z,vz=0,0xd0000
			for i=1,24 do
				fx,fy,z=fx+vx,fy+vy,z+vz;vz=vz-0xe000
				footballer.x,footballer.y,footballer.z=fx//65536,fy//65536,z//65536;footballer.draw_z=footballer.z;footballer.graphic=base;wait()
			end
			footballer.x,footballer.y,footballer.z,footballer.draw_z=x,y,0,0
			celebration.paired=true;step.sequence(footballer,base,2,0)
			footballer.facing=192;mate.facing=x<0 and 160 or 96
			celebration.paired=false
		end
	end
	finish(match,footballer,true)
end

-- 252d4 / 25336. The partner raising 27d3 also sends the
-- remaining runners through this orbit, with a fresh pair of offsets.
local orbit<const> = function(match,footballer,kind,dx,dy)
	local celebration<const>,side<const> = match.restart,footballer.side
	local radius<const> = 0xd80+(rng(match)&511)
	local x<const>,y<const> = celebration.x+dx,celebration.y+dy
	local speed<const> = (kind==2 and 20 or 26)+(rng(match)&7)
	local ctrl<const> = kind==2 and 0x308 or 2
	repeat
		local h<const> = geo.polar(x-footballer.x,y-footballer.y)+(side==(kind==2 and 0 or 1) and -64 or 64)
		local face<const> = geo.polar(celebration.x+s16(cosine[h&255])*radius//65536-footballer.x,celebration.y+s16(cosine[(h+192)&255])*radius//65536-footballer.y)
		step.bend(footballer,face,ctrl,speed,0x63b,40,true,true)
	until not celebration.active
end

-- 251c6: the scorer's pose and the movements of his teammates
-- synchronize on a byte, not on camera position or render refresh.
local teammate<const> = function(match,footballer)
	local celebration<const>,kind<const>,side<const> = match.restart,match.score.kind,footballer.side
	local sign<const> = side==0 and 1 or -1
	if kind==7 then row(match,footballer);return end
	if footballer==celebration.partner then
		step.line(match,footballer,0x1100*sign,0x1500,32,false)
		if celebration.pair_wait then
			celebration.pair_ready=true;celebration.x,celebration.y=footballer.x,footballer.y
			footballer.graphic=footballer.x<0 and 0x1626 or 0x1621
			repeat wait() until celebration.paired or not celebration.active
			while celebration.paired do wait() end
		end
		return
	end
	if kind==4 and footballer.role%3==0 then
		local i<const> = 2*(3-footballer.role//3)
		celebration.barrier=celebration.barrier-1
		step.line(match,footballer,quartet[i]*sign,quartet[i+1],25,false)
		celebration.barrier=celebration.barrier+1
		hold_group(celebration,footballer,footballer.x>0x100*sign and 0x6ee or 0x6e9,0);return
	end
	local r<const> = rng(match)
	local dx,dy=((r&255)~128)-128,((r>>8)~128)-128
	if kind==1 then
		local x<const>,y<const> = footballer.x+(footballer.x<0 and r&255 or -(r&255)),footballer.y-(r>>8)
		repeat
			step.pursue(footballer,x,y,0x306,30+s16(jitter[rng(match)&15]))
		until not celebration.active
	elseif kind==2 or kind==3 then
		if kind==2 then
			repeat step.pursue(footballer,celebration.x+dx*2,celebration.y+dy,0x306,25+s16(jitter[rng(match)&15])) until celebration.raised
			repeat step.pursue(footballer,celebration.x+dx*2,celebration.y+dy,0x306,25+s16(jitter[rng(match)&15]))
			until not celebration.raised or math.abs(celebration.x-footballer.x)+math.abs(celebration.y-footballer.y)<0x300
		else dx=dx*2;dy=(((r>>7)&511)~256)-256 end
		orbit(match,footballer,kind,dx,dy)
	else
		dy=(((r>>7)&511)~256)-256-0x180
		local speed<const> = 31+s16(jitter[rng(match)&15])
		repeat
			step.pursue(footballer,celebration.x+dx,celebration.y+dy,0x307,speed)
			if not celebration.active then return end
		until celebration.pair_wait and celebration.pair_ready
		local z<const> = rng(match)
		orbit(match,footballer,3,(((z&255)~128)-128)*2,(((z>>7)&511)~256)-256)
	end
end

-- 173d4..174d0: disappointment, return run and exact target facing;
-- the losing team does NOT use the winning side's spline/waypoint script.
local defeated<const> = function(match,footballer)
	local celebration<const> = match.restart
	local oct<const> = ((footballer.facing+16)&255)>>5
	if footballer==match.owner then match.tracking.lock=footballer;match.tracking.locked=true end
	footballer:stand(oct)
	for i=0,12+(rng(match)&31) do wait() end
	footballer.layer2=0;footballer.layer3=0;footballer.graphic=0x2e1+oct
	for i=1,16 do wait() end
	local task_id<const> = footballer.side*11+footballer.slot+9
	footballer.graphic=0x2d1+oct+(((match.tick+match.field_clock+task_id)&1)<<3)
	if match.owner==footballer then
		for i=1,420 do wait() end
		celebration.active=false
	else repeat wait() until not celebration.active end
	for j=0,1 do
		footballer.graphic=0x2e1+8*j+oct
		for i=1,8 do wait() end
	end
	if footballer==match.owner then match.tracking.lock=nil;match.tracking.locked=false;match.tracking.offset_y=0 end
end

local lost_home<const> = function(match,footballer)
	footballer.layer2=0;footballer.layer3=0
	local x<const>,y<const> = step.home(match,footballer)
	local fx,fy=(footballer.x<<16)|(footballer.x<0 and 65535 or 0),(footballer.y<<16)|(footballer.y<0 and 65535 or 0)
	local speed<const> = footballer.walk*2
	while math.abs(x-footballer.x)>speed or math.abs(y-footballer.y)>speed do
		local h<const> = geo.polar(x-footballer.x,y-footballer.y);footballer.facing=geo.turn_toward(footballer.facing,h)
		local vx<const>,vy<const> = geo.vector(h,speed)
		fx,fy=fx+vx,fy+vy;footballer.x,footballer.y=fx//65536,fy//65536
		step.stride(footballer,speed,field_kit.run,80);wait()
	end
	footballer.x,footballer.y=x,y
	local h<const> = (geo.polar(x,y-0xe80)+128)&255
	while ((h-footballer.facing+8)&255)>16 do
		footballer.facing=(footballer.facing+(((h-footballer.facing)&255)<128 and 8 or -8))&255
		footballer:stand(((footballer.facing+16)&255)>>5);wait()
	end
	footballer.facing=h
end

local run<const> = function(footballer,match)
	local celebration<const> = match.restart
	footballer.scene_frac=0;footballer.scene_step=0;footballer.layer2=0;footballer.layer3=0;footballer.draw_z=0
	if footballer.side~=match.score.side then
		if match.score.kind~=-1 or footballer==match.owner then defeated(match,footballer)
		else -- 174dc: the other players on the conceding side wait standing.
			footballer:stand(((footballer.facing+16)&255)>>5)
			repeat wait() until not celebration.active
		end
		lost_home(match,footballer)
	else
		if match.score.kind==-1 then
			-- 25426: a fresh target and DBRA count for each group of runs.
			repeat
				local n<const> = (rng(match)&15)+8
				local r<const> = rng(match)
				local x<const>,y<const> = s16(r)//128,footballer.y+(((r&255)~128)-128)
				for i=0,n do
					step.pursue(footballer,x,y,0x50c,30+s16(jitter[rng(match)&15]))
					if not celebration.active then break end
				end
			until not celebration.active
		elseif match.owner==footballer then scorer(match,footballer)
		else teammate(match,footballer) end
		local x<const>,y<const> = step.home(match,footballer)
		footballer.scene_step=0;footballer.scene_frac=0
		if match.score.kind==7 then step.line(match,footballer,x,y,28,true)
		else step.curved(match,footballer,x,y,0x308,28,true,footballer~=match.owner) end
		footballer.x,footballer.y=x,y
		local h<const> = (geo.polar(match.ball.x//65536-x,match.ball.y//65536-y)+16)&0xe0
		repeat step.turn(footballer,h);footballer:stand(((footballer.facing+16)&255)>>5);wait() until footballer.facing==h
	end
	-- 9d9e: re-enter the player's task, not a new exhibition record.
	footballer.z=0;footballer.draw_z=0;footballer.task=0;footballer.play=0;footballer.remaining=0;footballer.place=0;footballer.pursuing=false;footballer.gait=0;footballer.side_gait=0
	footballer.boost=0;footballer.new_turn=true;footballer.target=footballer.facing;footballer.last_face=footballer.facing;footballer.held_ticks=0;footballer.has_ball=false
	footballer.stride=0;footballer.idle=0;footballer.moving=false;footballer.overlay=0;footballer.kick_graphic=0;footballer.approach=false
	footballer.goal_task=nil;celebration.pending=celebration.pending-1
end
return {run=run}
