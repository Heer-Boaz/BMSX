local data<const> = require('game/rom_data')
local reaction<const> = require('game/reaction')
local field<const> = require('game/field')
local draw<const> = require('game/actor_draw')

-- M19 neutral-at-boundary, not a machine reset. Only the live input fields
-- for this actor slot are carried over, not a copy of the 128-KiB work RAM.
local new<const> = function()
	local s<const> = {
		match_state = 3,
		actor = { action = 0x16cfe, flags = 0xc001, x = 0x19c8, y = 0x0b53,
			height = 0, speed = 0, moved_speed = 0, heading = 0, facing = 0x80,
			phase = 0, impulse = 0, rise_pose = 0, pending = 8, recovery_delay = 0x12,
			render_word = 0, cache_x = 1, cache_y = 0x59, cache_zoom = 0,
			cache_y_sort = 0xb53, cache_scale = 0x24a77 },
		ball = { flags = 0x0010, age = 0, curve = 0 },
		camera = { scroll_x = 0x19b, scroll_y = 0x7c, shake_x = 0, shake_y = 0,
			sin = 0x4c3f, cos = 0x6657, distance = 0x58, focal = 0x01000000,
			ground_factor = 0xcc, slope = 0xfdd5, tilt = 0x68, lod = 2,
			rows = data.captured_row_scales, mode = 0, bounds_off = 0 },
	}
	s.ball.owner = s.actor
	return s
end

-- Original F3 camera observation at the M19 cut, including the clip/zoom
-- scratch register. The playable match consumes the same reaction next-PCs.
local advance<const> = function(s)
	local a<const> = s.actor
	draw.begin_interval(s)
	s.sound, s.second_sound = 0, 0
	local call<const>, base<const>, pose<const>, sound<const> = reaction.advance(a,s.ball,s.match_state)
	if call == 0 then return end
	s.sound = sound
	if call == 0x1717c or call == 0x179c4 then
		s.d4 = a.height
		field.move(a,s.camera)
		draw.body(s,base,pose,a.x,a.y,a.height,call == 0x179c4,true)
		draw.shadow(s)
		s.d4 = a.height
	elseif call == 0x17a3a then draw.body(s,base,pose,a.x,a.y,0,true,false)
	else
		local x<const>, y<const> = a.x, a.y
		field.move(a,s.camera); field.turn(a,a.heading)
		draw.body(s,base,pose,x,y,0,true,true)
	end
end

return {new=new, advance=advance}
