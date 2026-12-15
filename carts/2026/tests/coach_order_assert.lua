local start<const> = require('tests/cabinet_start').start
local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local active<const>: *word = 0x08000154 -- APU active voices

local on_field<const> = function(match, side)
	local count = 0
	for i = side*11+1, side*11+11 do
		if not match.players[i].sent_off then count = count + 1 end
	end
	return count
end

return { kind='integration', tests={
	coach_sends_opponent_away = function(t)
		start(t,true)
		t:press('KeyV',4) -- pre-match orders do not carry into play
		t:wait_until('live game',function() return tournament.current:has_tag('live_play') end,460)
		local match<const> = tournament.current
		local score<const>, ball<const> = match.score, match.ball
		t:press('KeyH',4) -- empty second port
		assert(match:has_tag('live_play'))
		t:down('KeyV')
		t:wait_until('coach interrupts',function() return match:has_tag('coach_intervention') end,20)
		local minutes<const>, seconds<const>, fraction<const> = score.minutes, score.seconds, score.fraction
		local x<const>, y<const>, owner<const> = ball.x, ball.y, match.owner
		t:wait_until('coach blows the whistle',function()
			local whistle<const> = aem.current('sfx',assets.audio_cue_22)
			return whistle and whistle.mask & *active ~= 0
		end,70)
		t:wait_ticks(48)
		t:capture('both coaches and the run onto the pitch')
		t:wait_ticks(24)
		t:capture('contact with the opposing player')
		t:wait_ticks(14)
		t:capture('throw')
		t:wait_ticks(28)
		t:capture('last look out of the sack')
		t:wait_ticks(70)
		t:capture('carried off the pitch')
		t:wait_until('departure and player announcement',function()
			local voice<const> = aem.current('pa',assets.audio_naar_spanje)
			return score.banner and score.info.name and voice and voice.mask & *active ~= 0
		end,90)
		assert(score.info.shirt and score.info.fouls == 0)
		t:wait_ticks(6)
		t:capture('destination and player')
		assert(on_field(match,1) == 11)
		assert(score.minutes == minutes and score.seconds == seconds and score.fraction == fraction)
		assert(ball.x == x and ball.y == y and match.owner == owner)
		t:wait_until('back on the pitch',function() return match:has_tag('live_play') end,180)
		assert(not aem.current('pa',assets.audio_naar_spanje))
		t:wait_ticks(10)
		t:up('KeyV')
		assert(match:has_tag('live_play') and not match.set_piece and not score.info.name)
		assert(on_field(match,0) == 11 and on_field(match,1) == 10)
		assert(not match.teams[1].goalkeeper.sent_off)
		assert(match.teams[0].fouls == 0 and match.teams[1].fouls == 0)
		assert(score.goals[0] == 0 and score.goals[1] == 0)
		t:capture('resumed')
	end,
}}
