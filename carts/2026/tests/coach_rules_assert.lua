require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flags<const> = require('rules/ball_flags')
local set_piece<const> = require('game/set_piece')
local score<const> = require('game/score')
local match<const> = require('game/match')
local controls<const> = require('game/controls')
local possession<const> = require('services/possession')

-- Ten complete coach trips plus the opening and subsequent live field turns.
return { kind='unit', phase_cycles={opposing_coach=203212800}, tests={
	opposing_coach = function()
		local game<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		for i=1,250 do match.advance(game,0) end
		local first<const>, second<const> = game.cup.pads[0], game.cup.pads[1]
		controls.attach(game,second,1)
		possession.claim_for_restart(game,second.actor)
		local marked<const> = game.players[3]
		controls.assign(first,marked)
		marked.x, marked.y = second.actor.x, second.actor.y
		for trip=1,10 do
			game.state_machines:dispatch('coach_order',1)
			assert(game:has_tag('coach_intervention'), 'trip '..trip)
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
		assert(first.actor == game.teams[0].goalkeeper)
		game.state_machines:dispatch('coach_order',1)
		assert(game:has_tag('live_play') and first.fouls == 0 and second.fouls == 0)
		-- No field player is available for the centre restart.
		game.ball.x,game.ball.y,game.ball.z=0x1a00<<16,0xe00<<16,0
		game.ball.flags=1
		second.actor.has_ball=false
		score.award(game,game.tick)
		for i=1,2400 do
			match.advance(game,0)
			if game:has_tag('keeper_service') then break end
		end
		assert(game:has_tag('keeper_service') and game.owner==first.actor, 'keeper restarts after conceding')
		for i=1,600 do
			match.advance(game,0)
			if game:has_tag('live_play') then break end
		end
		assert(game:has_tag('live_play') and not game.ball.parked, 'keeper released the ball')
		local kicks<const> = game.ball.kicks
		game.ball.flags = flags.past_touchline | 1
		game.ball.exit_x,game.ball.exit_y = 0,0x100
		set_piece.resolve_exit(game)
		for i=1,600 do
			match.advance(game,0)
			if game:has_tag('live_play') then break end
		end
		assert(game:has_tag('live_play') and game.ball.kicks>kicks and game.owner==first.actor, 'keeper restarts after touchline exit')
	end,
}}
