local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local keys<const>: *i16 = require('bmsx/assets').bin_ic_ending_lens_addr
local divs<const> = require('game/words').divs

-- 26608 truncates the signed increment once per key, not the interpolated
-- endpoint. The next key starts from the integer lens registers.
local expose<const> = function(match)
	local lens<const> = match.tracking
	lens.angle_frac, lens.height_frac = lens.angle_frac + lens.angle_step, lens.height_frac + lens.height_step
	lens.focal_frac, lens.offset_frac = lens.focal_frac + lens.focal_step, lens.offset_frac + lens.offset_step
	lens.angle, lens.height = lens.angle_frac // 65536, lens.height_frac // 65536
	lens.focal, lens.offset_y = lens.focal_frac // 65536, lens.offset_frac // 65536
end

-- 265ba can move the locked subject on the same exposure.
local pan<const> = function(match)
	expose(match)
	local lens<const>, subject<const> = match.tracking, match.ball
	subject.x, subject.y = subject.x + lens.subject_step_x, subject.y + lens.subject_step_y
end

local advance<const> = function(match)
	match.timelines:advance('ending_lens')
end

local shot<const> = function(turns, destination, setup, apply)
	return {
		entering_state = setup,
		timelines = { ending_lens = {
			def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(turns), apply = apply },
			on_finished = destination,
		} },
		update = advance,
	}
end

local travel<const> = function(index, destination, setup, target)
	local key<const> = index * 5
	local turns<const> = keys[key]
	return shot(turns, destination, function(match)
		if setup then setup(match) end
		local lens<const> = match.tracking
		lens.angle_frac, lens.height_frac = lens.angle << 16, lens.height << 16
		lens.focal_frac, lens.offset_frac = lens.focal << 16, lens.offset_y << 16
		lens.angle_step = divs((keys[key+1] - lens.angle) << 16, turns)
		lens.height_step = divs((keys[key+2] - lens.height) << 16, turns)
		lens.focal_step = divs((keys[key+3] - lens.focal) << 16, turns)
		lens.offset_step = divs((keys[key+4] - lens.offset_y) << 16, turns)
		if target then
			local subject<const> = match.ball
			local x<const>, y<const> = target(match)
			lens.lock, lens.locked = subject, true
			subject.x, subject.y = subject.x & ~65535, subject.y & ~65535
			lens.subject_step_x = divs((x << 16) - subject.x, turns)
			lens.subject_step_y = divs((y << 16) - subject.y, turns)
		end
	end, target and pan or expose)
end

return { shot = shot, travel = travel }
