local pose<const> = require('game/keeper_pose')
local contact<const> = require('game/keeper_contact')
local plan<const> = require('game/keeper_plan')
local hold<const> = require('game/keeper_hold')
local geom<const> = require('game/geometry')
local claim<const> = require('game/ball').claim
local s16<const> = require('game/words').signed16
local rom<const>: *u16 = require('game/rom_data').keeper_sequences
local sound<const> = require('audio/match').request

-- State5/6: rush the loose ball or the real outfield owner, stop his slot,
-- play the contact and resume it with a reaction. No proximity-based steal.
local challenge<const> = function(m,k)
	local b<const> = m.ball
	local pc=k.action
	if pc==0x1d85e then k.flags=k.flags & 0x5fff; pose.reset(k); pc=0x1d870 end
	if pc==0x1d870 then
		k.facing=geom.keeper_polar(b.x-k.x,b.y-k.y)
		k.face_ball,k.dir=k.facing,geom.octant(k.facing)
		pose.body(k,0x21930,true)
		if m.phase~='play' then k.action=0x1bf86; return end
		if contact.test(m,k,false) then claim(b,k) end
		if k.clearance then k.action=0x1dd96
		elseif (k.flags & 64)~=0 then k.action=0x1d914
		elseif not contact.allowed(m,k,b.x,b.y) then k.action=0x1de34
		elseif (b.flags & 0x8000)~=0 then k.action=0x1daac
		else contact.move(k,k.facing,k.run); k.action=pc end
		return
	end
	if pc==0x1daac then
		k.flags=k.flags & 0x5fff; pose.reset(k); k.opponent=b.owner
		k.face_ball=geom.keeper_polar(b.x-k.x,b.y-k.y); k.dir=geom.octant(k.face_ball); pc=0x1dae2
	end
	if pc==0x1dae2 then
		if (m.tick & 7)==0 then k.face_ball=geom.keeper_polar(b.x-k.x,b.y-k.y); k.dir=geom.octant(k.face_ball) end
		pose.body(k,0x21930,true)
		if m.phase~='play' then k.action=0x1bf86; return end
		if (b.flags & 0x2000)~=0 then k.action=0x1e18e; return end
		if (b.flags & 0x1000)~=0 and math.abs(s16(b.x))<=0x1c00 then
			plan.shot(k,b); k.action=k.mode==0x48 and 0x1e006 or 0x1c370; return
		end
		k.opponent=b.owner
		if (b.owner.flags & 64)==0 then k.action=0x1bf86; return end
		local angle<const>,dist<const> = geom.keeper_polar(b.x-k.x,b.y-k.y)
		k.facing=angle
		if s16(dist)<0x80 then k.action=0x1dc02
		elseif not plan.near(b.x,b.y) then k.action=0x1de34
		else contact.move(k,k.facing,(k.opponent.dribble+8) & 0xffff); k.action=pc end
		return
	end
	if pc==0x1dc02 then
		if m.phase~='play' then k.action=0x1bf86; return end
		k.moved_speed,k.opponent=0,b.owner
		local v<const> = k.opponent
		if v==k then contact.hold_match(m,k); k.action=0x1e600; return end
		if v.side==k.side then k.action=0x1bf86; return end
		v.flags,v.keeper_captive=v.flags & 0xffbf,true
		claim(b,k); b.flags=b.flags & 0xf7ff
		v.y,v.facing=k.y,(k.facing & 0xff00) | ((k.facing+128) & 255)
		pose.reset(k); k.intent=0; pc=0x1dcce
	end
	if pc==0x1dcce then
		if pose.body(k,0x21f14,true) then
			b.flags=(b.flags & 0xbfff) | (k.side << 14) | 0x800
			b.x,b.y,b.z,k.action=k.x,k.y,256,0x1d914; return
		end
		local v<const> = k.opponent
		if s16(k.frame)<2 then v.graphic=0x146e+(v.facing >> 5) end
		if k.frame==2 and k.intent==0 then
			v.keeper_captive,v.pending,v.attacker,v.action=false,v.pending | 4,k,0x168d6
			sound(m,0x6c); k.intent=1
		end
		k.action=pc; return
	end
	if pc==0x1d914 then
		contact.hold_match(m,k); k.height=0; pose.reset(k)
		if math.abs(s16(k.x))>0x1c00 then
			k.overlay=0x226f0; pose.hand(k,true); pose.body(k,0x21f24,true); k.action=0x1cace; return
		end
		pose.select(k,0x21098,b.last_launch)
	end
	-- 1da12 recovery of the held ball.
	k.moved_speed=0; pose.hand(k,false)
	if pose.body(k,k.sequence,false) then k.action=0x1e60a; return end
	b.speed,b.z=0,(k.height+64) & 0xffff; contact.position(k,b,0x1fcda); k.action=0x1da12
