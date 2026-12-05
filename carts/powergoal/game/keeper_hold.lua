local pose<const> = require('game/keeper_pose')
local contact<const> = require('game/keeper_contact')
local geom<const> = require('game/geometry')
local ball<const> = require('game/ball')
local sound<const> = require('audio/match').request
local s16<const> = require('game/words').signed16

-- 30460 with match request 5. The random byte at 40e860 and the frame at
-- 408114 select different branches; the other choice uses ranked teammates.
local target<const> = function(m,k)
	if (m.tick & 3)~=0 then
		local j<const> = s16(m.rng) // 4096
		return ((k.side==1 and 0 or 128)+j) & 255,0x1200+(((m.rng & 255) ~ 128)-128)*8
	end
	local t<const> = m.teams[k.side]
	local a<const> = t[t.ball_order[1+((m.rng >> 8) & 1)]]
	return geom.polar(a.x-k.x,a.y-k.y)
end

local control<const> = function(k,keys)
	local f=k.facing & 255
	local target=f
	if (keys & 1)~=0 then target=k.side==1 and 0x10 or 0x70
	elseif (keys & 2)~=0 then target=k.side==1 and 0xf0 or 0x90
	elseif (keys & 4)~=0 then target=0 elseif (keys & 8)~=0 then target=128 end
	if target~=f then f=(f+(((f-target) & 128)~=0 and 1 or -1)) & 255 end
	if k.side==1 then
		if f<128 then f=math.min(f,64) else f=math.max(f,192) end
	elseif f<128 then f=math.max(f,64) else f=math.min(f,192) end
	k.facing=(k.facing & 0xff00) | f
	if (keys & 16)~=0 then k.intent=1 elseif (keys & 32)~=0 then k.intent=2 end
end

-- 1e878: a bounce that reaches the hand returns to holding in this slot.
local bounce<const> = function(m,k,keys)
	local b<const> = m.ball
	b.x,b.y=(k.x+(k.side==1 and 128 or -128)) & 0xffff,k.y
	if s16(b.z)<=0 then b.vz=-b.vz; sound(m,0x7e) end
	b.z=(b.z+(b.vz >> 16)) & 0xffff
	if s16(b.z)<0 then b.z=0 end
	b.vz=b.vz-0x10000
	if (b.vz >> 16)==0 or s16(b.z)>=0x100 then k.timer,m.ball_stopped=30,true; return false
	else
		pose.body(k,k.sequence,false)
		if s16(k.hold_time)>10 then k.hold_time=k.hold_time-1 end
		if m.teams[k.side].human then control(k,keys) end
		k.action=0x1e878; return true
	end
end

