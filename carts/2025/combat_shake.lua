module<const>

-- Frame-indexed displacement, independent of random gameplay state and seeks.
local hash<const> = function(seed)
	seed = seed ~ (seed << 13)
	seed = seed ~ (seed >> 17)
	seed = seed ~ (seed << 5)
	return seed
end

local signed<const> = function(seed)
	local h<const> = hash(seed)
	local u<const> = (h & 0xffff) / 0xffff
	return (u * 2) - 1
end

return { hash = hash, signed = signed }
