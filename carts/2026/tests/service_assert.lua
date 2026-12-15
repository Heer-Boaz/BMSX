require('tests/football_world')
local state<const> = require('actors/goalkeeper/states')
local assign<const> = require('game/controls').assign
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local camera<const> = require('video/camera')
local s16<const> = require('game/words').signed16
local rng<const> = require('game/random').advance
-- Start with the incoming loose ball at the pickup, or at the earlier French shot for the
-- airborne test. No keeper trajectory, restart choice or release is input.
-- Delivery turns from dev/plans/uitworp.md. Watch the ball leave the
-- keeper, not his animation, the camera or the match controller.
local compare<const> = function(s,e,key_at,keys,ambient,release,speed)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local a<const>,b<const> = m.players[s.keeper],m.ball
	a.fx,a.fy,a.facing,a.gait=s[2],s[3],s[4],s[5];a.x,a.y=a.fx//65536,a.fy//65536;a.visible=true
	m.scroll_x,m.scroll_y=s16(s[14]),s[15]
	m.tracking.heading,m.tracking.lead,m.tracking.delay=s[16],s[17],s[18]
	a.walk=s[13] -- live 2c(a2), including the score difference after France's first goal
	b.x,b.y,b.z,b.vz,b.speed,b.heading,b.flags=s[6],s[7],s[8],s[9],s[10],s[11],s[12]
	if s.shot_rng then m.flow:transition_to('/open_play');m.rng=s.shot_rng;b.kicks=1
	else assert(a.actioneffects:trigger(state.effects.pickup,m)) end
	local cursor=3
	local caught,delivered=false,false
	for i=s[1]+1,e do
		m.tick=i-0x94e
		if a.has_ball then
			caught=true
			if a.side==0 and not a.control then assign(m.cup.pads[0],a) end
		end
		if ambient then
			if i==ambient[1] then m.rng=ambient[2] end
			if i==ambient[cursor] then rng(m);cursor=cursor+1 end
		end
		camera.follow(m)
		local pad<const> = i>=key_at and i<key_at+5 and keys or 0
		a.last_command=a.command;a.command=(~pad)&63
		a:update()
		local sc<const>,sx<const>,sy<const> = camera.project(m,a.x,a.y,a.draw_z)
		a.visible=sc>0 and sx>=-224 and sx<224 and sy>=-128 and sy<256;a:publish_pose()
		if caught and not b.parked and b.speed==speed and b.vz>0 and not delivered then
			assert(i==release, 'delivery turn '..i)
			assert(not a.has_ball and b.z>0)
			if a.side==1 then assert(b.heading<64 or b.heading>192)
			elseif keys==33 then assert(b.heading>64 and b.heading<128)
			elseif keys==18 then assert(b.heading>128 and b.heading<192)
			else assert(b.heading==128) end
			delivered=true
		end
		if not b.parked then b:advance(m.tick) end
	end
	m.tick=e+1-0x94e;a:update()
	assert(delivered and not a.has_ball and not b.parked,'keeper did not distribute the ball')
end
local high<const> = {keeper=11,0xe21,0x17be391a,0xcbd6ffa,0x9a,0x0,0x17bcde8a,0xceb4226,0x125a000,0x192000,0x36,0x1a,0x0001,0x17,0x16d,0x74,0x8,0x1a,0x7}
-- First word at the keeper decision; then ticks of RNG reads by *other* actors.
local high_timeout_neutral_field_rng<const> = {0xe88,0x3ffb,0xe9f,0xec1,0xed8,0xefa,0xf38,0xf41}
local low<const> = {keeper=11,0x19c4,0x16e3a180,0xee6645c,0x76,0x90,0x1696a146,0xefa3e1c,0x0,0x0,0x0,0x10,0x0001,0x18,0x173,0xab,0x8,0x10,0xe}
local air<const> = {keeper=11,shot_rng=3,0xc51,0x180c3ab2,0xebfb4fa,0x78,0x40,0x143fa2c8,0x100a8b8e,0x28e000,0x282000,0x36,0x1,0x5001,0x17,0x138,0xbc,0x1,0xc0,0x7}
local france<const> = {keeper=22,0xe07,0xe8260bbf,0xd61aa30,0xf8,0xd0,0xe80b8364,0xd60bea8,0x7c4000,0xffe7e000,0x3f,0x80,0x0000,0x18,0xfe9c,0x89,0x8,0x80,0xb}
-- First word at the keeper decision; then ticks of RNG reads by *other* actors.
local france_timeout_field_rng<const> = {0xe54,0x16e2,0xe59,0xe60,0xe67,0xe6e,0xe75,0xe7c,0xe83,0xe8a,0xe91,0xe98,0xe9d,0xe9f,0xea6,0xead,0xeb4,0xebb,0xec2,0xec9}
return {kind='unit',tests={
	high_throw_neutral=function() compare(high,0xea7,0xe81,32,nil,0xe96,36) end,
	high_throw_up=function() compare(high,0xea7,0xe81,33,nil,0xe96,36) end,
	high_kick_down=function() compare(high,0xebd,0xe81,18,nil,0xe9e,40) end,
	high_timeout_neutral=function() compare(high,0xf94,0x0,0,high_timeout_neutral_field_rng,0xf75,40) end,
	low_timeout_neutral=function() compare(low,0x1b40,0x0,0,nil,0x1b17,40) end,
	air_throw_neutral=function() compare(air,0xcfa,0xcd4,32,nil,0xce9,36) end,
	france_timeout=function() compare(france,0xef0,0x0,0,france_timeout_field_rng,0xedf,36) end,
}}
