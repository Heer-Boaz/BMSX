local field_kit<const> = require('content/footballer_poses')
local cues<const> = require('audio/field_cues')
local motion<const> = require('game/celebration_motion')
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
local protest<const> = function(footballer,match,restart)
	local r<const> = match.ref
	local x<const>,y<const> = r.x//65536,r.y//65536
	local i<const> = footballer.protest*2
	footballer.scene_step,footballer.scene_frac=0,0
	motion.line(match,footballer,x+protest_offset[i]*(x<footballer.x and 1 or -1),
		y+protest_offset[i+1]*(x>=footballer.x and r.facing>=128 and -1 or 1),24,false)
	restart.protesters=restart.protesters-1
	local k<const> = (footballer.x<r.x//65536 and 1 or 0)+(footballer.y<r.y//65536 and 2 or 0)
	footballer.facing=protest_face[k]
	local base<const> = protest_base[k]
	repeat
		local choice<const> = ((rng(match)&6)>>1)*4
		for pose=0,3 do
			footballer.graphic=base+pose;footballer.layer2,footballer.layer3=0,0
			for n=0,protest_hold[choice+pose] do wait() end
		end
	until restart.leave_group
	footballer.protest=nil;footballer.set_task=nil;footballer.place=0;footballer.task=0;footballer.target=footballer.facing
end

-- 1ae40/1ae86: choose teammates by Manhattan distance to the referee
-- (ties go to the last record); retain the sign/side of each running actor.
local gather<const> = function(match,restart)
	local footballer<const>,r<const> = restart.offender,match.ref
	local count=rng(match)&3
	if count==3 then count=1 end
	restart.protesters=count+1
	for n=0,count do
		local best,d=nil,65535
		for i=footballer.side*11+1,footballer.side*11+10 do
			local p<const> = match.players[i]
			if p~=footballer and not p.sent_off and not p.set_task then
				local dist<const> = math.abs(p.x-r.x//65536)+math.abs(p.y-r.y//65536)
				if dist<=d then d,best=dist,p end
			end
		end
		best.protest=n;best.set_task=coroutine.wrap(protest)
	end
end

-- 24448: the offender faces the official. His reaction begins when the
-- official actually raises the card, independent of the scrolling caption.
local cautioned<const> = function(footballer,match,restart)
	-- 1af90 diverts the field task; a positive bb24 pose must not
	-- resume after the official releases its player at the free kick.
	footballer.action=0;footballer.pose_stride=8;footballer.play=0;footballer.sliding=false;footballer.z=0;footballer.turn_graphic=0;footballer.pivot_left=0
	local h<const> = footballer.y<match.ref.y//65536 and 64 or 192
	footballer.facing=footballer.facing&0xf8
	while footballer.facing~=h do
		motion.turn(footballer,h);footballer:stand(((footballer.facing+16)&255)>>5);wait()
	end
	while not restart.raised do footballer:stand(h>>5);wait() end
	local base<const> = restart.red and 0x4d7+(h==192 and 4 or 0) or 0x4d1+(h==192 and 3 or 0)
	local pose,age=0,0
	while not restart.release_actor do
		footballer.graphic=base+pose;footballer.layer2,footballer.layer3=0,0;wait()
		age=age+1
		if age==(restart.red and 8 or 9) then
			if restart.red then pose=math.min(3,pose+1) else pose=pose==2 and 1 or pose+1 end
			age=0
		end
	end
	if restart.red then
		local sign<const> = footballer.side==0 and 1 or -1
		footballer.scene_step,footballer.scene_frac=0,0
		motion.line(match,footballer,-0xb00*sign,0x1900,28,false)
		motion.line(match,footballer,-0xb00*sign,0x1a80,28,false)
		motion.line(match,footballer,-0xa00*sign,0x1b60,28,false)
		footballer.target=sign==1 and 0 or 128
		local dx<const> = 28*sign
		restart.exit_wait=180
		for part=1,2 do
			local end_x<const> = part==1 and 0 or 0xd00*sign
			repeat
				footballer.x=footballer.x+dx;motion.turn(footballer,footballer.target);motion.stride(footballer,28,field_kit.run,80);wait()
			until ((footballer.x-end_x)~(footballer.x-end_x-dx))&0x8000~=0
			if part==1 and rng(match)&0x8000==0 then
				-- 24706: the trip at midfield is optional and shortens
				-- the controller's post-exit delay by the same 120 ticks.
				sound.play(cues.body_hit);restart.exit_wait=60
				local v=dx<<16
				for p=0,7 do
					footballer.graphic=0x2b1+8*p+((footballer.facing+16)&255)//32
					for n=1,trip_dwell[p] do
						local vx<const> = v//65536
						if p<3 then footballer.x=footballer.x+vx
						elseif vx < -1 or vx > 1 then
							-- 2475a: -1, 0 and +1 neither move nor decay.
							footballer.x=footballer.x+vx;v=v-v//8
						end
						wait()
					end
				end
			end
		end
		restart.exited=true
	end
	footballer.set_task=nil;footballer.place=0;footballer.task=0;footballer.target=footballer.facing
end
return {cautioned=cautioned,gather=gather}
