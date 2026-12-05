local apu<const> = require('cartlib/apu')

-- F3 dotclock / (432 * 262), reduced. Advance an integer APU-sample deadline
-- rather than equating a game tick to a BMSX VBlank or a host audio callback.
local numerator<const> = 1667875
local units<const> = 28296 * apu.output_sample_rate_hz
local whole<const> = units // numerator
local fraction<const> = units % numerator
local next_tick<const> = function(clock)
	local carry = clock.carry + fraction
	local step = whole
	if carry >= numerator then carry, step = carry - numerator, step + 1 end
	clock.carry, clock.deadline = carry, clock.deadline + step
end
local new<const> = function(origin)
	-- First deadline is ceil(one period); n-th is ceil(n periods).
	local c<const> = { deadline = origin, carry = numerator - 1 }
	next_tick(c)
	return c
end
return { new = new, next = next_tick }
