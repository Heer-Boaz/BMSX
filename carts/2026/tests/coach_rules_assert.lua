require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local controls<const> = require('game/controls')

return { kind='unit', tests={
	opposing_coach = function()
		local game<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		for i=1,250 do match.advance(game,0) end
		local first<const>, second<const> = game.cup.pads[0], game.cup.pads[1]
		controls.attach(game,second,1)
		local marked<const> = game.players[3]
		controls.assign(first,marked)
		marked.x, marked.y = second.actor.x, second.actor.y
		for trip=1,4 do
			game.state_machines:dispatch('coach_order',1)
			assert(game:has_tag('coach_intervention'))
			-- The other coach cannot start a second departure mid-scene.
			game.state_machines:dispatch('coach_order',0)
			for i=1,330 do
				match.advance(game,0)
				if game:has_tag('live_play') then break end
			end
			assert(game:has_tag('live_play') and not game.set_piece)
			assert(marked.sent_off and first.actor.side == 0 and not first.actor.sent_off)
			local absent = 0
			for i=1,10 do
				if game.players[i].sent_off then absent = absent + 1 end
				assert(not game.players[i+11].sent_off)
			end
			assert(absent == trip and not game.teams[0].goalkeeper.sent_off)
		end
		-- Six outfielders and the keeper must be able to finish the game.
		game.state_machines:dispatch('coach_order',1)
		assert(game:has_tag('live_play') and first.fouls == 0 and second.fouls == 0)
	end,
}}
