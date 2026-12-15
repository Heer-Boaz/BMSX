module<const>

-- Arithmetic at the 2.5O program's byte/word/long boundaries.
local signed16<const> = function(value)
	return ((value & 0xffff) ~ 0x8000) - 0x8000
end

-- 68020 DIVS.L truncates towards zero; BLua32 // rounds down.
local divs<const> = function(value, divisor)
	local q<const> = value // divisor
	if (value ~ divisor) < 0 and value % divisor ~= 0 then return q + 1 end
	return q
end

local divu<const> = function(value, divisor)
	if divisor < 0 then
		if (value ~ 0x80000000) >= (divisor ~ 0x80000000) then return 1 end
		return 0
	end
	if value >= 0 then return value // divisor end
	local twice<const> = ((value >> 1) // divisor) << 1
	if ((value - twice * divisor) ~ 0x80000000) >= (divisor ~ 0x80000000) then return twice + 1 end
	return twice
end

return { signed16 = signed16, divs = divs, divu = divu }
