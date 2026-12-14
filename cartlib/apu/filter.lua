-- Biquad design and signed Q14 command words, at sound admission only.
local apu<const> = require('cartlib/apu')

local coefficient<const> = function(value)
	return math.min(0x7fff, math.max(-0x8000, math.round(value * apu.filter_coefficient_one))) & 0xffff
end

local design<const> = function(filter)
	local omega<const> = 2 * math.pi * filter.frequency / apu.output_sample_rate_hz
	local s<const>, c<const> = math.sin(omega), math.cos(omega)
	local alpha<const> = s / (2 * filter.q)
	local kind<const> = filter.type
	if kind == 'lowpass' then
		local b<const> = (1 - c) * 0.5
		return b, 2 * b, b, 1 + alpha, -2 * c, 1 - alpha
	elseif kind == 'highpass' then
		local b<const> = (1 + c) * 0.5
		return b, -2 * b, b, 1 + alpha, -2 * c, 1 - alpha
	elseif kind == 'bandpass' then
		return s * 0.5, 0, -s * 0.5, 1 + alpha, -2 * c, 1 - alpha
	elseif kind == 'notch' then
		return 1, -2 * c, 1, 1 + alpha, -2 * c, 1 - alpha
	elseif kind == 'allpass' then
		return 1 - alpha, -2 * c, 1 + alpha, 1 + alpha, -2 * c, 1 - alpha
	end
	local a<const> = 10 ^ (filter.gain / 40)
	if kind == 'peaking' then
		return 1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a
	end
	local sign<const> = kind == 'lowshelf' and 1 or -1
	local tilt<const> = sign * (a - 1) * c
	local spread<const> = 2 * math.sqrt(a) * alpha
	local mid<const> = sign * (a + 1) * c
	return a * (a + 1 - tilt + spread), 2 * a * (a - 1 - mid), a * (a + 1 - tilt - spread),
		a + 1 + tilt + spread, -2 * (a - 1 + mid), a + 1 + tilt - spread
end

return function(filter)
	local b0<const>, b1<const>, b2<const>, a0<const>, a1<const>, a2<const> = design(filter)
	return apu.filter_control_enable, coefficient(b0 / a0) | (coefficient(b1 / a0) << 16),
		coefficient(b2 / a0) | (coefficient(a1 / a0) << 16), coefficient(a2 / a0)
end
