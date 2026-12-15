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
return {advance=advance,longword=longword}
