local assign<const> = require('game/controls').assign
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local keeper<const> = require('game/keeper')
local service<const> = require('game/keeper_service')
local camera<const> = require('video/camera')
local s16<const> = require('game/words').signed16
local rng<const> = require('game/random').advance
local ball<const> = require('game/ball')
-- Start at a ball-task receipt, or at the earlier French shot for the
-- airborne test. No keeper trajectory, restart choice or release is input.
local compare<const> = function(s,e,key_at,keys,ambient,ek,eb)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local a<const>,b<const> = m.players[s.keeper],m.ball
	a.fx,a.fy,a.facing,a.gait=s[2],s[3],s[4],s[5];a.x,a.y=a.fx//65536,a.fy//65536;a.visible=true
	m.scroll_x,m.scroll_y=s16(s[14]),s[15]
	m.tracking.heading,m.tracking.lead,m.tracking.delay=s[16],s[17],s[18]
	a.walk=s[13] -- live 2c(a2), including the score difference after France's first goal
	b.x,b.y,b.z,b.vz,b.speed,b.heading,b.flags=s[6],s[7],s[8],s[9],s[10],s[11],s[12]
	if s.shot_rng then m.phase=1;m.rng=s.shot_rng;b.kicks=1
	else m.phase=4;m.owner=a;a.has_ball=true;a.service=service.pickup end
	local cursor=3
	local hk,hb=0x811c9dc5,0x811c9dc5
	for i=s[1]+1,e do
		m.tick=i-0x94e
		if m.phase==4 and a.side==0 and not a.control then assign(m.cup.pads[0],a) end
		if ambient then
			if i==ambient[1] then m.rng=ambient[2] end
			if i==ambient[cursor] then rng(m);cursor=cursor+1 end
		end
		camera.follow(m)
		local pad<const> = i>=key_at and i<key_at+5 and keys or 0
		a.last_command=a.command;a.command=(~pad)&63
		keeper.advance(m,a)
		local sc<const>,sx<const>,sy<const> = camera.project(m,a.x,a.y,a.draw_z)
		a.visible=sc>0 and sx>=-224 and sx<224 and sy>=-128 and sy<256;keeper.publish(a)
		if not b.parked then ball.advance(b,m.tick) end
		hk=(hk~a.fx)*16777619;hk=(hk~a.fy)*16777619;hk=(hk~a.fz)*16777619
		hk=(hk~a.facing)*16777619;hk=(hk~(m.phase==4 and 4 or 0))*16777619
		hk=(hk~(m.scroll_x&65535))*16777619;hk=(hk~(m.scroll_y&65535))*16777619
		if not a.visible and (a.motion~=0 or a.service==service.turn) then hk=hk*16777619
		else
			local n<const> = 1+(a.layer2~=0 and 1 or 0)+(a.layer3~=0 and 1 or 0)+(a.layer4~=0 and 1 or 0)
			hk=(hk~n)*16777619;hk=(hk~a.graphic)*16777619
			if a.layer2~=0 then hk=(hk~a.layer2)*16777619 end
			if a.layer3~=0 then hk=(hk~a.layer3)*16777619 end
			if a.layer4~=0 then hk=(hk~a.layer4)*16777619 end
		end
		hb=(hb~b.x)*16777619;hb=(hb~b.y)*16777619;hb=(hb~b.z)*16777619;hb=(hb~b.vz)*16777619
		hb=(hb~b.speed)*16777619;hb=(hb~b.heading)*16777619;hb=(hb~b.flags)*16777619;hb=(hb~(b.parked and 1 or 0))*16777619
	end
	assert(hk==ek and hb==eb,'service: keeper '..hk..' ball '..hb)
	m.tick=e+1-0x94e;keeper.advance(m,a)
	assert(m.phase==1 and not a.has_ball and not b.parked,'distribution did not return to open play')
end
local high<const> = {keeper=11,0xe21,0x17be391a,0xcbd6ffa,0x9a,0x0,0x17bcde8a,0xceb4226,0x125a000,0x192000,0x36,0x1a,0x8000,0x17,0x16d,0x74,0x8,0x1a,0x7}
-- First word at the keeper decision; then ticks of RNG reads by *other* actors.
local high_timeout_neutral_field_rng<const> = {0xe88,0x3ffb,0xe9f,0xec1,0xed8,0xefa,0xf38,0xf41}
local low<const> = {keeper=11,0x19c4,0x16e3a180,0xee6645c,0x76,0x90,0x1696a146,0xefa3e1c,0x0,0x0,0x0,0x10,0x8000,0x18,0x173,0xab,0x8,0x10,0xe}
local air<const> = {keeper=11,shot_rng=3,0xc51,0x180c3ab2,0xebfb4fa,0x78,0x40,0x143fa2c8,0x100a8b8e,0x28e000,0x282000,0x36,0x1,0x5001,0x17,0x138,0xbc,0x1,0xc0,0x7}
local france<const> = {keeper=22,0xe07,0xe8260bbf,0xd61aa30,0xf8,0xd0,0xe80b8364,0xd60bea8,0x7c4000,0xffe7e000,0x3f,0x80,0xc001,0x18,0xfe9c,0x89,0x8,0x80,0xb}
-- First word at the keeper decision; then ticks of RNG reads by *other* actors.
local france_timeout_field_rng<const> = {0xe54,0x16e2,0xe59,0xe60,0xe67,0xe6e,0xe75,0xe7c,0xe83,0xe8a,0xe91,0xe98,0xe9d,0xe9f,0xea6,0xead,0xeb4,0xebb,0xec2,0xec9}
return {kind='unit',tests={
	high_throw_neutral=function() compare(high,0xea7,0xe81,32,nil,0xb740f335,0xa714d196) end,
	high_throw_up=function() compare(high,0xea7,0xe81,33,nil,0xc187f211,0xbf44e7c2) end,
	high_kick_down=function() compare(high,0xebd,0xe81,18,nil,0x1a820039,0xc9cc1266) end,
	high_timeout_neutral=function() compare(high,0xf94,0x0,0,high_timeout_neutral_field_rng,0xa1060f9a,0x0eeade95) end,
	low_timeout_neutral=function() compare(low,0x1b40,0x0,0,nil,0x283a896f,0x3654cc38) end,
	air_throw_neutral=function() compare(air,0xcfa,0xcd4,32,nil,0xf7471340,0x6c95c79f) end,
	france_timeout=function() compare(france,0xef0,0x0,0,france_timeout_field_rng,0xd48fb981,0x0a1b5924) end,
}}
