local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local rom<const> = require('bmsx/assets').bin_ic_ending_cast_addr
local poses<const>: *u8 = rom + 204

-- 26f64/26fc8: retain the dwell of repeated drawings, not thousands of
-- identical frames for the long shirt holds. Props have independent keys.
local strip<const> = function(offset, apply, prop, mode)
	local keys<const>, props<const> = {}, {}
	local duration = 0
	while poses[offset + 1] ~= 255 do
		local value<const> = poses[offset + 1]
		if #keys == 0 or keys[#keys].value ~= value then
			keys[#keys + 1] = { frame = duration, value = value }
		end
		if prop then
			local pen<const> = poses[prop]
			props[#props + 1] = { frame = duration, value = pen < 128 and 0x1612 + pen or 0 }
			prop = prop + 1
		end
		duration = duration + poses[offset]
		offset = offset + 2
	end
	local tracks<const> = {{ kind = 'value', interpolation = 'step', apply = apply, keys = keys }}
	if prop then
		tracks[2] = { kind = 'value', interpolation = 'step', path = {'film_prop'}, keys = props }
	end
	return {
		phase = 'physical', clock_source = clock.manual, playback_mode = mode,
		frames = timeline.range(duration), tracks = tracks,
	}, offset + 2
end

local salute<const> = function(player, pose)
	player.graphic = 0x140f + (player.is_goalkeeper and 6 or 0) + pose
end
local medal<const> = function(player, pose)
	player.graphic = 0x15f6 + (player.is_goalkeeper and 6 or 0) + pose
end
local presenter<const> = function(match, pose)
	match.result.marshal.graphic = 0x1602 + pose
end
local exchange<const> = function(player, pose)
	player.graphic = player.shirt_base + pose
end
local offer<const>, accept_start<const> = strip(0, exchange)
local receive<const>, change_start<const> = strip(0x50, exchange)
local change<const>, display_start<const> = strip(change_start, exchange)

return {
	rows = rom,
	salute = strip(162, salute),
	medal = strip(234, medal, 274),
	walk = strip(292, presenter, nil, 'loop'),
	present = strip(190, presenter),
	offer = offer, accept = strip(accept_start, exchange),
	receive = receive, change = change, display = strip(display_start, exchange),
}
