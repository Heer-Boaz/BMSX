local motion<const> = require('game/celebration_motion')
local player<const> = require('game/player')
local sound<const> = require('game/sound')
local rng<const> = require('game/random').advance
local wait<const> = coroutine.yield
-- 246f2: the negative separator switches from constant steps to drag.
rodata trip_dwell: u8[] = {5,7,7,50,8,8,8,7}
rodata protest_offset: u16[] = {256,112,128,224,272,272}
rodata protest_face: u8[] = {160,224,96,32}
rodata protest_base: u16[] = {0x4e7,0x4eb,0x4e3,0x4df}
rodata protest_hold: u8[] = {45,8,36,7,42,7,30,7,39,8,40,8,30,8,44,7}

-- 24542: one to three teammates approach the official from their own
-- side, then play their authored four-cell objection while task 30 waits.
local protest<const> = function(m,a,g)
	local r<const> = m.ref
	local x<const>,y<const> = r.x//65536,r.y//65536
	local i<const> = a.protest*2
	a.scene_step,a.scene_frac=0,0
	motion.line(m,a,x+protest_offset[i]*(x<a.x and 1 or -1),
		y+protest_offset[i+1]*(x>=a.x and r.facing>=128 and -1 or 1),24,false)
	g.protesters=g.protesters-1
	local k<const> = (a.x<r.x//65536 and 1 or 0)+(a.y<r.y//65536 and 2 or 0)
	a.facing=protest_face[k]
	local base<const> = protest_base[k]
	repeat
		local choice<const> = ((rng(m)&6)>>1)*4
		for pose=0,3 do
			a.graphic=base+pose;a.layer2,a.layer3=0,0
			for n=0,protest_hold[choice+pose] do wait() end
		end
	until g.leave_group
	a.protest=nil;a.set_task=nil;a.place=0;a.task=0;a.target=a.facing
end

-- 1ae40/1ae86: choose teammates by Manhattan distance to the referee
-- (ties go to the last record); retain the sign/side of each running actor.
local gather<const> = function(m,g)
	local a<const>,r<const> = g.offender,m.ref
	local count=rng(m)&3
	if count==3 then count=1 end
	g.protesters=count+1
	for n=0,count do
		local best,d=nil,65535
		for i=a.side*11+1,a.side*11+10 do
			local p<const> = m.players[i]
			if p~=a and not p.sent_off and not p.set_task then
				local dist<const> = math.abs(p.x-r.x//65536)+math.abs(p.y-r.y//65536)
				if dist<=d then d,best=dist,p end
			end
		end
		best.protest=n;best.set_task=coroutine.wrap(protest)
	end
end

-- 24448: the offender faces the official. His reaction begins when the
-- official actually raises the card, independent of the scrolling caption.
local cautioned<const> = function(m,a,g)
	-- 1af90 diverts the field task; a positive bb24 pose must not
	-- resume after the official releases its player at the free kick.
	a.action=0;a.pose_stride=8;a.play=0;a.sliding=false;a.z=0;a.turn_graphic=0;a.pivot_left=0
	local h<const> = a.y<m.ref.y//65536 and 64 or 192
	a.facing=a.facing&0xf8
	while a.facing~=h do
		motion.turn(a,h);player.stand(a,((a.facing+16)&255)>>5);wait()
	end
	while not g.raised do player.stand(a,h>>5);wait() end
	local base<const> = g.red and 0x4d7+(h==192 and 4 or 0) or 0x4d1+(h==192 and 3 or 0)
	local pose,age=0,0
	while not g.release_actor do
		a.graphic=base+pose;a.layer2,a.layer3=0,0;wait()
		age=age+1
		if age==(g.red and 8 or 9) then
			if g.red then pose=math.min(3,pose+1) else pose=pose==2 and 1 or pose+1 end
			age=0
		end
	end
	if g.red then
		local sign<const> = a.side==0 and 1 or -1
		a.scene_step,a.scene_frac=0,0
		motion.line(m,a,-0xb00*sign,0x1900,28,false)
		motion.line(m,a,-0xb00*sign,0x1a80,28,false)
		motion.line(m,a,-0xa00*sign,0x1b60,28,false)
		a.target=sign==1 and 0 or 128
		local dx<const> = 28*sign
		g.exit_wait=180
		for part=1,2 do
			local end_x<const> = part==1 and 0 or 0xd00*sign
			repeat
				a.x=a.x+dx;motion.turn(a,a.target);motion.stride(a,28,0xb9,80);wait()
			until ((a.x-end_x)~(a.x-end_x-dx))&0x8000~=0
			if part==1 and rng(m)&0x8000==0 then
				-- 24706: the trip at midfield is optional and shortens
				-- the controller's post-exit delay by the same 120 ticks.
				sound.play(0x1e);g.exit_wait=60
				local v=dx<<16
				for p=0,7 do
					a.graphic=0x2b1+8*p+((a.facing+16)&255)//32
					for n=1,trip_dwell[p] do
						local vx<const> = v//65536
						if p<3 then a.x=a.x+vx
						elseif vx < -1 or vx > 1 then
							-- 2475a: -1, 0 and +1 neither move nor decay.
							a.x=a.x+vx;v=v-v//8
						end
						wait()
					end
				end
			end
		end
		g.exited=true
	end
	a.set_task=nil;a.place=0;a.task=0;a.target=a.facing
end
return {cautioned=cautioned,gather=gather}
