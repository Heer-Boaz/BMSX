local data<const> = require('game/rom_data')

-- M19 neutral-at-boundary, not a machine reset. Only the live input fields
-- for this actor slot are carried over, not a copy of the 128-KiB work RAM.
local new<const> = function()
	return {
		boundary = 0x16cfe, match_state = 3,
		actor = { address = 0x412cc8, flags = 0xc001, x = 0x19c8, y = 0x0b53,
			height = 0, speed = 0, moved_speed = 0, heading = 0, facing = 0x80,
			phase = 0, impulse = 0, rise_pose = 0, pending = 8, recovery_delay = 0x12,
			render_word = 0, cache_x = 1, cache_y = 0x59, cache_zoom = 0,
			cache_y_sort = 0xb53, cache_scale = 0x24a77 },
		ball = { owner = 0x412cc8, flags = 0x0010, age = 0, curve = 0 },
		camera = { scroll_x = 0x19b, scroll_y = 0x7c, shake_x = 0, shake_y = 0,
			sin = 0x4c3f, cos = 0x6657, distance = 0x58, focal = 0x01000000,
			ground_factor = 0xcc, slope = 0xfdd5, tilt = 0x68, lod = 2,
			rows = data.captured_row_scales, mode = 0, bounds_off = 0 },
	}
end

return { new = new }
