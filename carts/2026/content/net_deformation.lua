local s16<const> = require('game/words').signed16
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local data<const>: *u16 = require('bmsx/assets').bin_ic_net_addr

-- 2c6f2: the three parallel strips describe a single physical motion.
-- The renderer sees the position before this turn's displacement.
local deform<const> = function(net, sample)
	net.draw_x = net.x
	if net.motion.head ~= 0 then
		local delta<const> = net.scene.members.ball.x < 0 and -sample.shift or sample.shift
		net.x = s16(net.x + delta)
	end
	net.graphic = 0x1596 + (sample.pose == 4 and 12 or net.section + sample.pose)
end

local motion<const> = function(index)
	local poses<const>, holds<const>, shifts<const> = data[index], data[index+1], data[index+2]
	local strip<const> = {}
	local i = 0
	while data[poses+i] ~= 65535 do
		strip[i+1] = {
			value = { pose = data[poses+i], shift = s16(data[shifts+i]) },
			hold = data[holds+i],
		}
		i = i + 1
	end
	return {
		def = { phase = 'physical', clock_source = clock.manual, frames = timeline.build_frame_sequence(strip), apply = deform },
		-- 2c7a8 keeps displacing the hidden mesh until the ball escapes.
		exit_shift = s16(data[shifts+i]),
		-- 2C7FE advances both cursors to their terminators. On reuse,
		-- spray reads the high word of the pose cursor (+0A), floating
		-- debris the low word of the hold cursor (+10).
		spray_base = (0x2c898 + 2 * (poses + i)) >> 16,
		debris_frame = (0x2c898 + 2 * (holds + i)) & 65535,
	}
end

return {
	sections = { [0] = data[0], data[1], data[2] },
	soft = motion(3), medium = motion(6), hard = motion(9), powered = motion(12),
}
