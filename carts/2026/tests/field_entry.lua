local match<const> = require('game/match')
-- Field-actor reference records begin at 094e, not at the start screen.
-- Run the real paid field introduction up to (but not including) that tick.
local players<const> = function(cup,away,round,difficulty,turf,t)
	local m<const> = match.new(cup,away,round,difficulty,turf,0,0x94e)
	-- An integration fixture can run during an in-flight render or tick
	-- group. The scene members are wired at that group's admission barrier.
	if t then
		t:wait_until('field admitted',function() return m.active end,100)
	end
	while m.tick<0 do match.advance(m,0) end
	return m
end
return {players=players}