end

-- State13 also has a pre-possession lofted approach. 1ec66 is the high
-- branch in the supplied program, not the held-state13 shortcut.
local approach<const> = function(m,k,keys)
	local b<const> = m.ball
	local pc=k.action
	if pc==0x1e364 then
		k.flags,k.settled=k.flags & 0x5fff,false; pose.reset(k)
		if k.mode==2 then
			k.timer=(k.loft_ticks-12) & 0xffff
			k.face_ball=(b.angle & 0xff00) | ((b.angle+128) & 255); pc=0x1ec8c
		else pc=0x1e384 end
	end
	if pc==0x1ec8c then
		k.timer=(k.timer-1) & 0xffff
		if k.timer==0 then
			k.facing,k.dir,k.intent=k.face_ball,geom.octant(k.face_ball),0; pose.reset(k)
			if (m.rng >> 8)>k.reception then k.directed=false; pc=0x1ef4a
			else pc=0x1edf8 end
		end
	end
	if pc==0x1ec8c or pc==0x1e384 then
		pose.body(k,k.settled and (pc==0x1ec8c and 0x218ac or 0x21894) or 0x21930,true)
		if contact.test(m,k,false) then claim(b,k) end
		if k.clearance then k.action=0x1dd96; return end
		if (b.flags & 0x8000)==0 and b.speed==0 then k.action=0x1bf86; return end
		if (k.flags & 64)~=0 and pc==0x1e384 then contact.hold_match(m,k); k.action=0x1e520; return end
		if (b.flags & 0x8000)~=0 and b.owner~=k then k.action=0x1bf86; return end
		if pc==0x1e384 then k.face_ball=k.ball_angle end
		local a<const>,d<const> = geom.keeper_polar(k.loft_x-k.x,k.loft_y-k.y)
		if d<64 then k.settled=true; pose.reset(k); k.dir=geom.octant(k.ball_angle)
		else k.facing,k.dir=a,geom.octant(a); contact.move(k,a,k.run) end
		k.action=pc; return
	end
	if pc==0x1edf8 or pc==0x1ef4a then
		local catches<const> = pc==0x1edf8
		k.sequence=catches and 0x21f34 or 0x21f74
		if catches then k.overlay=0x226f2 end
		if k.timer>=24 then
			sound(m,0x74); k.height=0
			if catches and (k.flags & 64)~=0 then k.action=0x1e60a; hold.advance(m,k,keys)
			else pose.body(k,k.sequence,true); k.action=0x1e18e end
			return
		end
		k.height=rom[((0x227e6-0x21894) >> 1)+k.timer]
		if catches and (k.flags & 64)~=0 then pose.hand(k,true) end
		pose.body(k,k.sequence,true)
		if contact.test(m,k,false) then
			if catches then claim(b,k) else contact.parry(m,k) end
		end
		if catches and (k.flags & 64)~=0 then
			if k.intent==0 then sound(m,0x6e); k.intent,b.speed,m.ball_stopped=1,0,true end
			b.x,b.y,b.z,b.angle=k.x,(k.y+(((k.face_ball-1) & 0xffff)<=125 and 1 or -1)) & 0xffff,(k.height+0x300) & 0xffff,k.facing
		end
		k.timer,k.action=k.timer+1,pc; return
	end
	if pc==0x1e520 then
		k.moved_speed=0; sound(m,0x6e); k.timer=30; pose.reset(k)
		k.sequence,k.overlay=0x21f24,0x226f0
		k.facing=(b.angle & 0xff00) | ((b.angle+128) & 255); b.angle,k.dir=k.facing,geom.octant(k.facing)
	end
	k.timer=(k.timer-1) & 0xffff
	if k.timer==0 then k.action=0x1e60a; return end
	b.speed,b.x,b.y,b.z=0,k.x,k.y,(k.height+256) & 0xffff
	local aim<const> = k.side==1 and 0 or 128
	if (k.facing & 255)~=aim then
		k.facing=(k.facing & 0xff00) | ((k.facing+(((k.facing-aim) & 128)~=0 and 1 or -1)) & 255)
	end
	pose.hand(k,true); pose.body(k,k.sequence,true); k.action=0x1e5ac
end
return {challenge=challenge,approach=approach}
