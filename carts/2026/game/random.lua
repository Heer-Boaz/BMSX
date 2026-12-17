-- 1fbc. Reading the word (e.g. choosing a challenge) doesn't roll it.
local advance<const> = function(state)
	local v<const> = ((state.rng~0x9630)-0x6553)&65535
	state.rng=((v<<2)|(v>>14))&65535
	return state.rng
end

-- 1fb6 calls 1fbc, swaps, then falls through 1fbc again.
local longword<const> = function(state)
	local upper<const> = advance(state)
	return (upper<<16)|advance(state)
end
-- 758E: CMP.B against the signed rating. A roll of 15 always fails.
local succeeds<const> = function(match,rating)
	local roll<const> = advance(match)&15
	return roll~=15 and roll<=((rating~128)-128)
end
return {advance=advance,longword=longword,succeeds=succeeds}
