local field<const> = require('game/field_task')
local combat<const> = require('game/field_combat')
local hit<const> = require('game/reaction').hit
local player<const> = require('game/player')
local cup<const> = require('game/cup')
local players<const> = require('tests/field_entry').players

local setup<const> = function()
	local m<const> = players(cup.new(0x13,0),6,1,3,0)
	local a<const>,v<const> = m.players[1],m.players[12]
	m.phase=1;m.tick=300;m.owner=m.players[2];m.ball.flags=0x8000;m.owner.has_ball=true
	a.x,a.y,a.screen_x,a.screen_y=0,0x1000,0,100;a.facing,a.target=0,0
	m.ref.x,m.ref.y,m.ref.facing,m.ref.busy=-0x40<<16,0x1000<<16,0,false
	for i=12,21 do m.players[i].x=0x1600;m.players[i].y=0x800 end
	v.y=a.y
	return m,a,v
end

-- Original at A63..A73, C4EC. D2/D4 supply the drawing while +08
-- still contains FC80. The landing (A74) is the ONLY notice in this hit.
rodata height: u8[] = {24,45,63,78,90,99,105,108,108,105,99,90,78,63,45,24,0}

return {kind='unit',tests={
	jump_lands_in_view=function()
		local m<const>,a<const>,v<const> = setup()
		a.x,a.y=-0x4a7,0xe3e;v.x,v.y=-0x380,0xdd0
		a.facing=128;m.ref.x,m.ref.y=-0x540<<16,0xe30<<16
		hit(v,a,9)
		for i=0,16 do
			assert(field.resume(m,v) and v.draw_z==height[i],'World flight tick '..i)
			assert(v.x== -0x380 and v.air_x== -0x380-(i+1)*32 and m.phase==1)
		end
		field.resume(m,v)
		assert(v.air_x==nil and v.x== -0x5c0 and v.draw_z==0 and v.kick_graphic==0x2fc)
		assert(m.phase==6 and m.set_piece.offender==a and m.owner==m.players[2])
	end,
	close_a_knee_is_not_a_free_kick=function()
		local m<const>,a<const>,v<const> = setup()
		m.ball.flags=0xc001;m.owner.has_ball=false;m.owner=v;v.has_ball=true;v.x=128;v.facing=128
		m.nibble=11;a.last_command=63;a.command=(~20)&63
		field.advance(m,a,20,m.tick)
		assert(a.kick_graphic==0x4c1 and a.draw_z==32 and v.hit_flags==8 and v.facing==a.facing)
		field.resume(m,v);player.publish(v)
		assert(not v.has_ball and m.ball.flags&0x8000==0 and m.owner==v)
		assert(v.graphic==0x2b1 and m.phase==1)
		for i=1,130 do field.resume(m,a);field.resume(m,v);assert(m.phase==1) end
		assert(not a.duel and not v.reaction and m.score.fouls==0)
	end,
	neutral_a_uses_original_diagonal_and_fixed_poses=function()
		local m<const>,a<const>,v<const> = setup()
		a.facing,a.target=160,160;v.x=96;v.facing=0;m.nibble=15;a.last_command=63;a.command=(~16)&63
		field.advance(m,a,16,m.tick)
		assert(a.kick_graphic==0x433 and a.shadowless and a.x==-17 and a.y==0xfef)
		assert(a.facing==128 and v.hit_flags==8 and v.facing==128)
		for i=2,8 do field.resume(m,a) end
		assert(a.kick_graphic==0x434 and not a.shadowless and m.phase==1)
	end,
	airborne_b_probes_behind_the_boot=function()
		local m<const>,a<const>,v<const> = setup()
		v.x=320;v.facing=128
		assert(combat.b(m,a,24,a.y,11))
		assert(a.kick_graphic==0x327 and a.x==20 and not v.reaction)
		for i=2,9 do field.resume(m,a);assert(not v.reaction) end
		field.resume(m,a)
		assert(v.attacker==a and v.hit_flags==9 and m.owner~=v,'signed B reach at x=200')
		m.ref.facing=128 -- a knockdown behind the official is not awarded
		for i=1,125 do field.resume(m,a);field.resume(m,v);assert(m.phase==1) end
		assert(not a.duel and not v.reaction)
	end,
	standing_strike_tests_slot_order=function()
		local m<const>,a<const>,v<const> = setup()
		local v2<const> = m.players[13]
		v.x,v2.x,v2.y=-280,-250,v.y;a.target=64
		assert(combat.b(m,a,0,a.y+24,14))
		assert(v.hit_flags==9 and not v2.reaction and a.action==0x2ad)
		for i=1,18 do assert(field.resume(m,a)) end
		assert(not field.resume(m,a) and m.phase==1)
	end,
	directional_grip_checks_after_the_third_pose=function()
		local m<const>,a<const>,v<const> = setup()
		v.x=540;v.facing=0
		assert(combat.b(m,a,24,a.y,11))
		assert(a.air_x==48 and a.x==0 and a.kick_graphic==0x317)
		for i=2,11 do field.resume(m,a);assert(not v.held_by) end
		field.resume(m,a)
		assert(v.held_by==a and a.pair_graphic==0x31f and a.x==308)
		for i=1,15 do field.resume(m,a) end
		assert(not v.held_by and v.hit_flags==11)
		field.resume(m,v)
		assert(m.phase==6 and m.set_piece.x==308 and v.x==404 and v.kick_graphic==0x322)
	end,
}}
