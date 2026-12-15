local aem<const> = require('cartlib/aem')
local credits<const> = require('content/credits')
local film<const> = require('game/ending_film')
local random<const> = require('game/random').advance
-- Music and film outlive the final page. The film owns the skip and fade.
local begin<const> = function(match,f)
	f.ending=1+random(match)%3
	film.begin(match,f)
end

local advance<const> = function(match,f,pressed)
	local tick<const> = f.age-f.start
	-- 27494 is a separate task: an action skips the film, it does not
	-- send 9E. 25db2 stops the score when the film actually retires.
	if tick==0 then
		match:emit('credits_roll')
	elseif tick==0x1374 then aem.fade('music') end
	if film.step(match,f,pressed) then aem.stop('music');return true end
	if tick==0 then
		f.roll=match.timelines:play('credits',{target=f})
	elseif tick>0 and f.roll.playing then
		match.timelines:advance('credits')
	end
	return false
end
local state<const> = {
	timelines = { credits = { def = credits, autoplay = false } },
	entering_state = function(self)
		self.result.age = 0
		begin(self, self.result)
	end,
	update = function(self)
		local result<const> = self.result
		result.age = result.age + 1
		-- Only a player still on the field can skip the film.
		local keys = 0
		for port = 0, 1 do
			local pad<const> = self.cup.pads[port]
			if pad.actor then keys = keys | ((result.pressed >> pad.shift) & 255) end
		end
		if advance(self, result, keys) then return '/game_over' end
	end,
	exiting_state = function(self) self.score.caption = 0 end,
}

return { state = state, begin = begin, advance = advance }
