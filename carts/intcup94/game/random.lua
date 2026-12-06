-- 1fbc. Reading the word (e.g. choosing a challenge) doesn't roll it.
local advance<const> = function(m)
	local v<const> = ((m.rng~0x9630)-0x6553)&65535
	m.rng=((v<<2)|(v>>14))&65535
	return m.rng
end

-- 1fb6 calls 1fbc, swaps, then falls through 1fbc again.
local longword<const> = function(m)
	local upper<const> = advance(m)
	return (upper<<16)|advance(m)
end
return {advance=advance,longword=longword}
