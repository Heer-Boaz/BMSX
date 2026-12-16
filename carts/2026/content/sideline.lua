local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local frames<const>: *u8 = require('bmsx/assets').bin_ic_touchline_addr + 252
local cell<const> = {'cell'}

-- 22422 / 223f6. All backwards branches in this bank return to the
-- first key. A zero-duration pair carries the terminal drawing.
local strip<const> = function(offset, extra, hold_final)
	local duration = 0
	local keys<const> = {}
	while frames[offset] > 0 and frames[offset] < 128 do
		keys[#keys+1] = { frame = duration, value = frames[offset+1] }
		duration = duration + frames[offset] + extra
		extra = 0
		offset = offset + 2
	end
	if hold_final then
		keys[#keys+1] = { frame = duration, value = frames[offset+1] }
		duration = duration + 1
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		playback_mode = frames[offset] == 0 and 'once' or 'loop',
		frames = timeline.range(duration),
		tracks = {{ kind = 'value', interpolation = 'step', path = cell, keys = keys }},
	}
end

-- 222f2: the second and third drawings repeat, not the lead-in.
local gesture<const> = function(offset)
	return { start = strip(offset, 0), repeat_pair = strip(offset+2, 0), finish = strip(offset+8, 0) }
end

return {
	home = gesture(0), away = gesture(11),
	concede = strip(frames[48], 0), disappointed = strip(frames[49], 0),
	goal = strip(frames[50], 0, true), celebrate = strip(frames[51], 0),
	-- 2330e and 23318: two alternating exercises, each with its own recovery.
	first = { start = strip(22, 0), repeat_pair = strip(22, 1), finish = strip(28, 0) },
	second = { start = strip(32, 0), repeat_pair = strip(34, 1), finish = strip(40, 0) },
	-- 22bc4 / 22c60 / 22ca4: the two impact poses persist until
	-- offscreen, while the ordinary gesture returns to watching.
	deflect = strip(frames[52], 0, true),
	gesture = strip(frames[53], 0),
	stagger = strip(frames[54], 0, true),
	flag_struck = strip(frames[55], 1),
}
