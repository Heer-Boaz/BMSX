local next_bits<const> = __bmsx_randomdraw
local set_seed<const> = __bmsx_randomseed
local select<const> = __bmsx_select
local fail<const> = __bmsx_error
local integer<const> = require('number/parse').checkinteger
local time_ms<const>: *word = 0x08010228

-- The library owns one xoshiro256** state in guest RAM, shared by coroutines.
-- The fixed-size primitive advances it atomically; rejection is ordinary
-- budgeted BIOS code, not an unbounded host loop in a single CALL.
bss random_state: word[8]
set_seed(random_state, *time_ms, 0)

local draw<const> = function(...)
	local n<const> = select('#', ...)
	local bits<const> = next_bits(random_state, n == 0)
	if n == 0 then return bits end
	local low, high = ...
	if n == 1 then
		high = integer(low)
		if high == 0 then return bits end
		low = 1
	elseif n == 2 then
		low = integer(low)
		high = integer(high)
	else fail('wrong number of arguments to random') end
	if low > high then fail('interval is empty') end
	local width<const> = high - low
	local mask = width
	local shift = 1
	while mask & (mask + 1) ~= 0 do
		mask = mask | (mask >> shift)
		shift = shift << 1
	end
	local sample = bits & mask
	while (sample ~ 0x80000000) > (width ~ 0x80000000) do
		sample = next_bits(random_state, false) & mask
	end
	return low + sample
end

local seed<const> = function(...)
	local x, y = ...
	if select('#', ...) == 0 then
		x = *time_ms
		y = next_bits(random_state, false)
	else
		x = integer(x)
		y = y == nil and 0 or integer(y)
	end
	set_seed(random_state, x, y)
	return x, y
end

return { draw = draw, seed = seed }
