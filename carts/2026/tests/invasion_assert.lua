local cabinet<const> = require('tests/cabinet_start')
local world<const> = require('cartlib/world/world')
local set<const> = require('game/set_piece')
local aem<const> = require('cartlib/aem')
local assets<const> = require('cart_assets')

return {kind='integration',tests={
	corner_after_interruption=function(t)
		cabinet.start(t,true)
		t:wait_until('open field',function() return tournament.current:has_tag('live_play') end,400)
		t:at_boundary(world.request_mutation_boundary(),30)
		local match<const> = tournament.current
		local season<const>,ball<const> = match.cup,match.ball
		season.invader_rate,season.invader_points=2,118
		ball.flags,ball.x,ball.y=0,0x1a08<<16,0x900<<16
		ball:resolve_boundaries(true)
		set.resolve_exit(match)
		local side<const>,spot<const> = match.set_piece.side,match.set_piece.x
		assert(match:has_tag('pitch_invasion'))
		t:wait_until('announcement',function() return match.score.caption~=0 end,100)
		assert(aem.current('music',assets.audio_treatment))
		t:wait_until('surprise',function() return aem.current('sfx',assets.audio_cue_62) end,600)
		t:capture('World pitch interruption')
		local official<const> = match.referee
		local x<const>,y<const> = official.x >>> 16,official.y >>> 16
		t:wait_ticks(110)
		assert(official.x >>> 16==x and official.y >>> 16==y,'referee stops chasing')
		t:capture('Referee loses balance')
		t:wait_ticks(125)
		t:capture('Referee on the pitch')
		t:wait_ticks(112)
		assert(math.abs((official.x >>> 16)-x)>=100,'referee steps back up')
		t:wait_until('return to corner',function() return match:has_tag('await_restart_call') end,1200)
		assert(not match:has_tag('pitch_invasion') and match.set_piece.side==side and match.set_piece.x==spot)
		t:wait_until('ball back in play',function() return match:has_tag('live_play') end,900)
		assert(ball.speed>0)
	end,
}}
