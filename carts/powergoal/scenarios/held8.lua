local data<const> = require('game/rom_data')

-- Input at the held8 M19 14c26 checkpoint, after the caller's ownership test.
-- The 224 row-scale words are identical in the held8 and neutral captures.
local new<const> = function()
	return {
		boundary = 0x14c26,
		actor = { address = 0x4125c8, flags = 0xc1, x = 0xf335, y = 0x125b,
			height = 0, speed = 20, moved_speed = 22, heading = 0x80, facing = 0x80,
			phase = 0x2c, impulse = 0xffdc, ball_impulse = 0,
			selection = 2, kick_state = 0, action_state = 0, render_word = 0,
			cache_x = 0xfffe, cache_y = 0x5a, cache_zoom = 0,
			cache_y_sort = 0x125b, cache_scale = 0x2484c },
		ball = { flags = 0x8000, x = 0xf301, y = 0x125b, z = 4 },
		camera = { scroll_x = 0xff33, scroll_y = 0xed, shake_x = 0, shake_y = 0,
			sin = 0x4c3f, cos = 0x6657, distance = 0x58, focal = 0x01000000,
			ground_factor = 0xcc, slope = 0xfdd5, tilt = 0x68, lod = 2,
			rows = data.captured_row_scales, mode = 0, bounds_off = 0 },
	}
end

return { new = new }
