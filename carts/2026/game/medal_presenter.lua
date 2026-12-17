local library<const> = require('cartlib/fsm/library')
local clips<const> = require('content/ending_cast')

-- 270a8: the first footfall is drawn before moving. Each recipient is
-- released on arrival, before either eleven takes its turn.
local walk<const> = function(match)
	local film<const> = match.result
	local marshal<const> = film.marshal
	marshal.x = marshal.x - 4
	if marshal.x > marshal.destination then
		match.timelines:advance('presenter')
	elseif marshal.slot == 11 then
		marshal.film_model = 0
		match.state_machines:dispatch('medals_presented')
		return '/idle'
	else
		local player<const> = match.players[match.cup.side * 11 + marshal.slot + 1]
		if film.follow_medals then match.tracking.lock = player end
		player.film_ready = true
		return '/award'
	end
end

local next_player<const> = function(match)
	local marshal<const> = match.result.marshal
	marshal.slot = marshal.slot + 1
	marshal.destination = marshal.destination - 256
	if marshal.slot == 11 then marshal.destination = marshal.destination - 0x280 end
	return '/walk'
end

local register<const> = function()
	library.register('medal_presenter', {
		initial = 'idle',
		on = { end_film = '/idle' },
		states = {
			idle = { on = { present_medals = '/ready' } },
			-- The last arrival signals after the presenter's turn.
			ready = { update = function(match)
				-- 25F2C: the cheer lasts through the field fade, not just the walk.
				match.crowd:set_celebrating(true)
				local marshal<const> = match.result.marshal
				marshal.x, marshal.y, marshal.destination, marshal.film_model = 0x800, 0x1900, 0x500, 3
				return '/walk'
			end },
			walk = {
				timelines = { presenter = { def = clips.walk } },
				update = walk,
			},
			award = {
				timelines = { presenter = { def = clips.present, on_finished = next_player } },
				update = function(match) match.timelines:advance('presenter') end,
			},
		},
	})
end

return { register = register }
