local world<const> = require('cartlib/world/world')
local match<const> = require('game/match')
-- Field-actor reference records begin at 094e, not at the start screen.
-- Run the real paid field introduction up to (but not including) that tick.
local players<const> = function(cup,away,round,difficulty,turf,t)
	-- Spawning the fixture mutates the running world. Rendezvous before
	-- creating its actors, not after their activation callbacks.
	if t then t:at_boundary(world.request_mutation_boundary(),100) end
	local m<const> = match.new(cup,away,round,difficulty,turf,0,0x94e)
	while m.tick<0 do match.advance(m,0) end
	return m
end
return {players=players}
