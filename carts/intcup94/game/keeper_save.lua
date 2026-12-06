local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local pose<const> = require('game/keeper_pose')
local skill<const>: *u8 = geo.keeper_skill

-- 11fba / 12044. A touch is conditional on the ball's live box and
-- vertical difference, not on completion of a jump or predicted arrival.
local contact<const> = function(m,a,parry_only)
	if a.touched or m.phase==4 or m.phase==2 or m.phase==8 or m.ball.flags&0x100~=0 then return end
	local b<const> = m.ball
	if (((b.x//65536-a.x)+64)&65535)>128 or (((b.y//65536-a.y)+48)&65535)>96 or
		((b.z//65536-a.z)&65535)>=(a.low_jump and 0x1c0 or 0x218) then return end
	a.touched=true
	a.vx,a.vy=a.vx//2,a.vy//2
	if not parry_only then
		local r<const> = rng(m)&15
		if r~=15 and r<=skill[m.round-1] then
			sound.play(0x1f) -- 1200a
			-- 12002 starts the keeper-possession stoppage (1ac50 #4).
			-- The held-ball service is a separate match restart task.
			if m.owner then m.owner.has_ball=false end
			m.history=(m.history<<1)&65535;m.owner=a;a.has_ball=true;m.phase=4;b.parked=true
			b.flags=(b.flags&0x37fe)|0x8000|(a.side<<14)|a.side
			return
		end
	end
	b.vz=math.max(0,b.vz);b.speed=b.speed//2
	b.heading=((a.side==0 and 128 or 0)+(rng(m)&63)-32)&255
end

local motion<const> = require('game/keeper_motion')

-- 11af0..12160. Separate run-to-intercept, set, airborne and recovery
-- counters. Neither camera visibility nor a missing opponent changes time.
local advance<const> = function(m,a)
	local b<const> = m.ball
	local seq<const> = a.sequence
	a.layer2=0;a.layer3=0
	if a.mode==1 then
		if b.flags&0x8000~=0 or (b.vz<=0 and b.z>>16==0) then a.mode=0;return false end
		if a.run_ticks>0 then
			a.run_ticks=a.run_ticks-1
			motion.move(a,a.vx,a.vy);a.gait=(a.gait+8)&65535
			if ((b.heading+32)&127)<64 then
				a.move_heading=geo.polar(b.x//65536-a.x,b.y//65536-a.y)
				a.facing=geo.turn_toward(a.facing,a.move_heading);a.motion=2
			else a.motion=1 end
			return true
		end
		if a.jump_ticks==0 and not a.diving then
			a.facing=(b.heading+128)&255
			if a.wait_ticks<=0 then a.mode=0;return false end
			a.mode=5
		end
		if a.diving then a.vx,a.vy=geo.vector(a.jump_heading,a.jump_stride) end
		if seq==4 then a.base=0x104d+(a.jump_heading>=128 and 6 or 0)+(a.side==0 and 12 or 0)
		elseif seq==3 then a.base=0x1065+(a.jump_heading>=128 and 8 or 0)+(a.side==0 and 16 or 0)
		elseif seq==2 then a.base=0x1085+15*(((a.facing+16)&255)>>5)
		elseif seq==1 then a.base=0xff5+8*(((a.facing+16)&255)>>5)
		else a.base=(seq==6 and 0x1035 or 0xfdd)+(a.jump_heading>=128 and 6 or 0)+(a.side==0 and 12 or 0) end
		if a.mode~=5 then a.mode=2 end
	end
	if a.mode==5 then
		if a.wait_ticks==0 or b.flags&0x8000~=0 or (b.vz<=0 and b.z>>16==0) then a.mode=0;return false end
		a.wait_ticks=a.wait_ticks-1
		a.motion=3
		return true
	end
	if a.mode==2 then
		if a.wait_ticks>0 and m.phase==8 then a.mode=0;return false end -- 11cd0
		if a.wait_ticks>0 then
			a.wait_ticks=a.wait_ticks-1;a.graphic=a.base+(seq==2 and 0 or 1)
			return true
		end
		a.base=a.base+(seq==2 and 1 or 2);a.apex=false;a.mode=3
	end
	if a.mode==3 then
		if a.diving then motion.move(a,a.vx,a.vy);motion.clamp(a) end
		a.jump_vz=a.jump_vz+a.gravity;a.fz=a.fz+a.jump_vz
		-- 11da2 and 11dc4 both step on the transition into descent.
		if seq==2 and not a.apex and a.jump_vz<0 and a.fz>0 then
			a.apex=true
			if a.diving then motion.move(a,a.vx,a.vy);motion.clamp(a) end
			a.jump_vz=a.jump_vz+a.gravity;a.fz=a.fz+a.jump_vz
		end
		a.z=a.fz//65536;a.draw_z=a.z
		if a.z>0 then
			contact(m,a,seq==5 or seq==6)
			a.graphic=a.base
			if seq==5 and math.abs(a.jump_vz)<=65536 then a.graphic=a.base+1 end
			if seq==2 and a.jump_vz<0 then a.graphic=a.base+1 end
			if a.has_ball then pose.airborne(a,seq==2 and a.apex and 1 or 0) end
			return true
		end
		a.z=0;a.fz=0;a.draw_z=0;a.mode=4;a.recover=0
	end
	local n<const> = a.recover
	local oct<const> = (a.facing>>5)&7
	if seq==4 or seq==2 then
		if n<8 then a.graphic=a.base+(seq==4 and 1 or 2)
		elseif n<24 then
			local base<const> = seq==4 and 0x1089+15*oct or a.base+3
			a.graphic=base+((n-8)>>2)
		else a.mode=0;return false end
	elseif seq==3 then
		if n>=16 then a.mode=0;return false end
		a.graphic=a.base+1+(n>>3)
	elseif seq==6 then
		if n>=24 then a.mode=0;return false end
		a.graphic=a.base+1+(n>>3)
	else
		if n>=12 then a.mode=0;return false end
		a.graphic=a.base+(seq==5 and 2 or 1)+(seq==1 and n>=6 and 1 or 0)
	end
	if seq<=4 then contact(m,a,false) end
	if a.has_ball then
		local stage
		if seq==4 then stage=n<8 and 1 or 2+((n-8)>>2)
		elseif seq==2 then stage=n<8 and 2 or 3+((n-8)>>2)
		elseif seq==3 then stage=1+(n>>3)
		else stage=n<6 and 1 or 2 end
		pose.airborne(a,stage)
	end
	a.recover=n+1
	return true
end
return {advance=advance}
