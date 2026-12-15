-- 1fbe: the frame tick and consumers that explicitly request a new word
-- advance the same stream. A read of 40e860 does not advance it.
local advance<const> = function(m)
	local v<const> = ((m.rng ~ 0x9630)-0x6553) & 0xffff
	m.rng = ((v << 2) | (v >> 14)) & 0xffff
	return m.rng
end
return {advance=advance}