-- Original state13. The countdown gives the human a one-second aim lock,
-- then A throws / B punts. A release happens at the FIRST issue of pose
-- index 4/6, not on button press or when the wind-up animation finishes.
local advance<const> = function(m,k,keys)
	local b<const> = m.ball
	local human<const> = m.teams[k.side].human
	local pc=k.action
	if pc==0x1e600 then sound(m,0x6e); pc=0x1e60a end
	if pc==0x1e60a then
		m.phase,m.taker,m.restart_side='keeper',k,k.side
		k.hold_time,k.facing,k.moved_speed=240,k.side==1 and 0 or 128,0
		pose.reset(k)
		b.flags,b.x,b.y,b.z,b.angle=b.flags | 0x800,k.x,k.y,0x100,k.facing
		k.timer,k.intent=20,0
		if not human then k.hold_time=60+(m.tick & 63) end
		if (m.tick & 1)==0 then pc=0x1e93c
		elseif (m.tick & 2)==0 then pc=0x1e760 else pc=0x1e7ea end
	end
	if pc==0x1e878 then
		if bounce(m,k,keys) then return end
		pc=0x1e93c
	end
	if pc==0x1e93c or pc==0x1e760 or pc==0x1e7ea then
		if pc==0x1e93c then pose.reset(k); k.moved_speed=0 end
		pose.select(k,pc==0x1e93c and 0x20c1c or (pc==0x1e760 and 0x20ab8 or 0x20b6a),b.last_launch)
		b.flags,b.z,k.dir=b.flags | 0x800,0x100,geom.octant(k.facing)
		contact.position(k,b,0x1fcda)
		if pc==0x1e93c and k.timer==0 then
			b.vz=(b.vz & 0xffff) | 0xfff00000
			m.ball_stopped=false
			pose.reset(k); pose.select(k,0x20cce,b.last_launch)
			k.action=0x1e878
			-- 1e86a falls through to the first bounce in this slot.
			bounce(m,k,keys); return
		end
		if pc==0x1e93c then k.timer=(k.timer-1) & 0xffff end
		if human and s16(k.hold_time)<=180 then
			control(k,keys)
			if k.intent==1 then pc=0x1e9e8 elseif k.intent==2 then pc=0x1eb16 end
		end
		if pc~=0x1e9e8 and pc~=0x1eb16 then
			k.hold_time=(k.hold_time-1) & 0xffff
			if k.hold_time==0 then pc=pc==0x1e93c and 0x1e9e8 or 0x1eb16
			else pose.hand(k,false); pose.body(k,k.sequence,false); k.action=pc; return end
		end
	end
	if pc==0x1e9e8 or pc==0x1eb16 then
		if not human then
			k.facing,k.release_distance=target(m,k)
			pc=s16(k.release_distance)>0x1300 and 0x1eb16 or 0x1e9e8
		end
		local punt<const> = pc==0x1eb16
		if punt then b.flags,b.vz=b.flags | 0x800,b.vz & 0xffff else b.flags=b.flags & 0xf7ff end
		b.angle,k.dir,k.intent=k.facing,geom.octant(k.facing),0
		pose.reset(k)
		pc=punt and 0x1eb5c or 0x1ea2a
	end
	if pc==0x1ea2a or pc==0x1eb5c then
		local punt<const> = pc==0x1eb5c
		k.flags=k.flags | 0x2000
		pose.select(k,punt and 0x2002a or 0x1fd42,b.last_launch)
		local gate<const> = punt and 6 or 4
		if k.frame<gate then
			if punt then
				contact.position(k,b,0x1fcda)
				if b.z~=0 then
					if s16(b.z)<0 then b.z=0 else b.z,b.vz=(b.z+(b.vz >> 16)) & 0xffff,b.vz-0x10000 end
				end
			else b.z=0x100 end
		end
		if k.intent==0 and k.frame==gate then
			local distance, speed=k.release_distance,0x30
			if human then distance=punt and 0x1800 or 0x1000; speed=punt and 64 or 48 end
			b.flags=b.flags & 0xf7ff
			m.ball_stopped=false
			sound(m,punt and 0x7c or 0x5b)
			ball.pass(m,k,k.facing,distance,speed,punt and 0 or b.curve,not punt)
			if not punt then b.x,b.y=(k.x+(k.side==1 and 48 or -48)) & 0xffff,k.y end
			m.phase,k.intent='play',1
		end
		pose.hand(k,false)
		if pose.body(k,k.sequence,false) then k.action=punt and 0x1ec00 or 0x1eab0; return end
		if not punt then contact.move(k,k.facing,k.run >> 2)
		elseif k.frame>=3 and (k.frame<=6 or k.frame==8) then contact.move(k,k.facing,k.run) end
		k.action=pc; return
	end
	local punt<const> = pc==0x1ec00 or pc==0x1ec0e
	if pc==0x1eab0 or pc==0x1ec00 then
		if not punt then k.flags=k.flags & 0xdfff end
		k.timer=0; pose.reset(k)
	end
	pose.body(k,0x21894,true)
	if k.timer>60 then
		if punt then k.flags=k.flags & 0xdfff end
		k.action=0x1e18e
	else k.timer=(k.timer+1) & 0xffff; k.action=punt and 0x1ec0e or 0x1eac2 end
end
return {advance=advance}
