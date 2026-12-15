local pose<const> = require('game/keeper_pose')
local contact<const> = require('game/keeper_contact')
local bound<const> = require('game/field').bound
local geom<const> = require('game/geometry')
local claim<const> = require('game/ball').claim
local s16<const> = require('game/words').signed16
local rom<const>: *u16 = require('game/rom_data').keeper_sequences
local sound<const> = require('audio/match').request

local inside<const> = function(x) return math.abs(s16(math.abs(s16(x))+256))<=0x1c00 end
local takeover<const> = function(k,b)
	if (b.flags & 0x8000)~=0 and b.owner~=k then
		if s16(k.stride)>=4 then k.stride=k.stride-4 end
		k.timer=(k.timer+3) & 0xffff
	end
end

-- Original state 2. Local PC transitions consume no time; setting k.action
-- and returning is a real 1bed0 keeper-task boundary. In particular a parry
-- in 1c598 begins its recoil NOW, a parry in 1c3d4 begins on the next tick.
local advance<const> = function(m,k)
	local b<const> = m.ball
	local pc=k.action
	if pc==0x1c370 then
		pose.reset(k); k.flags=k.flags & 0x5fff
		k.timer=k.move_ticks
		if k.forced then k.timer=0; if k.mode==0x40 and not k.force_ready then k.mode=0x44 end end
		k.face_ball=(b.last_launch & 0xff00) | ((b.last_launch+128) & 255)
		k.intent=0
		if k.mode~=0x42 then k.stride=k.mode>0x42 and k.dive_speed or k.run end
		pc=0x1c3d4
	end
	if pc==0x1c3d4 and k.timer==0 then k.timer=k.wait_ticks; pose.reset(k); pc=0x1c598 end
	if pc==0x1c598 and k.timer==0 then pose.reset(k); pc=0x1c714 end
	if pc==0x1c3d4 or pc==0x1c598 then
		local moving<const> = pc==0x1c3d4
		k.timer=(k.timer-1) & 0xffff
		if moving then
			pose.body(k,0x21930,true)
			if m.phase=='goal' or (b.flags & 0x3000)==0 then k.action=0x1bf86; return end
		end
		if contact.test(m,k,false) then
			if k.forced or (not k.lofted and ((m.rng >> 8) & 15)+24<s16(b.protection)) then
				sound(m,0x6f); k.directed=false; contact.parry(m,k)
				if moving then k.action=0x1cbd0; return end
				pc=0x1cbd0
			else claim(b,k) end
		end
		if pc~=0x1cbd0 then
			if k.clearance then k.action=0x1dd96; return end
			if (b.flags & 0x3000)==0 then
				if (k.flags & 64)==0 then
					if not moving then pose.body(k,0x218ac,true) end
					k.action=0x1bf86; return
				end
				sound(m,0x6e); k.jump=0; contact.hold_match(m,k); pc=0x1c964
			else
				if moving then contact.move(k,k.facing,k.stride) else pose.body(k,0x218ac,true) end
				k.action=pc; return
			end
		end
	end
	if pc==0x1c714 then
		k.flags=k.flags | 0x8000; pose.reset(k)
		if k.mode>0x40 then pc=0x1cc36
		else
			k.stride=0
			if ((b.flags >> 14) & 1)==k.side then k.jump=0 end
			if k.jump~=0 and not k.lofted and (m.rng >> 8)>k.reception then pc=0x1cfc6
			else k.overlay,k.sequence,pc=0x226f2,0x21f34,0x1c7ae end
		end
	end
	if pc==0x1c7ae then
		if k.jump==0 then
			k.height,k.sequence=0,0x218ac
			if k.clearance then k.action=0x1dd96; return end
		else k.height=rom[((0x227e6-0x21894) >> 1)+s16(k.timer)] end
		if (k.flags & 64)~=0 then pose.hand(k,true) end
		pose.body(k,k.sequence,true)
		if contact.test(m,k,false) then
			if k.forced then sound(m,0x6f); k.directed=false; contact.parry(m,k); k.action=0x1cbd0; return end
			claim(b,k)
		end
		contact.move(k,k.facing,k.stride); bound(k)
		if k.timer>=24 then
			if k.clearance then k.action=0x1dd96; return end
			if (k.flags & 64)==0 then k.height,k.action=0,0x1e18e; return end
			pc=0x1c964
		elseif (k.flags & 64)~=0 then
			if k.intent==0 then sound(m,0x6e); k.intent,b.speed=1,0; contact.hold_match(m,k) end
			b.z,b.angle,k.dir=(k.height+0x300) & 0xffff,k.facing,geom.octant(k.face_ball)
			contact.position(k,b,0x1fcda)
			if k.jump==0 then sound(m,0x6e); pc=0x1c964 end
		end
		if pc==0x1c7ae then k.timer,k.action=(k.timer+1) & 0xffff,pc; return end
	end
	if pc==0x1cc36 then
		if s16(k.iy)>0x1480 or s16(k.iy)<0xb80 or ((b.flags >> 14) & 1)==k.side then
			pose.body(k,k.sequence,true); k.action=0x1e006; return
		end
		if k.mode~=0x42 then k.stride=k.dive_speed end
		local dx<const>,dy<const> = geom.keeper_vector(k.facing,k.stride)
		local forbidden<const> = not contact.allowed(m,k,k.x+33*dx,k.y+33*dy)
		k.dir,k.flags=geom.octant(k.facing),k.flags | 0x8000
		pose.reset(k)
		if (m.rng >> 8)>k.catch_skill or forbidden then
			pose.select(k,0x20800,b.last_launch); k.directed=false; pc=0x1cf1a
		else pose.select(k,0x20312,b.last_launch); pc=0x1cce6 end
	end
	if pc==0x1cce6 or pc==0x1cf1a then
		local catches<const> = pc==0x1cce6
		k.height=k.low and 0 or rom[((0x22820-0x21894) >> 1)+s16(k.timer)]
		if catches then
			if (k.flags & 64)~=0 then pose.hand(k,false) end
			pose.body(k,k.sequence,false)
		end
		if contact.test(m,k,true) then
			if catches then claim(b,k)
			else sound(m,0x6f); contact.position(k,b,0x217be); b.z=k.height; contact.parry(m,k) end
		end
		takeover(k,b)
		contact.move(k,k.facing,k.stride); bound(k)
		if k.timer>=30 then
			if catches and (k.flags & 64)~=0 then k.flags=k.flags & 0x7fff; pc=0x1ceb0
			elseif catches then k.height,k.action=0,0x1cd94; return
			else pc=0x1cd94 end
		elseif catches and (k.flags & 64)~=0 then
			if k.intent==0 then
				sound(m,0x6e); sound(m,0x89); k.intent,b.speed=1,0; contact.hold_match(m,k)
			end
			contact.position(k,b,0x1ce90)
			b.z,b.angle,b.y=(k.height+0x80) & 0xffff,k.facing,(b.y+(((k.face_ball-1) & 0xffff)<=125 and 1 or -1)) & 0xffff
			if k.jump==0 then pc=0x1ceb0 end
		end
		if pc==0x1cce6 or pc==0x1cf1a then
			if not catches then pose.body(k,k.sequence,false) end
			k.timer,k.action=math.min(s16(k.timer)+1,30) & 0xffff,pc; return
		end
	end
	if pc==0x1cfc6 then
		local d<const> = k.side==1 and (b.angle-32) & 255 or (b.angle+32) & 255
		k.directed=(m.tick & 7)==0 and (k.side==1 and d>=64 and d<128 or k.side==0 and d<64)
		k.sequence=k.directed and 0x21f8c or 0x21f74
		pose.reset(k); pc=0x1cfd4
	end
	if pc==0x1cfd4 then
		k.height=rom[((0x227e6-0x21894) >> 1)+s16(k.timer)]
		if contact.test(m,k,false) then
			sound(m,0x6f); contact.position(k,b,0x217be); b.z=k.height; contact.parry(m,k)
		end
		contact.move(k,k.facing,k.stride); bound(k)
		if k.timer<24 then
			pose.body(k,k.sequence,true); k.timer,k.action=k.timer+1,pc; return
		end
		k.height=0
		if m.phase~='play' then k.action=0x1bf86; return end
		pc=0x1cd94
	end
	if pc==0x1c964 and k.forced then
		sound(m,0x6f); k.directed=false; contact.parry(m,k); pc=0x1cbd0
	end
	if pc==0x1cbd0 then
		pose.reset(k); k.timer=0; pose.select(k,0x20800,b.last_launch)
		contact.position(k,b,0x217be); b.z,k.height=k.height,0
		pc=0x1cbea
	end
	if pc==0x1cbea then
		if s16(k.timer)<30 then
			pose.body(k,k.sequence,false)
			contact.move(k,k.facing,16); bound(k); takeover(k,b)
			k.timer,k.action=(k.timer+1) & 0xffff,pc; return
		end
		pc=0x1cd94
	end
	if pc==0x1cd94 or pc==0x1ceb0 then
		k.flags,k.height=k.flags | (pc==0x1cd94 and 0x8000 or 0),0
		sound(m,0x6d); pose.reset(k); pose.select(k,pc==0x1cd94 and 0x20ec8 or 0x20d2c,b.last_launch)
		pc=pc==0x1cd94 and 0x1cdb4 or 0x1cecc
	end
	if pc==0x1cdb4 or pc==0x1cecc then
		k.moved_speed=0
		if pc==0x1cecc then pose.hand(k,false) end
		if not pose.body(k,k.sequence,false) then k.action=pc; return end
		if pc==0x1cdb4 then k.flags,k.action=k.flags & 0x7fff,0x1de34; return end
		if inside(k.x) then k.action=0x1e60a; return end
		pc=0x1cace
	end
	if pc==0x1c964 then
		k.flags=k.flags & 0x7fff
		if k.lofted or not inside(k.x) then pc=0x1cace
		else
			pose.reset(k); k.overlay,k.sequence=0x226f0,0x21f24
			k.timer=k.jump==0 and 20 or 0
			if k.jump~=0 then sound(m,0x74) end
			k.facing=(b.last_launch & 0xff00) | ((b.last_launch+128) & 255)
			k.face_ball,k.dir=k.facing,geom.octant(k.facing); pc=0x1ca34
		end
	end
	if pc==0x1cace then
		k.flags=k.flags & 0x7fff; pose.reset(k); k.overlay,k.sequence=0x22780,0x219b4
		if k.jump~=0 then sound(m,0x74) end
		k.timer,k.facing=20,k.side==1 and 0 or 128
		k.face_ball,k.dir=k.facing,geom.octant(k.facing); pc=0x1cb66
	end
	-- 1ca34 / 1cb66. Ball kept in the hands before the body moves.
	b.speed,b.z=0,(k.height+0x100) & 0xffff
	contact.position(k,b,0x1fcda); pose.hand(k,true); pose.body(k,k.sequence,true)
	if pc==0x1cb66 then contact.move(k,k.facing,16)
	elseif inside(k.x) then contact.move(k,b.last_launch,4) end
	if k.timer~=0 then k.timer,k.action=(k.timer-1) & 0xffff,pc
	else k.height,k.action=0,(pc==0x1ca34 and k.forced) and 0x1cace or 0x1e60a end
end
return {advance=advance}
