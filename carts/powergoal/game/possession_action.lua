local data<const> = require('game/rom_data')
local draw<const> = require('game/actor_draw')
local field<const> = require('game/field')
local signed16<const> = require('game/words').signed16

-- 14c18: this is a BSR from 14c0c. A zero selector or absent possession
-- stays on the ordinary control path. 14c26 clears the entire selector word.
local select_action<const> = function(a)
	local sel<const> = a.selection & 255
	if (a.flags & 0x40) == 0 or sel == 0 then return 0x14c44 end
	a.selection = 0
	local offsets<const>: *u16 = data.special_relative
	return 0x14c3e + signed16(offsets[sel-1])
end

-- 15dc4: one live scheduler resume at a time. Return sound commands as
-- issued within this action; 1886 itself (driver and voices) is a separate
-- owner. No captured position, height, graphic ID or event is replayed.
local advance<const> = function(s)
	local a<const>, b<const> = s.actor, s.ball
	draw.begin_interval(s)
	s.sound, s.second_sound = 0, 0
	local counts<const>: *u16 = data.special_counts
	if s.boundary == 0x15dc4 then
		s.sound, s.second_sound = 0x7f, 0x89
		a.flags, b.flags = a.flags | 0x8000, b.flags | 0x800
		a.impulse, a.ball_impulse, b.z = 40, 58, 1
		s.d4, a.phase, a.facing = 1, 0, a.heading
		s.cursor, s.remaining = 0, counts[0]
	else
		s.remaining = (s.remaining-1) & 0xffff
		if s.remaining == 0xffff then
			a.phase = (a.phase+1) & 0xffff
			s.cursor = s.cursor+1
			s.remaining = counts[s.cursor]
			if (s.remaining & 0x8000) ~= 0 then
				-- 16042..16060: RTS to 14c10, not the victim's JMP to reset.
				b.z, b.flags = 0, b.flags & 0xf7ff
				a.flags = a.flags & 0x7fff
				a.height, a.selection, a.kick_state, a.action_state = 0, 0, 0, 0
				s.boundary = 0x14c10
				return
			end
		end
	end
	a.ball_impulse = (a.ball_impulse-3) & 0xffff
	if (b.flags & 0x8000) ~= 0 then
		b.z = (b.z + a.ball_impulse) & 0xffff
		if (b.z & 0x8000) ~= 0 then b.z = 0 end
	end
	if signed16(a.phase) >= 2 and s.d4 ~= 0 then
		s.d4 = (s.d4 + a.impulse) & 0xffff
		if (s.d4 & 0x8000) ~= 0 then s.d4, s.sound = 0, 0x74
		else a.impulse = (a.impulse-3) & 0xffff end
	end
	a.speed = 24
	field.move(a, s.camera)
	field.turn(a,a.heading)
	if (b.flags & 0x8000) ~= 0 then
		local d<const> = ((((a.facing & 0xff00) | ((a.facing+16) & 255)) >> 5) & 15) << 1
		local offsets<const>: *u16 = data.possession_offsets
		b.x, b.y = (a.x + offsets[d]) & 0xffff, (a.y + offsets[d+1]) & 0xffff
	end
	a.height = s.d4
	draw.body(s, data.special_base, a.phase << 3, a.x, a.y, a.height, true, true)
	draw.shadow(s)
	s.d4, s.boundary = a.height, 0x15eb4
end

return { select_action = select_action, advance = advance }
